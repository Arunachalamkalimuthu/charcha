import { writeFileSync } from "node:fs";
import { join } from "node:path";
import { parseArgs } from "node:util";
import Anthropic from "@anthropic-ai/sdk";
import OpenAI from "openai";
import { z } from "zod";
import { MODELS, type Model } from "./budget.js";
import { runCheck, scoreCheck } from "./check.js";
import { RealData, renderComparison } from "./compare.js";
import { connect, CONNECTIONS, isReady, modelsFor, SETUP_HELP, type Connection } from "./connections.js";
import { COUNTRIES, withData } from "./countries.js";
import { loadFlow, readJson } from "./flow.js";
import { countValues, LIST_FILTERS, loadPersonas } from "./personas.js";
import { estimateCost, runTest } from "./run.js";
import { startServer } from "./server.js";

const HELP = `Charcha: test an app flow on simulated people before real ones see it.

  npm run ui                                      Open the research page
  npm run charcha -- run <flow.json>              Run a test and write a report
  npm run charcha -- audience [country]           List countries, or the values you can filter by
  npm run charcha -- compare <run folder> <real.json>   Compare with real drop-off
  npm run charcha -- check run <flows folder>     Compare Charcha with one plain prompt
  npm run charcha -- check score <check folder>   Score the check after rating

Options
  --out <folder>     Where to save (default: runs/<date and time>)
  --budget <usd>     Spending limit per flow (default: 5)
  --panel <1-100>    Number of people
  --seed <number>    Same seed, same people
  --model <name>     ${MODELS.join(", ")}
  --estimate         Show the rough cost and stop
  --use <name>       Who answers (default: claude-api)
                       claude-api    ANTHROPIC_API_KEY
                       claude-code   your Claude Code login
                       openai-api    OPENAI_API_KEY
                       codex         your Codex (ChatGPT) login
  --port <number>    Port for the research page (default: 4317)
  --fake             Canned answers. No key, no cost, no meaning

To resume a run, repeat the command with the same --out.`;

const number = (name: string, value: string | undefined) => {
  if (value === undefined) return undefined;
  const n = Number(value);
  if (!value.trim() || !Number.isFinite(n)) throw new Error(`--${name} must be a number`);
  return n;
};

async function main() {
  const { values, positionals: [command, ...args] } = parseArgs({
    allowPositionals: true,
    options: {
      out: { type: "string" }, budget: { type: "string", default: "5" }, panel: { type: "string" }, seed: { type: "string" },
      model: { type: "string" }, estimate: { type: "boolean" }, fake: { type: "boolean" }, use: { type: "string", default: "claude-api" }, port: { type: "string" }, help: { type: "boolean", short: "h" },
    },
  });
  const need = (n: number) => { if (args.length !== n) throw new Error(`Wrong number of arguments.\n\n${HELP}`); };
  const out = values.out ?? join("runs", new Date().toISOString().slice(0, 19).replace(/[:T]/g, "-"));
  const budgetUsd = number("budget", values.budget)!;
  if (budgetUsd <= 0) throw new Error("--budget must be more than 0");
  const using = (values.fake ? "demo" : values.use) as Connection;
  if (!CONNECTIONS.includes(using)) throw new Error(`--use must be one of: ${CONNECTIONS.join(", ")}`);
  const pickModel = (inFile: Model): Model => {
    const models = modelsFor(using);
    if (values.model && !models.includes(values.model as Model)) throw new Error(`--model must be one of: ${models.join(", ")}`);
    return (values.model as Model | undefined) ?? (models.includes(inFile) ? inFile : models[0]);
  };
  const transport = () => {
    if (!isReady(using)) throw new Error(SETUP_HELP[using]);
    return connect(using);
  };

  if (values.help || !command) return console.log(HELP);
  if (command === "ui") {
    try { process.loadEnvFile(); } catch { /* A .env file with keys is optional. */ }
    const port = number("port", values.port) ?? 4317;
    await startServer({ port, runsDir: "runs" });
    return console.log(`Charcha is ready at http://localhost:${port}\nPress Ctrl+C to close it.`);
  }
  if (command === "audience") {
    const country = withData(args.join(" "));
    if (!country) return console.log(`Add one of these countries to see its filters: ${COUNTRIES.map((c) => c.name).join(", ")}.\nAny other country works too, but the AI invents everything about the people.`);
    for (const filter of Object.keys(LIST_FILTERS) as (keyof typeof LIST_FILTERS)[]) {
      console.log(`\n${filter}`);
      for (const [value, count] of countValues(loadPersonas(country.name), filter).slice(0, 40)) console.log(`  ${String(count).padStart(5)}  ${value}`);
    }
    return;
  }
  if (command === "run") {
    need(1);
    const flow = await loadFlow(args[0], { panel: number("panel", values.panel), seed: number("seed", values.seed) });
    flow.model = pickModel(flow.model);
    const estimate = estimateCost({ panel: flow.panel, model: flow.model, imageTokens: flow.screens.map((s) => s.image.tokens), connection: using });
    console.log(values.fake ? "FAKE ANSWERS: this only shows how the tool works." : `Rough cost: up to $${estimate.toFixed(2)}. Spending limit: $${budgetUsd.toFixed(2)}.`);
    if (values.estimate) return;
    console.log(`Saving to ${out}`);
    const report = await runTest({ flow, transport: transport(), out, budgetUsd, log: console.log });
    if (report.partial) console.log(`\n${report.partial}`);
    return console.log(`\nSpent $${report.costUsd.toFixed(2)}. Report: ${join(out, "report.md")}`);
  }
  if (command === "compare") {
    need(2);
    const Saved = z.object({ partial: z.string().optional(), screens: z.array(z.object({ screen: z.number(), answered: z.number(), continued: z.number(), stopped: z.number(), noAnswer: z.number(), lost: z.number().default(0), recovered: z.number().default(0) })) });
    const report = readJson(join(args[0], "report.json"), Saved);
    if (report.partial) throw new Error(`This run is incomplete. ${report.partial}`);
    const text = renderComparison(report.screens, readJson(args[1], RealData));
    writeFileSync(join(args[0], "comparison.md"), text);
    return console.log(text);
  }
  if (command === "check" && args[0] === "run") {
    need(2);
    return runCheck({ flowsDir: args[1], out, transport: transport(), budgetUsd, log: console.log, pickModel });
  }
  if (command === "check" && args[0] === "score") {
    need(2);
    const { pass, reasons } = scoreCheck(args[1]);
    return console.log(`${reasons.join("\n")}\n\n${pass ? "The check passed. This is an early signal, not proof." : "The check did not pass."}`);
  }
  throw new Error(`Unknown command.\n\n${HELP}`);
}

main().catch((error) => {
  if (error instanceof Anthropic.AuthenticationError) console.error("Claude did not accept your API key. Check ANTHROPIC_API_KEY.");
  else if (error instanceof OpenAI.AuthenticationError) console.error("OpenAI did not accept your API key. Check OPENAI_API_KEY.");
  else console.error((error as Error).message);
  process.exitCode = 1;
});
