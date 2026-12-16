import { readFileSync } from "node:fs";
import { z } from "zod";
import { DEFAULT_COUNTRY, withData } from "./countries.js";
import { rng, shuffle } from "./random.js";

/** Demographic facts from the dataset. Personalities are created at run time, see spawn.ts. */
export interface Persona {
  id: string; age: number; sex: string; maritalStatus: string; education: string; occupation: string;
  state: string; district?: string; zone?: string; language?: string;
}
/** A persona with its place in this panel, such as P07. */
export interface Panelist extends Persona { label: string; /** Answers to the study's own questions. */ answers?: { question: string; answer: string }[] }

const list = z.array(z.string()).min(1).optional();
export const Audience = z.strictObject({
  minAge: z.number().int().min(18).default(18),
  maxAge: z.number().int().max(120).default(120),
  sex: list, states: list, zones: list, education: list, occupations: list, languages: list,
});
export type Audience = z.infer<typeof Audience>;

export const LIST_FILTERS = {
  sex: "sex", states: "state", zones: "zone", education: "education", occupations: "occupation", languages: "language",
} as const satisfies Record<string, keyof Persona>;
type ListFilter = keyof typeof LIST_FILTERS;

const loaded = new Map<string, Persona[]>();
/** Empty for a country without data. */
export function loadPersonas(country: string = DEFAULT_COUNTRY): Persona[] {
  const id = withData(country)?.id;
  if (!id) return [];
  if (!loaded.has(id)) {
    const file = new URL(`../data/personas-${id}.jsonl`, import.meta.url);
    loaded.set(id, readFileSync(file, "utf8").trimEnd().split("\n").map((line) => JSON.parse(line)));
  }
  return loaded.get(id)!;
}

export function countValues(all: Persona[], filter: ListFilter): [string, number][] {
  const counts = new Map<string, number>();
  for (const p of all) {
    const value = p[LIST_FILTERS[filter]];
    if (value === undefined) continue;
    counts.set(value, (counts.get(value) ?? 0) + 1);
  }
  return [...counts].sort((a, b) => b[1] - a[1]);
}

export function matchAudience(all: Persona[], audience: Audience): Persona[] {
  let matches = all.filter((p) => p.age >= audience.minAge && p.age <= audience.maxAge);
  for (const filter of Object.keys(LIST_FILTERS) as ListFilter[]) {
    const wanted = audience[filter];
    if (!wanted) continue;
    const known = countValues(all, filter).map(([value]) => value);
    const unknown = wanted.filter((w) => !known.includes(w));
    if (unknown.length) {
      throw new Error(`Unknown ${filter}: ${unknown.join(", ")}. Valid values include: ${known.slice(0, 40).join(", ")}`);
    }
    matches = matches.filter((p) => wanted.includes(String(p[LIST_FILTERS[filter]])));
  }
  return matches;
}

export function samplePanel(all: Persona[], audience: Audience, size: number, seed: number): Panelist[] {
  const matches = matchAudience(all, audience);
  if (matches.length < size) {
    throw new Error(`Only ${matches.length} personas match this audience, but the panel needs ${size}. Widen the audience or use a smaller panel.`);
  }
  return shuffle(matches, rng(seed)).slice(0, size)
    .map((p, i) => ({ ...p, label: `P${String(i + 1).padStart(2, "0")}` }));
}
