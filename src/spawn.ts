import { z } from "zod";
import type { Flow } from "./flow.js";
import type { Llm } from "./llm.js";
import { settleAll } from "./llm.js";
import type { Panelist } from "./personas.js";
import { facts } from "./prompts.js";

const Personality = z.object({
  personality: z.string(), phoneHabits: z.string(), moneyAttitude: z.string(), trust: z.string(), industryHistory: z.string(), today: z.string(),
});
const Spawned = z.object({ people: z.array(Personality.extend({ label: z.string() })) });
export type Person = Panelist & z.infer<typeof Personality>;

const GROUP = 10;

/** The AI creates the personalities. It is given the goal but never the screens. */
export async function spawnPeople(flow: Flow, panel: Panelist[], llm: Llm): Promise<Person[]> {
  const people = new Map<string, Person>();
  for (const attempt of [1, 2]) {
    const missing = panel.filter((p) => !people.has(p.label));
    const groups = Array.from({ length: Math.ceil(missing.length / GROUP) }, (_, i) => missing.slice(i * GROUP, (i + 1) * GROUP));
    await settleAll(groups.map(async (group, i) => {
      const result = await llm.call({
        id: `spawn/${attempt}/${i + 1}`,
        shared: [],
        personal: `Create a believable individual for each set of facts below. They are about to open an app with this goal: ${flow.goal}
Country: ${flow.country}
Industry: ${flow.industry}${flow.who ? `\nThe researcher asked for: ${flow.who} Follow this where it does not contradict the facts.` : ""}

Rules:
- Keep every fact. If two answers cannot both be true of one person, keep the first and treat the other as not applying to them. Do not add names, religion, caste or ethnicity.
- "industryHistory" is this person's own past with this industry: for example never used it, uses a rival every week, had a bad experience, or handles it for the family. Let it shape what they trust and worry about. Vary it across the group.
- Make the people differ from one another in patience, confidence with apps, caution and attitude to money. Do not let their state, sex, age or job decide these.
- Include ordinary, capable people. Most should not be extreme.
- Each field is one or two sentences. "today" is their situation as they open the app.
- Return exactly one person per label.

${group.map((p) => `${p.label}: ${facts(p)}`).join("\n")}`,
        schema: Spawned,
        maxTokens: 12_000,
      });
      if (!result.ok) return;
      for (const p of group) {
        const made = result.data.people.find((x) => x.label === p.label);
        if (made) people.set(p.label, { ...made, ...p });
      }
    }));
    if (people.size === panel.length) break;
  }
  if (people.size < panel.length) throw new Error(`Could only create ${people.size} of ${panel.length} people. Run the same command again to continue.`);
  return panel.map((p) => people.get(p.label)!);
}
