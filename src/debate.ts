import { z } from "zod";
import type { Flow } from "./flow.js";
import { settleAll, type Block, type Llm } from "./llm.js";
import { commentText, describe, flowBlocks, memory } from "./prompts.js";
import { rng, shuffle } from "./random.js";
import type { Person } from "./spawn.js";
import { sortSteps, type Step, type Walk } from "./walk.js";

const Topics = z.object({ topics: z.array(z.object({ screen: z.number(), question: z.string(), sideA: z.string(), sideB: z.string() })) });
const Vote = z.object({ position: z.enum(["A", "B", "unsure"]), why: z.string() });
const Turn = z.object({ says: z.string() });
export type Position = z.infer<typeof Vote>["position"];
type Topic = z.infer<typeof Topics>["topics"][number];

export interface Debate extends Topic {
  before: Record<string, Position>;
  after: Record<string, Position>;
  transcript: { label: string; round: number; says: string }[];
}

const SPEAKERS = 6, ROUNDS = 2, MAX_TOPICS = 3;

/** Takes speakers from each side in turn, so the debate has differing views. */
export function pickSpeakers(before: Record<string, Position>, seed: number): string[] {
  const order = shuffle(Object.keys(before).sort(), rng(seed));
  const sides = (["A", "B", "unsure"] as const).map((side) => order.filter((label) => before[label] === side));
  const out: string[] = [];
  while (out.length < SPEAKERS && sides.some((s) => s.length)) {
    for (const side of sides) if (side.length && out.length < SPEAKERS) out.push(side.shift()!);
  }
  return out;
}

/** Counts only people who answered both times. */
export function changedPosition(d: Pick<Debate, "before" | "after">): { changed: number; eligible: number } {
  const both = Object.keys(d.after).filter((label) => label in d.before);
  return { eligible: both.length, changed: both.filter((l) => d.after[l] !== d.before[l]).length };
}

export async function runDebates(flow: Flow, people: Person[], walk: Walk, llm: Llm, debates: Debate[], log: (line: string) => void): Promise<void> {
  const steps = sortSteps(walk.steps);
  const found = await llm.call({
    id: "debate/topics",
    shared: [],
    personal: `Comments from people going through "${flow.title}" (goal: ${flow.goal}):

${steps.map(commentText).join("\n")}

Pick up to ${MAX_TOPICS} questions about the design of one screen where these people really disagree. For each give the screen number, a neutral question, and the two sides. Word both sides equally strongly, in one sentence each. Never mention a person, a label such as P01, how many people hold a view, or which side is more common, because voters will read this. Return an empty list if there is no real disagreement.`,
    schema: Topics,
    maxTokens: 6000,
  });
  if (!found.ok) { log("Debate skipped: no topics were returned"); return; }

  // A question that names people would tell voters who is on which side.
  const topics = found.data.topics.filter((t) => !/\bP\d{2,3}\b/.test(`${t.question} ${t.sideA} ${t.sideB}`));
  for (const [i, topic] of topics.slice(0, MAX_TOPICS).entries()) {
    const reached = people.filter((p) => steps.some((s) => s.label === p.label && s.screen === topic.screen));
    if (reached.length < SPEAKERS) continue;
    await debateTopic(i + 1, topic, flow, reached, steps, llm, debates, log);
  }
}

async function debateTopic(n: number, topic: Topic, flow: Flow, people: Person[], steps: Step[], llm: Llm, debates: Debate[], log: (line: string) => void) {
  const debate: Debate = { ...topic, before: {}, after: {}, transcript: [] };
  const question = `Question about screen ${topic.screen}: ${topic.question}\nA: ${topic.sideA}\nB: ${topic.sideB}`;
  const said = () => debate.transcript.map((t) => {
    const p = people.find((x) => x.label === t.label)!;
    return `${t.label} (${p.age}, ${p.state}): ${t.says}`;
  }).join("\n");
  const self = (p: Person) => `${describe(p)}\n\n${memory(steps.filter((s) => s.label === p.label && s.screen <= topic.screen))}`;

  const vote = async (when: "before" | "after", shared: Block[]) => {
    const ask = async (p: Person) => {
      const result = await llm.call({
        id: `debate/${n}/${when}/${p.label}`, shared,
        personal: `${self(p)}\n\n${when === "before" ? "Which side are you on?" : "You have now read the discussion. Which side are you on? Keep your view unless a point really changed your mind."}`,
        schema: Vote, maxTokens: 3000,
      });
      if (result.ok) debate[when][p.label] = result.data.position;
    };
    await ask(people[0]);
    await settleAll(people.slice(1).map(ask));
  };

  const base = flowBlocks(flow, topic.screen);
  await vote("before", [...base, { type: "text", text: question, cache: true }]);
  const positions = Object.values(debate.before);
  if (positions.length < SPEAKERS || !positions.includes("A") || !positions.includes("B")) return;

  debates.push(debate);
  log(`Debate on screen ${topic.screen}: ${topic.question}`);
  const speakers = pickSpeakers(debate.before, flow.seed + n);
  for (let round = 1; round <= ROUNDS; round++) {
    for (const label of speakers) {
      const result = await llm.call({
        id: `debate/${n}/round${round}/${label}`,
        shared: [...base, { type: "text", text: question, cache: true }],
        personal: `Discussion so far:\n${said() || "(you speak first)"}\n\n${self(people.find((p) => p.label === label)!)}\n\nYour side so far: ${debate.before[label]}. Speak for yourself in at most three sentences. Answer what others said if you can. You may change your mind.`,
        schema: Turn, maxTokens: 3000,
      });
      if (!result.ok) continue;
      debate.transcript.push({ label, round, says: result.data.says });
      log(`  ${label}: ${result.data.says}`);
    }
  }
  await vote("after", [...base, { type: "text", text: `${question}\n\nDiscussion:\n${said()}`, cache: true }]);
}
