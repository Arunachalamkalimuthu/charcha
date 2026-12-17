#!/usr/bin/env node
// Lets Claude and Codex use the Charcha app running on this computer. Speaks MCP over stdin and stdout, and needs only Node.
import { readFile, stat } from "node:fs/promises";
import { createInterface } from "node:readline";
import { pathToFileURL } from "node:url";

const APP = (process.env.CHARCHA_URL || "http://localhost:4317").replace(/\/$/, "");
const VERSIONS = ["2025-11-25", "2025-06-18", "2025-03-26", "2024-11-05"];
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

async function api(path, body) {
  let res;
  try { res = await fetch(`${APP}/api/${path}`, body === undefined ? {} : { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(body) }); }
  catch { throw new Error(`Charcha is not running at ${APP}. Start it in its folder with: npm run ui`); }
  const data = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(data.error ?? `Charcha answered with an error (${res.status}).`);
  return data;
}
const link = (id) => `${APP}/#/study/${encodeURIComponent(id)}`;

const IMAGE = /\.(png|jpe?g|webp)$/i;
async function image(path) {
  if (!IMAGE.test(path)) throw new Error(`${path} is not a PNG, JPEG or WebP image.`);
  const info = await stat(path).catch(() => null);
  if (!info?.isFile()) throw new Error(`There is no image at ${path}. Give the full path.`);
  if (info.size > 15_000_000) throw new Error(`${path} is larger than 15 MB.`);
  return (await readFile(path)).toString("base64");
}

const text = (description, extra = {}) => ({ type: "string", description, ...extra });
const whole = (description, minimum, maximum) => ({ type: "integer", description, minimum, maximum });
const study = {
  type: "object", additionalProperties: false, required: ["title", "goal", "industry", "country", "screens", "who_answers"],
  properties: {
    title: text("Short name for the study"),
    goal: text("What the person is trying to do, from their side: 'Send money home for the first time'"),
    industry: text("Such as 'digital payments' or 'health insurance'"),
    country: text("Country the people live in"),
    who: text("Who takes part, in plain words"),
    screens: { type: "array", minItems: 4, maxItems: 8, description: "Screenshots in the order people see them", items: { type: "object", additionalProperties: false, required: ["path"], properties: { path: text("Full path of a PNG, JPEG or WebP file"), note: text("Shown to the people with this screen. Never hint at the right button.") } } },
    questions: { type: "array", maxItems: 6, description: "Things that matter in this industry. People are spread evenly over the answers.", items: { type: "object", additionalProperties: false, required: ["question", "answers"], properties: { question: text("Such as 'Do they already use a payment app?'"), answers: { type: "array", minItems: 1, maxItems: 8, items: { type: "string" } } } } },
    min_age: whole("Youngest, 18 if left out", 18, 100), max_age: whole("Oldest, 60 if left out", 18, 100),
    people: whole("How many people, 8 if left out", 1, 100),
    who_answers: text("Which AI plays the people. 'demo' is free and means nothing.", { enum: ["claude-code", "claude-api", "codex", "openai-api", "demo"] }),
    model: text("Leave out for the usual one. charcha_status lists them."),
  },
};
const id = text("The study's ID, from start_study or list_studies");

