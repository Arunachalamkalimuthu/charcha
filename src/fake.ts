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
  if (stage === "invent") {
    const count = Number(/exactly (\d+)/.exec(prompt)![1]), [, low, high] = /Ages (\d+) to (\d+)/.exec(prompt)!.map(Number);
    return { people: Array.from({ length: count }, (_, i) => ({ age: low + (i % (high - low + 1)), sex: i % 2 ? "Female" : "Male", maritalStatus: "Single", education: "Canned", occupation: "Canned job", language: "Canned", zone: "Urban", state: "Canned region", district: "Canned city" })) };
  }
  if (id === "plan") {
    return { title: "Demo study", industry: "digital payments", goal: "Sign up and send a first payment to a friend", country: "India", minAge: 18, maxAge: 45, who: "", questions: [
      { question: "Do they already use a payment app?", answers: ["No", "Yes, one", "Yes, several"] }, { question: "Has a payment ever gone wrong for them?", answers: ["Never", "Yes, it was fixed", "Yes, they lost money"] },
    ] };
  }
  if (stage === "walk") {
    const stop = roll < (step === "S3" ? 0.4 : 0.08);
    return { understanding: "It wants me to do the next step.", decision: stop ? "stop" : "continue", tap: stop ? "nothing" : "The main button", reason: stop ? "I do not see why this is needed." : "This looks normal.", confusing: stop ? ["Why this is asked"] : [], worries: [], confidence: "medium" };
  }
  if (stage === "path") {
    const wrong = (label: string) => createHash("sha256").update(id + label).digest()[0] / 256 < 0.1;
    return { results: [...prompt.matchAll(/^(P\d+): /gm)].map(([, label]) => ({ label, leadsThere: !wrong(label) })) };
  }
  if (id === "debate/topics") return { topics: [{ screen: 2, question: "Should this screen explain more?", sideA: "Yes, explain more", sideB: "No, keep it short" }] };
  if (stage === "debate") return step.startsWith("round") ? { says: "Canned debate line." } : { position: roll < 0.5 ? "A" : "B", why: "Canned reason." };
  if (id === "plain-prompt") return { worstScreen: 2, findings: [{ screen: 2, problem: "Canned problem.", fix: "Canned fix." }] };
  const stops = [...prompt.matchAll(/^\[(P\d+-S(\d+))\] screen \d+, (?:stop|lost)/gm)];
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
fakeTransport.canned = true;
