import { createSign } from "node:crypto";
import { readFileSync } from "node:fs";
import { z } from "zod";
import type { Funnel } from "./funnel.js";

/** Tools a funnel can be read from directly. Any other tool works by pasting its table. */
export const TOOLS = ["mixpanel", "amplitude", "posthog", "google-analytics"] as const;
export type Tool = (typeof TOOLS)[number];
type Env = Record<string, string | undefined>;

/** What each tool needs. The page shows these names but never asks for the values. */
export const NEEDS: Record<Tool, string[]> = {
  mixpanel: ["MIXPANEL_SERVICE_USER", "MIXPANEL_SERVICE_SECRET", "MIXPANEL_PROJECT_ID"],
  amplitude: ["AMPLITUDE_API_KEY", "AMPLITUDE_SECRET_KEY"],
  posthog: ["POSTHOG_PERSONAL_API_KEY", "POSTHOG_PROJECT_ID"],
  "google-analytics": ["GOOGLE_APPLICATION_CREDENTIALS", "GA4_PROPERTY_ID"],
};
export const missing = (tool: Tool, env: Env = process.env) => NEEDS[tool].filter((k) => !env[k]);

const Day = z.string().regex(/^\d{4}-\d{2}-\d{2}$/, "Use a date such as 2026-12-31");
export const FunnelRequest = z.object({
  from: Day, to: Day,
  /** Mixpanel: the saved funnel's number. Amplitude: the chart's link or ID. */
  funnel: z.string().trim().max(500).optional(),
  /** PostHog and Google Analytics: event names in order. */
  events: z.array(z.string().trim().min(1).max(200)).max(20).optional(),
}).refine((r) => r.from <= r.to, "The first day must not be after the last day");
export type FunnelRequest = z.infer<typeof FunnelRequest>;

const NAMES: Record<Tool, string> = { mixpanel: "Mixpanel", amplitude: "Amplitude", posthog: "PostHog", "google-analytics": "Google Analytics" };
const basic = (user: string, secret: string) => `Basic ${Buffer.from(`${user}:${secret}`).toString("base64")}`;

export class Analytics {
  constructor(private env: Env = process.env, private fetcher: typeof fetch = fetch) {}

  missing(tool: Tool) { return missing(tool, this.env); }

  /** Saved funnels to choose from. Only Mixpanel can list them. */
  async list(tool: Tool): Promise<{ id: string; name: string }[]> {
    this.ready(tool);
    if (tool !== "mixpanel") return [];
    const url = this.mixpanel("funnels/list");
    const found = z.array(z.object({ funnel_id: z.number(), name: z.string() })).safeParse(await this.get(tool, url, this.mixpanelAuth()));
    if (!found.success) throw this.odd(tool);
    return found.data.map((f) => ({ id: String(f.funnel_id), name: f.name }));
  }

  async read(tool: Tool, r: FunnelRequest): Promise<Funnel> {
    this.ready(tool);
    const steps = await { mixpanel: this.fromMixpanel, amplitude: this.fromAmplitude, posthog: this.fromPostHog, "google-analytics": this.fromGoogle }[tool].call(this, r);
    if (steps.length < 2) throw new Error(`${NAMES[tool]} returned fewer than two steps. Check the funnel and the dates.`);
    if (!steps[0].count) throw new Error(`${NAMES[tool]} found nobody at the first step in these dates. Check the names and the dates.`);
    return { steps };
  }

  private ready(tool: Tool) {
    const gone = this.missing(tool);
    if (gone.length) throw new Error(`${NAMES[tool]} is not connected. Set ${gone.join(", ")} and start Charcha again.`);
  }
  private odd(tool: Tool) { return new Error(`${NAMES[tool]} sent a reply this tool does not understand. Paste the funnel's table instead.`); }

