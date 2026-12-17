import { parse } from "csv-parse/sync";

export interface Funnel { /** The heading of the numbers used, if the table had one. */ column?: string; steps: { name: string; count: number }[] }

const HELP = "No funnel found. It needs one row per step, with the step's name and how many people reached it, and the numbers must not go up.";

/** Whole numbers only, so percentages, times and dates are never taken for people. */
const whole = (cell = "") => (/^\d{1,3}([, ]\d{3})+$|^\d+$/.test(cell) ? Number(cell.replace(/[, ]/g, "")) : null);

/** Reads a funnel table copied or downloaded from an analytics tool. Every tool names its columns differently, so it goes by the numbers. */
export function readFunnel(text: string): Funnel {
  const lines = text.split(/\r?\n/).filter((l) => l.trim() && !l.startsWith("#"));
  const delimiter = ["\t", ";", ","].find((d) => lines.filter((l) => l.includes(d)).length > lines.length / 2);
  if (!delimiter) throw new Error(HELP);
  let rows: string[][];
  try { rows = parse(lines.join("\n"), { delimiter, bom: true, trim: true, relax_column_count: true, relax_quotes: true }); }
  catch { throw new Error(HELP); }
  const turned = Array.from({ length: Math.max(...rows.map((r) => r.length)) }, (_, i) => rows.map((r) => r[i] ?? ""));
  const found = oneStepPerRow(rows) ?? oneStepPerRow(turned);
  if (!found) throw new Error(HELP);
  return found;
}

function oneStepPerRow(all: string[][]): Funnel | null {
  // Anything above the first row with a whole number in it is a heading.
  const first = all.findIndex((r) => r.some((c) => whole(c) !== null));
  if (first < 0) return null;
  const heading = all[first - 1] ?? [], rows = all.slice(first);
  if (rows.length < 2) return null;
  const columns = rows[0].flatMap((_, i) => {
    const counts = rows.map((r) => whole(r[i]));
    const falls = counts.every((n, k) => n !== null && (k === 0 ? n > 0 : n <= counts[k - 1]!));
    const title = heading[i] ?? "";
    if (!falls || /%|percent|rate|conver|time|duration|drop/i.test(title)) return [];
    return [{ title, counts: counts as number[], score: /user|people|person|visitor|unique/i.test(title) ? 2 : /count|total|reached|completed|session/i.test(title) ? 1 : 0 }];
  }).sort((a, b) => b.score - a.score || b.counts[0] - a.counts[0]);
  const names = rows[0].findIndex((_, i) => rows.every((r) => /\p{L}/u.test(r[i] ?? "")));
  if (!columns.length || names < 0) return null;
  const { title, counts } = columns[0];
  return { ...(title ? { column: title } : {}), steps: rows.map((r, i) => ({ name: r[names], count: counts[i] })) };
}
