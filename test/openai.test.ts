import OpenAI from "openai";
import { expect, it } from "vitest";
import { cost, usageTokens } from "../src/budget.js";
import { readEvents } from "../src/codex.js";
import { CONNECTIONS, modelsFor } from "../src/connections.js";
import { FatalError, type Params } from "../src/llm.js";
import { explain, fromOpenAI, toOpenAI } from "../src/openai.js";
import { walkFlow } from "../src/walk.js";
import { spawnPeople } from "../src/spawn.js";
import { flow, llmWith, panelOf, recorder } from "./helpers.js";

async function walkParams(): Promise<Params> {
  const f = flow({ panel: 1 }), { calls, transport } = recorder(), llm = llmWith(transport);
  await walkFlow(f, await spawnPeople(f, panelOf(f), llm), llm, { steps: [], noAnswer: [] }, () => {});
  return calls.find((c) => c.id.startsWith("walk"))!.params;
}

it("turns a call into an OpenAI request with the screens, shared start and answer shape", async () => {
  const r = toOpenAI(await walkParams()) as any;
  const user = r.input[1].content;
  expect(r.input[0].role).toBe("developer");
  expect(user.find((c: any) => c.type === "input_image").image_url).toBe("data:image/png;base64,IMAGE1");
  expect(user.filter((c: any) => c.prompt_cache_breakpoint)).toHaveLength(1);
  expect(user.at(-1).prompt_cache_breakpoint).toBeUndefined();
  expect(r.store).toBe(false);
  const { schema } = r.text.format;
  expect(schema.additionalProperties).toBe(false); // OpenAI needs both of these.
  expect(Object.keys(schema.properties).sort()).toEqual([...schema.required].sort());
});

const response = (over: object) => ({ status: "completed", output: [{ type: "message", content: [{ type: "output_text", text: "{}" }] }], usage: { input_tokens: 1000, output_tokens: 10, input_tokens_details: { cached_tokens: 600, cache_write_tokens: 300 } }, ...over }) as any;
it("does not count cached tokens twice", () => {
  const t = usageTokens(fromOpenAI(response({})).usage);
  expect(t).toMatchObject({ input: 100, cacheRead: 600, cacheWrite: 300, output: 10 });
  expect(cost("gpt-6.2-sol", t)).toBeCloseTo((100 * 2 + 600 * 0.1 + 300 * 2.5 + 10 * 10) / 1e6, 10);
});
it("recognises refusals and cut-off answers", () => {
  expect(fromOpenAI(response({ output: [{ type: "message", content: [{ type: "refusal", refusal: "no" }] }] })).stop_reason).toBe("refusal");
  expect(fromOpenAI(response({ status: "incomplete", incomplete_details: { reason: "max_output_tokens" } })).stop_reason).toBe("max_tokens");
  expect(() => fromOpenAI(response({ status: "failed", error: { message: "bad" } }))).toThrow(/bad/);
});
it("stops for no credit, but retries when simply busy", () => {
  const limited = (code: string, type: string) => OpenAI.APIError.generate(429, { error: { code, type, message: "m" } }, "m", new Headers());
  expect(explain(limited("credit_balance_exhausted", "insufficient_quota"))).toBeInstanceOf(FatalError);
  expect(explain(limited("rate_limit_exceeded", "requests"))).toBeInstanceOf(OpenAI.RateLimitError);
});
it("reads Codex's final answer, and its error", () => {
  const lines = (...e: object[]) => e.map((x) => JSON.stringify(x)).join("\n");
  const say = (text: string) => ({ type: "item.completed", item: { type: "agent_message", text } });
  const m = readEvents(lines(say("Let me look"), say('{"a":1}'), { type: "turn.completed", usage: { input_tokens: 50, cached_input_tokens: 20, output_tokens: 5 } }));
  expect(m.content[0]).toMatchObject({ text: '{"a":1}' });
  expect(m.usage.input_tokens).toBe(30);
  expect(() => readEvents(lines({ type: "turn.failed", error: { message: "usage limit reached" } }))).toThrow(/usage limit/);
});
it("only offers models the connection can use", () => {
  expect(modelsFor("codex")[0]).toBe("gpt-6.2-sol");
  expect(modelsFor("claude-code").every((m) => m.startsWith("claude-"))).toBe(true);
  expect(CONNECTIONS.every((c) => modelsFor(c).length > 0)).toBe(true);
});
