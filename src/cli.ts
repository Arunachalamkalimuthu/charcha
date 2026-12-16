import { writeFileSync } from "node:fs";
import { join } from "node:path";
import { parseArgs } from "node:util";
import Anthropic from "@anthropic-ai/sdk";
import { z } from "zod";
import { MODELS, type Model } from "./budget.js";
import { runCheck, scoreCheck } from "./check.js";
import { RealData, renderComparison } from "./compare.js";
import { fakeTransport } from "./fake.js";
import { loadFlow, readJson } from "./flow.js";
import { claudeTransport } from "./llm.js";
import { countValues, LIST_FILTERS, loadPersonas } from "./personas.js";
import { estimateCost, runTest } from "./run.js";

const HELP = `Charcha: test an app flow on a simulated Indian audience.

  npm run charcha -- run <flow.json>              Run a test and write a report
  npm run charcha -- audience                     List the values you can filter by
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
  --fake             Canned answers. No key, no cost, no meaning

Uses your Claude API key from ANTHROPIC_API_KEY. To resume a run, repeat the command with the same --out.`;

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
      model: { type: "string" }, estimate: { type: "boolean" }, fake: { type: "boolean" }, help: { type: "boolean", short: "h" },
    },
  });
  const need = (n: number) => { if (args.length !== n) throw new Error(`Wrong number of arguments.\n\n${HELP}`); };
  const out = values.out ?? join("runs", new Date().toISOString().slice(0, 19).replace(/[:T]/g, "-"));
  const budgetUsd = number("budget", values.budget)!;
  if (budgetUsd <= 0) throw new Error("--budget must be more than 0");
  const transport = () => (values.fake ? fakeTransport : claudeTransport());

  if (values.help || !command) return console.log(HELP);
  if (command === "audience") {
    for (const filter of Object.keys(LIST_FILTERS) as (keyof typeof LIST_FILTERS)[]) {
      console.log(`\n${filter}`);
      for (const [value, count] of countValues(loadPersonas(), filter).slice(0, 40)) console.log(`  ${String(count).padStart(5)}  ${value}`);
    }
    return;
  }
  if (command === "run") {
    need(1);
    const flow = await loadFlow(args[0], { panel: number("panel", values.panel), seed: number("seed", values.seed), model: values.model as Model | undefined });
    const estimate = estimateCost(flow);
    console.log(values.fake ? "FAKE ANSWERS: this only shows how the tool works." : `Rough cost: up to $${estimate.toFixed(2)}. Spending limit: $${budgetUsd.toFixed(2)}.`);
    if (values.estimate) return;
    console.log(`Saving to ${out}`);
    const report = await runTest({ flow, personas: loadPersonas(), transport: transport(), out, budgetUsd, log: console.log });
    if (report.partial) console.log(`\n${report.partial}`);
    return console.log(`\nSpent $${report.costUsd.toFixed(2)}. Report: ${join(out, "report.md")}`);
  }
  if (command === "compare") {
    need(2);
    const Saved = z.object({ partial: z.string().optional(), screens: z.array(z.object({ screen: z.number(), answered: z.number(), continued: z.number(), stopped: z.number(), noAnswer: z.number() })) });
    const report = readJson(join(args[0], "report.json"), Saved);
    if (report.partial) throw new Error(`This run is incomplete. ${report.partial}`);
    const text = renderComparison(report.screens, readJson(args[1], RealData));
    writeFileSync(join(args[0], "comparison.md"), text);
    return console.log(text);
  }
  if (command === "check" && args[0] === "run") {
    need(2);
    return runCheck({ flowsDir: args[1], out, personas: loadPersonas(), transport: transport(), budgetUsd, log: console.log });
  }
  if (command === "check" && args[0] === "score") {
    need(2);
    const { pass, reasons } = scoreCheck(args[1]);
    return console.log(`${reasons.join("\n")}\n\n${pass ? "The check passed. This is an early signal, not proof." : "The check did not pass."}`);
  }
  throw new Error(`Unknown command.\n\n${HELP}`);
}

main().catch((error) => {
  const noKey = error instanceof Error && error.message.startsWith("Could not resolve authentication method");
  if (error instanceof Anthropic.AuthenticationError) console.error("Claude did not accept your API key. Check ANTHROPIC_API_KEY.");
  else if (noKey) console.error("No Claude API key found. Set ANTHROPIC_API_KEY, or add --fake to try the tool with canned answers.");
  else console.error((error as Error).message);
  process.exitCode = 1;
});
