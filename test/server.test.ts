import { request } from "node:http";
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import type { AddressInfo } from "node:net";
import { join } from "node:path";
import sharp from "sharp";
import { afterEach, expect, it } from "vitest";
import { readResult } from "../src/claude-code.js";
import { fakeTransport } from "../src/fake.js";
import { loadFlow } from "../src/flow.js";
import type { Transport } from "../src/llm.js";
import { runTest } from "../src/run.js";
import { startServer } from "../src/server.js";
import { tempDir } from "./helpers.js";

const open: Awaited<ReturnType<typeof startServer>>[] = [];
afterEach(() => { for (const s of open.splice(0)) { s.close(); s.closeAllConnections(); } });
async function serve(transport: Transport = fakeTransport, runsDir = tempDir()) {
  const server = await startServer({ port: 0, runsDir, connect: () => transport });
  open.push(server);
  const base = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
  const call = async (path: string, body?: unknown, headers: Record<string, string> = {}) => {
    const res = await fetch(base + path, body === undefined ? { headers } : { method: "POST", headers: { "content-type": "application/json", ...headers }, body: JSON.stringify(body) });
    return { status: res.status, body: (await res.json()) as any };
  };
  const until = async (id: string, state: string) => {
    for (let i = 0; i < 400; i++) { const r = await call(`/api/studies/${id}`); if (r.body.state === state) return r.body; await new Promise((r) => setTimeout(r, 10)); }
    throw new Error(`never became ${state}`);
  };
  return { base, call, until, runsDir };
}
const study = (over = {}) => ({
  title: "My <b>flow</b>", industry: "payments", goal: "Pay a friend", audience: { maxAge: 45 }, panel: 12, seed: 1, model: "claude-opus-5-5", connection: "demo", budgetUsd: 50,
  screens: [1, 2, 3, 4].map((n) => ({ data: readFileSync(`examples/demo-wallet/${n}.png`).toString("base64") })), ...over,
});

it("runs a study from upload to report, then compares it with real numbers", async () => {
  const { call, until, base } = await serve();
  const { body: { id } } = await call("/api/studies", study());
  const done = await until(id, "done");
  expect(done.people).toHaveLength(12);
  expect(done.screens[0].answered).toBe(12);
  expect((await fetch(`${base}/api/studies/${id}/screens/1`)).headers.get("content-type")).toBe("image/png");
  expect((await call(`/api/studies/${id}/real`, { reached: [10, 20, 5, 1], finished: 1 })).status).toBe(400);
  const compared = await call(`/api/studies/${id}/real`, { reached: [100, 90, 80, 40], finished: 39 });
  expect(compared.body.comparison.worstReal).toEqual([3]);
  expect((await call("/api/studies")).body).toHaveLength(1);
});
it("marks a --fake run from the command line as demo answers", async () => {
  const { call, runsDir } = await serve();
  const flow = await loadFlow("examples/demo-wallet/flow.json");
  await runTest({ flow, transport: fakeTransport, out: join(runsDir, "cli"), budgetUsd: 5 });
  expect((await call("/api/studies")).body[0]).toMatchObject({ id: "cli", demo: true });
});
it("stops when asked, keeps the work and continues without repeating it", async () => {
  const ids: string[] = [];
  const slow: Transport = async (p, id) => { ids.push(id); await new Promise((r) => setTimeout(r, 15)); return fakeTransport(p, id); };
  slow.canned = true;
  const { call, until } = await serve(slow);
  const { body: { id } } = await call("/api/studies", study());
  expect((await call("/api/studies", study())).status).toBe(409);
  while (!(await call(`/api/studies/${id}`)).body.walk.steps.length) await new Promise((r) => setTimeout(r, 5));
  await call(`/api/studies/${id}/stop`, {});
  const stopped = await until(id, "incomplete");
  expect(stopped.error).toMatch(/Stopped by you/);
  expect(stopped.walk.steps.length).toBeGreaterThan(0);
  await call(`/api/studies/${id}/resume`, { budgetUsd: 50 });
  await until(id, "done");
  expect(new Set(ids).size).toBe(ids.length);
});
it("shows why a study failed", async () => {
  const { call, until } = await serve(async () => { throw new Error("Login expired"); });
  const { body: { id } } = await call("/api/studies", study());
  expect(await until(id, "incomplete")).toMatchObject({ error: "Login expired", canResume: true });
});
it("treats a study cut off by a restart as incomplete", async () => {
  const dir = tempDir();
  mkdirSync(join(dir, "cut-off"));
  writeFileSync(join(dir, "cut-off", "flow.json"), JSON.stringify({ title: "t", industry: "i", goal: "g", screens: [{}, {}, {}, {}], panel: 5 }));
  writeFileSync(join(dir, "cut-off", "study.json"), JSON.stringify({ connection: "demo", budgetUsd: 1, createdAt: "2026-01-01" }));
  expect((await (await serve(fakeTransport, dir)).call("/api/studies/cut-off")).body).toMatchObject({ state: "incomplete", canResume: true });
});
it("rejects bad input with a clear message", async () => {
  const { call } = await serve();
  expect((await call("/api/studies", study({ screens: [] }))).status).toBe(400);
  expect((await call("/api/studies", study({ audience: { minAge: 119 } }))).body.error).toMatch(/Only 0 people/);
  expect((await call("/api/studies", study({ screens: Array(4).fill({ data: "bm90IGFuIGltYWdl" }) }))).body.error).toMatch(/Screen 1 is not an image/);
  expect((await call("/api/studies", study({ connection: "codex" }))).body.error).toMatch(/does not work with this connection/);
  expect((await call("/api/studies")).body).toEqual([]);
});
it("only answers pages opened from this computer", async () => {
  const { base, call } = await serve();
  expect((await call("/api/studies", {}, { origin: "https://evil.example" })).status).toBe(403);
  const res = await fetch(`${base}/api/audience`, { method: "POST", body: "{}", headers: { "content-type": "text/plain" } });
  expect(res.status).toBe(415);
  const status = await new Promise((r) => request(`${base}/api/studies`, { headers: { host: "evil.example" } }, (x) => { x.resume(); r(x.statusCode); }).end());
  expect(status).toBe(403);
  expect((await call("/api/studies/..%2F..%2Fsrc")).status).toBe(404);
});

