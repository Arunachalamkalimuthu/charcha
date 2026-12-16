import { describe, expect, it } from "vitest";
import { COUNTRIES, peopleSource } from "../src/countries.js";
import { fakeTransport } from "../src/fake.js";
import { giveAnswers, makePanel } from "../src/panel.js";
import { Audience, countValues, loadPersonas } from "../src/personas.js";
import { planStudy } from "../src/plan.js";
import { facts } from "../src/prompts.js";
import { runTest } from "../src/run.js";
import { flow, llmWith, panelOf, people, promptOf, recorder, tempDir } from "./helpers.js";

describe.each(COUNTRIES)("$name data", ({ name }) => {
  const all = loadPersonas(name);
  it("has enough adults and only plain facts", () => {
    expect(all.length).toBeGreaterThanOrEqual(3000);
    expect(new Set(all.map((p) => p.id)).size).toBe(all.length);
    for (const p of all) {
      if (p.age < 18 || !p.state || !p.education || !p.occupation || !p.maritalStatus) throw new Error(`Bad row ${p.id}`);
    }
    expect(countValues(all, "sex").map(([v]) => v).sort()).toEqual(["Female", "Male"]);
    const allowed = ["age", "district", "education", "id", "language", "maritalStatus", "occupation", "sex", "state", "zone"];
    expect(Object.keys(all[0]).filter((k) => !allowed.includes(k))).toEqual([]);
  });
});

it("spreads people evenly over the chosen answers and tells the AI about them", async () => {
  const f = flow({ panel: 12, questions: [{ question: "Has a policy?", answers: ["Yes", "No"] }, { question: "Buys for?", answers: ["Self", "Parents", "Child"] }] });
  const panel = giveAnswers(f, panelOf(f));
  const count = (q: number, a: string) => panel.filter((p) => p.answers![q].answer === a).length;
  expect([count(0, "Yes"), count(0, "No")]).toEqual([6, 6]);
  expect(["Self", "Parents", "Child"].map((a) => count(1, a))).toEqual([4, 4, 4]);
  expect(giveAnswers(f, panelOf(f))).toEqual(panel);
  const { calls, transport } = recorder();
  await runTest({ flow: f, personas: people, transport, out: tempDir(), budgetUsd: 100 });
  expect(promptOf(calls.find((c) => c.id.startsWith("spawn"))!.params)).toContain("Has a policy? ");
  expect(facts(panel[0])).not.toContain("undefined");
});

it("invents people, inside the age range, for a country without data", async () => {
  const f = flow({ country: "United Arab Emirates", panel: 15, who: "Workers who send money home", audience: Audience.parse({ minAge: 25, maxAge: 40 }) });
  let turn = 0;
  const person = (age: number) => ({ age, sex: "Male", maritalStatus: "Single", education: "School", occupation: "Driver", language: "Urdu", zone: "Urban", state: "Dubai", district: "Deira" });
  const { calls, transport } = recorder(() => ({ people: Array.from({ length: 10 }, () => person(turn ? 30 : 30)).concat(turn++ ? [] : [person(12)]) }));
  const panel = await makePanel(f, [], llmWith(transport));
  expect(panel).toHaveLength(15);
  expect(panel.every((p) => p.age === 30)).toBe(true);
  expect(promptOf(calls[0].params)).toContain("Workers who send money home");
  expect(promptOf(calls[1].params)).toContain("exactly 5");
  expect(peopleSource(f.country)).toMatch(/do not reflect/);
});
it("runs a whole study for a country without data, but refuses filters it cannot honour", async () => {
  const f = flow({ country: "Kenya" });
  const report = await runTest({ flow: f, transport: fakeTransport, out: tempDir(), budgetUsd: 5 });
  expect(report.people).toHaveLength(12);
  expect(report.country).toBe("Kenya");
  await expect(runTest({ flow: flow({ country: "Kenya", audience: Audience.parse({ states: ["Nairobi"] }) }), transport: fakeTransport, out: tempDir(), budgetUsd: 5 })).rejects.toThrow(/no population data for Kenya/);
});

it("turns a request into a clean form", async () => {
  const { calls, transport } = recorder(() => ({
    title: "T", industry: "pet insurance", goal: "Buy cover", country: " brazil ", minAge: 70, maxAge: 12, who: "",
    questions: [{ question: " Owns a pet? ", answers: ["Yes", "Yes", " No ", ""] }, { question: "Empty", answers: [] }, ...Array.from({ length: 9 }, (_, i) => ({ question: `Q${i}`, answers: ["a"] }))],
  }));
  const plan = await planStudy("pet insurance in Brazil", "claude-opus-5-5", transport);
  expect(plan).toMatchObject({ country: "Brazil", minAge: 18, maxAge: 70 });
  expect(plan.questions).toHaveLength(6);
  expect(plan.questions[0]).toEqual({ question: "Owns a pet?", answers: ["Yes", "No"] });
  expect(promptOf(calls[0].params)).toContain("pet insurance in Brazil");
});
