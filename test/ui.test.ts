/** Uses the page in a real browser, the way a researcher would. Skipped when Chrome is not installed. */
import { readFileSync } from "node:fs";
import type { AddressInfo } from "node:net";
import { chromium, type Browser, type Page } from "playwright-core";
import { afterAll, afterEach, describe, expect, it } from "vitest";
import { Analytics } from "../src/analytics.js";
import { fakeTransport, message } from "../src/fake.js";
import type { Transport } from "../src/llm.js";
import { startServer } from "../src/server.js";
import { tempDir } from "./helpers.js";

const browser: Browser | null = await chromium.launch({ channel: "chrome" }).catch(() => null);
const cleanUp: (() => unknown)[] = [];
afterEach(async () => { for (const f of cleanUp.splice(0).reverse()) await f(); });
afterAll(() => browser?.close());

const SHOTS = [1, 2, 3, 4, 5].map((n) => `examples/demo-wallet/${n}.png`);
const wait = (ms: number) => new Promise((r) => setTimeout(r, ms));
function slow(ms: number | ((id: string) => number)): Transport {
  const t: Transport = async (p, id) => { await wait(typeof ms === "number" ? ms : ms(id)); return fakeTransport(p, id); };
  t.canned = true;
  return t;
}
async function open(path = "", { transport = slow(5), runsDir = tempDir(), width = 1280, analytics = new Analytics({}) } = {}) {
  const server = await startServer({ port: 0, runsDir, connect: () => transport, analytics });
  const close = () => { server.close(); server.closeAllConnections(); };
  cleanUp.push(close);
  const port = (server.address() as AddressInfo).port, base = `http://localhost:${port}/`;
  const page = await browser!.newPage({ viewport: { width, height: 900 } });
  page.setDefaultTimeout(4000);
  const errors: string[] = [];
  page.on("pageerror", (e) => errors.push(e.message));
  cleanUp.push(() => page.close());
  await page.goto(base + path);
  await page.locator("h1").waitFor();
  return { page, base, port, runsDir, close, errors };
}
async function fill(page: Page) {
  await page.getByRole("radio", { name: /Demo answers/ }).check();
  await page.locator("input[type=file]").setInputFiles(SHOTS);
  await page.getByLabel("Study name").fill("Wallet");
  await page.getByLabel("What is the person trying to do?").fill("Pay a friend");
  await page.getByLabel(/^Industry/).fill("payments");
  await page.getByText("Free", { exact: true }).waitFor();
}
const start = (page: Page) => page.getByRole("button", { name: "Start study" }).click();

