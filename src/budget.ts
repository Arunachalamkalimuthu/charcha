import type Anthropic from "@anthropic-ai/sdk";

/** US dollars per million tokens at list price, checked December 2026. OpenAI's 30-minute cache is `cacheWrite`. */
const PRICES = {
  "claude-opus-5-5": { input: 4, output: 20, cacheRead: 0.2, cacheWrite: 5 },
  "claude-sonnet-5-5": { input: 2, output: 10, cacheRead: 0.1, cacheWrite: 2.5 },
  "claude-haiku-5-5": { input: 0.1, output: 0.5, cacheRead: 0.01, cacheWrite: 0.125 },
  "gpt-6.3-astra": { input: 8, output: 40, cacheRead: 0.4, cacheWrite: 10 },
  "gpt-6.2-sol": { input: 2, output: 10, cacheRead: 0.1, cacheWrite: 2.5 },
  "gpt-6-luna": { input: 0.1, output: 0.5, cacheRead: 0.01, cacheWrite: 0.125 },
} as const;
export type Model = keyof typeof PRICES;
export const MODELS = Object.keys(PRICES) as [Model, ...Model[]];
export const DEFAULT_MODEL: Model = "claude-opus-5-5";
export const makerOf = (model: Model) => (model.startsWith("gpt-") ? "openai" : "anthropic");

/** Very long prompts cost more. These are the highest multiples, so a limit is never passed. */
const longPrompt = (model: Model, tokens: number) =>
  model === "claude-haiku-5-5" && tokens > 100_000 ? 5 : makerOf(model) === "openai" && tokens > 272_000 ? 2 : 1;

export interface Tokens {
  input: number; output: number; cacheRead?: number;
  /** Kept for five minutes. */
  cacheWrite?: number;
  /** Kept for an hour, at twice the input price. Claude Code uses this. */
  cacheWriteHour?: number;
}

export function cost(model: Model, t: Tokens): number {
  const price = PRICES[model];
  const { cacheRead = 0, cacheWrite = 0, cacheWriteHour = 0 } = t;
  const factor = longPrompt(model, t.input + cacheRead + cacheWrite + cacheWriteHour);
  return (factor * (t.input * price.input + t.output * price.output + cacheRead * price.cacheRead + cacheWrite * price.cacheWrite + cacheWriteHour * price.input * 2)) / 1e6;
}

export function usageTokens(u: Anthropic.Usage): Tokens {
  const cacheWriteHour = u.cache_creation?.ephemeral_1h_input_tokens ?? 0;
  return {
    input: u.input_tokens, output: u.output_tokens, cacheRead: u.cache_read_input_tokens ?? 0,
    cacheWrite: (u.cache_creation_input_tokens ?? 0) - cacheWriteHour, cacheWriteHour,
  };
}

export class BudgetExceeded extends Error {
  constructor(limit: number) {
    super(`Stopped at the spending limit of $${limit.toFixed(2)}. Finished work is saved; run again with a higher --budget to continue.`);
  }
}

/** Holds back the most a call could cost before it starts, so calls in progress cannot overshoot the limit. */
export class Budget {
  private reserved = 0;
  private waiting: (() => void)[] = [];
  constructor(readonly limit: number, public spent = 0) {}
  /** Waits while calls in progress hold the money, and fails only when it is really not there. */
  async reserve(amount: number): Promise<void> {
    while (this.spent + this.reserved + amount > this.limit) {
      if (this.spent + amount > this.limit) throw new BudgetExceeded(this.limit);
      await new Promise<void>((go) => this.waiting.push(go));
    }
    this.reserved += amount;
  }
  settle(reserved: number, actual: number): void {
    // Adding and subtracting fractions can leave a tiny remainder, which would keep the last call waiting.
    this.reserved = this.reserved - reserved < 1e-9 ? 0 : this.reserved - reserved;
    this.spent += actual;
    // Later, so a fatal error is noticed before anyone waiting makes another call.
    for (const go of this.waiting.splice(0)) setImmediate(go);
  }
}
