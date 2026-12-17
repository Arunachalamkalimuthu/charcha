/** Talks to the Claude and Codex plugin the way those programs do: one JSON message per line. */
import { spawn } from "node:child_process";
import { readFileSync } from "node:fs";
import type { AddressInfo } from "node:net";
import { resolve } from "node:path";
import { afterEach, expect, it } from "vitest";
import { fakeTransport } from "../src/fake.js";
import { startServer } from "../src/server.js";
import { tempDir } from "./helpers.js";

const cleanUp: (() => unknown)[] = [];
afterEach(() => { for (const f of cleanUp.splice(0)) f(); });
async function plugin({ running = true } = {}) {
  const server = await startServer({ port: 0, runsDir: tempDir(), connect: () => fakeTransport });
  const port = (server.address() as AddressInfo).port, close = () => { server.close(); server.closeAllConnections(); };
  if (running) cleanUp.push(close); else close();
  const child = spawn(process.execPath, ["plugins/charcha/server.mjs"], { env: { ...process.env, CHARCHA_URL: `http://127.0.0.1:${port}` } });
  cleanUp.push(() => child.kill());
  const waiting = new Map<number, (m: any) => void>();
  let rest = "", n = 0;
  child.stdout.on("data", (d) => { const lines = (rest + d).split("\n"); rest = lines.pop()!; for (const l of lines) { const m = JSON.parse(l); waiting.get(m.id)?.(m); } });
  const ask = (method: string, params?: unknown) => new Promise<any>((done) => { waiting.set(++n, done); child.stdin.write(`${JSON.stringify({ jsonrpc: "2.0", id: n, method, params })}\n`); });
  const use = async (name: string, args = {}) => { const { result } = await ask("tools/call", { name, arguments: args }); return { failed: !!result.isError, text: result.content[0].text as string, data: result.isError ? null : JSON.parse(result.content[0].text) }; };
  return { ask, use };
}
const flow = (over = {}) => ({ title: "Wallet", goal: "Pay a friend", industry: "payments", country: "India", who_answers: "demo", people: 6, screens: [1, 2, 3, 4].map((i) => ({ path: resolve(`examples/demo-wallet/${i}.png`) })), ...over });

it("introduces itself and describes every tool", async () => {
  const { ask } = await plugin();
  expect((await ask("initialize", { protocolVersion: "2025-06-18" })).result).toMatchObject({ protocolVersion: "2025-06-18", serverInfo: { name: "charcha" } });
  const { tools } = (await ask("tools/list")).result;
  for (const t of tools) expect(t).toMatchObject({ description: expect.any(String), inputSchema: { type: "object" } });
  expect((await ask("nonsense")).error.code).toBe(-32601);
});
it("estimates, runs, reads and compares a study", async () => {
  const { use } = await plugin();
  expect((await use("charcha_status")).data.who_answers.map((c: { id: string }) => c.id)).toContain("demo");
  expect((await use("estimate_study", flow())).data).toMatchObject({ people: 6, costUsd: expect.any(Number) });
  const { data: started } = await use("start_study", flow({ max_cost_usd: 5 }));
  const { data: done } = await use("get_study", { id: started.id, wait_seconds: 30, screen: 1 });
  expect(done).toMatchObject({ state: "done", warning: expect.stringMatching(/DEMO/), people: 6 });
  expect(done.comments_on_screen_1.length).toBeGreaterThan(0);
  expect((await use("list_studies")).data[0].id).toBe(started.id);
  const { data: funnel } = await use("read_funnel", { source: "table", table: "Step\tUsers\na\t90\nb\t50\nc\t40\nd\t30\ne\t20" });
  const counts = funnel.steps.map((s: { count: number }) => s.count);
  expect((await use("compare_with_real", { id: started.id, reached: counts.slice(0, 4), finished: counts[4] })).data.worst_screens.real).toEqual([1]);
}, 45_000);
it("needs a cost limit, and only sends images", async () => {
  const { use } = await plugin();
  expect((await use("start_study", flow())).text).toMatch(/Missing: max_cost_usd/);
  const r = await use("start_study", flow({ max_cost_usd: 5, screens: [1, 2, 3, 4].map(() => ({ path: resolve("package.json") })) }));
  expect([r.failed, r.text]).toEqual([true, expect.stringMatching(/not a PNG/)]);
});
it("says how to start Charcha when it is not running", async () => {
  const { use } = await plugin({ running: false });
  expect((await use("charcha_status")).text).toMatch(/npm run ui/);
});
it("keeps the Claude and Codex versions the same", () => {
  const read = (f: string) => JSON.parse(readFileSync(`plugins/charcha/${f}`, "utf8"));
  expect(read(".codex-plugin/plugin.json").version).toBe(read(".claude-plugin/plugin.json").version);
});
