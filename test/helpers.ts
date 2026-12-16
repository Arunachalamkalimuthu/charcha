import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import type Anthropic from "@anthropic-ai/sdk";
import { Budget } from "../src/budget.js";
import { fakeAnswer, message } from "../src/fake.js";
import type { Flow } from "../src/flow.js";
import { Journal } from "../src/journal.js";
import { Llm, type Params, type Transport } from "../src/llm.js";
import { Audience, samplePanel, type Persona } from "../src/personas.js";

export const people: Persona[] = Array.from({ length: 200 }, (_, i) => ({
  id: `id-${i}`, age: 18 + (i % 50), sex: i % 2 ? "Female" : "Male", maritalStatus: "Never Married", education: "Graduate & above",
  occupation: "Clerk", language: "Hindi", zone: i % 4 ? "Rural" : "Urban", state: i % 3 ? "Kerala" : "Delhi", district: "Somewhere",
}));

export const flow = (over: Partial<Flow> = {}): Flow => ({
  title: "Test flow", goal: "Sign up", industry: "payments", country: "India", questions: [], audience: Audience.parse({}), panel: 12, seed: 1, model: "claude-opus-5-5",
  screens: [1, 2, 3, 4].map((n) => ({ number: n, image: { type: "image", data: `IMAGE${n}`, tokens: 100 } })),
  ...over,
});

export const tempDir = () => mkdtempSync(join(tmpdir(), "charcha-"));
export const panelOf = (f: Flow) => samplePanel(people, f.audience, f.panel, f.seed);
export const promptOf = (p: Params) => JSON.stringify(p.messages);
export const usage = (input_tokens: number, output_tokens: number) => ({ input_tokens, output_tokens, cache_read_input_tokens: 0, cache_creation_input_tokens: 0 }) as Anthropic.Usage;

/** Fake transport that records calls. `answer` may return undefined to use the canned answer. */
export function recorder(answer: (id: string, params: Params) => unknown = () => undefined) {
  const calls: { id: string; params: Params }[] = [];
  const transport: Transport = async (params, id) => {
    calls.push({ id, params });
    const given = answer(id, params);
    const last = (params.messages[0].content as Anthropic.TextBlockParam[]).at(-1)!;
    return given && (given as Anthropic.Message).type === "message" ? (given as Anthropic.Message) : message(given ?? fakeAnswer(id, last.text));
  };
  return { calls, transport };
}
export const llmWith = (transport: Transport, o: { budget?: number; dir?: string; parallel?: number } = {}) => {
  const journal = new Journal(join(o.dir ?? tempDir(), "calls.jsonl"));
  return new Llm({ model: "claude-opus-5-5", transport, journal, budget: new Budget(o.budget ?? 100, journal.spent), parallel: o.parallel });
};
