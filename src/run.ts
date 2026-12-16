import { createHash } from "node:crypto";
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { Budget, BudgetExceeded, cost } from "./budget.js";
import { runDebates, type Debate } from "./debate.js";
import { fakeTransport } from "./fake.js";
import type { Flow } from "./flow.js";
import { Journal } from "./journal.js";
import { Llm, type Transport } from "./llm.js";
import { samplePanel, type Persona } from "./personas.js";
import { countScreens, LABEL, renderReport, summarise, type Report, type Summary } from "./report.js";
import { spawnPeople } from "./spawn.js";
import { walkFlow, type Walk } from "./walk.js";

export interface RunOptions {
  flow: Flow; personas: Persona[]; transport: Transport; out: string; budgetUsd: number;
  log?: (line: string) => void;
}

/** Opens a run folder. Refuses one that belongs to a different test. */
export function openRun(o: Pick<RunOptions, "flow" | "transport" | "out" | "budgetUsd">): Llm {
  mkdirSync(o.out, { recursive: true });
  const id = createHash("sha256").update(JSON.stringify([o.flow, o.transport === fakeTransport])).digest("hex");
  const file = join(o.out, "run.json");
  if (existsSync(file)) {
    if (JSON.parse(readFileSync(file, "utf8")).id !== id) throw new Error(`${o.out} holds a run with different screens or settings. Choose another --out folder.`);
  } else {
    writeFileSync(file, JSON.stringify({ id, title: o.flow.title, model: o.flow.model }, null, 2));
  }
  const journal = new Journal(join(o.out, "calls.jsonl"));
  return new Llm({ model: o.flow.model, transport: o.transport, budget: new Budget(o.budgetUsd, journal.spent), journal });
}

export async function runTest(o: RunOptions): Promise<Report> {
  const log = o.log ?? (() => {});
  const panel = samplePanel(o.personas, o.flow.audience, o.flow.panel, o.flow.seed);
  const llm = openRun(o);
  log(`Creating ${panel.length} people`);
  const people = await spawnPeople(o.flow, panel, llm);

  const walk: Walk = { steps: [], noAnswer: [] };
  const debates: Debate[] = [];
  let summary: Summary | null = null;
  let partial: string | undefined;
  try {
    await walkFlow(o.flow, people, llm, walk, log);
    await runDebates(o.flow, people, walk, llm, debates, log);
    log("Writing the report");
    summary = await summarise(o.flow, walk, debates, llm);
  } catch (error) {
    if (!(error instanceof BudgetExceeded)) throw error;
    partial = error.message;
  }

  const report: Report = {
    label: LABEL, title: o.flow.title, goal: o.flow.goal, industry: o.flow.industry, model: o.transport === fakeTransport ? "none, CANNED ANSWERS FROM --fake" : o.flow.model, seed: o.flow.seed, people, partial,
    screens: countScreens(o.flow.screens.length, walk), summary, debates, walk, costUsd: llm.spent,
  };
  writeFileSync(join(o.out, "report.json"), JSON.stringify(report, null, 2));
  writeFileSync(join(o.out, "report.md"), renderReport(report));
  return report;
}

/** A rough figure that assumes nobody stops and three debates take place. */
export function estimateCost(flow: Flow): number {
  const { panel, model, screens } = flow;
  const images = (upTo: number) => screens.slice(0, upTo).reduce((sum, s) => sum + s.image.tokens, 400);
  const all = images(screens.length);
  let total = Math.ceil(panel / 10) * cost(model, { input: 1200, output: 3500 });
  for (const s of screens) total += cost(model, { input: 0, output: 0, cacheWrite: images(s.number) }) + panel * cost(model, { input: 600, cacheRead: images(s.number), output: 350 });
  total += 3 * (2 * panel * cost(model, { input: 600, cacheRead: all + 1000, output: 200 }) + 12 * cost(model, { input: 1200, cacheRead: all, output: 250 }) + 2 * cost(model, { input: 0, output: 0, cacheWrite: all }));
  const comments = panel * screens.length * 130;
  return total + cost(model, { input: comments, output: 1500 }) + cost(model, { input: comments + 3000, output: 4000 });
}
