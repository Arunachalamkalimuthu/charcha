/** Uses the page in a real browser, the way a researcher would. Skipped when Chrome is not installed. */
import type { AddressInfo } from "node:net";
import { chromium, type Browser, type Page } from "playwright-core";
import { afterAll, afterEach, describe, expect, it } from "vitest";
import { fakeTransport } from "../src/fake.js";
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
async function open(path = "", { transport = slow(5), runsDir = tempDir(), width = 1280 } = {}) {
  const server = await startServer({ port: 0, runsDir, connect: () => transport });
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
});