describe.skipIf(!browser)("the page", { timeout: 30_000 }, () => {
  it("goes from a question to a finished report", async () => {
    const { page, errors } = await open("#/new");
    await page.getByRole("radio", { name: /Demo answers/ }).check();
    await page.getByLabel("What do you want to find out?").fill("Why do people leave our sign-up?");
    await page.getByRole("button", { name: "Set up my study" }).click();
    await page.getByText(/Filled in with a canned example/).waitFor();
    await page.locator("input[type=file]").setInputFiles(SHOTS);
    await start(page);
    await page.getByRole("heading", { name: "What to fix" }).waitFor({ timeout: 15_000 });
    await page.locator(".line .person").first().click();
    await page.getByRole("heading", { name: "Their decisions" }).waitFor();
    expect(errors).toEqual([]);
  });
  it("can be tried without any screenshots", async () => {
    const { page } = await open("#/new");
    await page.getByRole("radio", { name: /Demo answers/ }).check();
    await page.getByRole("button", { name: /Use the example app/ }).click();
    await page.locator(".shots li").nth(4).waitFor();
    await start(page);
    await page.getByRole("heading", { name: "What to fix" }).waitFor({ timeout: 15_000 });
  });
  it("says how many people are deciding at a screen nobody has answered yet", async () => {
    const { page } = await open("#/new", { transport: slow((id) => (id.startsWith("walk") ? 2500 : 5)) });
    await fill(page);
    await start(page);
    await page.getByText("20 deciding").waitFor({ timeout: 10_000 });
  });
  it("lists what is still missing, then says it is ready", async () => {
    const { page } = await open("#/new");
    await page.getByText(/Still needed: 4 more screens, a study name/).waitFor();
    await fill(page);
    await page.getByText("Ready to start.").waitFor();
    expect(await page.locator("[data-step=screens]").getAttribute("class")).toContain("done");
  });
  it("opens the report with the result in words", async () => {
    const { page } = await open("#/new");
    await fill(page);
    await start(page);
    await page.getByRole("heading", { name: /^\d+ of \d+ got off at screen \d$/ }).waitFor({ timeout: 15_000 });
  });
  it("shows who got lost and what they tapped", async () => {
    // Everyone on screen 2 presses the wrong thing, twice.
    const t: Transport = async (p, id) => (id.startsWith("path/S2") ? message({ results: Array.from({ length: 20 }, (_, i) => ({ label: `P${String(i + 1).padStart(2, "0")}`, leadsThere: false })) }) : fakeTransport(p, id));
    t.canned = true;
    const { page, errors } = await open("#/new", { transport: t });
    await fill(page);
    await start(page);
    await page.getByRole("heading", { name: /got off at screen 2$/ }).waitFor({ timeout: 15_000 });
    await page.locator(".line .person.astray").first().click();
    await page.getByText("Got lost (medium confidence)").waitFor();
    await page.getByText("Then tapped, also the wrong way:").waitFor();
    expect(errors).toEqual([]);
  });
  it("compares with a funnel pasted from an analytics tool", async () => {
    const { page, errors } = await open("#/new");
    await fill(page);
    await start(page);
    await page.getByText("Compare with real people").click({ timeout: 15_000 });
    const table = page.getByLabel("Funnel table");
    await table.fill("not a funnel");
    await page.getByText(/No funnel found/).waitFor();
    await table.fill("Step\tUsers\tRate\nOpen\t1,000\t100%\nCode\t900\t90%\nID\t850\t85%\nBank\t300\t30%\nPay\t280\t28%\nDone\t270\t27%");
    await page.getByText(/Found 6 steps, using the numbers under “Users”/).waitFor();
    expect(await page.getByLabel("Real people who reached screen 1").inputValue()).toBe("1000");
    await page.getByRole("button", { name: "Compare", exact: true }).click();
    await page.getByText(/Real people left most at screen 3/).waitFor();
    expect(errors).toEqual([]);
  });
  it("lets you match the steps yourself when a funnel file has extra ones", async () => {
    const { page } = await open("#/new");
    await fill(page);
    await start(page);
    await page.getByText("Compare with real people").click({ timeout: 15_000 });
    await page.getByLabel("Funnel file").setInputFiles({ name: "f.csv", mimeType: "text/csv", buffer: Buffer.from("Step,Users\nAd,2000\nOpen,1000\nCode,900\nID,850\nBank,300\nPay,280\nDone,270") });
    await page.getByText(/Found 7 steps/).waitFor();
    expect(await page.getByLabel("Real people who reached screen 1").inputValue()).toBe("");
    await page.getByLabel("Reached screen 1", { exact: true }).selectOption({ label: "Open (1,000)" });
    expect(await page.getByLabel("Real people who reached screen 1").inputValue()).toBe("1000");
  });
  it("starts an empty form after a study has started", async () => {
    const { page } = await open("#/new");
    await fill(page);
    await start(page);
    await page.getByRole("heading", { name: "What to fix" }).waitFor({ timeout: 15_000 });
    await page.getByRole("link", { name: "New study" }).click();
    expect(await page.getByLabel("Study name").inputValue()).toBe("");
    expect(await page.locator(".shots li").count()).toBe(0);
  });
  it("does not start a study when Enter is pressed in a text box", async () => {
    const { page } = await open("#/new");
    await fill(page);
    await page.getByLabel("Study name").press("Enter");
    await wait(600);
    expect(page.url()).toMatch(/#\/new$/);
  });
  it("keeps the form when the researcher looks at another page and comes back", async () => {
    const { page } = await open("#/new");
    await fill(page);
    await page.getByRole("link", { name: "Studies" }).click();
    await page.getByRole("heading", { name: "Your studies" }).waitFor();
    await page.getByRole("navigation").getByRole("link", { name: "New study" }).click();
    expect(await page.getByLabel("Study name").inputValue()).toBe("Wallet");
    expect(await page.locator(".shots li").count()).toBe(5);
  });
  it("does not leave the page when a file is dropped outside the box", async () => {
    const { page } = await open("#/new");
    const stopped = await page.evaluate(() => ["dragover", "drop"].map((type) => {
      const dataTransfer = new DataTransfer(); dataTransfer.items.add(new File(["x"], "x.png"));
      return !document.querySelector("h1")!.dispatchEvent(new DragEvent(type, { bubbles: true, cancelable: true, dataTransfer }));
    }));
    expect(stopped).toEqual([true, true]);
  });
  it("shows the page asked for last, even when an earlier one loads late", async () => {
    const { page } = await open();
    await page.route("**/api/options", async (r) => { await wait(600); await r.continue(); });
    await page.evaluate(() => { location.hash = "#/new"; });
    await wait(100);
    await page.evaluate(() => { location.hash = "#/"; });
    await wait(1200);
    expect(await page.locator("h1").textContent()).toMatch(/See where people get off/);
  });
  it("keeps an answer that was typed but not added", async () => {
    const { page } = await open("#/new");
    await fill(page);
    await page.getByRole("button", { name: "Add a question" }).click();
    await page.getByLabel("Question 1", { exact: true }).last().fill("Do they travel?");
    await page.getByLabel("Add an answer to question 1").fill("Often");
    const sent = page.waitForRequest((r) => r.url().endsWith("/api/studies") && r.method() === "POST");
    await start(page);
    expect((await sent).postDataJSON().questions).toEqual([{ question: "Do they travel?", answers: ["Often"] }]);
  });
  it("asks for answers instead of dropping a question that has none", async () => {
    const { page } = await open("#/new");
    await fill(page);
    await page.getByRole("button", { name: "Add a question" }).click();
    await page.getByLabel("Question 1", { exact: true }).last().fill("Do they travel?");
    await start(page);
    await page.getByText(/Question 1 needs at least one answer/).waitFor();
  });
  it("says in plain words when a number is missing or the ages are the wrong way round", async () => {
    const { page } = await open("#/new");
    await fill(page);
    await page.getByLabel(/^People/).fill("");
    await page.getByLabel("Youngest").fill("60");
    await wait(700);
    const text = await page.locator("main").innerText();
    expect(text).not.toMatch(/Too small|expected number|Invalid input/);
    expect(text).toMatch(/Youngest.* cannot be older than .*Oldest/i);
  });
  it("warns before starting when too few people match", async () => {
    const { page } = await open("#/new");
    await fill(page);
    await page.getByLabel("Youngest").fill("90"); await page.getByLabel("Oldest").fill("90");
    await page.getByLabel(/^People/).fill("100");
    await page.getByText(/You asked for 100.*widen the audience/i).waitFor();
  });
  it("keeps an opened list open while the study is running", async () => {
    const { page } = await open("#/new", { transport: slow(250) });
    await fill(page);
    await start(page);
    const list = page.locator("details", { hasText: "Show all 20" });
    await list.locator("summary").first().click({ timeout: 10_000 });
    await wait(3000);
    expect(await page.getByRole("button", { name: "Stop study" }).count()).toBe(1);
    expect(await list.evaluate((d: HTMLDetailsElement) => d.open)).toBe(true);
  });
  it("picks a running study up again after the connection drops", async () => {
    const { page } = await open("#/new", { transport: slow(150) });
    await fill(page);
    await start(page);
    await page.getByRole("button", { name: "Stop study" }).waitFor();
    await page.route("**/api/studies/*", (r) => r.abort());
    await page.getByText(/not running/).waitFor();
    await page.unroute("**/api/studies/*");
    await page.getByRole("heading", { name: "What to fix" }).waitFor({ timeout: 15_000 });
    expect(await page.getByText(/not running/).count()).toBe(0);
  });
  it("updates the list of studies when one finishes", async () => {
    const { page } = await open("#/new", { transport: slow(60) });
    await fill(page);
    await start(page);
    await page.getByRole("button", { name: "Stop study" }).waitFor();
    await page.getByRole("link", { name: "Studies" }).click();
    await page.getByText(/^Running/).waitFor();
    await page.getByText(/^Finished/).waitFor({ timeout: 15_000 });
  });
  it.each([390, 820])("fits a screen %i pixels wide", async (width) => {
    const { page } = await open("#/new", { width });
    await fill(page);
    const over = () => page.evaluate(() => document.documentElement.scrollWidth - innerWidth);
    expect(await over()).toBeLessThanOrEqual(0);
    await start(page);
    await page.getByRole("heading", { name: "What to fix" }).waitFor({ timeout: 15_000 });
    expect(await over()).toBeLessThanOrEqual(0);
  });
  it("takes screens from the Figma plugin into a new study, in reading order", async () => {
    const { page, base, port, errors } = await open("#/connect");
    const code = await page.locator(".copy code").nth(1).textContent();
    const png = readFileSync(SHOTS[0]).toString("base64"), read = (f: string) => readFileSync(`integrations/figma/${f}`, "utf8");
    // Stands in for Figma: the plugin's page runs in a frame with no address, as it does there.
    const frame = (n: number, x: number, y: number) => `{ type: "FRAME", id: "${n}", name: "Frame ${n}", visible: true, x: ${x}, y: ${y}, width: 390, height: 800, absoluteBoundingBox: { x: ${x}, y: ${y}, width: 390, height: 800 }, exportAsync: async (o) => { exported.push([${n}, o.constraint]); return Uint8Array.from(atob(png), (c) => c.charCodeAt(0)); } }`;
    const context = await browser!.newContext(), figmaPage = await context.newPage();
    figmaPage.setDefaultTimeout(4000);
    cleanUp.push(() => context.close());
    await figmaPage.route("https://figma.test/", (r) => r.fulfill({ contentType: "text/html", body: "<iframe sandbox='allow-scripts' allow='local-network-access; loopback-network' width=340 height=460></iframe>" }));
    await figmaPage.goto("https://figma.test/");
    await figmaPage.evaluate(`(() => {
      const png = "${png}", box = document.querySelector("iframe"), exported = window.exported = [], kept = window.kept = {}, on = {};
      window.opened = [];
      const __html__ = ${JSON.stringify(read("ui.html").replace("http://localhost:4317", base.replace(/\/$/, ""))).replace(/<\//g, "<\\/")};
      const frames = [${[frame(4, 500, 1010), frame(2, 500, 20), frame(1, 0, 0), frame(3, 0, 1000)].join(",")}];
      const section = { type: "SECTION", name: "Pay a friend", children: frames }; frames.forEach((f) => { f.parent = section; });
      const figma = { currentPage: { name: "Page 1", selection: [section] }, on: (e, f) => { on[e] = f; }, openExternal: (u) => window.opened.push(u),
        clientStorage: { getAsync: async (k) => { await new Promise((r) => { box.onload = r; }); return kept[k]; }, setAsync: async (k, v) => { kept[k] = v; } },
        showUI: (html) => { box.srcdoc = html; }, ui: { postMessage: (m) => box.contentWindow.postMessage({ pluginMessage: m }, "*") } };
      addEventListener("message", (e) => figma.ui.onmessage(e.data.pluginMessage));
      ${read("code.js")}
    })()`);
    const ui = figmaPage.frameLocator("iframe");
    await ui.getByText("They are sent in this order").waitFor();
    expect(await ui.locator("li").allTextContents()).toEqual(["Frame 1", "Frame 2", "Frame 3", "Frame 4"]);
    expect(await ui.locator("li").evaluateAll((all) => all.map((li) => getComputedStyle(li, "::before").content))).toEqual(['"1"', '"2"', '"3"', '"4"']);
    await ui.getByLabel("Your Charcha code").fill("wrong-code-000000");
    // Chrome stops web pages from reaching this computer until the person allows it. The plugin must say what to do.
    await ui.getByRole("button", { name: "Send to Charcha" }).click();
    await ui.getByText(/Could not reach Charcha/).waitFor();
    await context.grantPermissions(["local-network-access"]);
    await ui.getByRole("button", { name: "Send to Charcha" }).click();
    await ui.getByText(/The code is not right/).waitFor();
    await ui.getByLabel("Your Charcha code").fill(code!);
    await ui.getByRole("button", { name: "Send to Charcha" }).click();
    await ui.getByText("Sent. Carry on in your browser.").waitFor();
    expect(await figmaPage.evaluate("[exported.slice(-4).map((x) => x[0]), kept.code]")).toEqual([[1, 2, 3, 4], code]);
    const [link] = (await figmaPage.evaluate("opened")) as string[];
    expect(link).toMatch(new RegExp(`^http://localhost:${port}/#/new/[0-9a-f]{16}$`));
    await page.goto(link);
    await page.getByText("4 screens came in from Figma.").waitFor();
    expect(await page.getByLabel("Study name").inputValue()).toBe("Pay a friend");
    expect(page.url()).toBe(`${base}#/new`);
    expect(errors).toEqual([]);
  });
  it("says so when screens from Figma are no longer there", async () => {
    const { page } = await open("#/new/0000000000000000");
    await page.getByText(/no longer here\. Send them from Figma again/).waitFor();
  });
  it("reads a funnel straight from Mixpanel and compares it", async () => {
    const steps = [900, 700, 650, 300, 280, 250].map((count, i) => ({ count, goal: `Step ${i + 1}` }));
    const fetcher = (async (url: URL) => new Response(JSON.stringify(String(url).includes("/list") ? [{ funnel_id: 7, name: "Sign-up" }] : { data: { "2026-11-01": { steps } } }))) as unknown as typeof fetch;
    const { page } = await open("#/new", { analytics: new Analytics({ MIXPANEL_SERVICE_USER: "u", MIXPANEL_SERVICE_SECRET: "s", MIXPANEL_PROJECT_ID: "1" }, fetcher) });
    await fill(page); await start(page);
    await page.getByRole("heading", { name: "Compare with real people" }).click({ timeout: 15_000 });
    await page.getByLabel("Where is the funnel?").selectOption("posthog");
    await page.getByText("PostHog is not connected yet.").waitFor();
    await page.getByLabel("Where is the funnel?").selectOption("mixpanel");
    await page.getByRole("button", { name: "Get the numbers" }).click();
    await page.getByText(/Found 6 steps/).waitFor();
    expect(await page.getByLabel("Real people who reached screen 4").inputValue()).toBe("300");
    await page.getByRole("button", { name: /^Compare/ }).click();
    await page.getByText(/Real people left most at screen 3/).waitFor();
  });
});
