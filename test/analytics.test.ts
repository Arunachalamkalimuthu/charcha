import { generateKeyPairSync } from "node:crypto";
import { writeFileSync } from "node:fs";
import { join } from "node:path";
import { expect, it } from "vitest";
import { Analytics, FunnelRequest, missing } from "../src/analytics.js";
import { tempDir } from "./helpers.js";

// Replies are copied from each tool's own documentation.
const dates = { from: "2026-11-01", to: "2026-11-30" };
function tool(env: Record<string, string>, reply: (url: URL, init: RequestInit) => unknown, status = 200) {
  const calls: { url: URL; init: RequestInit }[] = [];
  const fetcher = (async (url: string | URL, init: RequestInit = {}) => { calls.push({ url: new URL(url), init }); return new Response(JSON.stringify(reply(new URL(url), init)), { status }); }) as typeof fetch;
  return { calls, analytics: new Analytics(env, fetcher) };
}
const auth = (init: RequestInit) => (init.headers as Record<string, string>).authorization;
const MIX = { MIXPANEL_SERVICE_USER: "u", MIXPANEL_SERVICE_SECRET: "s", MIXPANEL_PROJECT_ID: "9" };

it("reads a Mixpanel funnel in one bucket, so nobody is counted once per day", async () => {
  const { analytics, calls } = tool({ ...MIX, MIXPANEL_REGION: "eu" }, () => ({ meta: { dates: ["2026-11-01"] }, data: { "2026-11-01": { steps: [{ count: 32688, goal: "App Open", event: "App Open" }, { count: 20524, goal: "$custom_event:12345", step_label: "Game Played", event: "$custom_event:12345" }] } } }));
  expect((await analytics.read("mixpanel", { ...dates, funnel: "7509" })).steps).toEqual([{ name: "App Open", count: 32688 }, { name: "Game Played", count: 20524 }]);
  expect(calls[0].url.href).toBe("https://eu.mixpanel.com/api/query/funnels?project_id=9&funnel_id=7509&from_date=2026-11-01&to_date=2026-11-30&interval=30");
  expect(auth(calls[0].init)).toBe(`Basic ${btoa("u:s")}`);
});
it("lists saved Mixpanel funnels", async () => {
  const { analytics } = tool(MIX, () => [{ funnel_id: 7509, name: "Signup funnel" }]);
  expect(await analytics.list("mixpanel")).toEqual([{ id: "7509", name: "Signup funnel" }]);
});
it("reads an Amplitude chart from its link", async () => {
  const { analytics, calls } = tool({ AMPLITUDE_API_KEY: "k", AMPLITUDE_SECRET_KEY: "s" }, () => ({ data: [{ cumulativeRaw: [163054, 161670, 157485], events: ["Search", "Select", "Play"] }] }));
  expect((await analytics.read("amplitude", { ...dates, funnel: "https://app.amplitude.com/analytics/demo/chart/abc123?source=x" })).steps[2]).toEqual({ name: "Play", count: 157485 });
  expect(calls[0].url.href).toBe("https://amplitude.com/api/3/chart/abc123/query");
  await expect(analytics.read("amplitude", { ...dates, funnel: "https://example.com/x y" })).rejects.toThrow(/link to an Amplitude/);
});
it("asks PostHog for a funnel of named events", async () => {
  const { analytics, calls } = tool({ POSTHOG_PERSONAL_API_KEY: "phx", POSTHOG_PROJECT_ID: "3" }, () => ({ results: [{ name: "signed_up", custom_name: null, count: 1000 }, { name: "project_created", custom_name: "Project", count: 640 }] }));
  expect((await analytics.read("posthog", { ...dates, events: ["signed_up", "project_created"] })).steps).toEqual([{ name: "signed_up", count: 1000 }, { name: "Project", count: 640 }]);
  expect(JSON.parse(String(calls[0].init.body)).query).toMatchObject({ kind: "FunnelsQuery", series: [{ kind: "EventsNode", event: "signed_up" }, { kind: "EventsNode", event: "project_created" }] });
});
it("signs in to Google and fills in steps nobody reached", async () => {
  const file = join(tempDir(), "key.json"), { privateKey } = generateKeyPairSync("rsa", { modulusLength: 2048 });
  writeFileSync(file, JSON.stringify({ client_email: "a@b", private_key: privateKey.export({ type: "pkcs8", format: "pem" }) }));
  const { analytics, calls } = tool({ GOOGLE_APPLICATION_CREDENTIALS: file, GA4_PROPERTY_ID: "properties/42" }, (url) => url.host === "oauth2.googleapis.com" ? { access_token: "tok" } : {
    funnelTable: { dimensionHeaders: [{ name: "funnelStepName" }], metricHeaders: [{ name: "activeUsers" }, { name: "funnelStepCompletionRate" }], rows: [{ dimensionValues: [{ value: "1. open" }], metricValues: [{ value: "500" }, { value: "0.2" }] }, { dimensionValues: [{ value: "2. sign_up" }], metricValues: [{ value: "100" }, { value: "0" }] }] } });
  expect((await analytics.read("google-analytics", { ...dates, events: ["open", "sign_up", "pay"] })).steps.map((s) => s.count)).toEqual([500, 100, 0]);
  expect(calls[1].url.href).toBe("https://analyticsdata.googleapis.com/v1alpha/properties/42:runFunnelReport");
  expect(auth(calls[1].init)).toBe("Bearer tok");
});
it("says what is missing or wrong, without showing a secret", async () => {
  expect(missing("mixpanel", { MIXPANEL_PROJECT_ID: "9" })).toEqual(["MIXPANEL_SERVICE_USER", "MIXPANEL_SERVICE_SECRET"]);
  await expect(tool({}, () => ({})).analytics.read("posthog", dates)).rejects.toThrow(/Set POSTHOG_PERSONAL_API_KEY/);
  await expect(tool(MIX, () => ({}), 401).analytics.list("mixpanel")).rejects.toThrow(/refused the key/);
  await expect(tool(MIX, () => ({ data: "?" })).analytics.read("mixpanel", { ...dates, funnel: "1" })).rejects.toThrow(/does not understand/);
  expect(FunnelRequest.safeParse({ from: "2026-12-02", to: "2026-12-01" }).success).toBe(false);
});
