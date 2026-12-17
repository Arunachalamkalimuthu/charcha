import { spawn, spawnSync } from "node:child_process";
import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import type Anthropic from "@anthropic-ai/sdk";
import type { Params, Transport } from "./llm.js";

type Content = Anthropic.ContentBlockParam[];

export const hasClaudeCode = () => spawnSync("claude", ["--version"], { stdio: "ignore" }).status === 0;

/**
 * Runs each call through the Claude Code program installed on this computer,
 * using its own login. For your own use. Each call starts clean: no tools, no
 * project files, no settings and no saved session.
 */
export function claudeCodeTransport(): Transport {
  const cwd = mkdtempSync(join(tmpdir(), "charcha-empty-"));
  const { ANTHROPIC_API_KEY: _, ...env } = process.env; // Otherwise the key would be used, not the login.
  const ask = (params: Params, id: string, content: Content) => new Promise<Anthropic.Message>((resolve, reject) => {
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
    child.stdin.end(JSON.stringify({ type: "user", message: { role: "user", content } }) + "\n");
  });
  return async (params, id) => {
    const content = params.messages[0].content as Content;
    try { return await ask(params, id, markForClaudeCode(content, true)); }
    catch (error) {
      // Claude Code changes how it uses the cache. Going without costs more but still works.
      if (!/cache_control/.test((error as Error).message)) throw error;
      return ask(params, id, markForClaudeCode(content, false));
    }
  };
}

/**
 * Claude Code adds its own cache markers, kept for an hour, and the API takes four in all.
 * That leaves room for one of ours, on the last shared block, and it must last as long as theirs.
 */
function markForClaudeCode(content: Content, cache: boolean): Content {
  const last = content.findLastIndex((b) => "cache_control" in b && b.cache_control);
  return content.map((b, i) => {
    const { cache_control: _, ...plain } = b as Anthropic.TextBlockParam;
    return (cache && i === last ? { ...plain, cache_control: { type: "ephemeral", ttl: "1h" } } : plain) as Anthropic.ContentBlockParam;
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