  private async get(tool: Tool, url: URL | string, authorization: string, body?: unknown): Promise<unknown> {
    let res: Response;
    try {
      res = await this.fetcher(url, { method: body ? "POST" : "GET", headers: { authorization, accept: "application/json", ...(body ? { "content-type": "application/json" } : {}) }, ...(body ? { body: JSON.stringify(body) } : {}), redirect: "error", signal: AbortSignal.timeout(60_000) });
    } catch { throw new Error(`Could not reach ${NAMES[tool]}. Check your connection and try again.`); }
    if (res.status === 401 || res.status === 403) throw new Error(`${NAMES[tool]} refused the key. Check that it is right and may read this project.`);
    if (res.status === 404) throw new Error(`${NAMES[tool]} could not find that. Check the funnel, the project and the region.`);
    if (res.status === 429) throw new Error(`${NAMES[tool]} says too many requests were made. Try again later.`);
    if (!res.ok) throw new Error(`${NAMES[tool]} answered with an error (${res.status}). Check the funnel and the dates.`);
    try { return await res.json(); } catch { throw this.odd(tool); }
  }

  private mixpanel(path: string) {
    const region = this.env.MIXPANEL_REGION?.toLowerCase() ?? "us";
    if (!["us", "eu", "in"].includes(region)) throw new Error("MIXPANEL_REGION must be us, eu or in.");
    const url = new URL(`https://${region === "us" ? "" : `${region}.`}mixpanel.com/api/query/${path}`);
    url.searchParams.set("project_id", this.env.MIXPANEL_PROJECT_ID!);
    return url;
  }
  private mixpanelAuth() { return basic(this.env.MIXPANEL_SERVICE_USER!, this.env.MIXPANEL_SERVICE_SECRET!); }

  private async fromMixpanel(r: FunnelRequest) {
    if (!/^\d+$/.test(r.funnel ?? "")) throw new Error("Choose a Mixpanel funnel.");
    const url = this.mixpanel("funnels");
    // One bucket for all the days, so a person is not counted again for each day.
    const days = Math.round((Date.parse(r.to) - Date.parse(r.from)) / 86_400_000) + 1;
    for (const [k, v] of Object.entries({ funnel_id: r.funnel!, from_date: r.from, to_date: r.to, interval: String(days) })) url.searchParams.set(k, v);
    const Reply = z.object({ data: z.record(z.string(), z.object({ steps: z.array(z.object({ count: z.number(), goal: z.string().optional(), event: z.string().optional(), step_label: z.string().nullish() })) })) });
    const reply = Reply.safeParse(await this.get("mixpanel", url, this.mixpanelAuth()));
    if (!reply.success) throw this.odd("mixpanel");
    const buckets = Object.values(reply.data.data);
    return (buckets[0]?.steps ?? []).map((s, i) => ({ name: s.step_label || s.goal || s.event || `Step ${i + 1}`, count: buckets.reduce((sum, b) => sum + (b.steps[i]?.count ?? 0), 0) }));
  }

