import { createHash } from "node:crypto";
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { Budget, BudgetExceeded, cost, type Model } from "./budget.js";
import { CODEX_TYPICAL_EXTRA, type Connection } from "./connections.js";
import { runDebates, type Debate } from "./debate.js";
import type { Flow } from "./flow.js";
import { Journal } from "./journal.js";
import { Llm, Stopped, type Transport } from "./llm.js";
import { checkAudience, makePanel } from "./panel.js";
import { loadPersonas, samplePanel, type Persona } from "./personas.js";
import { withData } from "./countries.js";
import { countScreens, LABEL, renderReport, summarise, type Report, type Summary } from "./report.js";
import { spawnPeople, type Person } from "./spawn.js";
import { walkFlow, type Walk } from "./walk.js";

/** Written in place of the model name when the answers are canned. */
export const CANNED_MODEL = "none, CANNED ANSWERS FROM --fake";

/** Filled in as the run goes, so a screen can show it. */
export interface Live { stage: "people" | "walk" | "debate" | "report"; people: Person[]; walk: Walk; debates: Debate[]; usage: () => { costUsd: number; tokens: number } }
export const newLive = (): Live => ({ stage: "people", people: [], walk: { steps: [], noAnswer: [] }, debates: [], usage: () => ({ costUsd: 0, tokens: 0 }) });

export interface RunOptions {
  flow: Flow; /** Replaces the country's data in tests. */ personas?: Persona[]; transport: Transport; out: string; budgetUsd: number;
  log?: (line: string) => void; live?: Live; signal?: AbortSignal;
}

/** Opens a run folder. Refuses one that belongs to a different test. */
export function openRun(o: Pick<RunOptions, "flow" | "transport" | "out" | "budgetUsd" | "signal">): Llm {
  mkdirSync(o.out, { recursive: true });
  const id = createHash("sha256").update(JSON.stringify([o.flow, o.transport.canned ?? false])).digest("hex");
  const file = join(o.out, "run.json");
  if (existsSync(file)) {
    if (JSON.parse(readFileSync(file, "utf8")).id !== id) throw new Error(`${o.out} holds a run with different screens or settings. Choose another --out folder.`);
  } else {
    writeFileSync(file, JSON.stringify({ id, title: o.flow.title, model: o.flow.model }, null, 2));
  }
  const journal = new Journal(join(o.out, "calls.jsonl"));
  return new Llm({ model: o.flow.model, transport: o.transport, budget: new Budget(o.budgetUsd, journal.spent), journal, signal: o.signal });
}

export async function runTest(o: RunOptions): Promise<Report> {
  const log = o.log ?? (() => {});
  const personas = o.personas ?? loadPersonas(o.flow.country);
  checkAudience(o.flow);
  if (withData(o.flow.country)) samplePanel(personas, o.flow.audience, o.flow.panel, o.flow.seed); // Fails before anything is saved or spent.
  const llm = openRun(o);
  log(`Creating ${o.flow.panel} people`);
  const live = o.live ?? newLive();
  live.usage = () => ({ costUsd: llm.spent, tokens: llm.tokens });
  const people = await spawnPeople(o.flow, await makePanel(o.flow, personas, llm), llm);
  live.people = people;
  const { walk, debates } = live;
  let summary: Summary | null = null;
  let partial: string | undefined, failure: unknown;
  try {
    live.stage = "walk";
    await walkFlow(o.flow, people, llm, walk, log);
    live.stage = "debate";
    await runDebates(o.flow, people, walk, llm, debates, log);
    live.stage = "report";
    log("Writing the report");
    summary = await summarise(o.flow, walk, debates, llm);
  } catch (error) {
    partial = (error as Error).message;
    if (!(error instanceof BudgetExceeded || error instanceof Stopped)) failure = error;
  }

  const report: Report = {
    label: LABEL, title: o.flow.title, goal: o.flow.goal, industry: o.flow.industry, country: o.flow.country, model: o.transport.canned ? CANNED_MODEL : o.flow.model, seed: o.flow.seed, people, partial,
    screens: countScreens(o.flow.screens.length, walk), summary, debates, walk, costUsd: llm.spent, tokens: llm.tokens,
  };
  writeFileSync(join(o.out, "report.json"), JSON.stringify(report, null, 2));
  writeFileSync(join(o.out, "report.md"), renderReport(report));
  if (failure) throw failure;
  return report;
}

export interface CostInput { panel: number; model: Model; imageTokens: number[]; connection?: Connection }

/** A rough figure that assumes nobody stops and three debates take place. */
export function estimateCost({ panel, model, imageTokens, connection = "claude-api" }: CostInput): number {
  if (connection === "demo") return 0;
  // With an API key, people share the cached screens. Claude Code and Codex send them again each time.
  const screens = (upTo: number) => imageTokens.slice(0, upTo).reduce((sum, t) => sum + t, 400);
  const all = screens(imageTokens.length);
  const calls = (count: number, input: number, shared: number, output: number) => {
    if (connection === "claude-code") return count * cost(model, { input: 0, cacheWriteHour: input + shared, output });
    if (connection === "codex") return count * cost(model, { input: input + shared + CODEX_TYPICAL_EXTRA, output });
    return cost(model, { input: 0, output: 0, cacheWrite: shared }) + count * cost(model, { input, cacheRead: shared, output });
  };
  // Beside each person's answer: a check of where they tapped, and a second try for about a third of them.
  const comments = panel * imageTokens.length * 130;
  let total = calls(Math.ceil(panel / 10), 1200, 0, 3500);
  for (let n = 1; n <= imageTokens.length; n++) total += calls(Math.ceil(panel * 1.33), 600, screens(n), 350) + 2 * calls(1, 400 + panel * 30, (imageTokens[n - 1] ?? 0) + (imageTokens[n] ?? 0), panel * 25);
  total += 3 * (2 * calls(panel, 600, all + 1000, 200) + calls(12, 1200, all, 250));
  return total + calls(1, comments, 0, 1500) + calls(1, comments + 3000, 0, 4000);
}
