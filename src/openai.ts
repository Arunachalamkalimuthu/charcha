import type Anthropic from "@anthropic-ai/sdk";
import OpenAI from "openai";
import { FatalError, type Params, type Transport } from "./llm.js";

/** Charcha describes every call in Claude's format. This turns one into an OpenAI request. */
export function toOpenAI(params: Params): OpenAI.Responses.ResponseCreateParamsNonStreaming {
  const blocks = params.messages[0].content as (Anthropic.TextBlockParam | Anthropic.ImageBlockParam)[];
  const content = blocks.map((b) => ({
    ...(b.type === "text"
      ? { type: "input_text", text: b.text }
      : { type: "input_image", detail: "auto", image_url: `data:image/png;base64,${(b.source as Anthropic.Base64ImageSource).data}` }),
    ...(b.cache_control ? { prompt_cache_breakpoint: { mode: "explicit" } } : {}),
  }));
  return {
    model: params.model,
    input: [{ role: "developer", content: params.system as string }, { role: "user", content }],
    max_output_tokens: params.max_tokens,
    reasoning: { effort: "low" },
    text: { format: { type: "json_schema", name: "answer", strict: true, schema: schemaOf(params) } },
    prompt_cache_options: { mode: "explicit" },
    store: false,
  } as OpenAI.Responses.ResponseCreateParamsNonStreaming;
}
export const schemaOf = (params: Params) => (params.output_config!.format as Anthropic.JSONOutputFormat).schema as Record<string, unknown>;

interface OpenAIUsage { input: number; cached: number; cacheWrite: number; output: number }
/** OpenAI counts cached tokens inside the input total. Claude's format counts them apart. */
export function reply(text: string, stop: "end_turn" | "max_tokens" | "refusal", u: OpenAIUsage): Anthropic.Message {
  return {
    type: "message", role: "assistant", stop_reason: stop, content: [{ type: "text", text }],
    usage: { input_tokens: u.input - u.cached - u.cacheWrite, cache_read_input_tokens: u.cached, cache_creation_input_tokens: u.cacheWrite, output_tokens: u.output },
  } as unknown as Anthropic.Message;
}

export function fromOpenAI(r: OpenAI.Responses.Response): Anthropic.Message {
  if (r.status === "failed") throw new FatalError(`OpenAI could not answer: ${r.error?.message ?? "no reason given"}`);
  const parts = r.output.flatMap((item) => (item.type === "message" ? item.content : []));
  const details = r.usage?.input_tokens_details as { cached_tokens?: number; cache_write_tokens?: number } | undefined;
  const refused = parts.some((p) => p.type === "refusal") || r.incomplete_details?.reason === "content_filter";
  return reply(
    parts.map((p) => (p.type === "output_text" ? p.text : "")).join(""),
    refused ? "refusal" : r.status === "incomplete" ? "max_tokens" : "end_turn",
    { input: r.usage?.input_tokens ?? 0, cached: details?.cached_tokens ?? 0, cacheWrite: details?.cache_write_tokens ?? 0, output: r.usage?.output_tokens ?? 0 },
  );
}

/** No credit and spending limits arrive as "too many requests", but waiting will not help. */
export function explain(error: unknown): unknown {
  if (error instanceof OpenAI.RateLimitError && (error.type === "insufficient_quota" || /quota|billing|credit|spend/.test(error.code ?? ""))) {
    return new FatalError(`OpenAI stopped the run because of billing or credits: ${error.message}`);
  }
  return error;
}

export function openaiTransport(): Transport {
  const client = new OpenAI({ maxRetries: 5 });
  return async (params) => {
    try { return fromOpenAI(await client.responses.create(toOpenAI(params))); }
    catch (error) { throw explain(error); }
  };
}