const TOOLS = {
  charcha_status: {
    description: "Check that Charcha is running, and which AIs and analytics tools are ready. Call this first.",
    inputSchema: { type: "object", properties: {}, additionalProperties: false }, annotations: { readOnlyHint: true },
    async run() {
      const [options, connect] = await Promise.all([api("options"), api("connect")]);
      return { running: true, app: APP, who_answers: options.connections.filter((c) => c.ready).map((c) => ({ id: c.id, models: c.models })), countries_with_population_data: options.countries.map((c) => c.name), analytics: connect.tools.map((t) => ({ tool: t.id, ready: !t.missing.length, missing: t.missing })) };
    },
  },
  estimate_study: {
    description: "The rough cost of a study in US dollars, at API prices. Starts nothing. Takes the same input as start_study.",
    inputSchema: study, annotations: { readOnlyHint: true },
    async run(a) { const s = await build(a); return { ...(await api("estimate", { panel: s.panel, model: s.model, connection: s.connection, images: s.screens.map(({ data }) => ({ data })) })), model: s.model, people: s.panel }; },
  },
  start_study: {
    description: "Start a study: simulated people go through the screens one at a time and say where they would give up or get lost. Costs money or plan allowance, and sends the screens to the chosen AI, so ask the user first. Takes several minutes; follow it with get_study.",
    inputSchema: { ...study, required: [...study.required, "max_cost_usd"], properties: { ...study.properties, max_cost_usd: { type: "number", exclusiveMinimum: 0, maximum: 1000, description: "The study stops before it passes this. The user must have agreed to it." } } },
    annotations: { readOnlyHint: false, destructiveHint: false, openWorldHint: true },
    async run(a) { const { id } = await api("studies", { ...(await build(a)), budgetUsd: a.max_cost_usd }); return { id, link: link(id), next: "Call get_study with wait_seconds until state is 'done'." }; },
  },
  get_study: {
    description: "A study's progress or results: where people got off, what they tapped, what to fix, and what to ask real people.",
    inputSchema: { type: "object", additionalProperties: false, required: ["id"], properties: { id, wait_seconds: whole("Wait up to this long for it to finish", 0, 50), screen: whole("Also give every comment made on this screen", 1, 8) } }, annotations: { readOnlyHint: true },
    async run({ id, wait_seconds = 0, screen }) {
      const until = Date.now() + Math.min(wait_seconds, 50) * 1000;
      let s = await api(`studies/${encodeURIComponent(id)}`);
      while ((s.state === "running" || s.state === "stopping") && Date.now() < until) { await sleep(2000); s = await api(`studies/${encodeURIComponent(id)}`); }
      return results(s, screen);
    },
  },
  list_studies: {
    description: "Every saved study, newest first.",
    inputSchema: { type: "object", properties: {}, additionalProperties: false }, annotations: { readOnlyHint: true },
    async run() { return (await api("studies")).map((s) => ({ id: s.id, title: s.title, state: s.state, people: s.planned, demo: s.demo, worst_screens: s.worst, created: s.createdAt, link: link(s.id) })); },
  },
  stop_study: {
    description: "Stop a running study. Finished answers are kept.",
    inputSchema: { type: "object", additionalProperties: false, required: ["id"], properties: { id } }, annotations: { readOnlyHint: false, destructiveHint: false },
    async run({ id }) { return { state: (await api(`studies/${encodeURIComponent(id)}/stop`, {})).state }; },
  },
  read_funnel: {
    description: "Read how many real people reached each step, from a pasted table or a connected analytics tool. Saves nothing.",
    inputSchema: { type: "object", additionalProperties: false, required: ["source"], properties: {
      source: text("'table' reads the text given. The others need keys; charcha_status says which are ready.", { enum: ["table", "mixpanel", "amplitude", "posthog", "google-analytics"] }),
      table: text("The table or CSV text, with one row per step"), funnel: text("Mixpanel: funnel ID. Amplitude: link to a funnel chart. Leave out for Mixpanel to list the saved funnels."),
      events: { type: "array", items: { type: "string" }, description: "PostHog and Google Analytics: event names in order" }, from: text("First day, YYYY-MM-DD"), to: text("Last day, YYYY-MM-DD"),
    } }, annotations: { readOnlyHint: true, openWorldHint: true },
    async run({ source, table, ...rest }) {
      if (source === "table") return api("funnel", { text: table ?? "" });
      if (source === "mixpanel" && !rest.funnel) return { saved_funnels: await api("analytics/mixpanel") };
      return api(`analytics/${source}`, rest);
    },
  },
  compare_with_real: {
    description: "Save real numbers beside a finished study and compare where people left. Replaces numbers saved before.",
    inputSchema: { type: "object", additionalProperties: false, required: ["id", "reached", "finished"], properties: { id, reached: { type: "array", items: { type: "integer", minimum: 0 }, description: "Real people who reached each screen, one number per screen" }, finished: { type: "integer", minimum: 0, description: "Real people who finished" } } },
    annotations: { readOnlyHint: false, destructiveHint: true, idempotentHint: true },
    async run({ id, reached, finished }) { const { comparison: c } = await api(`studies/${encodeURIComponent(id)}/real`, { reached, finished }); return { share_lost_per_screen: { real: c.real, simulated: c.simulated }, worst_screens: { real: c.worstReal, simulated: c.worstSimulated }, link: link(id) }; },
  },
};

