import { expect, it } from "vitest";
import { message } from "../src/fake.js";
import { spawnPeople } from "../src/spawn.js";
import { walkFlow, type Walk } from "../src/walk.js";
import { flow, llmWith, panelOf, promptOf, recorder } from "./helpers.js";

const step = (decision: string) => ({ understanding: "u", decision, reason: "r", confusing: [], worries: [], confidence: "high" });
async function walkWith(answer: Parameters<typeof recorder>[0]) {
  const f = flow(), { calls, transport } = recorder(answer), llm = llmWith(transport), walk: Walk = { steps: [], noAnswer: [] };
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
