import { expect, it } from "vitest";
import { message } from "../src/fake.js";
import type { Params } from "../src/llm.js";
import { countScreens } from "../src/report.js";
import { spawnPeople } from "../src/spawn.js";
import { walkFlow, type Walk } from "../src/walk.js";
import { flow, llmWith, panelOf, promptOf, recorder } from "./helpers.js";

const step = (decision: string, tap = "Next") => ({ understanding: "u", tap, decision, reason: "r", confusing: [], worries: [], confidence: "high" });
/** What the checker says about each person it was asked about. */
const verdicts = (p: Params, right: (label: string) => boolean) => ({ results: [...promptOf(p).matchAll(/(P\d+): /g)].map(([, label]) => ({ label, leadsThere: right(label) })) });
async function walkWith(answer: Parameters<typeof recorder>[0]) {
  const right = (id: string, p: Params) => (id.startsWith("path/") ? verdicts(p, () => true) : undefined);
  const f = flow(), { calls, transport } = recorder((id, p) => answer!(id, p) ?? right(id, p)), llm = llmWith(transport), walk: Walk = { steps: [], noAnswer: [] };
  await walkFlow(f, await spawnPeople(f, panelOf(f), llm), llm, walk, () => {});
  return { walk, calls: calls.filter((c) => c.id.startsWith("walk")) };
}

it("creates people from the facts, goal and industry, without showing any screen", async () => {
  const f = flow(), { calls, transport } = recorder();
  const people = await spawnPeople(f, panelOf(f), llmWith(transport));
  expect(people.map((p) => p.label)).toEqual(panelOf(f).map((p) => p.label));
  expect(calls).toHaveLength(2);
  for (const c of calls) { expect(promptOf(c.params)).not.toContain("IMAGE"); expect(promptOf(c.params)).toContain("Industry: payments"); }
});
it("asks once more for a missing person, then gives up", async () => {
  const f = flow({ panel: 3 }), { calls, transport } = recorder(() => ({ people: [] }));
  await expect(spawnPeople(f, panelOf(f), llmWith(transport))).rejects.toThrow(/0 of 3/);
  expect(calls).toHaveLength(2);
});
it("never shows a later screen", async () => {
  const { calls } = await walkWith((id) => (id.startsWith("walk") ? step("continue") : undefined));
  expect(calls).toHaveLength(48);
  for (const c of calls) {
    const n = Number(c.id.at(-1));
    expect([1, 2, 3, 4].filter((i) => promptOf(c.params).includes(`IMAGE${i}`))).toEqual([1, 2, 3, 4].slice(0, n));
  }
});
it("sends the same cached start to every persona", async () => {
  const { calls } = await walkWith((id) => (id.startsWith("walk") ? step("continue") : undefined));
  const starts = calls.filter((c) => c.id.endsWith("S3")).map((c) => JSON.stringify((c.params.messages[0].content as unknown[]).slice(0, -1)));
  expect(new Set(starts).size).toBe(1);
  expect(starts[0]).toContain("cache_control");
});
it("does not ask a person who stopped again", async () => {
  const { walk, calls } = await walkWith((id) => (id.startsWith("walk") ? step(id === "walk/P02/S2" ? "stop" : "continue") : undefined));
  expect(calls.filter((c) => c.id.includes("P02"))).toHaveLength(2);
  expect(walk.steps).toHaveLength(46);
});
it("records a refusal as no answer, not a stop", async () => {
  const { walk } = await walkWith((id) => (id === "walk/P03/S1" ? message({}, { stop_reason: "refusal" }) : id.startsWith("walk") ? step("continue") : undefined));
  expect(walk.noAnswer).toEqual([{ label: "P03", screen: 1 }]);
  expect(walk.steps.some((s) => s.decision === "stop")).toBe(false);
});

it("counts a person as lost after two taps that do not lead on", async () => {
  const { walk, calls } = await walkWith((id, p) => (id.startsWith("walk") ? step("continue", id.includes("P02") ? "The dots" : "Buy") : id.startsWith("path/S2") ? verdicts(p, (l) => l !== "P02") : undefined));
  expect(walk.steps.find((s) => s.commentId === "P02-S2")).toMatchObject({ decision: "lost", tap: "The dots", triedFirst: "The dots" });
  expect(calls.filter((c) => c.id.includes("P02")).map((c) => c.id)).toEqual(["walk/P02/S1", "walk/P02/S2", "walk/P02/S2/again"]);
  expect(countScreens(4, walk)[1]).toMatchObject({ answered: 12, continued: 11, stopped: 1, lost: 1, recovered: 0 });
});
it("lets a person find the way on the second try, and remembers the wrong turn", async () => {
  const { walk, calls } = await walkWith((id, p) => (id.startsWith("walk") ? step("continue", id === "walk/P02/S2" ? "The dots" : "Buy") : id === "path/S2/1" ? verdicts(p, (l) => l !== "P02") : undefined));
  expect(walk.steps.find((s) => s.commentId === "P02-S2")).toMatchObject({ decision: "continue", tap: "Buy", triedFirst: "The dots" });
  expect(countScreens(4, walk)[1]).toMatchObject({ stopped: 0, lost: 0, recovered: 1 });
  expect(promptOf(calls.find((c) => c.id === "walk/P02/S3")!.params)).toContain("The dots");
});
it("shows the next screen to the checker, never to the person trying again", async () => {
  const seen: Record<string, string> = {};
  await walkWith((id, p) => { seen[id] = promptOf(p); return id.startsWith("walk") ? step("continue") : id.startsWith("path/S2") ? verdicts(p, (l) => l !== "P02") : undefined; });
  expect(seen["path/S2/1"]).toContain("IMAGE3");
  expect(seen["path/S2/1"]).not.toContain("IMAGE1");
  expect(seen["path/S4/1"]).toContain("IMAGE4");
  expect(seen["walk/P02/S2/again"]).not.toContain("IMAGE3");
});
it("carries on when the check itself fails, instead of calling people lost", async () => {
  const { walk } = await walkWith((id) => (id.startsWith("walk") ? step("continue") : id.startsWith("path") ? message({}, { stop_reason: "refusal" }) : undefined));
  expect(walk.steps).toHaveLength(48);
  expect(walk.unchecked).toEqual([1, 2, 3, 4]);
});
