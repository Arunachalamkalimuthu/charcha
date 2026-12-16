/**
 * Builds data/personas-<country>.jsonl from NVIDIA Nemotron-Personas (CC BY 4.0).
 * Reads blocks of 100 rows at seeded random positions and keeps adults.
 * Only demographic facts are kept. The written profiles, which include names, are left out.
 *
 *   npm run build:personas -- japan france      (no names: every country without a file)
 */
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { rng, shuffle } from "../src/random.js";
import { SOURCES, type Source } from "./countries.js";

const BLOCK = 100;
const cache = join(tmpdir(), "charcha-personas");
mkdirSync(cache, { recursive: true });

async function block(s: Source, offset: number): Promise<Record<string, any>[]> {
  const url = `https://datasets-server.huggingface.co/rows?dataset=${s.dataset}&config=default&split=${s.split}&offset=${offset}&length=${BLOCK}`;
  for (let attempt = 1; ; attempt++) {
    try {
      const res = await fetch(url, { signal: AbortSignal.timeout(60_000) });
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      return ((await res.json()) as any).rows.map((r: any) => r.row);
    } catch (error) {
      if (attempt === 10) throw error;
      await new Promise((r) => setTimeout(r, attempt * 5000));
    }
  }
}

async function build(country: string, s: Source) {
  const random = rng(20261216);
  const starts = new Set<number>();
  const blocks = s.blocks ?? Math.ceil((s.keep / BLOCK) * 1.4);
  const raw: Record<string, any>[] = [];
  const saved = join(cache, `${country}.json`);
  while (starts.size < blocks) starts.add(Math.floor(random() * (s.total / BLOCK)) * BLOCK);
  if (existsSync(saved)) raw.push(...JSON.parse(readFileSync(saved, "utf8")));
  else {
    for (const start of starts) for (const r of await block(s, start)) if (r.age >= 18) raw.push(r);
    writeFileSync(saved, JSON.stringify(raw));
  }
  const unknown = new Set<string>();
  const people = raw.map((r) => {
    const value = (field: keyof Source["translate"], column: string | undefined) => {
      if (!column || r[column] == null) return undefined;
      const words = s.translate[field];
      if (words && !(r[column] in words)) unknown.add(`${field}: ${r[column]}`);
      return words ? words[r[column]] : r[column];
    };
    return {
      id: r.uuid, age: r.age, sex: value("sex", "sex"), maritalStatus: value("maritalStatus", "marital_status"), education: value("education", "education_level"),
      occupation: s.occupation ? s.occupation(r.occupation) : r.occupation, language: value("language", s.language), zone: value("zone", s.zone),
      state: value("state", s.state), district: s.district ? r[s.district] : undefined,
    };
  });
  if (unknown.size) throw new Error(`${country} has values with no translation:\n${[...unknown].join("\n")}`);
  const kept = shuffle(people, random).slice(0, s.keep);
  if (kept.length < s.keep) throw new Error(`Only ${kept.length} adults for ${country}`);
  writeFileSync(`data/personas-${country}.jsonl`, kept.map((p) => JSON.stringify(p)).join("\n") + "\n");
  console.log(`${country}: ${kept.length}`);
}

const asked = process.argv.slice(2);
for (const country of asked.length ? asked : Object.keys(SOURCES).filter((c) => !existsSync(`data/personas-${c}.jsonl`))) {
  if (!SOURCES[country]) throw new Error(`Unknown country ${country}. Choose from: ${Object.keys(SOURCES).join(", ")}`);
  try { await build(country, SOURCES[country]); } catch (error) { console.error((error as Error).message); process.exitCode = 1; }
}
