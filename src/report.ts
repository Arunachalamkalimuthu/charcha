import { z } from "zod";
import { DEFAULT_COUNTRY, peopleSource } from "./countries.js";
import { changedPosition, type Debate } from "./debate.js";
import type { Flow } from "./flow.js";
import type { Llm } from "./llm.js";
import { commentText, facts } from "./prompts.js";
import type { Person } from "./spawn.js";
import { sortSteps, type Walk } from "./walk.js";

export const LABEL = "SIMULATED AUDIENCE - not survey data";

const Summary = z.object({
  findings: z.array(z.object({ screen: z.number(), problem: z.string(), fix: z.string(), commentIds: z.array(z.string()) })),
  stopReasons: z.array(z.object({ screen: z.number(), reason: z.string() })),
  askRealPeople: z.array(z.string()),
});
export type Summary = z.infer<typeof Summary>;
export interface ScreenCount { screen: number; answered: number; continued: number; /** Everyone who got no further, lost people included. */ stopped: number; noAnswer: number;
  /** Tapped the wrong thing twice. */ lost: number; /** Tapped the wrong thing, then found the way. */ recovered: number;
}
export interface Report {
  label: string; title: string; goal: string; industry: string; country?: string; model: string; seed: number; people: Person[];
  /** Set when the run stopped early. */
  partial?: string;
  screens: ScreenCount[]; summary: Summary | null; debates: Debate[]; walk: Walk; costUsd: number; tokens: number;
}

export function countScreens(screens: number, walk: Walk): ScreenCount[] {
  return Array.from({ length: screens }, (_, i) => {
    const here = walk.steps.filter((s) => s.screen === i + 1);
    const stopped = here.filter((s) => s.decision !== "continue").length;
    return { screen: i + 1, answered: here.length, continued: here.length - stopped, stopped, noAnswer: walk.noAnswer.filter((x) => x.screen === i + 1).length, lost: here.filter((s) => s.decision === "lost").length, recovered: here.filter((s) => s.decision === "continue" && s.triedFirst).length };
  });
}

/** Keeps only findings whose every cited comment exists. */
export function checkedFindings(summary: Summary, walk: Walk): Summary {
  const known = new Set(walk.steps.map((s) => s.commentId));
  const findings = summary.findings
    .map((f) => ({ ...f, commentIds: [...new Set(f.commentIds)] }))
    .filter((f) => f.commentIds.length > 0 && f.commentIds.every((id) => known.has(id)))
    .sort((a, b) => b.commentIds.length - a.commentIds.length);
  return { ...summary, findings };
}

export async function summarise(flow: Flow, walk: Walk, debates: Debate[], llm: Llm): Promise<Summary | null> {
  const result = await llm.call({
    id: "report",
    shared: [],
    personal: `Simulated people went through "${flow.title}" (goal: ${flow.goal}). Their comments, each with an ID:

${sortSteps(walk.steps).map(commentText).join("\n")}

${debates.map((d) => `Debate on screen ${d.screen}: ${d.question}\n${d.transcript.map((t) => `${t.label}: ${t.says}`).join("\n")}`).join("\n\n")}

In the comments, "lost" means the person wanted to go on but pressed the wrong thing twice. A wrong press is a problem with the screen, not the person.

Write for the team that owns this flow, in plain words:
- findings: the problems most worth fixing, each with one concrete fix and the IDs of every comment that supports it. Use only IDs listed above. Do not pad the list.
- stopReasons: for each screen where someone stopped or got lost, the main reason in under ten words.
- askRealPeople: up to five open questions to ask real users, because these people are simulated.
Do not state counts or percentages, and do not say "everyone", "nobody" or "most". The page counts people itself.`,
    schema: Summary,
    maxTokens: 16_000,
  });
  return result.ok ? checkedFindings(result.data, walk) : null;
}

const cell = (text: string) => text.replace(/\s+/g, " ").replace(/\|/g, "\\|").trim();

export function renderReport(r: Report): string {
  const reason = (n: number) => r.summary?.stopReasons.find((s) => s.screen === n)?.reason ?? "";
  const out = [
    `# ${cell(r.title)}`, "", `**${LABEL}**`, "",
    "These are reactions imagined by an AI model. Use them to find things worth checking, not to predict what real people will do.", "",
    `${r.people.length} people. Goal: ${cell(r.goal)}. Industry: ${cell(r.industry)}. Model: ${r.model}. Seed: ${r.seed}. Cost at API prices: $${r.costUsd.toFixed(2)} (${r.tokens.toLocaleString("en")} tokens).`, "",
  ];
  if (r.partial) out.push(`> **This run is incomplete.** ${r.partial}`, "");
  out.push("## Screen by screen", "", "| Screen | Saw it | Continued | Continued after a wrong tap | Gave up | Got lost | No answer | Main reason for leaving |", "|---|---|---|---|---|---|---|---|",
    ...r.screens.map((s) => `| ${s.screen} | ${s.answered} | ${s.continued} | ${s.recovered} | ${s.stopped - s.lost} | ${s.lost} | ${s.noAnswer} | ${s.stopped ? cell(reason(s.screen)) : ""} |`), "");

  if (r.walk.unchecked?.length) out.push(`Taps could not be checked on screen ${r.walk.unchecked.join(", ")}, so people may have got lost there without being counted.`, "");
  out.push("## What to fix", "");
  if (!r.summary) out.push("No summary was produced. The comments below are complete.", "");
  else if (!r.summary.findings.length) out.push("No findings were backed by comments.", "");
  else r.summary.findings.forEach((f, i) => out.push(`${i + 1}. **Screen ${f.screen}: ${cell(f.problem)}**  `, `   ${cell(f.fix)}  `, `   ${f.commentIds.length} comments: ${f.commentIds.join(", ")}`));
  out.push("", "## Debate", "");
  if (!r.debates.length) out.push("No debate took place. People did not clearly disagree, or too few reached the screen.", "");
  for (const d of r.debates) {
    const { changed, eligible } = changedPosition(d);
    out.push(`### Screen ${d.screen}: ${cell(d.question)}`, "", `- A: ${cell(d.sideA)}`, `- B: ${cell(d.sideB)}`, `- ${changed} of ${eligible} changed position`, "",
      ...d.transcript.map((t) => `> **${t.label}:** ${cell(t.says)}\n>`), "");
  }
  if (r.summary?.askRealPeople.length) out.push("## Ask real people", "", ...r.summary.askRealPeople.map((q) => `- ${cell(q)}`), "");
  out.push("## The people", "", peopleSource(r.country ?? DEFAULT_COUNTRY), "",
    ...r.people.map((p) => `- **${p.label}** ${cell(facts(p))}. ${cell(p.personality)} ${cell(p.industryHistory)}`), "",
    "## Every comment", "", ...sortSteps(r.walk.steps).map((s) => `- ${cell(commentText(s))}`), "");
  return out.join("\n");
}
