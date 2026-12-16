import { existsSync, mkdirSync, readdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { parse } from "csv-parse/sync";
import { stringify } from "csv-stringify/sync";
import { z } from "zod";
import type { Model } from "./budget.js";
import { pickedRight, RealData, simulatedLoss, worstScreens } from "./compare.js";
import { loadFlow, readJson, type Flow } from "./flow.js";
import type { Transport } from "./llm.js";
import { flowBlocks } from "./prompts.js";
import { rng, shuffle } from "./random.js";
import { openRun, runTest } from "./run.js";

export const MIN_FLOWS = 5, MIN_RIGHT = 0.6;

const PlainAnswer = z.object({
  worstScreen: z.number(),
  findings: z.array(z.object({ screen: z.number(), problem: z.string(), fix: z.string() })),
});
/** Filled in by a person before seeing any results. */
const CheckFile = z.strictObject({ mostInformationScreen: z.number().int().min(1) });

export interface FlowResult { flow: string; charcha: boolean; plainPrompt: boolean; mostInformation: boolean }
export interface UsefulShare { charcha: number; plainPrompt: number }

/** The bar is fixed here, before any run. A tie is a fail. */
export function verdict(results: FlowResult[], useful: UsefulShare): { pass: boolean; reasons: string[] } {
  const right = (k: "charcha" | "plainPrompt" | "mostInformation") => results.filter((r) => r[k]).length;
  const tests: [boolean, string][] = [
    [results.length >= MIN_FLOWS, `${results.length} flows tested (at least ${MIN_FLOWS} needed)`],
    [results.length > 0 && right("charcha") / results.length >= MIN_RIGHT, `Charcha named the worst screen in ${right("charcha")} of ${results.length} (60% needed)`],
    [right("charcha") > right("plainPrompt"), `One plain prompt: ${right("plainPrompt")} of ${results.length}`],
    [right("charcha") > right("mostInformation"), `Always picking the screen that asks for most: ${right("mostInformation")} of ${results.length}`],
    [useful.charcha > useful.plainPrompt, `Findings rated useful: Charcha ${Math.round(useful.charcha * 100)}%, plain prompt ${Math.round(useful.plainPrompt * 100)}%`],
  ];
  return { pass: tests.every(([ok]) => ok), reasons: tests.map(([ok, text]) => `${ok ? "PASS" : "FAIL"}  ${text}`) };
}

async function plainPrompt(flow: Flow, transport: Transport, out: string, budgetUsd: number) {
  const result = await openRun({ flow, transport, out, budgetUsd }).call({
    id: "plain-prompt",
    shared: flowBlocks(flow, flow.screens.length),
    personal: "These are all the screens of the flow. Which single screen will lose the highest share of the people who reach it? Then list the problems most worth fixing, each with one concrete fix. Do not pad the list.",
    schema: PlainAnswer,
    maxTokens: 16_000,
  });
  if (!result.ok) throw new Error(`The plain prompt gave no usable answer (${result.reason}) for ${flow.title}. Run the check again.`);
  return result.data;
}

export async function runCheck(o: { flowsDir: string; out: string; transport: Transport; budgetUsd: number; log: (line: string) => void; pickModel?: (model: Model) => Model }): Promise<void> {
  const ratingsFile = join(o.out, "ratings.csv");
  if (existsSync(ratingsFile)) throw new Error(`${ratingsFile} already exists. Score it, or choose another --out folder.`);
  const names = readdirSync(o.flowsDir, { withFileTypes: true }).filter((d) => d.isDirectory()).map((d) => d.name).sort();
  if (!names.length) throw new Error(`No flow folders found in ${o.flowsDir}`);
  // Read every file first, so a mistake in the last flow does not cost money on the others.
  const flows = await Promise.all(names.map(async (name) => {
    const dir = join(o.flowsDir, name);
    const flow = await loadFlow(join(dir, "flow.json"));
    flow.model = o.pickModel?.(flow.model) ?? flow.model;
    const real = readJson(join(dir, "real.json"), RealData);
    const { mostInformationScreen } = readJson(join(dir, "check.json"), CheckFile);
    if (real.reached.length !== flow.screens.length) throw new Error(`${name}: real.json must have ${flow.screens.length} numbers in "reached"`);
    if (mostInformationScreen > flow.screens.length) throw new Error(`${name}: check.json names a screen that does not exist`);
    return { name, flow, real, mostInformationScreen };
  }));
  if (flows.length < MIN_FLOWS) o.log(`Warning: ${flows.length} flows. The check needs ${MIN_FLOWS} to pass.`);

  const results: FlowResult[] = [];
  const findings: { source: "charcha" | "plainPrompt"; flow: string; screen: number; problem: string; fix: string }[] = [];
  for (const { name, flow, real, mostInformationScreen } of flows) {
    o.log(`\n${name}`);
    const report = await runTest({ flow, transport: o.transport, out: join(o.out, name), budgetUsd: o.budgetUsd, log: o.log });
    if (report.partial) throw new Error(`${name}: ${report.partial}`);
    if (!report.summary) throw new Error(`${name}: no findings were written. Use a new --out folder to try again.`);
    const plain = await plainPrompt(flow, o.transport, join(o.out, `${name}-plain`), o.budgetUsd);
    results.push({
      flow: name,
      charcha: pickedRight(worstScreens(simulatedLoss(report.screens)), real),
      plainPrompt: pickedRight([plain.worstScreen], real),
      mostInformation: pickedRight([mostInformationScreen], real),
    });
    const add = (source: "charcha" | "plainPrompt") => (f: { screen: number; problem: string; fix: string }) =>
      findings.push({ source, flow: name, screen: f.screen, problem: f.problem, fix: f.fix });
    report.summary.findings.forEach(add("charcha"));
    plain.findings.forEach(add("plainPrompt"));
  }

  mkdirSync(o.out, { recursive: true });
  const mixed = shuffle(findings, rng(Date.now())).map((f, i) => ({ id: String(i + 1), ...f }))
    .sort((a, b) => a.flow.localeCompare(b.flow));
  writeFileSync(join(o.out, "results.json"), JSON.stringify(results, null, 2));
  writeFileSync(join(o.out, "ratings-key.json"), JSON.stringify(Object.fromEntries(mixed.map((f) => [f.id, f.source])), null, 2));
  writeFileSync(ratingsFile, stringify(mixed.map(({ source: _, ...f }) => ({ ...f, useful: "" })), { header: true, escape_formulas: true }));
  o.log(`\nNow ask someone who knows these flows to fill in the "useful" column of ${ratingsFile} with yes or no.\nThey should not open ratings-key.json. Then run: npm run charcha -- check score ${o.out}`);
}

export function usefulShares(csv: string, key: Record<string, "charcha" | "plainPrompt">): UsefulShare {
  const rows = parse(csv, { columns: true, bom: true, skip_empty_lines: true }) as Record<string, string>[];
  const seen = new Set(rows.map((r) => r.id));
  const missing = Object.keys(key).filter((id) => !seen.has(id));
  if (missing.length || seen.size !== rows.length) throw new Error("Rows were removed or repeated in ratings.csv");
  const tally = { charcha: [0, 0], plainPrompt: [0, 0] };
  for (const row of rows) {
    const answer = row.useful?.trim().toLowerCase();
    if (answer !== "yes" && answer !== "no") throw new Error(`Row ${row.id} needs "yes" or "no" in the useful column`);
    const source = key[row.id];
    if (!source) throw new Error(`Row ${row.id} is not in the answer key`);
    tally[source][1]++;
    if (answer === "yes") tally[source][0]++;
  }
  const share = ([yes, total]: number[]) => (total ? yes / total : 0);
  return { charcha: share(tally.charcha), plainPrompt: share(tally.plainPrompt) };
}

export function scoreCheck(out: string) {
  const read = (name: string) => readFileSync(join(out, name), "utf8");
  return verdict(JSON.parse(read("results.json")), usefulShares(read("ratings.csv"), JSON.parse(read("ratings-key.json"))));
}