it("reads Claude Code's reply, and tells a missing answer from a broken login", () => {
  const line = (o: object) => `noise\n${JSON.stringify({ type: "system" })}\n${JSON.stringify({ type: "result", usage: {}, ...o })}\n`;
  expect(readResult(line({ structured_output: { a: 1 } })).content[0]).toMatchObject({ text: '{"a":1}' });
  expect(readResult(line({ subtype: "error_max_structured_output_retries", is_error: true })).content[0]).toMatchObject({ text: "" });
  expect(() => readResult(line({ is_error: true, result: "Please run /login" }))).toThrow(/login/);
  expect(() => readResult("")).toThrow();
});

const shot = () => readFileSync("examples/demo-wallet/1.png").toString("base64");
it("takes screens from the Figma plugin only with the code", async () => {
  const { base, call, runsDir } = await serve(), body = { title: "Pay a friend", screens: [shot()] };
  const { code } = (await call("/api/connect")).body, from = { origin: "null" };
  expect(code).toHaveLength(16);
  expect((await call("/api/drafts", body, from)).status).toBe(403);
  expect((await call("/api/drafts", body, { ...from, "x-charcha-code": "x".repeat(16) })).status).toBe(403);
  const sent = await call("/api/drafts", body, { ...from, "x-charcha-code": code });
  expect(sent.status).toBe(200);
  expect((await call(`/api/drafts/${sent.body.id}`)).body).toEqual(body);
  const ask = await fetch(`${base}/api/drafts`, { method: "OPTIONS", headers: from });
  expect([ask.status, ask.headers.get("access-control-allow-origin")]).toEqual([204, "*"]);
  expect((await (await serve(fakeTransport, runsDir)).call("/api/connect")).body.code).toBe(code);
});
it("gives the Figma plugin's empty origin nothing else, even with the code", async () => {
  const { call } = await serve(), { code } = (await call("/api/connect")).body, headers = { origin: "null", "x-charcha-code": code };
  for (const path of ["/api/connect", "/api/studies", "/api/drafts/abc", "/api/drafts?x"]) expect((await call(path, undefined, headers)).status).toBe(403);
  expect((await call("/api/studies", study(), headers)).status).toBe(403);
  expect((await call("/api/drafts", { screens: [shot()] }, { origin: "https://evil.example", "x-charcha-code": code })).status).toBe(403);
});
it("refuses a draft that is not made of images", async () => {
  const { call } = await serve();
  expect((await call("/api/drafts", { screens: ["bm90IGFuIGltYWdl"] })).status).toBe(400);
});
it("estimates from the images themselves", async () => {
  const { call } = await serve(), ask = { panel: 10, model: "claude-opus-5-5", connection: "claude-api" };
  const { width, height } = await sharp("examples/demo-wallet/1.png").metadata();
  expect((await call("/api/estimate", { ...ask, images: [{ data: shot() }] })).body).toEqual((await call("/api/estimate", { ...ask, images: [[width, height]] })).body);
});
it("says which analytics keys are missing, and never their values", async () => {
  const { call } = await serve();
  expect((await call("/api/connect")).body.tools.map((t: { id: string }) => t.id)).toEqual(["mixpanel", "amplitude", "posthog", "google-analytics"]);
  const r = await call("/api/analytics/mixpanel", { from: "2026-11-01", to: "2026-11-30", funnel: "1" });
  expect([r.status, r.body.error]).toEqual([400, expect.stringMatching(/not connected/)]);
});
