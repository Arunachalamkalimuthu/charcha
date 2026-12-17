import { chmodSync, mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { delimiter, join } from "node:path";
import { afterEach, expect, it, vi } from "vitest";
import { claudeCodeTransport } from "../src/claude-code.js";
import type { Params } from "../src/llm.js";

/** A stand-in for the claude program that replies with what `body` returns for the content it was sent. */
function fakeClaude(body: string) {
  const dir = mkdtempSync(join(tmpdir(), "charcha-fake-claude-"));
  writeFileSync(join(dir, "claude"), `#!${process.execPath}
let input = ""; process.stdin.on("data", (d) => (input += d)).on("end", () => {
  const marks = JSON.parse(input).message.content.filter((b) => b.cache_control).map((b) => b.cache_control.ttl ?? "5m");
  const fail = (result) => ({ type: "result", is_error: true, result });
  const ok = () => ({ type: "result", structured_output: { marks }, usage: {} });
  console.log(JSON.stringify((() => { ${body} })()));
});`);
  chmodSync(join(dir, "claude"), 0o755);
  vi.stubEnv("PATH", `${dir}${delimiter}${process.env.PATH}`);
}
afterEach(() => vi.unstubAllEnvs());

const mark = { cache_control: { type: "ephemeral" as const } };
const params = {
  model: "claude-sonnet-5-5", max_tokens: 10, system: "s", output_config: { effort: "low", format: { type: "json_schema", schema: {} } },
  messages: [{ role: "user", content: [{ type: "text", text: "a", ...mark }, { type: "text", text: "b", ...mark }, { type: "text", text: "c" }] }],
} as unknown as Params;
const marks = async () => JSON.parse(((await claudeCodeTransport()(params, "x")).content[0] as { text: string }).text).marks;

it("sends Claude Code one cache marker, for an hour, because it adds its own", async () => {
  fakeClaude(`return ok();`);
  expect(await marks()).toEqual(["1h"]);
});
it("leaves cache markers out if Claude Code rejects them", async () => {
  fakeClaude(`return marks.length ? fail("API Error: 400 a ttl='1h' cache_control block must not come after a ttl='5m' cache_control block") : ok();`);
  expect(await marks()).toEqual([]);
});
it("does not ask again after any other error", async () => {
  fakeClaude(`return fail(marks.length ? "Usage limit reached" : "asked twice");`);
  await expect(marks()).rejects.toThrow("Usage limit reached");
});
