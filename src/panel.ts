import { z } from "zod";
import { withData } from "./countries.js";
import type { Flow } from "./flow.js";
import type { Llm } from "./llm.js";
import { LIST_FILTERS, samplePanel, type Panelist, type Persona } from "./personas.js";
import { rng, shuffle } from "./random.js";

const Invented = z.object({
  people: z.array(z.object({
    age: z.number(), sex: z.enum(["Female", "Male"]), maritalStatus: z.string(), education: z.string(), occupation: z.string(),
    language: z.string(), zone: z.enum(["Urban", "Rural"]), state: z.string(), district: z.string(),
  })),
});

/** Fails early, before anything is spent, if this audience cannot be put together. */
export function checkAudience(flow: Pick<Flow, "country" | "audience">): void {
  const used = Object.keys(LIST_FILTERS).filter((f) => flow.audience[f as keyof typeof LIST_FILTERS]);
  if (!withData(flow.country) && used.length) throw new Error(`There is no population data for ${flow.country}, so these filters do not work: ${used.join(", ")}. Describe the people in "who" instead.`);
}

export async function makePanel(flow: Flow, personas: Persona[], llm: Llm): Promise<Panelist[]> {
  return giveAnswers(flow, withData(flow.country) ? samplePanel(personas, flow.audience, flow.panel, flow.seed) : await invent(flow, llm));
}

/** Spreads the chosen answers evenly, in an order that depends only on the seed. These are not real shares. */
export function giveAnswers(flow: Pick<Flow, "questions" | "seed">, panel: Panelist[]): Panelist[] {
  const people = panel.map((p) => ({ ...p, answers: [] as NonNullable<Panelist["answers"]> }));
  flow.questions.forEach(({ question, answers }, q) => {
    shuffle(people, rng(flow.seed * 1009 + q + 1)).forEach((p, i) => p.answers.push({ question, answer: answers[i % answers.length] }));
  });
  return people;
}

async function invent(flow: Flow, llm: Llm): Promise<Panelist[]> {
  const { minAge, maxAge } = flow.audience;
  const people: Persona[] = [];
  for (let attempt = 1; attempt <= 3 && people.length < flow.panel; attempt++) {
    const need = flow.panel - people.length;
    const result = await llm.call({
      id: `invent/${attempt}`,
      shared: [],
      personal: `List exactly ${need} different people who live in ${flow.country}, as basic facts only.

- Ages ${minAge} to ${maxAge}.
${flow.who ? `- The researcher asked for: ${flow.who}\n` : ""}- Otherwise aim for the country's real mix of sex, age, place, education, work and first language, including people who moved there from abroad.
- "state" is the state, province, emirate or region. "district" is the city or area.
- Do not add names, religion or ethnicity.
- Write in English.`,
      schema: Invented,
      maxTokens: 16_000,
    });
    if (!result.ok) continue;
    for (const p of result.data.people) {
      if (p.age >= minAge && p.age <= maxAge && people.length < flow.panel) people.push({ ...p, age: Math.round(p.age), id: `invented-${people.length + 1}` });
    }
  }
  if (people.length < flow.panel) throw new Error(`Could only create ${people.length} of ${flow.panel} people for ${flow.country}. Run it again to continue.`);
  return people.map((p, i) => ({ ...p, label: `P${String(i + 1).padStart(2, "0")}` }));
}