async function build(a) {
  const { connections } = await api("options"), using = connections.find((c) => c.id === a.who_answers);
  if (!using?.ready) throw new Error(`${a.who_answers} is not ready. Ready: ${connections.filter((c) => c.ready).map((c) => c.id).join(", ")}.`);
  return {
    title: a.title, goal: a.goal, industry: a.industry, country: a.country, ...(a.who ? { who: a.who } : {}), questions: a.questions ?? [],
    audience: { minAge: a.min_age ?? 18, maxAge: a.max_age ?? 60 }, panel: a.people ?? 8, seed: 1, model: a.model ?? using.models[0], connection: using.id,
    screens: await Promise.all(a.screens.map(async (s) => ({ data: await image(s.path), ...(s.note ? { note: s.note } : {}) }))),
  };
}

export function results(s, screen) {
  const comment = (x) => ({ person: x.label, decision: x.decision, tapped: x.tap, ...(x.triedFirst ? { tapped_first_wrongly: x.triedFirst } : {}), reason: x.reason });
  return {
    id: s.id, title: s.title, state: s.state, ...(s.stage ? { stage: s.stage } : {}), ...(s.error ? { problem: s.error } : {}), link: link(s.id),
    warning: s.demo ? "DEMO ANSWERS: canned, with no meaning." : "Simulated people, not survey data. Use this to decide what to check with real people.",
    people: s.planned, cost_usd: Number(s.costUsd.toFixed(2)),
    screens: s.screens.map((x) => ({ screen: x.screen, saw_it: x.answered, went_on: x.continued, gave_up: x.stopped - x.lost, got_lost: x.lost, tapped_wrong_then_recovered: x.recovered, no_answer: x.noAnswer })),
    ...(s.walk.unchecked?.length ? { taps_not_checked_on_screens: s.walk.unchecked } : {}),
    people_who_left: s.walk.steps.filter((x) => x.decision !== "continue").slice(0, 20).map((x) => ({ screen: x.screen, ...comment(x) })),
    ...(s.summary ? { what_to_fix: s.summary.findings.map((f) => ({ screen: f.screen, problem: f.problem, fix: f.fix, comments_behind_it: f.commentIds.length })), ask_real_people: s.summary.askRealPeople } : {}),
    ...(screen ? { [`comments_on_screen_${screen}`]: s.walk.steps.filter((x) => x.screen === screen).map((x) => ({ ...comment(x), confusing: x.confusing, worries: x.worries })) } : {}),
  };
}

async function answer({ method, params = {} }) {
  if (method === "initialize") return { protocolVersion: VERSIONS.includes(params.protocolVersion) ? params.protocolVersion : VERSIONS[0], capabilities: { tools: {} }, serverInfo: { name: "charcha", version: "0.1.0" } };
  if (method === "ping") return {};
  if (method === "tools/list") return { tools: Object.entries(TOOLS).map(([name, { run, ...tool }]) => ({ name, ...tool })) };
  if (method === "tools/call") {
    const tool = Object.hasOwn(TOOLS, params.name) ? TOOLS[params.name] : null;
    if (!tool) throw Object.assign(new Error(`Unknown tool: ${params.name}`), { code: -32602 });
    const given = params.arguments ?? {}, absent = (tool.inputSchema.required ?? []).filter((k) => given[k] === undefined);
    try {
      if (absent.length) throw new Error(`Missing: ${absent.join(", ")}.`);
      return { content: [{ type: "text", text: JSON.stringify(await tool.run(given), null, 1) }] };
    } catch (error) { return { content: [{ type: "text", text: error.message }], isError: true }; }
  }
  throw Object.assign(new Error(`Unknown method: ${method}`), { code: -32601 });
}

if (process.argv[1] && import.meta.url === pathToFileURL((await import("node:fs")).realpathSync(process.argv[1])).href) {
  const reply = (message) => process.stdout.write(`${JSON.stringify({ jsonrpc: "2.0", ...message })}\n`);
  createInterface({ input: process.stdin }).on("line", async (line) => {
    if (!line.trim()) return;
    let message;
    try { message = JSON.parse(line); } catch { return reply({ id: null, error: { code: -32700, message: "Not valid JSON" } }); }
    if (message.id === undefined) return; // A notification needs no reply.
    try { reply({ id: message.id, result: await answer(message) }); }
    catch (error) { reply({ id: message.id, error: { code: error.code ?? -32603, message: error.message } }); }
  });
}
