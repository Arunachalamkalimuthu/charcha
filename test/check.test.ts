import { cpSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { expect, it } from "vitest";
import { runCheck, scoreCheck, usefulShares, verdict, type FlowResult } from "../src/check.js";
import { loadPersonas } from "../src/personas.js";
import { promptOf, recorder, tempDir } from "./helpers.js";

const results = (charcha: number, plain: number, most: number, n = 5): FlowResult[] =>
  Array.from({ length: n }, (_, i) => ({ flow: `${i}`, charcha: i < charcha, plainPrompt: i < plain, mostInformation: i < most }));
const better = { charcha: 0.8, plainPrompt: 0.5 };

it("passes only when every part passes", () => {
  expect(verdict(results(3, 2, 2), better).pass).toBe(true);
  expect(verdict(results(2, 1, 1), better).pass).toBe(false);
  expect(verdict(results(3, 3, 2), better).pass).toBe(false);
  expect(verdict(results(3, 2, 3), better).pass).toBe(false);
  expect(verdict(results(4, 1, 1, 4), better).pass).toBe(false);
  expect(verdict(results(3, 2, 2), { charcha: 0.5, plainPrompt: 0.5 }).pass).toBe(false);
});
it("needs a yes or no on every row", () => {
  const key = { "1": "charcha", "2": "plainPrompt" } as const;
  expect(usefulShares("id,useful\n1,Yes\n2,no\n", key)).toEqual({ charcha: 1, plainPrompt: 0 });
  expect(() => usefulShares("id,useful\n1,yes\n2,\n", key)).toThrow(/Row 2/);
  expect(() => usefulShares("id,useful\n1,yes\n", key)).toThrow(/removed/);
});
it("runs the whole check without leaking real data or the source of a finding", async () => {
  const flowsDir = tempDir(), out = tempDir();
  for (const name of ["a", "b", "c", "d", "e"]) {
    cpSync("examples/demo-wallet", join(flowsDir, name), { recursive: true });
    writeFileSync(join(flowsDir, name, "real.json"), '{"reached":[98761,98751,98741,54321,54311],"finished":54301}');
    writeFileSync(join(flowsDir, name, "check.json"), '{"mostInformationScreen":3}');
  }
  const { calls, transport } = recorder();
  await runCheck({ flowsDir, out, personas: loadPersonas(), transport, budgetUsd: 100, log: () => {} });
  expect(calls.some((c) => /98761|54321/.test(promptOf(c.params)))).toBe(false);
  const csv = readFileSync(join(out, "ratings.csv"), "utf8");
  expect(csv).not.toMatch(/charcha|plain/i);
  writeFileSync(join(out, "ratings.csv"), csv.replace(/,$/gm, ",yes"));
  expect(scoreCheck(out).pass).toBe(false); // Equal usefulness is a fail.
  await expect(runCheck({ flowsDir, out, personas: loadPersonas(), transport, budgetUsd: 100, log: () => {} })).rejects.toThrow(/already exists/);
});
