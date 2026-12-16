import { createHash } from "node:crypto";
import type Anthropic from "@anthropic-ai/sdk";
import type { Transport } from "./llm.js";

/** Canned answers for trying the tool and for tests. No key, no cost, and no meaning. */
export function fakeAnswer(id: string, prompt: string): unknown {
  const roll = createHash("sha256").update(id).digest()[0] / 256;
  const [stage, , step] = id.split("/");
  if (stage === "spawn") {
    return { people: [...prompt.matchAll(/^(P\d+): /gm)].map(([, label]) => ({
      label, personality: `Made-up personality for ${label}.`, phoneHabits: "Uses a few apps daily.", moneyAttitude: "Careful.", trust: "Looks for familiar names.", industryHistory: "Has tried one similar app.", today: "Has ten minutes free.",
    })) };
  }
  if (stage === "walk") {
    const stop = roll < (step === "S3" ? 0.4 : 0.08);
    return { understanding: "It wants me to do the next step.", decision: stop ? "stop" : "continue", reason: stop ? "I do not see why this is needed." : "This looks normal.", confusing: stop ? ["Why this is asked"] : [], worries: [], confidence: "medium" };
  }
  if (id === "debate/topics") return { topics: [{ screen: 2, question: "Should this screen explain more?", sideA: "Yes, explain more", sideB: "No, keep it short" }] };
  if (stage === "debate") return step.startsWith("round") ? { says: "Canned debate line." } : { position: roll < 0.5 ? "A" : "B", why: "Canned reason." };
  if (id === "plain-prompt") return { worstScreen: 2, findings: [{ screen: 2, problem: "Canned problem.", fix: "Canned fix." }] };
  const stops = [...prompt.matchAll(/^\[(P\d+-S(\d+))\] screen \d+, stop/gm)];
  return {
    findings: stops.length ? [{ screen: Number(stops[0][2]), problem: "Canned problem.", fix: "Canned fix.", commentIds: stops.filter((s) => s[2] === stops[0][2]).map((s) => s[1]) }] : [],
    stopReasons: [...new Set(stops.map((s) => Number(s[2])))].map((screen) => ({ screen, reason: "canned reason" })),
    askRealPeople: ["Canned question?"],
  };
}

export function message(answer: unknown, extra: Partial<Anthropic.Message> = {}): Anthropic.Message {
  return {
    id: "msg_fake", type: "message", role: "assistant", model: "fake", stop_reason: "end_turn", stop_sequence: null,
    content: [{ type: "text", text: JSON.stringify(answer), citations: null }],
    usage: { input_tokens: 0, output_tokens: 0, cache_read_input_tokens: 0, cache_creation_input_tokens: 0 },
    ...extra,
  } as Anthropic.Message;
}

export const fakeTransport: Transport = async (params, id) => {
  const last = (params.messages[0].content as Anthropic.ContentBlockParam[]).at(-1) as Anthropic.TextBlockParam;
  return message(fakeAnswer(id, last.text));
};
