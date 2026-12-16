/**
 * Builds data/personas-india.jsonl from nvidia/Nemotron-Personas-India (CC BY 4.0).
 * Reads 105 blocks of 100 rows at seeded random positions and keeps 10,000 adults.
 * Only demographic facts are kept. The written profiles, which include names, are left out.
 */
import { writeFileSync } from "node:fs";
import { rng, shuffle } from "../src/random.js";

const TOTAL = 1_000_000, BLOCK = 100, BLOCKS = 105, KEEP = 10_000;
const random = rng(20261216);
const starts = new Set<number>();
while (starts.size < BLOCKS) starts.add(Math.floor(random() * (TOTAL / BLOCK)) * BLOCK);

async function block(offset: number): Promise<Record<string, any>[]> {
  const url = `https://datasets-server.huggingface.co/rows?dataset=nvidia/Nemotron-Personas-India&config=default&split=en_IN&offset=${offset}&length=${BLOCK}`;
  for (let attempt = 1; ; attempt++) {
    try {
      const res = await fetch(url, { signal: AbortSignal.timeout(60_000) });
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      return ((await res.json()) as any).rows.map((r: any) => r.row);
    } catch (error) {
      if (attempt === 8) throw error;
      await new Promise((r) => setTimeout(r, attempt * 5000));
    }
  }
}

const people: object[] = [];
let dropped = 0;
for (const start of starts) {
  for (const r of await block(start)) {
    if (r.age < 18) { dropped++; continue; }
    people.push({
      id: r.uuid, age: r.age, sex: r.sex, maritalStatus: r.marital_status, education: r.education_level,
      occupation: r.occupation, language: r.first_language, zone: r.zone, state: r.state, district: r.district,
    });
  }
  console.log(`${people.length} kept, ${dropped} dropped`);
}
const kept = shuffle(people, random).slice(0, KEEP);
if (kept.length < KEEP) throw new Error(`Only ${kept.length} personas; raise BLOCKS`);
writeFileSync("data/personas-india.jsonl", kept.map((p) => JSON.stringify(p)).join("\n") + "\n");
console.log(`Wrote ${kept.length}`);
