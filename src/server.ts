import { existsSync, mkdirSync, readdirSync, readFileSync, writeFileSync } from "node:fs";
import { createServer, type IncomingMessage, type Server, type ServerResponse } from "node:http";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import sharp from "sharp";
import { z } from "zod";
import { Analytics, FunnelRequest, TOOLS } from "./analytics.js";
import { MODELS } from "./budget.js";
import { connect as connectReal, CONNECTIONS, isReady, modelsFor, type Connection as ConnectionName } from "./connections.js";
import { RealData, realLoss, simulatedLoss, worstScreens } from "./compare.js";
import { COUNTRIES, DEFAULT_COUNTRY, peopleSource, withData } from "./countries.js";
import { Draft, Drafts, pluginCode, sameCode } from "./drafts.js";
import { readFunnel } from "./funnel.js";
import { FlowFile, imageTokens, loadFlow } from "./flow.js";
import type { Transport } from "./llm.js";
import { Audience, countValues, LIST_FILTERS, loadPersonas, matchAudience, type Persona } from "./personas.js";
import { checkAudience } from "./panel.js";
import { planStudy } from "./plan.js";
import { countScreens, LABEL, type Report } from "./report.js";
import { CANNED_MODEL, estimateCost, newLive, runTest, type Live } from "./run.js";

const Connection = z.enum(CONNECTIONS);
const Budget = z.number().positive().max(1000);
const NewStudy = FlowFile.omit({ screens: true }).extend({
  screens: z.array(z.strictObject({ data: z.string(), note: z.string().optional() })).min(4).max(8),
  connection: Connection, budgetUsd: Budget,
});
const Country = z.string().trim().min(1);
const Plan = z.object({ request: z.string().trim().min(3).max(4000), model: z.enum(MODELS), connection: Connection });
const Estimate = z.object({ panel: z.number().int().min(1).max(100), model: z.enum(MODELS), connection: Connection, images: z.array(z.union([z.tuple([z.number().positive(), z.number().positive()]), z.object({ data: z.string() })])).max(8) });
/** Settings kept beside a study. `error` is set when it ended early. */
const Settings = z.object({ connection: Connection, budgetUsd: Budget, createdAt: z.string(), error: z.string().optional() });
type Settings = z.infer<typeof Settings>;

class HttpError extends Error { constructor(readonly status: number, message: string) { super(message); } }
interface Running { live: Live; stop: AbortController }

const ROOT = fileURLToPath(new URL("..", import.meta.url));
const FONT = "node_modules/@fontsource/mukta/files/mukta-latin-";
const FILES: Record<string, [string, string]> = {
  "/": ["ui/index.html", "text/html; charset=utf-8"],
  "/app.js": ["ui/app.js", "text/javascript; charset=utf-8"],
  "/style.css": ["ui/style.css", "text/css; charset=utf-8"],
  "/icon.svg": ["logo/charcha-icon.svg", "image/svg+xml"],
  "/logo.svg": ["logo/charcha-logo.svg", "image/svg+xml"],
  "/train.webp": ["site/assets/train.webp", "image/webp"],
  ...Object.fromEntries([1, 2, 3, 4, 5].map((n) => [`/example/${n}.png`, [`examples/demo-wallet/${n}.png`, "image/png"]])),
  ...Object.fromEntries([400, 600, 800].map((w) => [`/font-${w}.woff2`, [`${FONT}${w}-normal.woff2`, "font/woff2"]])),
};
const MAX_BODY = 60 * 1024 * 1024;

export interface ServerOptions { port: number; runsDir: string; /** Replaces the real connections in tests. */ connect?: (c: ConnectionName) => Transport; analytics?: Analytics }

