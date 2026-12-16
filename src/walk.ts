import { z } from "zod";
import type { Flow } from "./flow.js";
import { settleAll, type Llm } from "./llm.js";
import { describe, flowBlocks, memory } from "./prompts.js";
import type { Person } from "./spawn.js";

const Answer = z.object({
  understanding: z.string(),
  decision: z.enum(["continue", "stop"]),
  reason: z.string(),
  confusing: z.array(z.string()),
  worries: z.array(z.string()),
  confidence: z.enum(["low", "medium", "high"]),
});
export type Step = z.infer<typeof Answer> & { commentId: string; label: string; screen: number };
export interface Walk { steps: Step[]; noAnswer: { label: string; screen: number }[] }

/** Fills `walk` as answers arrive, so finished work survives if the run stops early. */
export async function walkFlow(flow: Flow, people: Person[], llm: Llm, walk: Walk, log: (line: string) => void): Promise<void> {
  let active = people;
  for (const screen of flow.screens) {
    const n = screen.number;
    const stillGoing = new Set<string>();
    const shared = flowBlocks(flow, n);
    const ask = async (person: Person) => {
      const before = walk.steps.filter((s) => s.label === person.label).sort((a, b) => a.screen - b.screen);
      const result = await llm.call({
        id: `walk/${person.label}/S${n}`,
        shared,
        personal: `${describe(person)}

${memory(before)}

You are now on screen ${n}. Say what you think it wants from you, whether you continue or stop here, and why. List anything confusing or worrying, or leave those lists empty.`,
        schema: Answer,
        maxTokens: 4000,
      });
      if (!result.ok) { walk.noAnswer.push({ label: person.label, screen: n }); return; }
      walk.steps.push({ ...result.data, commentId: `${person.label}-S${n}`, label: person.label, screen: n });
      if (result.data.decision === "continue") stillGoing.add(person.label);
    };
    const [first, ...rest] = active;
    if (!first) break;
    await ask(first); // Stores the screens in the cache, so the others read them cheaply.
    await settleAll(rest.map(ask));
    active = active.filter((p) => stillGoing.has(p.label));
    log(`Screen ${n}: ${active.length} continued`);
  }
}

export const sortSteps = (steps: Step[]) => [...steps].sort((a, b) => a.screen - b.screen || a.label.localeCompare(b.label, "en", { numeric: true }));
