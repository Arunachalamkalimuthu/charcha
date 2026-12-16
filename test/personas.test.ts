import { describe, expect, it } from "vitest";
import { Audience, loadPersonas, samplePanel } from "../src/personas.js";
import { people } from "./helpers.js";

const all = Audience.parse({});
describe("samplePanel", () => {
  it("gives the same people for the same seed, and others for another seed", () => {
    expect(samplePanel(people, all, 20, 5)).toEqual(samplePanel(people, all, 20, 5));
    expect(samplePanel(people, all, 20, 5)).not.toEqual(samplePanel(people, all, 20, 6));
  });
  it("never repeats a person", () => {
    expect(new Set(samplePanel(people, all, 100, 1).map((p) => p.id)).size).toBe(100);
  });
  it("applies every filter", () => {
    const panel = samplePanel(people, Audience.parse({ minAge: 20, maxAge: 40, states: ["Kerala"], zones: ["Rural"] }), 10, 1);
    expect(panel.every((p) => p.age >= 20 && p.age <= 40 && p.state === "Kerala" && p.zone === "Rural")).toBe(true);
  });
  it("says how many match when there are too few", () => {
    expect(() => samplePanel(people, Audience.parse({ minAge: 67 }), 50, 1)).toThrow(/Only 4 personas/);
  });
  it("lists valid values for a misspelt filter", () => {
    expect(() => samplePanel(people, Audience.parse({ states: ["Keralla"] }), 5, 1)).toThrow(/Keralla.*Kerala/);
  });
  it("refuses minors", () => expect(Audience.safeParse({ minAge: 16 }).success).toBe(false));
});

it("ships 10,000 distinct adults with facts only", () => {
  const shipped = loadPersonas();
  expect(shipped).toHaveLength(10_000);
  expect(new Set(shipped.map((p) => p.id)).size).toBe(10_000);
  expect(shipped.every((p) => p.age >= 18)).toBe(true);
  expect(Object.keys(shipped[0]).sort()).toEqual(["age", "district", "education", "id", "language", "maritalStatus", "occupation", "sex", "state", "zone"]);
});
