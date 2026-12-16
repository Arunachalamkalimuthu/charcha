import { readFileSync } from "node:fs";
import { dirname, resolve } from "node:path";
import sharp from "sharp";
import { z } from "zod";
import { DEFAULT_MODEL, MODELS } from "./budget.js";
import type { Block } from "./llm.js";
import { Audience } from "./personas.js";

export const FlowFile = z.strictObject({
  title: z.string().min(1),
  goal: z.string().min(1),
  /** Free text, such as "digital payments" or "health insurance". Shapes the people created. */
  industry: z.string().min(1),
  screens: z.array(z.strictObject({ image: z.string(), note: z.string().optional() })).min(4).max(8),
  audience: Audience.prefault({}),
  panel: z.number().int().min(1).max(100).default(20),
  seed: z.number().int().default(1),
  model: z.enum(MODELS).default(DEFAULT_MODEL),
});
export type FlowFile = z.infer<typeof FlowFile>;
export interface Screen { number: number; note?: string; image: Extract<Block, { type: "image" }> }
export interface Flow extends Omit<FlowFile, "screens"> { screens: Screen[] }

export function readJson<T>(file: string, schema: z.ZodType<T>): T {
  let raw: unknown;
  try { raw = JSON.parse(readFileSync(file, "utf8")); }
  catch (error) { throw new Error(`Could not read ${file}: ${(error as Error).message}`); }
  const parsed = schema.safeParse(raw);
  if (!parsed.success) {
    throw new Error(`${file} has a problem:\n${parsed.error.issues.map((i) => `- ${i.path.join(".") || "file"}: ${i.message}`).join("\n")}`);
  }
  return parsed.data;
}

export async function loadFlow(file: string, overrides: Partial<Pick<FlowFile, "panel" | "seed" | "model">> = {}): Promise<Flow> {
  const given = Object.fromEntries(Object.entries(overrides).filter(([, v]) => v !== undefined));
  const flow = { ...readJson(file, FlowFile), ...given };
  const checked = FlowFile.safeParse(flow);
  if (!checked.success) throw new Error(checked.error.issues.map((i) => `${i.path.join(".")}: ${i.message}`).join("\n"));
  const screens = await Promise.all(checked.data.screens.map(async (s, i) => ({
    number: i + 1, note: s.note, image: await loadImage(resolve(dirname(file), s.image)),
  })));
  return { ...checked.data, screens };
}

async function loadImage(file: string): Promise<Screen["image"]> {
  try {
    const { data, info } = await sharp(file).rotate()
      .resize({ width: 1280, height: 1400, fit: "inside", withoutEnlargement: true })
      .png().toBuffer({ resolveWithObject: true });
    // Claude counts roughly one token per 28 x 28 pixel patch.
    return { type: "image", data: data.toString("base64"), tokens: Math.ceil(info.width / 28) * Math.ceil(info.height / 28) };
  } catch (error) {
    throw new Error(`Could not open the screenshot ${file}: ${(error as Error).message}`);
  }
}
