import { spawn, spawnSync } from "node:child_process";
import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import type Anthropic from "@anthropic-ai/sdk";
import type { Transport } from "./llm.js";

export const hasClaudeCode = () => spawnSync("claude", ["--version"], { stdio: "ignore" }).status === 0;

/**
 * Runs each call through the Claude Code program installed on this computer,
 * using its own login. For your own use. Each call starts clean: no tools, no
 * project files, no settings and no saved session.
 */
export function claudeCodeTransport(): Transport {
  const cwd = mkdtempSync(join(tmpdir(), "charcha-empty-"));
  const { ANTHROPIC_API_KEY: _, ...env } = process.env; // Otherwise the key would be used, not the login.
  return (params, id) => new Promise((resolve, reject) => {
    const format = params.output_config?.format as Anthropic.JSONOutputFormat;
    const child = spawn("claude", [
      "-p", "--model", params.model, "--effort", params.output_config?.effort ?? "low",
      "--system-prompt", params.system as string, "--json-schema", JSON.stringify(format.schema),
      "--tools", "", "--setting-sources", "", "--strict-mcp-config", "--disable-slash-commands", "--no-session-persistence",
      "--input-format", "stream-json", "--output-format", "stream-json", "--verbose",
    ], { cwd, env, timeout: 300_000 });
    let out = "", err = "";
    child.stdout.on("data", (d) => (out += d));
    child.stderr.on("data", (d) => (err += d));
    child.stdin.on("error", () => {}); // The close handler reports why it ended.
    child.on("error", () => reject(new Error("Could not start Claude Code. Check that the \"claude\" command works in your terminal.")));
    child.on("close", () => {
      try { resolve(readResult(out)); }
      catch (error) { reject(new Error(`Claude Code could not answer (${id}): ${(error as Error).message || err.trim().slice(0, 300) || "it ended without a reply"}`)); }
    });
    child.stdin.end(JSON.stringify({ type: "user", message: params.messages[0] }) + "\n");
  });
}

/** Turns Claude Code's last output line into the shape the API returns. */
export function readResult(out: string): Anthropic.Message {
  const result = out.split("\n").filter((l) => l.startsWith("{")).map((l) => JSON.parse(l)).find((l) => l.type === "result");
  if (!result) throw new Error("");
  const reply = (stop_reason: string, text: string) =>
    ({ type: "message", role: "assistant", stop_reason, content: [{ type: "text", text }], usage: result.usage }) as unknown as Anthropic.Message;
  if (result.structured_output) return reply("end_turn", JSON.stringify(result.structured_output));
  if (result.stop_reason === "refusal") return reply("refusal", "");
  // It answered, but not in the required shape: one missing answer, not a broken run.
  if (result.subtype === "error_max_structured_output_retries") return reply("end_turn", "");
  throw new Error(String(result.result ?? result.subtype ?? "").slice(0, 300));
}
