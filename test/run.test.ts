import { readFileSync } from "node:fs";
import { join } from "node:path";
import { expect, it } from "vitest";
import { pickedRight, RealData, realLoss, renderComparison, simulatedLoss, worstScreens } from "../src/compare.js";
import { fakeTransport, message } from "../src/fake.js";
import type { Transport } from "../src/llm.js";
import { loadFlow } from "../src/flow.js";
import { checkedFindings, countScreens, LABEL, renderReport } from "../src/report.js";
import { estimateCost, runTest } from "../src/run.js";
import { flow, people, recorder, tempDir, usage } from "./helpers.js";
import { fakeAnswer } from "../src/fake.js";
import type Anthropic from "@anthropic-ai/sdk";

it("runs end to end, matches counts to comments and labels the report", async () => {
  const out = tempDir(), f = flow({ panel: 20 });
  const report = await runTest({ flow: f, personas: people, transport: recorder().transport, out, budgetUsd: 100 });
  expect(report.screens[0].answered).toBe(20);
  for (const s of report.screens) expect(s.continued + s.stopped).toBe(report.walk.steps.filter((x) => x.screen === s.screen).length);
  expect(report.screens[1].answered).toBe(report.screens[0].continued);
  expect(readFileSync(join(out, "report.md"), "utf8")).toContain(LABEL);
  expect(report.partial).toBeUndefined();
});
it("keeps finished work at the spending limit, then resumes without repeating calls", async () => {
  const out = tempDir(), f = flow();
  const { calls, transport } = recorder((id, p) => message(fakeAnswer(id, (p.messages[0].content as Anthropic.TextBlockParam[]).at(-1)!.text), { usage: usage(1000, 1000) }));
  const run = (budgetUsd: number) => runTest({ flow: f, personas: people, transport, out, budgetUsd });
  const first = await run(0.8);
  expect(first.partial).toMatch(/spending limit/);
  expect(first.costUsd).toBeLessThanOrEqual(0.8);
  expect(first.walk.steps.length).toBeGreaterThan(0);
  expect(renderReport(first)).toContain("incomplete");
  const second = await run(50);
  expect(second.partial).toBeUndefined();
  expect(new Set(calls.map((c) => c.id)).size).toBe(calls.length);
});
it("refuses a folder that belongs to another test", async () => {
  const out = tempDir(), { transport } = recorder();
  await runTest({ flow: flow(), personas: people, transport, out, budgetUsd: 100 });
  await expect(runTest({ flow: flow({ goal: "Other" }), personas: people, transport, out, budgetUsd: 100 })).rejects.toThrow(/different screens or settings/);
});
it("never reuses canned answers in a real run", async () => {
  const out = tempDir(), run = (transport: Transport) => runTest({ flow: flow(), personas: people, transport, out, budgetUsd: 100 });
  expect((await run(fakeTransport)).model).toContain("CANNED");
  await expect(run(recorder().transport)).rejects.toThrow(/different screens or settings/);
});
it("drops findings that cite unknown comments or none", () => {
  const step = { commentId: "P01-S1", label: "P01", screen: 1, understanding: "", decision: "stop" as const, reason: "", confusing: [], worries: [], confidence: "low" as const };
  const finding = (commentIds: string[]) => ({ screen: 1, problem: "p", fix: "f", commentIds });
  const walk = { steps: [step], noAnswer: [{ label: "P02", screen: 1 }] };
  const kept = checkedFindings({ findings: [finding([]), finding(["P01-S1", "P99-S1"]), finding(["P01-S1", "P01-S1"])], stopReasons: [], askRealPeople: [] }, walk);
  expect(kept.findings).toEqual([finding(["P01-S1"])]);
  expect(countScreens(1, walk)).toEqual([{ screen: 1, answered: 1, continued: 0, stopped: 1, noAnswer: 1, lost: 0, recovered: 0 }]);
});
it("estimates more for larger panels", () => {
  const base = { model: "claude-opus-5-5" as const, imageTokens: [900, 900, 900, 900] };
  expect(estimateCost({ ...base, panel: 100 })).toBeGreaterThan(estimateCost({ ...base, panel: 20 }));
  expect(estimateCost({ ...base, panel: 20, connection: "claude-code" })).toBeGreaterThan(estimateCost({ ...base, panel: 20 }));
  expect(estimateCost({ ...base, panel: 20, connection: "demo" })).toBe(0);
});

it("measures loss as a share of those who reached the screen", () => {
  const real = RealData.parse({ reached: [1000, 500, 100], finished: 10 });
  expect(realLoss(real)).toEqual([0.5, 0.8, 0.9]);
  expect(worstScreens(realLoss(real))).toEqual([3]);
});
it("handles nobody leaving, nobody arriving and ties", () => {
  expect(worstScreens([0, 0])).toEqual([]);
  expect(realLoss({ reached: [10, 0], finished: 0 })).toEqual([1, null]);
  const tied = RealData.parse({ reached: [100, 50], finished: 25 });
  expect(pickedRight([1], tied)).toBe(true);
  expect(pickedRight([1, 2], tied)).toBe(false);
  expect(pickedRight([], tied)).toBe(false);
});
it("rejects real data that goes up", () => expect(RealData.safeParse({ reached: [10, 20], finished: 5 }).success).toBe(false));
it("rejects real data with the wrong number of screens", () => {
  expect(() => renderComparison(countScreens(2, { steps: [], noAnswer: [] }), { reached: [5], finished: 1 })).toThrow(/2 screens/);
  expect(simulatedLoss(countScreens(1, { steps: [], noAnswer: [] }))).toEqual([null]);
});
it("loads the example and reports mistakes in a flow file clearly", async () => {
  const example = await loadFlow("examples/demo-wallet/flow.json");
  expect(example.screens).toHaveLength(5);
  expect(example.screens[0].image.tokens).toBeGreaterThan(500);
  await expect(loadFlow("examples/demo-wallet/flow.json", { panel: 500 })).rejects.toThrow(/panel/);
  await expect(loadFlow("examples/demo-wallet/real.json")).rejects.toThrow(/industry/);
});