export function startServer(o: ServerOptions): Promise<Server> {
  const running = new Map<string, Running>();
  const connect = o.connect ?? ((c: ConnectionName) => (c === "demo" ? slowDemo() : connectReal(c)));
  mkdirSync(o.runsDir, { recursive: true });
  const drafts = new Drafts(), code = pluginCode(o.runsDir), analytics = o.analytics ?? new Analytics();
  const tool = (name: string) => check(z.enum(TOOLS), name);
  const tried = async <T>(work: Promise<T>) => { try { return await work; } catch (error) { throw new HttpError(400, (error as Error).message); } };

  const folder = (id: string) => {
    if (!/^[a-z0-9-]{1,80}$/i.test(id) || !existsSync(join(o.runsDir, id))) throw new HttpError(404, "This study does not exist.");
    return join(o.runsDir, id);
  };
  const readIf = <T>(file: string): T | undefined => (existsSync(file) ? JSON.parse(readFileSync(file, "utf8")) : undefined);

  async function start(id: string) {
    if (running.size) throw new HttpError(409, "Another study is running. Wait for it to finish, or stop it first.");
    const dir = folder(id);
    const settingsFile = join(dir, "study.json");
    const { error: _, ...settings } = Settings.parse(readIf(settingsFile));
    const entry: Running = { live: newLive(), stop: new AbortController() };
    running.set(id, entry);
    const finish = (error?: unknown) => {
      running.delete(id);
      writeFileSync(settingsFile, JSON.stringify({ ...settings, ...(error ? { error: (error as Error).message } : {}) }, null, 2));
    };
    try {
      const flow = await loadFlow(join(dir, "flow.json"));
      runTest({ flow, transport: connect(settings.connection), out: dir, budgetUsd: settings.budgetUsd, live: entry.live, signal: entry.stop.signal })
        .then((report) => finish(report.partial ? new Error(report.partial) : undefined), finish);
    } catch (error) { finish(error); throw error; }
  }

  function view(id: string) {
    const dir = folder(id);
    const settings = readIf<Settings>(join(dir, "study.json"));
    const report = readIf<Report>(join(dir, "report.json"));
    const flow = readIf<FlowFile>(join(dir, "flow.json")) ?? report;
    if (!flow) throw new HttpError(404, "This folder has no study in it.");
    const now = running.get(id);
    const source = now?.live ?? report ?? newLive();
    const count = "screens" in flow ? flow.screens.length : 0;
    const usage = now ? now.live.usage() : { costUsd: report?.costUsd ?? 0, tokens: report?.tokens ?? 0 };
    const real = readIf<RealData>(join(dir, "real.json"));
    const screens = countScreens(count, source.walk);
    return {
      id, label: LABEL, title: flow.title, goal: flow.goal, industry: flow.industry, model: flow.model, seed: flow.seed,
      planned: "panel" in flow ? flow.panel : source.people.length,
      state: now ? (now.stop.signal.aborted ? "stopping" : "running") : report && !report.partial ? "done" : "incomplete",
      stage: now?.live.stage, error: now ? undefined : settings?.error ?? report?.partial, canResume: !!settings && !now,
      demo: settings?.connection === "demo" || report?.model === CANNED_MODEL, budgetUsd: settings?.budgetUsd, createdAt: settings?.createdAt, ...usage,
      notes: flow.screens.map((s) => ("note" in s ? s.note : undefined)),
      hasImages: existsSync(join(dir, "1.png")),
      questions: "questions" in flow ? flow.questions : [], country: flow.country ?? DEFAULT_COUNTRY, peopleSource: peopleSource(flow.country ?? DEFAULT_COUNTRY),
      people: source.people, walk: source.walk, debates: source.debates, screens, summary: now ? null : report?.summary ?? null,
      comparison: real && report && real.reached.length === count
        ? { ...real, real: realLoss(real), simulated: simulatedLoss(screens), worstReal: worstScreens(realLoss(real)), worstSimulated: worstScreens(simulatedLoss(screens)) } : null,
    };
  }

  async function create(body: unknown) {
    const { screens, connection, budgetUsd, ...rest } = check(NewStudy, body);
    if (running.size) throw new HttpError(409, "Another study is running. Wait for it to finish, or stop it first.");
    if (!modelsFor(connection).includes(rest.model)) throw new HttpError(400, `${rest.model} does not work with this connection.`);
    try { checkAudience(rest); } catch (error) { throw new HttpError(400, (error as Error).message); }
    const matches = audienceMatches(loadPersonas(rest.country), rest.audience).length;
    if (withData(rest.country) && matches < rest.panel) throw new HttpError(400, `Only ${matches} people match this audience, but you asked for ${rest.panel}.`);
    const images: Buffer[] = [];
    for (const [i, s] of screens.entries()) {
      try { images.push(await sharp(Buffer.from(s.data, "base64")).rotate().png().toBuffer()); }
      catch { throw new HttpError(400, `Screen ${i + 1} is not an image this tool can read. Use PNG, JPEG or WebP.`); }
    }
    const slug = rest.title.toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "").slice(0, 40) || "study";
    const id = `${new Date().toISOString().slice(0, 19).replace(/[:T]/g, "-")}-${slug}`;
    const dir = join(o.runsDir, id);
    mkdirSync(dir);
    images.forEach((png, i) => writeFileSync(join(dir, `${i + 1}.png`), png));
    const flow: FlowFile = { ...rest, screens: screens.map((s, i) => ({ image: `${i + 1}.png`, ...(s.note ? { note: s.note } : {}) })) };
    writeFileSync(join(dir, "flow.json"), JSON.stringify(flow, null, 2));
    writeFileSync(join(dir, "study.json"), JSON.stringify({ connection, budgetUsd, createdAt: new Date().toISOString() } satisfies Settings, null, 2));
    await start(id);
    return { id };
  }

  function list() {
    return readdirSync(o.runsDir, { withFileTypes: true }).filter((d) => d.isDirectory()).flatMap((d) => {
      try {
        const { id, title, industry, planned, state, createdAt, demo, screens } = view(d.name);
        const worst = worstScreens(simulatedLoss(screens));
        return [{ id, title, industry, planned, state, createdAt, demo, worst: state === "done" ? worst : [], line: screens.map((s) => ({ answered: s.answered, stopped: s.stopped })) }];
      } catch { return []; } // Not a study folder.
    }).sort((a, b) => (b.createdAt ?? "").localeCompare(a.createdAt ?? ""));
  }

  async function route(req: IncomingMessage, res: ServerResponse) {
    const path = new URL(req.url ?? "/", "http://localhost").pathname;
    const send = (data: unknown) => { res.writeHead(200, { "content-type": "application/json" }).end(JSON.stringify(data)); };
    const [, api, resource, id, action, extra] = path.split("/");
    if (req.method === "GET") {
      if (FILES[path]) { res.writeHead(200, { "content-type": FILES[path][1] }).end(readFileSync(join(ROOT, FILES[path][0]))); return; }
      if (api !== "api") throw new HttpError(404, "Not found");
      if (resource === "options") {
        return send({
          countries: COUNTRIES.map(({ name, region }) => ({ name, region })), defaultCountry: DEFAULT_COUNTRY,
          connections: CONNECTIONS.map((id) => ({ id, ready: isReady(id), models: modelsFor(id) })),
        });
      }
      if (resource === "connect") return send({ code, folder: fileURLToPath(new URL("..", import.meta.url)).replace(/\/$/, ""), tools: TOOLS.map((id) => ({ id, missing: analytics.missing(id) })) });
      if (resource === "analytics" && id) return send(await tried(analytics.list(tool(id))));
      if (resource === "drafts" && id) {
        const draft = drafts.get(id);
        if (!draft) throw new HttpError(404, "These screens are no longer here. Send them from Figma again.");
        return send(draft);
      }
      if (resource === "studies" && !id) return send(list());
      if (resource === "studies" && !action) return send(view(id));
      if (action === "screens" && /^[1-8]$/.test(extra ?? "")) return sendFile(res, join(folder(id), `${extra}.png`), "image/png");
      if (action === "report.md") return sendFile(res, join(folder(id), "report.md"), "text/plain; charset=utf-8");
    }
    if (req.method === "POST" && api === "api") {
      // A page on another site cannot send JSON here without permission, which is never given.
      if (!req.headers["content-type"]?.startsWith("application/json")) throw new HttpError(415, "Send JSON.");
      const body = await readBody(req);
      if (resource === "filters") {
        const people = loadPersonas(check(z.object({ country: Country }), body).country);
        return send(Object.fromEntries((Object.keys(LIST_FILTERS) as (keyof typeof LIST_FILTERS)[]).filter((f) => f !== "occupations").map((f) => [f, countValues(people, f)])));
      }
      if (resource === "audience") {
        const { country, audience } = check(z.object({ country: Country, audience: Audience }), body);
        return send(describeAudience(loadPersonas(country), audience));
      }
      if (resource === "plan") {
        const { request, model, connection } = check(Plan, body);
        if (!modelsFor(connection).includes(model)) throw new HttpError(400, `${model} does not work with this connection.`);
        return send(await planStudy(request, model, connect(connection)));
      }
      if (resource === "estimate") {
        const e = check(Estimate, body);
        const sizes = await Promise.all(e.images.map(async (i): Promise<[number, number]> => (Array.isArray(i) ? i : sizeOf(i.data))));
        return send({ costUsd: estimateCost({ panel: e.panel, model: e.model, imageTokens: sizes.map(([w, h]) => imageTokens(w, h)), connection: e.connection }) });
      }
      if (resource === "drafts") {
        const draft = check(Draft, body);
        for (const data of draft.screens) await sizeOf(data);
        return send({ id: drafts.add(draft) });
      }
      if (resource === "analytics" && id) return send(await tried(analytics.read(tool(id), check(FunnelRequest, body))));
      if (resource === "funnel") {
        const { text } = check(z.object({ text: z.string().max(200_000) }), body);
        try { return send(readFunnel(text)); } catch (error) { throw new HttpError(400, (error as Error).message); }
      }
      if (resource === "studies" && !id) return send(await create(body));
      if (action === "stop") { folder(id); running.get(id)?.stop.abort(); return send(view(id)); }
      if (action === "resume") {
        const file = join(folder(id), "study.json");
        const settings = readIf<Settings>(file);
        if (!settings) throw new HttpError(400, "This study was not started here, so it cannot be continued here.");
        if (running.size) throw new HttpError(409, "Another study is running. Wait for it to finish, or stop it first.");
        writeFileSync(file, JSON.stringify({ ...settings, budgetUsd: check(z.object({ budgetUsd: Budget }), body).budgetUsd }, null, 2));
        await start(id);
        return send(view(id));
      }
      if (action === "real") {
        const real = check(RealData, body), study = view(id);
        if (study.state !== "done") throw new HttpError(400, "Finish the study before comparing it.");
        if (real.reached.length !== study.screens.length) throw new HttpError(400, `Enter ${study.screens.length} numbers, one per screen.`);
        writeFileSync(join(folder(id), "real.json"), JSON.stringify(real, null, 2));
        return send(view(id));
      }
    }
    throw new HttpError(404, "Not found");
  }

  const server = createServer((req, res) => {
    res.setHeader("content-security-policy", "default-src 'self'; img-src 'self' blob: data:; frame-ancestors 'none'; base-uri 'none'; form-action 'none'");
    res.setHeader("x-content-type-options", "nosniff");
    res.setHeader("cache-control", "no-store");
    // Only answer to this computer's own names, so another site cannot point its domain here.
    const allowed = /^(localhost|127\.0\.0\.1)(:\d+)?$/.test(req.headers.host ?? "");
    const origin = req.headers.origin;
    const sameOrigin = !origin || origin === `http://${req.headers.host}`;
    // The Figma plugin may do one thing only: hand over screens, with the code.
    const figma = origin === "null" && req.url === "/api/drafts";
    if (allowed && figma) {
      res.setHeader("access-control-allow-origin", "*");
      if (req.method === "OPTIONS") {
        res.writeHead(204, { "access-control-allow-methods": "POST", "access-control-allow-headers": "content-type, x-charcha-code", "access-control-allow-private-network": "true" }).end();
        return;
      }
    }
    if (allowed && figma && !sameCode(req.headers["x-charcha-code"], code)) {
      res.writeHead(403, { "content-type": "application/json" }).end(JSON.stringify({ error: "The code is not right. Copy it from the Connect page in Charcha." }));
      return;
    }
    (allowed && (sameOrigin || figma) ? route(req, res) : Promise.reject(new HttpError(403, "Open this page from localhost."))).catch((error) => {
      const status = error instanceof HttpError ? error.status : 500;
      if (status === 500) console.error(error);
      if (!res.headersSent) res.writeHead(status, { "content-type": "application/json" });
      res.end(JSON.stringify({ error: (error as Error).message }));
    });
  });
  return new Promise((resolve, reject) => {
    server.once("error", (e: NodeJS.ErrnoException) => reject(e.code === "EADDRINUSE" ? new Error(`Port ${o.port} is in use. Add --port with another number.`) : e));
    server.listen(o.port, "127.0.0.1", () => resolve(server));
  });
}

