import { spawn, spawnSync } from "node:child_process";
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import type Anthropic from "@anthropic-ai/sdk";
import type { Transport } from "./llm.js";
import { reply, schemaOf } from "./openai.js";

export const hasCodex = () => spawnSync("codex", ["login", "status"], { stdio: "ignore" }).status === 0;

/** Nobody in a study needs tools, so Codex gets none. Text in a screenshot then has nothing to misuse. */
const TOOLS_OFF = ["shell_tool", "unified_exec", "apps", "browser_use", "browser_use_external", "in_app_browser", "computer_use", "image_generation", "hooks"]
  .flatMap((name) => ["--disable", name]);

/** Runs each call through the Codex program on this computer, using its own login. For your own use. */
export function codexTransport(): Transport {
  const { OPENAI_API_KEY: _, CODEX_API_KEY: __, ...env } = process.env; // Otherwise a key could be used, not the login.
  const transport: Transport = (params, id) => new Promise((resolve, reject) => {
    const dir = mkdtempSync(join(tmpdir(), "charcha-codex-"));
    const images: string[] = [];
    const text = (params.messages[0].content as (Anthropic.TextBlockParam | Anthropic.ImageBlockParam)[]).map((b) => {
      if (b.type === "text") return b.text;
      const file = join(dir, `${images.length + 1}.png`);
      writeFileSync(file, Buffer.from((b.source as Anthropic.Base64ImageSource).data, "base64"));
      images.push(file);
      return `[attached image ${images.length}]`;
    }).join("\n\n");
    const schema = join(dir, "schema.json");
    writeFileSync(schema, JSON.stringify(schemaOf(params)));
    const child = spawn("codex", [
      "exec", "--json", "--ephemeral", "--skip-git-repo-check", "--ignore-user-config", "--ignore-rules", "-s", "read-only", ...TOOLS_OFF,
      "-c", 'approval_policy="never"', "-c", 'web_search="disabled"', "-c", 'model_reasoning_effort="low"',
      "-m", params.model, "--output-schema", schema, ...images.flatMap((f) => ["-i", f]), "-",
    ], { cwd: dir, env, timeout: 300_000 });
    let out = "", err = "";
    child.stdout.on("data", (d) => (out += d));
    child.stderr.on("data", (d) => (err += d));
    child.stdin.on("error", () => {}); // The close handler reports why it ended.
    const finish = (action: () => void) => { rmSync(dir, { recursive: true, force: true }); action(); };
    child.on("error", () => finish(() => reject(new Error("Could not start Codex. Check that the \"codex\" command works in your terminal."))));
    child.on("close", () => finish(() => {
      try { resolve(readEvents(out)); }
      catch (error) { reject(new Error(`Codex could not answer (${id}): ${(error as Error).message || err.trim().slice(-300) || "it ended without a reply"}`)); }
    }));
    child.stdin.end(`${params.system as string}\n\nAnswer directly from what is below. Do not use tools.\n\n${text}`);
  });
  transport.extraTokens = 30_000;
  return transport;
}

export function readEvents(out: string): Anthropic.Message {
  const events = out.split("\n").filter((l) => l.startsWith("{")).map((l) => JSON.parse(l));
  const done = events.find((e) => e.type === "turn.completed");
  if (!done) throw new Error(events.find((e) => e.type === "turn.failed")?.error?.message ?? events.find((e) => e.type === "error")?.message ?? "");
  const last = events.filter((e) => e.type === "item.completed" && e.item.type === "agent_message").at(-1);
  const u = done.usage;
  return reply(last?.item.text ?? "", "end_turn", { input: u.input_tokens, cached: u.cached_input_tokens ?? 0, cacheWrite: u.cache_write_input_tokens ?? 0, output: u.output_tokens });
}