  private async fromAmplitude(r: FunnelRequest) {
    const chart = /(?:^|\/chart\/)([A-Za-z0-9]{4,20})(?:[/?#].*)?$/.exec(r.funnel ?? "")?.[1];
    if (!chart) throw new Error("Paste the link to an Amplitude funnel chart.");
    const region = this.env.AMPLITUDE_REGION?.toLowerCase() ?? "us";
    if (!["us", "eu"].includes(region)) throw new Error("AMPLITUDE_REGION must be us or eu.");
    const reply = z.object({ data: z.array(z.object({ cumulativeRaw: z.array(z.number()), events: z.array(z.string()) })).min(1) })
      .safeParse(await this.get("amplitude", `https://${region === "eu" ? "analytics.eu." : ""}amplitude.com/api/3/chart/${chart}/query`, basic(this.env.AMPLITUDE_API_KEY!, this.env.AMPLITUDE_SECRET_KEY!)));
    if (!reply.success) throw new Error("This Amplitude chart could not be read as a funnel. Check that it is a funnel chart, or paste its table instead.");
    const [all] = reply.data.data;
    return all.cumulativeRaw.map((count, i) => ({ name: all.events[i] ?? `Step ${i + 1}`, count }));
  }

  private events(r: FunnelRequest) {
    if ((r.events?.length ?? 0) < 2) throw new Error("List at least two events, in the order people do them.");
    return r.events!;
  }

  private async fromPostHog(r: FunnelRequest) {
    const events = this.events(r);
    const host = new URL(this.env.POSTHOG_HOST ?? "https://us.posthog.com");
    if (host.protocol !== "https:" && host.hostname !== "localhost") throw new Error("POSTHOG_HOST must start with https://");
    const reply = z.object({ results: z.array(z.object({ name: z.string().nullish(), custom_name: z.string().nullish(), count: z.number() })) })
      .safeParse(await this.get("posthog", new URL(`/api/projects/${encodeURIComponent(this.env.POSTHOG_PROJECT_ID!)}/query/`, host), `Bearer ${this.env.POSTHOG_PERSONAL_API_KEY}`, {
        query: { kind: "FunnelsQuery", dateRange: { date_from: r.from, date_to: r.to }, series: events.map((event) => ({ kind: "EventsNode", event })) }, name: "Charcha funnel",
      }));
    if (!reply.success) throw this.odd("posthog");
    return reply.data.results.map((s, i) => ({ name: s.custom_name || s.name || events[i], count: s.count }));
  }

  private async fromGoogle(r: FunnelRequest) {
    const events = this.events(r), property = this.env.GA4_PROPERTY_ID!.replace(/^properties\//, "");
    if (!/^\d+$/.test(property)) throw new Error("GA4_PROPERTY_ID must be the property's number.");
    const Reply = z.object({ funnelTable: z.object({
      dimensionHeaders: z.array(z.object({ name: z.string() })), metricHeaders: z.array(z.object({ name: z.string() })),
      rows: z.array(z.object({ dimensionValues: z.array(z.object({ value: z.string().default("") })), metricValues: z.array(z.object({ value: z.string() })) })).default([]),
    }) });
    const reply = Reply.safeParse(await this.get("google-analytics", `https://analyticsdata.googleapis.com/v1alpha/properties/${property}:runFunnelReport`, `Bearer ${await this.googleToken()}`, {
      dateRanges: [{ startDate: r.from, endDate: r.to }],
      funnel: { steps: events.map((eventName) => ({ name: eventName, filterExpression: { funnelEventFilter: { eventName } } })) },
    }));
    if (!reply.success) throw this.odd("google-analytics");
    const t = reply.data.funnelTable, step = t.dimensionHeaders.findIndex((d) => d.name === "funnelStepName"), users = t.metricHeaders.findIndex((m) => m.name === "activeUsers");
    if (t.rows.length && (step < 0 || users < 0)) throw this.odd("google-analytics");
    // Google leaves out steps nobody reached, and numbers the rest: "2. sign_up".
    const counts = new Map(t.rows.map((row) => [Number(/^(\d+)\./.exec(row.dimensionValues[step].value)?.[1]), Number(row.metricValues[users].value)]));
    return events.map((name, i) => ({ name, count: counts.get(i + 1) ?? 0 }));
  }

  /** Signs in with a service account file, the way Google's own libraries do. */
  private async googleToken(): Promise<string> {
    let key: { client_email: string; private_key: string };
    try { key = z.object({ client_email: z.string(), private_key: z.string() }).parse(JSON.parse(readFileSync(this.env.GOOGLE_APPLICATION_CREDENTIALS!, "utf8"))); }
    catch { throw new Error("GOOGLE_APPLICATION_CREDENTIALS must be the path to a service account's JSON key file."); }
    const now = Math.floor(Date.now() / 1000), part = (o: unknown) => Buffer.from(JSON.stringify(o)).toString("base64url");
    const claim = `${part({ alg: "RS256", typ: "JWT" })}.${part({ iss: key.client_email, scope: "https://www.googleapis.com/auth/analytics.readonly", aud: "https://oauth2.googleapis.com/token", iat: now, exp: now + 600 })}`;
    let res: Response;
    try {
      const assertion = `${claim}.${createSign("RSA-SHA256").update(claim).sign(key.private_key, "base64url")}`;
      res = await this.fetcher("https://oauth2.googleapis.com/token", { method: "POST", body: new URLSearchParams({ grant_type: "urn:ietf:params:oauth:grant-type:jwt-bearer", assertion }), signal: AbortSignal.timeout(30_000) });
    } catch { throw new Error("Could not sign in to Google. Check the key file and your connection."); }
    const token = res.ok ? z.object({ access_token: z.string() }).safeParse(await res.json()) : null;
    if (!token?.success) throw new Error("Google refused the service account. Check the key file.");
    return token.data.access_token;
  }
}
