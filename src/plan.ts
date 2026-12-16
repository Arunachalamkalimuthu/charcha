import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { z } from "zod";
import { Budget, type Model } from "./budget.js";
import { COUNTRIES, DEFAULT_COUNTRY, withData } from "./countries.js";
import { MAX_ANSWERS, MAX_QUESTIONS } from "./flow.js";
import { Journal } from "./journal.js";
import { Llm, type Transport } from "./llm.js";

const Draft = z.object({
  title: z.string(), industry: z.string(), goal: z.string(), country: z.string(), minAge: z.number(), maxAge: z.number(), who: z.string(),
  questions: z.array(z.object({ question: z.string(), answers: z.array(z.string()) })),
});
export type Plan = z.infer<typeof Draft>;

/** Turns what a researcher typed into a filled-in form. They can change all of it. */
export async function planStudy(request: string, model: Model, transport: Transport): Promise<Plan> {
  const dir = mkdtempSync(join(tmpdir(), "charcha-plan-"));
  try {
    const llm = new Llm({ model, transport, budget: new Budget(2), journal: new Journal(join(dir, "calls.jsonl")) });
    const result = await llm.call({
      id: "plan",
      shared: [],
      personal: `A researcher wants to test an app flow on simulated people. Fill in the study form from their request.

Their request, between the lines:
---
${request}
---

Fields:
- title: a short study name.
- industry: two to four words, such as "health insurance" or "food delivery".
- goal: what the person using the app is trying to do, starting with a verb.
- country: one country's usual English name. These have population data, so spell them this way: ${COUNTRIES.map((c) => c.name).join(", ")}. Any other country is allowed. If the request gives no hint, use ${DEFAULT_COUNTRY}.
- minAge, maxAge: whole numbers, 18 or above. Use 18 and 65 unless the request or the product suggests otherwise.
- who: one or two sentences on who should take part, using only what the request says or clearly implies. Empty if it says nothing.
- questions: 3 to 5 things about a person that would most change how they react in this industry, such as whether they already use a rival, who they buy for, or what went wrong last time. Make them specific to this industry and country. Each is a short question with 2 to 5 short answers that do not overlap, and together cover nearly everyone. Write them as a researcher asks about someone ("Do they already have a policy?").
  People get a random mix of answers, so every answer must make sense with every answer to the other questions. If one question has an answer such as "never used it", do not ask another question about how often they use it or what went wrong.

Do not ask about religion, caste, ethnicity, politics or sexuality. Do not make up facts about the product.`,
      schema: Draft,
      maxTokens: 4000,
    });
    if (!result.ok) throw new Error("The AI could not set up this study. Try describing it differently, or fill in the form yourself.");
    const p = result.data;
    const age = (n: number) => Math.min(100, Math.max(18, Math.round(n)));
    const [minAge, maxAge] = [age(p.minAge), age(p.maxAge)].sort((a, b) => a - b);
    return {
      ...p, minAge, maxAge, country: withData(p.country)?.name ?? p.country.trim(),
      questions: p.questions.map((q) => ({ question: q.question.trim(), answers: [...new Set(q.answers.map((a) => a.trim()).filter(Boolean))].slice(0, MAX_ANSWERS) }))
        .filter((q) => q.question && q.answers.length).slice(0, MAX_QUESTIONS),
    };
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
}
