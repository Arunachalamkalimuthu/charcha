import { expect, it } from "vitest";
import { changedPosition, pickSpeakers, runDebates, type Debate } from "../src/debate.js";
import { spawnPeople } from "../src/spawn.js";
import type { Walk } from "../src/walk.js";
import { flow, llmWith, panelOf, recorder } from "./helpers.js";

async function debateWith(reached: number, position: (label: string, when: string) => string, sideA = "a") {
  const f = flow();
  const { calls, transport } = recorder((id) => {
    if (id === "debate/topics") return { topics: [{ screen: 3, question: "q", sideA, sideB: "b" }] };
    const [stage, , when, label] = id.split("/");
    if (stage === "debate" && !when.startsWith("round")) return { position: position(label, when), why: "w" };
  });
  const llm = llmWith(transport), people = await spawnPeople(f, panelOf(f), llm), debates: Debate[] = [];
  const walk: Walk = { noAnswer: [], steps: people.slice(0, reached).map((p) => ({ commentId: `${p.label}-S3`, label: p.label, screen: 3, understanding: "", decision: "continue", reason: "", confusing: [], worries: [], confidence: "low" })) };
  await runDebates(f, people, walk, llm, debates, () => {});
  return { debates, ids: calls.map((c) => c.id).filter((id) => id.startsWith("debate/1")) };
}
const split = (label: string) => (Number(label.slice(1)) % 2 ? "A" : "B");

it("only includes people who reached the screen", async () => {
  const { debates, ids } = await debateWith(8, split);
  expect(Object.keys(debates[0].before)).toHaveLength(8);
  expect(ids.some((id) => /P(09|10|11|12)/.test(id))).toBe(false);
  expect(debates[0].transcript).toHaveLength(12);
});
it("holds no debate when fewer than six reached the screen", async () => {
  expect(await debateWith(5, split)).toEqual({ debates: [], ids: [] });
});
it("holds no debate when everyone agrees", async () => {
  expect((await debateWith(8, () => "A")).debates).toEqual([]);
});
it("drops a question that tells voters who is on which side", async () => {
  expect(await debateWith(8, split, "Fine (P02, P05)")).toEqual({ debates: [], ids: [] });
});
it("picks speakers from each side", () => {
  const before = Object.fromEntries(Array.from({ length: 20 }, (_, i) => [`P${i}`, i < 2 ? "B" : "A"])) as Debate["before"];
  const speakers = pickSpeakers(before, 1);
  expect(new Set(speakers).size).toBe(6);
  expect(speakers.filter((s) => before[s] === "B")).toHaveLength(2);
});
it("counts changes only for people who answered twice", () => {
  expect(changedPosition({ before: { a: "A", b: "A", c: "B" }, after: { a: "B", b: "A" } })).toEqual({ changed: 1, eligible: 2 });
});
