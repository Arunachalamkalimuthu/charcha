import { createHash } from "node:crypto";
import Anthropic from "@anthropic-ai/sdk";
import { zodOutputFormat } from "@anthropic-ai/sdk/helpers/zod";
import type { z } from "zod";
import { Budget, cost, usageTokens, type Model } from "./budget.js";
import type { Journal } from "./journal.js";
import { SYSTEM } from "./prompts.js";

export type Block =
  | { type: "text"; text: string; cache?: boolean }
  | { type: "image"; data: string; tokens: number; cache?: boolean };

export interface Request<T> {
  id: string;
  /** Same for many personas and sent first, so it can be cached. */
  shared: Block[];
  /** Specific to this call. */
  personal: string;
  schema: z.ZodType<T>;
  maxTokens: number;
}
export type Result<T> = { ok: true; data: T } | { ok: false; reason: "refused" | "truncated" | "invalid" | "error" };
export type Params = Anthropic.MessageCreateParamsNonStreaming;
export type Transport = (params: Params, id: string) => Promise<Anthropic.Message>;

export function claudeTransport(): Transport {
  const client = new Anthropic({ maxRetries: 5 });
  return (params) => client.messages.create(params);
}

const MAX_ERRORS_IN_A_ROW = 5;

export class Llm {
  private queue: (() => void)[] = [];
  private active = 0;
  private errorsInARow = 0;
  private stopped: unknown;

  constructor(private o: { model: Model; transport: Transport; budget: Budget; journal: Journal; parallel?: number }) {}

  get spent() { return this.o.budget.spent; }

  async call<T>(req: Request<T>): Promise<Result<T>> {
    const params = this.params(req);
    const key = createHash("sha256").update(req.id).update(JSON.stringify(params)).digest("hex");
    const saved = this.o.journal.get(key) as Result<T> | undefined;
    if (saved) return saved;

    if (this.active >= (this.o.parallel ?? 8)) await new Promise<void>((go) => this.queue.push(go));
    else this.active++;
    try {
      if (this.stopped) throw this.stopped;
      return await this.send(req, params, key);
    } catch (error) {
      this.stopped ??= error;
      throw error;
    } finally {
      const next = this.queue.shift();
      if (next) next();
      else this.active--;
    }
  }

  private async send<T>(req: Request<T>, params: Params, key: string): Promise<Result<T>> {
    const { model, budget, journal, transport } = this.o;
    const ceiling = cost(model, { input: 0, cacheWrite: inputCeiling(req), output: req.maxTokens });
    budget.reserve(ceiling);
    let message: Anthropic.Message;
    try {
      message = await transport(params, req.id);
    } catch (error) {
      // The call may still have been billed if the connection dropped, so count it in full.
      const mayBeBilled = error instanceof Anthropic.APIConnectionError;
      budget.settle(ceiling, mayBeBilled ? ceiling : 0);
      if (mayBeBilled) journal.add({ id: req.id, costUsd: ceiling });
      const temporary = mayBeBilled || (error instanceof Anthropic.APIError && (error.status === 408 || error.status === 409 || error.status === 429 || (error.status ?? 0) >= 500));
      if (!temporary || ++this.errorsInARow >= MAX_ERRORS_IN_A_ROW) throw error;
      return { ok: false, reason: "error" };
    }
    this.errorsInARow = 0;
    const costUsd = cost(model, usageTokens(message.usage));
    budget.settle(ceiling, costUsd);
    const result = read(message, req.schema);
    journal.add({ id: req.id, costUsd, key, result });
    return result;
  }

  private params<T>(req: Request<T>): Params {
    const shared = req.shared.map((b): Anthropic.ContentBlockParam => {
      const cache = b.cache ? { cache_control: { type: "ephemeral" as const } } : {};
      return b.type === "text"
        ? { type: "text", text: b.text, ...cache }
        : { type: "image", source: { type: "base64", media_type: "image/png", data: b.data }, ...cache };
    });
    return {
      model: this.o.model,
      max_tokens: req.maxTokens,
      system: SYSTEM,
      output_config: { effort: "low", format: zodOutputFormat(req.schema) },
      messages: [{ role: "user", content: [...shared, { type: "text", text: req.personal }] }],
    };
  }
}

/** Deliberately high: one token per character of non-English text is possible. */
function inputCeiling(req: Request<unknown>): number {
  const text = [SYSTEM, req.personal, ...req.shared.map((b) => (b.type === "text" ? b.text : ""))].join("");
  const images = req.shared.reduce((sum, b) => sum + (b.type === "image" ? b.tokens : 0), 0);
  return Math.ceil(text.length / 2) + Math.ceil(images * 1.2) + 1500;
}

function read<T>(message: Anthropic.Message, schema: z.ZodType<T>): Result<T> {
  if (message.stop_reason === "refusal") return { ok: false, reason: "refused" };
  if (message.stop_reason === "max_tokens") return { ok: false, reason: "truncated" };
  const text = message.content.map((b) => (b.type === "text" ? b.text : "")).join("");
  try {
    const parsed = schema.safeParse(JSON.parse(text));
    return parsed.success ? { ok: true, data: parsed.data } : { ok: false, reason: "invalid" };
  } catch {
    return { ok: false, reason: "invalid" };
  }
}

/** Waits for every call before failing, so finished answers are always recorded. */
export async function settleAll(work: Promise<unknown>[]): Promise<void> {
  const failed = (await Promise.allSettled(work)).find((r) => r.status === "rejected");
  if (failed) throw failed.reason;
}