/** Canned answers with a short wait, so there is something to watch. */
function slowDemo(): Transport {
  const answer = connectReal("demo");
  const slow: Transport = async (params, id) => { await new Promise((r) => setTimeout(r, 150 + Math.random() * 450)); return answer(params, id); };
  slow.canned = true;
  return slow;
}

async function sizeOf(data: string): Promise<[number, number]> {
  try { const { width, height } = await sharp(Buffer.from(data, "base64")).metadata(); return [width!, height!]; }
  catch { throw new HttpError(400, "One of the screens is not an image this tool can read. Use PNG, JPEG or WebP."); }
}

function check<T>(schema: z.ZodType<T>, body: unknown): T {
  const parsed = schema.safeParse(body);
  if (!parsed.success) throw new HttpError(400, parsed.error.issues.map((i) => `${i.path.join(" ") || "Form"}: ${i.message}`).join(". "));
  return parsed.data;
}

function audienceMatches(personas: Persona[], audience: Audience) {
  try { return matchAudience(personas, audience); }
  catch (error) { throw new HttpError(400, (error as Error).message); }
}

function describeAudience(personas: Persona[], audience: Audience) {
  const matches = audienceMatches(personas, audience);
  const share = (test: (p: Persona) => boolean) => (matches.length ? matches.filter(test).length / matches.length : 0);
  return { matches: matches.length, rural: matches.some((p) => p.zone) ? share((p) => p.zone === "Rural") : null, women: share((p) => p.sex === "Female"), cannotRead: share((p) => p.education === "Illiterate"), regions: new Set(matches.map((p) => p.state)).size };
}

function sendFile(res: ServerResponse, file: string, type: string) {
  if (!existsSync(file)) throw new HttpError(404, "Not found");
  res.writeHead(200, { "content-type": type }).end(readFileSync(file));
}

async function readBody(req: IncomingMessage): Promise<unknown> {
  const parts: Buffer[] = [];
  let size = 0;
  for await (const part of req) {
    if ((size += part.length) > MAX_BODY) throw new HttpError(413, "These screenshots are too large. Keep them under about 40 MB in total.");
    parts.push(part);
  }
  try { return JSON.parse(Buffer.concat(parts).toString("utf8")); }
  catch { throw new HttpError(400, "The request was not valid JSON."); }
}
