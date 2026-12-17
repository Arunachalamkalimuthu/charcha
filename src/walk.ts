import { z } from "zod";
import type { Flow } from "./flow.js";
import { settleAll, type Llm } from "./llm.js";
import { describe, flowBlocks, memory } from "./prompts.js";
import type { Person } from "./spawn.js";

const Answer = z.object({
  understanding: z.string(),
  decision: z.enum(["continue", "stop"]),
  /** What they would press, in their own words. Says where they would really end up. */
  tap: z.string(),
  reason: z.string(),
  confusing: z.array(z.string()),
  worries: z.array(z.string()),
  confidence: z.enum(["low", "medium", "high"]),
});
type Answer = z.infer<typeof Answer>;
const Check = z.object({ results: z.array(z.object({ label: z.string(), leadsThere: z.boolean() })) });

export interface Step extends Omit<Answer, "decision" | "tap"> {
  commentId: string; label: string; screen: number;
  /** "lost": wanted to go on, but tapped the wrong thing twice. */
  decision: "continue" | "stop" | "lost";
  /** Missing in studies made before taps were checked. */
  tap?: string;
  /** Their first tap here, if it led the wrong way. */
  triedFirst?: string;
}
export interface Walk {
  steps: Step[]; noAnswer: { label: string; screen: number }[];
  /** Screens where taps could not be checked, so nobody there could be counted as lost. */
  unchecked?: number[];
}

const QUESTION = `Say what you think it wants from you, whether you continue or stop here, and why. In "tap", name the one thing on this screen you would press first to get closer to your goal, using the words or icon you see on it. If you stop, put "nothing". List anything confusing or worrying, or leave those lists empty.`;

/** Fills `walk` as answers arrive, so finished work survives if the run stops early. */
export async function walkFlow(flow: Flow, people: Person[], llm: Llm, walk: Walk, log: (line: string) => void): Promise<void> {
  let active = people;
  for (const screen of flow.screens) {
    const n = screen.number;
    if (!active.length) break;
    const shared = flowBlocks(flow, n);
    const done = (person: Person, answer: Answer, decision: Step["decision"], triedFirst?: string) =>
      walk.steps.push({ ...answer, decision, ...(triedFirst ? { triedFirst } : {}), commentId: `${person.label}-S${n}`, label: person.label, screen: n });

    /** Asks everyone, records those who stop, and returns where the others would tap. */
    const askAll = async (group: Person[], tried?: Map<string, Answer>) => {
      const answers = new Map<string, Answer>();
      const ask = async (person: Person) => {
        const first = tried?.get(person.label);
        const result = await llm.call({
          id: `walk/${person.label}/S${n}${first ? "/again" : ""}`,
          shared,
          personal: `${describe(person)}

${memory(walk.steps.filter((s) => s.label === person.label).sort((a, b) => a.screen - b.screen))}

You are now on screen ${n}. ${first ? `You already tried this here: ${first.tap}. It did not take you towards your goal, so you came back to this screen. Decide what you do now: try something else, or stop.\n\n` : ""}${QUESTION}`,
          schema: Answer,
          maxTokens: 4000,
        });
        if (!result.ok) walk.noAnswer.push({ label: person.label, screen: n });
        else if (result.data.decision === "stop") done(person, result.data, "stop", first?.tap);
        else answers.set(person.label, result.data);
      };
      await ask(group[0]); // Stores the screens in the cache, so the others read them cheaply.
      await settleAll(group.slice(1).map(ask));
      return answers;
    };

    const first = await askAll(active);
    const wrong = await wrongTaps(flow, n, 1, active, first, llm, walk);
    for (const p of active) if (first.has(p.label) && !wrong.has(p.label)) done(p, first.get(p.label)!, "continue");
    const retrying = active.filter((p) => wrong.has(p.label));
    if (retrying.length) {
      const second = await askAll(retrying, first);
      const lost = await wrongTaps(flow, n, 2, retrying, second, llm, walk);
      for (const p of retrying) if (second.has(p.label)) done(p, second.get(p.label)!, lost.has(p.label) ? "lost" : "continue", first.get(p.label)!.tap);
    }
    const onward = new Set(walk.steps.filter((s) => s.screen === n && s.decision === "continue").map((s) => s.label));
    active = active.filter((p) => onward.has(p.label));
    log(`Screen ${n}: ${active.length} continued`);
  }
}

/**
 * Who tapped something that does not lead to the next screen. The checker sees that screen; the people never do.
 * Anyone it says nothing about is taken to be on the right path, so a failed check never makes people lost.
 */
async function wrongTaps(flow: Flow, n: number, attempt: number, people: Person[], answers: Map<string, Answer>, llm: Llm, walk: Walk): Promise<Set<string>> {
  const asked = people.filter((p) => answers.has(p.label));
  if (!asked.length) return new Set();
  const next = flow.screens[n]; // Screens count from 1, so this is the one after screen n.
  const result = await llm.call({
    id: `path/S${n}/${attempt}`,
    shared: [{ type: "text", text: `Screen ${n}:` }, { ...flow.screens[n - 1].image }, ...(next ? [{ type: "text" as const, text: `The screen that comes after it, screen ${n + 1}:` }, { ...next.image }] : [])],
    personal: `You check a path through an app. The goal of the people using it: ${flow.goal}

On screen ${n}, each person said what they would press:

${asked.map((p) => `${p.label}: ${answers.get(p.label)!.tap.replace(/\s+/g, " ")}`).join("\n")}

${next ? `For each person, would pressing that open screen ${n + 1}, or be a normal part of getting there, such as filling in a field, choosing an option, scrolling down to the right button or closing a pop-up in the way? First work out which control on screen ${n} opens screen ${n + 1}.` : `Screen ${n} is the last one. For each person, would pressing that move them on towards the goal from here, or be a normal part of doing so?`}
Set leadsThere to false if it would open something else, go back, leave the app or do nothing useful. Judge only the press, not the person's reasons. Answer for every person listed.`,
    schema: Check,
    maxTokens: 6000,
  });
  if (!result.ok) { walk.unchecked = [...new Set([...(walk.unchecked ?? []), n])]; return new Set(); }
  return new Set(result.data.results.filter((r) => !r.leadsThere && answers.has(r.label)).map((r) => r.label));
}

export const sortSteps = (steps: Step[]) => [...steps].sort((a, b) => a.screen - b.screen || a.label.localeCompare(b.label, "en", { numeric: true }));
