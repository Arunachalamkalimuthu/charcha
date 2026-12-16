import type Anthropic from "@anthropic-ai/sdk";

/** US dollars per million tokens, Claude API list prices as of 2026-11. */
const PRICES = {
  "claude-opus-5-5": { input: 4, output: 20, cacheRead: 0.2, cacheWrite: 5 },
  "claude-sonnet-5-5": { input: 2, output: 10, cacheRead: 0.1, cacheWrite: 2.5 },
  "claude-haiku-5-5": { input: 0.1, output: 0.5, cacheRead: 0.01, cacheWrite: 0.125 },
} as const;
export type Model = keyof typeof PRICES;
export const MODELS = Object.keys(PRICES) as [Model, ...Model[]];
export const DEFAULT_MODEL: Model = "claude-opus-5-5";

export interface Tokens { input: number; output: number; cacheRead?: number; cacheWrite?: number }

export function cost(model: Model, t: Tokens): number {
  const price = PRICES[model];
  const { cacheRead = 0, cacheWrite = 0 } = t;
  // Haiku 5.5 costs five times as much once the prompt passes 100K tokens.
  const factor = model === "claude-haiku-5-5" && t.input + cacheRead + cacheWrite > 100_000 ? 5 : 1;
  return (factor * (t.input * price.input + t.output * price.output + cacheRead * price.cacheRead + cacheWrite * price.cacheWrite)) / 1e6;
}

export const usageTokens = (u: Anthropic.Usage): Tokens => ({
  input: u.input_tokens, output: u.output_tokens,
  cacheRead: u.cache_read_input_tokens ?? 0, cacheWrite: u.cache_creation_input_tokens ?? 0,
});

export class BudgetExceeded extends Error {
  constructor(limit: number) {
    super(`Stopped at the spending limit of $${limit.toFixed(2)}. Finished work is saved; run again with a higher --budget to continue.`);
  }
}

/** Holds back the most a call could cost before it starts, so calls in progress cannot overshoot the limit. */
export class Budget {
  private reserved = 0;
  constructor(readonly limit: number, public spent = 0) {}
  reserve(amount: number): void {
    if (this.spent + this.reserved + amount > this.limit) throw new BudgetExceeded(this.limit);
    this.reserved += amount;
  }
  settle(reserved: number, actual: number): void {
    this.reserved -= reserved;
    this.spent += actual;
  }
}
