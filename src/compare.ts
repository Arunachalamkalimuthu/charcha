import { z } from "zod";
import type { ScreenCount } from "./report.js";

export const RealData = z.strictObject({
  reached: z.array(z.number().int().nonnegative()),
  finished: z.number().int().nonnegative(),
}).superRefine((d, ctx) => {
  const path = [...d.reached, d.finished];
  if (path.some((n, i) => i > 0 && n > path[i - 1])) ctx.addIssue({ code: "custom", message: "Numbers must not go up from one screen to the next" });
  if (!d.reached[0]) ctx.addIssue({ code: "custom", message: "The first screen must have been reached by someone" });
});
export type RealData = z.infer<typeof RealData>;

/** Share of the people on each screen who went no further, or null if nobody got there. */
export const realLoss = (d: RealData) => d.reached.map((n, i) => (n ? (n - (d.reached[i + 1] ?? d.finished)) / n : null));
export const simulatedLoss = (screens: ScreenCount[]) => screens.map((s) => (s.answered ? s.stopped / s.answered : null));

/** Screen numbers with the highest loss. Empty if nobody left; more than one on a tie. */
export function worstScreens(loss: (number | null)[]): number[] {
  const max = Math.max(0, ...loss.map((l) => l ?? 0));
  return max === 0 ? [] : loss.flatMap((l, i) => (l !== null && Math.abs(l - max) < 1e-9 ? [i + 1] : []));
}

/** A pick must be a single screen. Hedging on a tie does not count as right. */
export const pickedRight = (pick: number[], real: RealData) => pick.length === 1 && worstScreens(realLoss(real)).includes(pick[0]);

const percent = (l: number | null | undefined) => (l == null ? "-" : `${Math.round(l * 100)}%`);

export function renderComparison(screens: ScreenCount[], real: RealData): string {
  if (real.reached.length !== screens.length) throw new Error(`The run has ${screens.length} screens, but the real data has ${real.reached.length}.`);
  const sim = simulatedLoss(screens), actual = realLoss(real);
  const name = (w: number[]) => (w.length ? w.map((n) => `screen ${n}`).join(" and ") : "none");
  return [
    "Share of people lost on each screen", "", "| Screen | Simulated | Real |", "|---|---|---|",
    ...sim.map((l, i) => `| ${i + 1} | ${percent(l)} | ${percent(actual[i])} |`), "",
    `Worst screen, simulated: ${name(worstScreens(sim))}`, `Worst screen, real: ${name(worstScreens(actual))}`,
    `Same worst screen: ${pickedRight(worstScreens(sim), real) ? "yes" : "no"}`, "",
  ].join("\n");
}
