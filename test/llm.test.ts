import { appendFileSync } from "node:fs";
import { join } from "node:path";
import Anthropic from "@anthropic-ai/sdk";
import { expect, it } from "vitest";
import { z } from "zod";
import { Budget, BudgetExceeded, cost } from "../src/budget.js";
import { message } from "../src/fake.js";
import type { Request } from "../src/llm.js";
import { llmWith, recorder, tempDir, usage } from "./helpers.js";

const req = (id = "x"): Request<{ a: number }> => ({ id, shared: [], personal: "hello", schema: z.object({ a: z.number() }), maxTokens: 1000 });
const status = (code: number) => Anthropic.APIError.generate(code, { error: { message: "no" } }, "no", new Headers());

it("prices cached and uncached tokens", () => {
  expect(cost("claude-opus-5-5", { input: 1e6, output: 1e6, cacheRead: 1e6, cacheWrite: 1e6 })).toBeCloseTo(29.2);
  expect(cost("claude-haiku-5-5", { input: 200_000, output: 0 })).toBeCloseTo(0.1);
});
it("holds back money for calls in progress", () => {
  const b = new Budget(1);
  b.reserve(0.6);
  expect(() => b.reserve(0.6)).toThrow(BudgetExceeded);
  b.settle(0.6, 0.1);
  b.reserve(0.6);
  expect(b.spent).toBeCloseTo(0.1);
});
it("does not send a call it cannot afford", async () => {
  const { calls, transport } = recorder(() => ({ a: 1 }));
  await expect(llmWith(transport, { budget: 0.001 }).call(req())).rejects.toThrow(BudgetExceeded);
  expect(calls).toHaveLength(0);
});
it("replays finished calls, and their cost, after a restart with a damaged last line", async () => {
  const dir = tempDir();
  const { calls, transport } = recorder(() => message({ a: 7 }, { usage: usage(1000, 100) }));
  const first = llmWith(transport, { dir });
  await first.call(req());
  appendFileSync(join(dir, "calls.jsonl"), '{"id":"half');
  const second = llmWith(transport, { dir });
  expect(await second.call(req())).toEqual({ ok: true, data: { a: 7 } });
  expect(calls).toHaveLength(1);
  expect(second.spent).toBeCloseTo(first.spent);
  await second.call(req("y"));
  await llmWith(transport, { dir }).call(req("y"));
  expect(calls).toHaveLength(2);
});
it.each([["refusal", "refused"], ["max_tokens", "truncated"]] as const)("treats %s as no answer", async (stop_reason, reason) => {
  const { transport } = recorder(() => message({ a: 1 }, { stop_reason }));
  expect(await llmWith(transport).call(req())).toEqual({ ok: false, reason });
});
it("treats an answer of the wrong shape as no answer", async () => {
  const { transport } = recorder(() => ({ b: 1 }));
  expect(await llmWith(transport).call(req())).toEqual({ ok: false, reason: "invalid" });
});
it.each([400, 401, 403, 404])("stops at once on HTTP %i", async (code) => {
  const { calls, transport } = recorder(() => { throw status(code); });
  const llm = llmWith(transport);
  await expect(llm.call(req())).rejects.toThrow();
  await expect(llm.call(req("y"))).rejects.toThrow();
  expect(calls).toHaveLength(1);
});
it("survives a temporary error but stops after five in a row", async () => {
  const { transport } = recorder(() => { throw status(529); });
  const llm = llmWith(transport);
  for (let i = 0; i < 4; i++) expect(await llm.call(req(`${i}`))).toEqual({ ok: false, reason: "error" });
  await expect(llm.call(req("5"))).rejects.toThrow();
});
it("never runs more calls at once than allowed", async () => {
  let now = 0, most = 0;
  const llm = llmWith(async () => { most = Math.max(most, ++now); await new Promise((r) => setTimeout(r, 2)); now--; return message({ a: 1 }); }, { parallel: 3 });
  await Promise.all(Array.from({ length: 20 }, (_, i) => llm.call(req(`${i}`))));
  expect(most).toBe(3);
});
