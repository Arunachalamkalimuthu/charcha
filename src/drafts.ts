import { randomBytes, timingSafeEqual } from "node:crypto";
import { existsSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { z } from "zod";

export const Draft = z.strictObject({ title: z.string().trim().max(200).optional(), screens: z.array(z.string().max(20_000_000)).min(1).max(8) });
export type Draft = z.infer<typeof Draft>;

/** Screens sent from Figma, waiting for the form to pick them up. Kept in memory only. */
export class Drafts {
  private kept = new Map<string, Draft>();
  add(draft: Draft): string {
    const id = randomBytes(8).toString("hex");
    this.kept.set(id, draft);
    for (const old of [...this.kept.keys()].slice(0, -5)) this.kept.delete(old);
    return id;
  }
  get(id: string) { return this.kept.get(id); }
}

const LETTERS = "abcdefghjkmnpqrstuvwxyz23456789";
/**
 * The code a person copies into the Figma plugin once. Figma's plugins have no web address of their own ("null"),
 * and any website can look like that too, so the code is what tells them apart.
 */
export function pluginCode(runsDir: string): string {
  const file = join(runsDir, "figma-code.txt");
  if (existsSync(file)) { const saved = readFileSync(file, "utf8").trim(); if (saved.length >= 16) return saved; }
  const code = [...randomBytes(16)].map((b) => LETTERS[b % LETTERS.length]).join("");
  writeFileSync(file, code, { mode: 0o600 });
  return code;
}
export function sameCode(given: unknown, code: string): boolean {
  const a = Buffer.from(String(given ?? "").trim()), b = Buffer.from(code);
  return a.length === b.length && timingSafeEqual(a, b);
}
