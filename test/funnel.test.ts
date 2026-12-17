import { expect, it } from "vitest";
import { readFunnel } from "../src/funnel.js";

const steps = [{ name: "Open", count: 1200 }, { name: "Code", count: 910 }, { name: "Done", count: 400 }];
it("reads a downloaded file with one step per row", () => {
  expect(readFunnel("Step,Event,Conversion rate,Users,Avg. time\n1,Open,100%,\"1,200\",0\n2,Code,75.8%,910,34s\n3,Done,33.3%,400,60s\n").steps).toEqual(steps);
});
it("reads a table copied from a page, with or without headings", () => {
  expect(readFunnel("Event\tUsers\nOpen\t1200\nCode\t910\nDone\t400").steps).toEqual(steps);
  expect(readFunnel("Open\t1200\nCode\t910\nDone\t400").steps).toEqual(steps);
});
it("reads steps laid out as columns", () => {
  expect(readFunnel("Date,Open,Code,Done\n2026-12-01,1200,910,400").steps).toEqual(steps);
});
it("ignores notes above the table and semicolons between columns", () => {
  expect(readFunnel("# Funnel export\n# 1-30 November\n\nStep;Users\nOpen;1200\nCode;910\nDone;400").steps).toEqual(steps);
});
it("uses people, not events, and never a percentage", () => {
  const r = readFunnel("Step,Total events,Unique users,Percent\nOpen,5000,1200,100\nCode,3000,910,76\nDone,900,400,33");
  expect(r).toEqual({ column: "Unique users", steps });
});
it("explains what it needs when there is no funnel", () => {
  for (const text of ["", "hello", "Step,Users\nOpen,10\nCode,20", "Step,Rate\nOpen,100%\nCode,50%"]) expect(() => readFunnel(text)).toThrow(/one row per step/);
});
