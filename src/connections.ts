import { spawnSync } from "node:child_process";
import { makerOf, MODELS, type Model } from "./budget.js";
import { claudeCodeTransport, hasClaudeCode } from "./claude-code.js";
import { codexTransport, hasCodex } from "./codex.js";
import { fakeTransport } from "./fake.js";
import { claudeTransport, type Transport } from "./llm.js";
import { openaiTransport } from "./openai.js";

/** In the order the page offers them. */
export const CONNECTIONS = ["claude-code", "claude-api", "codex", "openai-api", "demo"] as const;
export type Connection = (typeof CONNECTIONS)[number];

/** Input tokens Codex was seen adding to a short call with its own instructions. */
export const CODEX_TYPICAL_EXTRA = 16_000;

export const SETUP_HELP: Record<Connection, string> = {
  "claude-code": "Claude Code was not found. Install it and sign in, then check that the \"claude\" command works.",
  "claude-api": "No Claude API key found. Set ANTHROPIC_API_KEY, choose another option with --use, or add --fake for canned answers.",
  codex: "Codex is not signed in. Install it and run: codex login",
  "openai-api": "No OpenAI API key found. Set OPENAI_API_KEY, or choose another option with --use.",
  demo: "",
};

export function isReady(c: Connection): boolean {
  if (c === "claude-code") return hasClaudeCode();
  if (c === "claude-api") return !!(process.env.ANTHROPIC_API_KEY || process.env.ANTHROPIC_AUTH_TOKEN) || spawnSync("ant", ["auth", "print-credentials", "--access-token"], { stdio: "ignore" }).status === 0;
  if (c === "codex") return hasCodex();
  if (c === "openai-api") return !!process.env.OPENAI_API_KEY;
  return true;
}

/** The first one is the default. */
export function modelsFor(c: Connection): Model[] {
  if (c === "demo") return [...MODELS];
  const maker = c === "codex" || c === "openai-api" ? "openai" : "anthropic";
  const models = MODELS.filter((m) => makerOf(m) === maker);
  return maker === "openai" ? ["gpt-6.2-sol", ...models.filter((m) => m !== "gpt-6.2-sol")] : models;
}

export function connect(c: Connection): Transport {
  if (c === "claude-code") return claudeCodeTransport();
  if (c === "claude-api") return claudeTransport();
  if (c === "codex") return codexTransport();
  if (c === "openai-api") return openaiTransport();
  return fakeTransport;
}
