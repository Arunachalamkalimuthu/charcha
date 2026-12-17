const app = document.querySelector("#app");
const panel = document.querySelector("#panel");

/** Builds an element. Text is always added as text, so nothing from a study can run as code. */
function h(tag, props = {}, ...children) {
  const el = document.createElement(tag);
  for (const [key, value] of Object.entries(props)) {
    if (value === undefined || value === null || value === false) continue;
    if (key.startsWith("on")) el.addEventListener(key.slice(2), value);
    else if (key in el && !key.includes("-") && key !== "list") el[key] = value;
    else el.setAttribute(key, value === true ? "" : value);
  }
  el.append(...children.flat(Infinity).filter((c) => c !== undefined && c !== null && c !== false));
  return el;
}
async function api(path, body) {
  let res;
  try { res = await fetch(`/api/${path}`, body === undefined ? {} : { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(body) }); }
  catch { throw new Error("Charcha is not running. Start it again with: npm run ui"); }
  const data = await res.json();
  if (!res.ok) throw new Error(data.error);
  return data;
}
const money = (n) => `$${n.toFixed(2)}`;
const number = (n) => n.toLocaleString();
const percent = (n) => (n === null || n === undefined ? "Nobody here" : `${Math.round(n * 100)}%`);
const plural = (n, one, many = `${one}s`) => `${number(n)} ${n === 1 ? one : many}`;
const listOf = (items) => new Intl.ListFormat("en").format(items.map(String));
const MODEL_NAMES = {
  "claude-opus-5-5": "Claude Opus 5.5", "claude-sonnet-5-5": "Claude Sonnet 5.5, half the price of Opus", "claude-haiku-5-5": "Claude Haiku 5.5, cheapest",
  "gpt-6.2-sol": "GPT-6.2 Sol, everyday", "gpt-6.3-astra": "GPT-6.3 Astra, four times the price of Sol", "gpt-6-luna": "GPT-6 Luna, cheapest",
};
const CONNECTION_TEXT = {
  "claude-code": ["Claude Code login", "Uses the Claude Code allowance on this computer. Uses more per person than an API key.", "Install Claude Code and sign in, then reload this page."],
  "claude-api": ["Claude API key", "Billed to your Claude API account.", "Set ANTHROPIC_API_KEY, then start Charcha again."],
  codex: ["Codex login (ChatGPT)", "Uses the Codex allowance in your ChatGPT plan. Uses more per person than an API key.", "Install Codex and run codex login, then reload this page."],
  "openai-api": ["OpenAI API key", "Billed to your OpenAI API account, not your ChatGPT plan.", "Set OPENAI_API_KEY, then start Charcha again."],
  demo: ["Demo answers", "Free. The answers are canned and mean nothing.", ""],
};

// A file dropped beside the box would otherwise replace the page and lose the form.
for (const type of ["dragover", "drop"]) addEventListener(type, (e) => { if (e.dataTransfer?.types.includes("Files")) e.preventDefault(); });

/** The yellow signboard at the top of every page. */
const board = (...children) => h("div", { className: "board" }, h("div", { className: "wrap" }, children));

let leave = () => {}, visit = 0;
async function route() {
  leave(); leave = () => {};
  const mine = ++visit, current = () => mine === visit; // A page that loads late must not replace a newer one.
  if (panel.open) panel.close();
  const [, page, id] = location.hash.split("/");
  for (const a of document.querySelectorAll(".top nav a")) {
    if (a.hash === (page === "new" || page === "connect" ? `#/${page}` : page ? "" : "#/")) a.setAttribute("aria-current", "page"); else a.removeAttribute("aria-current");
  }
  try {
    if (page === "new") await newStudy(current, id);
    else if (page === "connect") await connect(current);
    else if (page === "study" && id) await study(decodeURIComponent(id), current);
    else await studies(current);
  } catch (error) { if (current()) app.replaceChildren(board(h("h1", {}, "This page could not open")), h("div", { className: "wrap body" }, h("p", { className: "alert" }, error.message))); }
  if (!current()) return;
  scrollTo(0, 0);
  app.focus({ preventScroll: true });
}
addEventListener("hashchange", route);

// ---------- Studies
const STATES = { done: "Finished", running: "Running", stopping: "Stopping", incomplete: "Incomplete" };
async function studies(current) {
  const all = await api("studies");
  if (!current()) return;
  document.title = "Studies, Charcha";
  let timer;
  leave = () => clearTimeout(timer);
  const again = (known) => { timer = setTimeout(async () => {
    const now = await api("studies").catch(() => known);
    if (!current()) return;
    if (JSON.stringify(now) !== JSON.stringify(known)) {
      const focused = document.activeElement?.getAttribute("href");
      drawStudies(now);
      if (focused) app.querySelector(`a[href="${CSS.escape(focused)}"]`)?.focus({ preventScroll: true });
    }
    if (now.some(isLive)) again(now);
  }, 2000); };
  drawStudies(all);
  if (all.some(isLive)) again(all);
}
const isLive = (s) => s.state === "running" || s.state === "stopping";
function drawStudies(all) {
  const result = (s) => {
    if (s.state !== "done") return "";
    if (!s.worst.length) return "Nobody got off";
    const x = s.line[s.worst[0] - 1];
    return s.worst.length === 1 ? `${x.stopped} of ${x.answered} got off at screen ${s.worst[0]}` : `Most got off at screens ${listOf(s.worst)}`;
  };
  app.replaceChildren(
    h("div", { className: "board hero" },
      h("div", { className: "wrap lead" }, h("h1", {}, "See where people get off, before you launch"),
        h("div", { className: "stack" }, h("p", {}, "Show your app screens to simulated people. Watch who carries on, who gives up and what they say to each other."), h("a", { className: "button main", href: "#/new" }, "New study"))),
      h("img", { className: "train", src: "/train.webp", alt: "", width: 2400, height: 900 })),
    h("section", { className: "wrap body" }, h("div", { className: "stack" }, h("h2", {}, "Your studies"),
      all.length > 0 && h("p", { className: "soft" }, "The line gets thinner as people get off. Orange marks the screen that lost the most.")),
      all.length ? h("ul", { className: "studies" }, all.map((s) => h("li", {}, h("a", { href: `#/study/${encodeURIComponent(s.id)}` },
        h("div", {}, h("h3", {}, s.title), h("div", { className: "soft" }, `${s.industry}, ${plural(s.planned, "person", "people")}`)),
        mini(s),
        h("div", {}, h("strong", {}, result(s)), h("div", { className: "soft" }, STATES[s.state], s.demo ? ", demo answers" : "", s.createdAt ? `, ${new Date(s.createdAt).toLocaleString(undefined, { day: "numeric", month: "short", hour: "numeric", minute: "2-digit" })}` : ""))))))
        : h("div", { className: "stack" }, h("p", {}, "No studies yet. Start one with your own screenshots, or use the example app and demo answers to look around for free."), h("a", { className: "button", href: "#/new" }, "Start your first study"))));
}
/** A study as a small line. Each stretch is as thick as the share of people still on board. The text beside it says the same. */
function mini(s) {
  return h("div", { className: "mini", "aria-hidden": "true" }, s.line.map((x, i) => {
    const left = x.answered ? (x.answered - x.stopped) / (s.planned || 1) : 0;
    return h("span", { className: `halt${s.worst.includes(i + 1) ? " worst" : ""}${x.answered ? "" : " empty"}` }, h("i", {}), h("b", { style: `height:${left ? 3 + Math.round(left * 13) : 2}px` }));
  }), h("span", { className: `halt last${s.line.at(-1)?.answered > s.line.at(-1)?.stopped ? "" : " empty"}` }, h("i", {})));
}

// ---------- New study
// ---------- Connect
const TOOL_NAMES = { mixpanel: "Mixpanel", amplitude: "Amplitude", posthog: "PostHog", "google-analytics": "Google Analytics" };
const TOOL_HELP = {
  mixpanel: "Make a service account in your organization's settings. For a project in Europe or India, also set MIXPANEL_REGION to eu or in.",
  amplitude: "Both keys are in the project's settings. For a project in Europe, also set AMPLITUDE_REGION to eu.",
  posthog: "Make a personal API key that may read queries. For Europe or your own server, also set POSTHOG_HOST, such as https://eu.posthog.com",
  "google-analytics": "Make a service account in Google Cloud, let it view the property, and turn on the Google Analytics Data API. The first value is the path to its key file.",
};
async function connect(current) {
  const { code, folder, tools } = await api("connect");
  if (!current()) return;
  document.title = "Connect, Charcha";
  const copy = (text, name) => { const b = h("button", { type: "button", "aria-label": `Copy ${name}`, onclick: async () => { try { await navigator.clipboard.writeText(text); b.textContent = "Copied"; } catch { b.textContent = "Select it and copy"; } setTimeout(() => { b.textContent = "Copy"; }, 2000); } }, "Copy"); return b; };
  const line = (text, name) => h("div", { className: "copy" }, h("code", {}, text), copy(text, name));
  const quoted = /^[\w./-]+$/.test(folder) ? folder : `"${folder}"`;
  app.replaceChildren(board(h("h1", {}, "Connect Charcha to your tools"), h("p", {}, "Bring screens in from Figma, real numbers from your analytics, and ask for studies from Claude or Codex.")),
    h("div", { className: "wrap body stack connect" },
      h("section", { className: "stack" }, h("h2", {}, "Figma"), h("p", {}, "Select the screens of a flow in Figma and send them straight into a new study."),
        h("ol", { className: "stack" },
          h("li", {}, "In the Figma desktop app, open the menu and choose Plugins, Development, Import plugin from manifest. Pick this file:", line(`${folder}/integrations/figma/manifest.json`, "the path of the Figma plugin")),
          h("li", {}, "Select 4 to 8 screens, run the Charcha plugin and paste this code the first time:", line(code, "your code")),
          h("li", {}, "Press Send to Charcha. A new study opens here with the screens in order.")),
        h("p", { className: "soft" }, "The code stops other websites from sending screens here. Keep it to yourself. If you use Figma in Chrome, allow it to reach apps on this device when Chrome asks.")),
      h("section", { className: "stack" }, h("h2", {}, "Analytics"), h("p", {}, "Compare a study with a real funnel. Put these values in a file named .env in the Charcha folder, then start Charcha again. This page never asks for a key. For any other tool, paste its table in the study."),
        h("ul", { className: "tools" }, tools.map((t) => h("li", {}, h("h3", {}, TOOL_NAMES[t.id]), t.missing.length
          ? [h("p", {}, "Not connected. Still needed:"), h("ul", {}, t.missing.map((k) => h("li", {}, h("code", {}, k)))), h("p", { className: "soft" }, TOOL_HELP[t.id])]
          : h("p", {}, h("strong", {}, "Keys are set."), " Choose it in a finished study, under Compare with real people."))))),
      h("section", { className: "stack" }, h("h2", {}, "Claude Code"), h("p", {}, "Run these two lines once. Then ask Claude: test these screens with Charcha."),
        line(`claude plugin marketplace add ${quoted}`, "the first Claude line"), line("claude plugin install charcha@charcha", "the second Claude line")),
      h("section", { className: "stack" }, h("h2", {}, "Codex"), h("p", {}, "Run these two lines once. Then ask Codex: test these screens with Charcha."),
        line(`codex plugin marketplace add ${quoted}`, "the first Codex line"), line("codex plugin add charcha@charcha", "the second Codex line"),
        h("p", { className: "soft" }, "Claude and Codex use the Charcha that is running here, so keep it open."))));
}

const FILTER_NAMES = { zones: "City or village", sex: "Sex", education: "Education", states: "Region", languages: "Language" };
const OTHER = "Another country";
let draft = null; // The form being filled in, kept while the researcher looks at other pages.
addEventListener("beforeunload", (e) => { if (draft?.worthKeeping()) e.preventDefault(); });
async function newStudy(current, sent) {
  draft ??= await buildForm();
  if (sent) {
    await draft.receive(sent);
    history.replaceState(null, "", "#/new"); // Going back or forward must not bring the screens in again.
  }
  if (!current()) return;
  document.title = "New study, Charcha";
  app.replaceChildren(...draft.nodes);
  draft.refresh();
}
async function buildForm() {
  const options = await api("options");
  let shots = [];
  const picked = Object.fromEntries(Object.keys(FILTER_NAMES).map((f) => [f, new Set()]));
  let timer, turn = 0;

  const shotList = h("ol", { className: "shots" });
  const fileInput = h("input", { type: "file", className: "sr", accept: "image/png,image/jpeg,image/webp", multiple: true, onchange: () => { add([...fileInput.files]); fileInput.value = ""; } });
  const shotError = h("p", { className: "alert", role: "alert" });
  async function add(files) {
    shotError.textContent = "";
    for (const file of files) {
      if (shots.length === 8) { shotError.textContent = "A study can have up to 8 screens."; break; }
      const url = URL.createObjectURL(file);
      const img = new Image();
      img.src = url;
      try { await img.decode(); } catch { shotError.textContent = `${file.name} is not an image this browser can open.`; continue; }
      shots.push({ file, url, size: [img.naturalWidth, img.naturalHeight], note: "" });
    }
    drawShots(); refresh();
  }
  function drawShots() {
    exampleButton.hidden = shots.length > 0; drop.classList.toggle("small", shots.length > 0);
    const move = (i, to) => {
      const [s] = shots.splice(i, 1); shots.splice(to, 0, s); drawShots();
      const buttons = [...shotList.children[to].querySelectorAll(".moves button")], wanted = buttons[to < i ? 0 : 1];
      (wanted.disabled ? buttons[to < i ? 1 : 0] : wanted).focus();
    };
    shotList.replaceChildren(...shots.map((s, i) => h("li", {},
      h("img", { src: s.url, alt: `Screen ${i + 1}` }), h("strong", {}, `Screen ${i + 1}`),
      h("input", { value: s.note, placeholder: "Note (optional)", "aria-label": `Note for screen ${i + 1}`, oninput: (e) => { s.note = e.target.value; } }),
      h("div", { className: "moves" },
        h("button", { type: "button", disabled: i === 0, "aria-label": `Move screen ${i + 1} earlier`, onclick: () => move(i, i - 1) }, "←"),
        h("button", { type: "button", disabled: i === shots.length - 1, "aria-label": `Move screen ${i + 1} later`, onclick: () => move(i, i + 1) }, "→"),
        h("button", { type: "button", "aria-label": `Remove screen ${i + 1}`, onclick: () => { URL.revokeObjectURL(s.url); shots.splice(i, 1); drawShots(); refresh(); } }, "Remove")))));
  }
  /** Screens sent from Figma take the place of any already here. The rest of the form stays. */
  async function receive(id) {
    let sent;
    try { sent = await api(`drafts/${encodeURIComponent(id)}`); } catch (e) { shotError.textContent = e.message; return; }
    const files = sent.screens.map((data, i) => new File([Uint8Array.from(atob(data), (c) => c.charCodeAt(0))], `Screen ${i + 1}`));
    const had = shots.length > 0;
    for (const s of shots.splice(0)) URL.revokeObjectURL(s.url);
    await add(files);
    if (sent.title && !title.value.trim()) title.value = sent.title;
    shotNews.textContent = `${plural(shots.length, "screen")} came in from Figma${had ? ", in place of the ones that were here" : ""}.`;
    refresh();
  }
  const shotNews = h("p", { role: "status" });
  const exampleButton = h("button", { type: "button", className: "plain", onclick: async () => {
    exampleButton.disabled = true; shotError.textContent = "";
    try {
      const files = await Promise.all([1, 2, 3, 4, 5].map(async (n) => {
        const res = await fetch(`/example/${n}.png`);
        if (!res.ok) throw new Error("The example could not be loaded. Start Charcha again, then retry.");
        return new File([await res.blob()], `${n}.png`, { type: "image/png" });
      }));
      await add(files);
      for (const [input, text] of [[title, "Example wallet"], [goal, "Sign up and send a first payment to a friend"], [industry, "digital payments"]]) if (!input.value.trim()) input.value = text;
    } catch (e) { shotError.textContent = e.message; }
    exampleButton.disabled = false;
  } }, "No screenshots ready? Use the example app");
  const drop = h("label", { className: "drop",
    ondragover: (e) => { e.preventDefault(); drop.classList.add("over"); }, ondragleave: () => drop.classList.remove("over"),
    ondrop: (e) => { e.preventDefault(); drop.classList.remove("over"); add([...e.dataTransfer.files]); } },
    h("strong", {}, "Drop 4 to 8 screenshots here, in order"), h("span", { className: "button" }, "Choose files"), fileInput);

  const title = h("input", { required: true, placeholder: "Wallet sign-up" });
  const industry = h("input", { required: true, placeholder: "digital payments" });
  const goal = h("input", { required: true, placeholder: "Sign up and send a first payment to a friend" });
  const minAge = h("input", { type: "number", min: 18, max: 100, value: 18, required: true, oninput: refresh });
  const maxAge = h("input", { type: "number", min: 18, max: 100, value: 45, required: true, oninput: refresh });
  const size = h("input", { type: "number", min: 1, max: 100, value: 20, required: true, oninput: refresh });
  const seed = h("input", { type: "number", step: 1, value: 1 });
  const model = h("select", { onchange: refresh });
  const drawModels = (id) => model.replaceChildren(...options.connections.find((c) => c.id === id).models.map((m) => h("option", { value: m }, MODEL_NAMES[m] ?? m)));
  const budget = h("input", { type: "number", min: 0.5, max: 1000, step: 0.5, value: 10, required: true, oninput: () => { budgetEdited = true; } });
  let budgetEdited = false;

  const chosen = options.connections.find((c) => c.ready).id;
  drawModels(chosen);
  const connection = () => form.querySelector("input[name=connection]:checked").value;

  const matchText = h("p", { role: "status" });
  const filters = {};
  let values = {};
  const readButton = h("button", { type: "button", className: "plain", hidden: true, onclick: () => {
    picked.education = new Set(values.education.map(([v]) => v).filter((v) => v !== "Illiterate"));
    drawFilter("education"); refresh();
  } }, "Leave out people who cannot read");
  function drawFilter(f) {
    const summary = h("summary", {});
    const label = () => { summary.textContent = `${FILTER_NAMES[f]}: ${picked[f].size ? (picked[f].size > 3 ? `${picked[f].size} chosen` : [...picked[f]].join(", ")) : "everyone"}`; };
    const box = h("details", { className: "filter", open: filters[f]?.open ?? false }, summary,
      h("div", { className: "choices" }, (values[f] ?? []).map(([value, count]) => h("label", {},
        h("input", { type: "checkbox", checked: picked[f].has(value), onchange: (e) => { e.target.checked ? picked[f].add(value) : picked[f].delete(value); label(); refresh(); } }),
        h("span", {}, value, " ", h("span", { className: "soft" }, number(count)))))));
    label();
    filters[f]?.replaceWith(box);
    filters[f] = box;
  }

  // Country: filters come from its data. Without data, the researcher describes the people instead.
  const country = h("select", { onchange: () => changeCountry() }, [...options.countries.map((c) => c.name), OTHER].map((c) => h("option", { value: c, selected: c === options.defaultCountry }, c)));
  const otherCountry = h("input", { placeholder: "United Arab Emirates", oninput: refresh });
  const otherField = h("label", { className: "field", hidden: true }, "Which country?", otherCountry);
  const filterBox = h("div", { className: "wide" });
  const dataNote = h("p", { className: "soft" });
  const countryName = () => (country.value === OTHER ? otherCountry.value.trim() : country.value);
  const hasData = () => country.value !== OTHER;
  async function changeCountry() {
    const now = country.value;
    const found = hasData() ? await api("filters", { country: now }) : {};
    if (country.value !== now) return; // Changed again while loading.
    values = found;
    FILTER_NAMES.states = options.countries.find((c) => c.name === now)?.region ?? "Region";
    for (const f of Object.keys(FILTER_NAMES)) picked[f] = new Set();
    Object.keys(FILTER_NAMES).forEach(drawFilter);
    filterBox.replaceChildren(...Object.keys(FILTER_NAMES).filter((f) => values[f]?.length > 1).map((f) => filters[f]));
    otherField.hidden = hasData();
    dataNote.textContent = hasData()
      ? "There is no data on income or smartphone use. Attitudes to money are invented for each person."
      : "There is no population data for other countries here. The AI invents everyone, so the mix of people will not match the real country.";
    refresh();
  }
  const chooseCountry = async (name) => {
    const known = options.countries.some((c) => c.name === name);
    country.value = known ? name : OTHER;
    if (!known) otherCountry.value = name;
    await changeCountry();
  };
  const whoText = h("textarea", { rows: 2, placeholder: "People who send money home every month" });

  // Questions that matter in this industry. The AI suggests them and the researcher changes them.
  let questions = [];
  const questionList = h("div", { className: "questions" });
  function drawQuestions() {
    questionList.replaceChildren(...questions.map((q, i) => {
      const answers = h("div", { className: "choices" });
      const drawAnswers = () => answers.replaceChildren(...q.answers.map((a) => h("label", {},
        h("input", { type: "checkbox", checked: a.on, onchange: (e) => { a.on = e.target.checked; } }), h("span", {}, a.text))));
      const extra = h("input", { value: q.typed ?? "", placeholder: "Add an answer", oninput: (e) => { q.typed = e.target.value; }, "aria-label": `Add an answer to question ${i + 1}`, onkeydown: (e) => { if (e.key === "Enter") { e.preventDefault(); addAnswer(); } } });
      const addAnswer = () => { keepTyped(q); extra.value = q.typed; drawAnswers(); extra.focus(); };
      drawAnswers();
      return h("fieldset", { className: "question" }, h("legend", { className: "sr" }, `Question ${i + 1}`),
        h("div", { className: "row" }, h("input", { value: q.question, placeholder: "Do they already use a similar app?", "aria-label": `Question ${i + 1}`, oninput: (e) => { q.question = e.target.value; } }),
          h("button", { type: "button", "aria-label": `Remove question ${i + 1}`, onclick: () => { questions.splice(i, 1); drawQuestions(); } }, "Remove")),
        answers, h("div", { className: "row" }, extra, h("button", { type: "button", onclick: addAnswer }, "Add")));
    }));
    addQuestion.hidden = questions.length >= 6;
  }
  /** Adds the answer still sitting in the box. One that is already listed is ticked instead. */
  function keepTyped(q) {
    const text = (q.typed ?? "").trim(), same = q.answers.find((a) => a.text === text);
    if (same) same.on = true;
    else if (text && q.answers.length < 8) q.answers.push({ text, on: true });
    else if (text) return;
    q.typed = "";
  }
  const addQuestion = h("button", { type: "button", onclick: () => { questions.push({ question: "", answers: [] }); drawQuestions(); questionList.querySelector(".question:last-child input").focus(); } }, "Add a question");
  const setQuestions = (list) => { questions = list.map((q) => ({ question: q.question, answers: q.answers.map((text) => ({ text, on: true })) })); drawQuestions(); };
  const chosenQuestions = () => questions.map((q) => ({ question: q.question.trim(), answers: q.answers.filter((a) => a.on).map((a) => a.text) })).filter((q) => q.question || q.answers.length);
  const questionProblem = () => {
    for (const [i, q] of questions.entries()) {
      const text = q.question.trim(), ticked = q.answers.some((a) => a.on);
      if (q.typed?.trim()) return `Question ${i + 1} already has 8 answers, the most it can have.`;
      if (text && !ticked) return `Question ${i + 1} needs at least one answer. Add one, or remove the question.`;
      if (!text && ticked) return `Question ${i + 1} has answers but no question. Write it, or remove it.`;
    }
  };

  const request = h("textarea", { rows: 2, "aria-label": "What do you want to find out?", placeholder: "I want to know why people in Brazil drop out when they buy pet insurance in our app" });
  const planNote = h("p", { role: "status" }), planError = h("p", { className: "alert", role: "alert" });
  async function plan(text, button, apply) {
    const label = button.textContent;
    planError.textContent = ""; suggestError.textContent = "";
    planButton.disabled = suggestButton.disabled = true; button.textContent = "Thinking";
    try { await apply(await api("plan", { request: text, model: model.value, connection: connection() })); }
    catch (e) { (button === planButton ? planError : suggestError).textContent = e.message; }
    planButton.disabled = suggestButton.disabled = false; button.textContent = label;
  }
  const planButton = h("button", { type: "button", className: "main", onclick: () => {
    if (request.value.trim().length < 3) { planError.textContent = "Say what you want to find out first."; request.focus(); return; }
    plan(request.value, planButton, async (p) => {
      title.value = p.title; industry.value = p.industry; goal.value = p.goal; minAge.value = p.minAge; maxAge.value = p.maxAge; whoText.value = p.who;
      setQuestions(p.questions);
      await chooseCountry(p.country);
      planNote.textContent = connection() === "demo" ? "Filled in with a canned example. Demo answers ignore what you typed." : "The form is filled in. Check it, change anything you like and add your screens.";
    });
  } }, "Set up my study");
  const suggestError = h("p", { className: "alert", role: "alert" });
  const suggestButton = h("button", { type: "button", onclick: () => {
    if (!industry.value.trim()) { suggestError.textContent = "Fill in the industry first."; industry.focus(); return; }
    plan(`Industry: ${industry.value}. Country: ${countryName() || "not chosen"}. The person is trying to: ${goal.value || "not said"}. Who takes part: ${whoText.value || "not said"}.`, suggestButton, (p) => setQuestions(p.questions));
  } }, "Suggest questions for this industry");
  const audience = () => ({ minAge: Number(minAge.value), maxAge: Number(maxAge.value), ...Object.fromEntries(Object.entries(picked).filter(([, s]) => s.size).map(([f, s]) => [f, [...s]])) });

  const costText = h("div", { className: "cost" }), costNote = h("p", {});
  const error = h("p", { className: "alert", role: "alert" });
  const startButton = h("button", { className: "main", type: "submit" }, "Start study");

  const between = (input, low, high) => input.value !== "" && Number.isInteger(Number(input.value)) && input.value >= low && input.value <= high;
  const ageProblem = () => (!between(minAge, 18, 100) || !between(maxAge, 18, 100) ? "Enter both ages as whole numbers from 18 to 100."
    : Number(minAge.value) > Number(maxAge.value) ? "\u201cYoungest\u201d cannot be older than \u201cOldest\u201d." : "");
  const sizeProblem = () => (between(size, 1, 100) ? "" : "Enter how many people you want, from 1 to 100.");

  let enough = true;
  /** Fills in each finished stop and lists what is still missing on the ticket. */
  function progress() {
    const named = [title, goal, industry].every((i) => i.value.trim()), who = !ageProblem() && enough && !!countryName();
    const done = { screens: shots.length >= 4, testing: named, people: who, matters: questions.length > 0 && !questionProblem(), answers: true };
    for (const [key, on] of Object.entries(done)) form.querySelector(`[data-step=${key}]`)?.classList.toggle("done", on);
    const missing = [shots.length < 4 && plural(4 - shots.length, "more screen"), !title.value.trim() && "a study name", !goal.value.trim() && "what the person is trying to do", !industry.value.trim() && "the industry", !who && "people who match"].filter(Boolean);
    needs.textContent = missing.length ? `Still needed: ${listOf(missing)}.` : "Ready to start.";
  }
  const needs = h("p", { className: "needs" });

  function refresh() {
    progress();
    const using = connection(), name = CONNECTION_TEXT[using][0];
    planWith.textContent = using === "demo" ? "Demo answers are on, so this fills in a canned example. " : `This uses your ${name}. `;
    clearTimeout(timer);
    timer = setTimeout(async () => {
      const mine = ++turn;
      try {
        const a = hasData() && !ageProblem() ? await api("audience", { country: countryName(), audience: audience() }) : null;
        if (mine !== turn) return;
        enough = !a || a.matches >= Number(size.value); progress();
        if (!a) { matchText.textContent = ageProblem(); readButton.hidden = true; } else {
        matchText.textContent = a.matches ? `${plural(a.matches, "person matches", "people match")}: ${a.rural === null ? "" : `${percent(a.rural)} rural, `}${percent(a.women)} women, from ${number(a.regions)} ${a.regions === 1 ? "region" : "regions"}.${a.cannotRead > 0.02 ? ` ${percent(a.cannotRead)} cannot read, which most apps need.` : ""}` : "Nobody matches. Widen the audience.";
        if (a.matches && !sizeProblem() && a.matches < Number(size.value)) matchText.textContent += ` You asked for ${size.value}. Widen the audience, or ask for fewer people.`;
        readButton.hidden = !(a.cannotRead > 0.02);
        }
      } catch (e) { if (mine !== turn) return; matchText.textContent = e.message; }
      if (sizeProblem()) { costText.textContent = "No estimate yet"; costNote.textContent = sizeProblem(); return; }
      if (shots.length < 4) { costText.textContent = "No estimate yet"; costNote.textContent = "Add at least 4 screens to see the rough cost."; return; }
      try {
        const kind = connection();
        const { costUsd } = await api("estimate", { panel: Number(size.value), model: model.value, connection: kind, images: shots.map((s) => s.size) });
        if (mine !== turn) return;
        if (!budgetEdited) budget.value = Math.max(1, Math.ceil(costUsd * 1.1));
        costText.textContent = kind === "demo" ? "Free" : `Up to ${money(costUsd)}`;
        costNote.textContent = kind === "demo" ? "No AI is used." : kind === "claude-code" || kind === "codex" ? "What this would cost at API prices. It comes out of your plan's allowance." : "A rough figure. You pay less when people stop early.";
      } catch (e) { if (mine !== turn) return; costText.textContent = "No estimate"; costNote.textContent = e.message; }
    }, 200);
  }

  const form = h("form", { onsubmit: async (e) => {
    e.preventDefault();
    error.textContent = "";
    if (shots.length < 4) { error.textContent = `Add ${plural(4 - shots.length, "more screen")} to start.`; return; }
    const blank = [[title, "Give the study a name."], [goal, "Say what the person is trying to do."], [industry, "Fill in the industry."]].find(([input]) => !input.value.trim());
    if (blank) { error.textContent = blank[1]; blank[0].focus(); return; }
    if (ageProblem()) { error.textContent = ageProblem(); minAge.focus(); return; }
    questions.forEach(keepTyped); drawQuestions();
    if (questionProblem()) { error.textContent = questionProblem(); return; }
    if (!countryName()) { error.textContent = "Say which country the people are from."; otherCountry.focus(); return; }
    startButton.disabled = true; startButton.textContent = "Starting";
    try {
      const screens = await Promise.all(shots.map(async (s) => ({ data: await base64(s.file), ...(s.note.trim() ? { note: s.note.trim() } : {}) })));
      const { id } = await api("studies", { title: title.value.trim(), industry: industry.value.trim(), goal: goal.value.trim(), country: countryName(), ...(whoText.value.trim() ? { who: whoText.value.trim() } : {}), questions: chosenQuestions(), screens, audience: audience(), panel: Number(size.value), seed: Number(seed.value || 1), model: model.value, connection: connection(), budgetUsd: Number(budget.value) });
      dropDraft();
      location.hash = `#/study/${id}`;
    } catch (e2) { error.textContent = e2.message; startButton.disabled = false; startButton.textContent = "Start study"; }
  } });
  const dropDraft = () => { clearTimeout(timer); shots.forEach((s) => URL.revokeObjectURL(s.url)); draft = null; };
  const planWith = h("span", {});
  const field = (label, input, help) => h("label", { className: "field" }, label, input, help && h("small", {}, help));
  const whoAnswers = h("section", { className: "step done", "data-step": "answers" }, h("h2", {}, "Who answers?"), h("div", { className: "choose" }, options.connections.map(({ id: value, ready }) => [value, ready, ...CONNECTION_TEXT[value]]).map(([value, ready, name, about, missing]) => h("label", { className: `radio${ready ? "" : " off"}` },
      h("input", { type: "radio", name: "connection", value, checked: value === chosen, disabled: !ready, onchange: () => { drawModels(value); refresh(); } }),
      h("span", {}, h("strong", {}, name), h("br"), h("span", { className: "soft" }, ready ? about : missing))))));
  const step = (key, name, ...content) => h("section", { className: "step", "data-step": key }, h("h2", {}, name), content);
  form.append(
    step("screens", "Add your screens", h("p", {}, "Put them in the order people see them. They are sent to the AI you choose below, so remove personal data first."), drop, exampleButton, shotNews, shotError, shotList),
    step("testing", "Say what you are testing", field("Study name", title), field("What is the person trying to do?", goal), field("Industry", industry, "Each person gets their own history with it, good or bad.")),
    step("people", "Choose who tries it",
      h("div", { className: "ages" }, field("Country", country), field("Youngest", minAge), field("Oldest", maxAge)), otherField,
      h("label", { className: "field" }, "Anything else about them (optional)", whoText, h("small", {}, "Shapes the people the AI creates. It does not filter the population data.")),
      filterBox, h("div", { className: "matches" }, matchText, readButton), dataNote),
    step("matters", "Add what matters in this industry (optional)",
      h("p", {}, "Untick answers you don't want. People are spread evenly over the rest, so these are not real shares."),
      questionList, h("div", { className: "row" }, suggestButton, addQuestion), suggestError),
    whoAnswers);
  const ticket = h("aside", { className: "ticket" }, h("div", { className: "stub" }, h("h2", {}, "Your ticket"), costText, costNote),
    h("div", { className: "fares" }, field("People", size, "1 to 100"), field("Model", model), field("Stop at this cost (US$)", budget, "Finished work is kept if it stops."),
      h("details", {}, h("summary", {}, "More options"), field("Panel number", seed, "The same number picks the same people.")), needs, startButton, error));
  startButton.setAttribute("form", "setup"); form.id = "setup";
  for (const input of [size, budget, seed]) input.setAttribute("form", "setup");
  drawQuestions();
  // Enter in a text box must not start a study, because that can cost money.
  const setup = h("div", { className: "setup", onkeydown: (e) => { if (e.key === "Enter" && e.target.matches("input:not([type=file])")) e.preventDefault(); } }, form, ticket);
  const clear = h("button", { type: "button", className: "plain", onclick: () => { if (confirm("Clear everything in this form?")) { dropDraft(); route(); } } }, "Clear the form");
  await changeCountry();
  form.addEventListener("input", progress);
  const ask = board(h("h1", {}, "What do you want to find out?"), h("p", {}, "Say it in your own words, for any industry or country, and the AI fills in the form. Or fill it in yourself below."), request,
    h("div", { className: "row" }, planButton, h("p", {}, planWith, h("button", { type: "button", className: "plain", onclick: () => { whoAnswers.scrollIntoView({ block: "center" }); form.querySelector("input[name=connection]:checked").focus({ preventScroll: true }); } }, "Change who answers"))), planNote, planError);
  ask.classList.add("ask");
  return { nodes: [ask, h("div", { className: "wrap body" }, setup, clear)], refresh, receive, worthKeeping: () => shots.length > 0 };
}
const base64 = (file) => new Promise((resolve, reject) => {
  const reader = new FileReader();
  reader.onload = () => resolve(reader.result.split(",")[1]);
  reader.onerror = () => reject(new Error(`Could not read ${file.name}`));
  reader.readAsDataURL(file);
});

// ---------- One study
const STAGES = { people: "Creating the people", walk: "People are going through the screens", debate: "People are debating", report: "Writing up what they said" };
async function study(id, current) {
  let last = "", timer;
  const open = current;
  const url = `studies/${encodeURIComponent(id)}`;
  leave = () => clearTimeout(timer);
  async function update(given) {
    const data = given ?? await api(url);
    if (!open()) return;
    lost.remove();
    const text = JSON.stringify(data);
    if (text !== last) { last = text; draw(data); }
    clearTimeout(timer);
    if (data.state === "running" || data.state === "stopping") watch(1200);
  }
  /** Keeps trying, so the page catches up after Charcha was closed and started again. */
  const watch = (ms) => { timer = setTimeout(() => update().catch((e) => { if (!open()) return; lost.textContent = `${e.message} This page will catch up by itself.`; app.querySelector(".body").prepend(lost); watch(2500); }), ms); };
  const lost = h("p", { className: "alert", role: "alert" });
  const failed = (error) => { if (open()) app.querySelector(".body").prepend(h("p", { className: "alert", role: "alert" }, error.message)); };

  function draw(s) {
    document.title = `${s.title}, Charcha`;
    const before = new Map([...app.querySelectorAll(".line .person")].map((el) => [el.dataset.p, el.getBoundingClientRect()]));
    const focused = document.activeElement?.closest?.(".line .person")?.dataset.p, kept = document.activeElement?.closest?.("[data-keep]")?.dataset.keep;
    const opened = new Map([...app.querySelectorAll("details[data-keep]")].map((d) => [d.dataset.keep, d.open]));
    const scrolled = app.querySelector(".scroll")?.scrollLeft ?? 0;
    app.replaceChildren(...page(s));
    app.querySelector(".scroll").scrollLeft = scrolled;
    for (const d of app.querySelectorAll("details[data-keep]")) if (opened.has(d.dataset.keep)) d.open = opened.get(d.dataset.keep);
    if (kept) { const el = app.querySelector(`[data-keep="${kept}"]`); (el?.querySelector("summary") ?? el)?.focus({ preventScroll: true }); }
    if (focused) app.querySelector(`.line [data-p="${focused}"]`)?.focus({ preventScroll: true });
    if (before.size && !matchMedia("(prefers-reduced-motion: reduce)").matches) {
      for (const el of app.querySelectorAll(".line .person")) {
        const from = before.get(el.dataset.p), to = el.getBoundingClientRect();
        if (from && (Math.abs(from.x - to.x) > 2 || Math.abs(from.y - to.y) > 2)) el.animate([{ transform: `translate(${from.x - to.x}px, ${from.y - to.y}px)` }, { transform: "none" }], { duration: 650, easing: "cubic-bezier(.3,.7,.2,1)" });
      }
    }
  }

  function page(s) {
    const live = s.state === "running" || s.state === "stopping";
    const act = (path, body) => async (e) => { e.target.disabled = true; try { await update(await api(`${url}/${path}`, body?.() ?? {})); } catch (error) { failed(error); e.target.disabled = false; } };
    const limit = h("input", { type: "number", min: 0.5, step: 0.5, value: Math.max(s.budgetUsd ?? 10, Math.ceil(s.costUsd) + 5), style: "width:7rem", "aria-label": "New cost limit in US dollars" });
    const head = board(h("div", { className: "notice" }, s.demo ? "Demo answers. They are canned and mean nothing." : "Simulated audience, not survey data"),
      h("h1", {}, s.title), h("p", { className: "goal" }, s.goal),
      h("dl", { className: "facts" }, [["Country", s.country], ["Industry", s.industry], ["People", s.planned], ["Model", (MODEL_NAMES[s.model] ?? s.model).split(",")[0]], ["AI tokens used", s.tokens ? number(s.tokens) : s.demo ? "0" : "Not recorded"], ["Cost at API prices", money(s.costUsd)], ...(s.budgetUsd ? [["Limit", money(s.budgetUsd)]] : [])].map(([k, v]) => h("div", {}, h("dt", {}, k), h("dd", {}, v)))),
      live && h("div", { className: "row status" }, h("strong", { role: "status" }, s.state === "stopping" ? "Stopping after the answers already on their way" : STAGES[s.stage]), s.state === "running" && h("button", { "data-keep": "stop", onclick: act("stop") }, "Stop study")),
      s.state === "incomplete" && h("div", { className: "row status" }, h("strong", {}, s.error ?? "This study ended before it was finished."),
        s.canResume && [h("label", { className: "row" }, "Stop at US$", limit), h("button", { className: "main", onclick: act("resume", () => ({ budgetUsd: Number(limit.value) })) }, "Continue study")]));
    const asks = !live && s.summary?.askRealPeople.length > 0 && h("section", { className: "stack asks" }, h("h2", {}, "Ask real people"), h("p", {}, "The people here are invented. These questions are for real ones."), h("ul", {}, s.summary.askRealPeople.map((q) => h("li", {}, q))));
    return [head, h("div", { className: "wrap body" }, [
      lineSection(s),
      !live && s.summary && h("div", { className: asks ? "pair" : "" }, fixes(s), asks),
      s.state === "done" && byAnswer(s),
      (s.debates.length > 0 || !live) && debates(s),
      s.people.length > 0 && everyone(s),
      s.state === "done" && compare(s, update),
      s.state === "done" && h("p", {}, h("a", { href: `/api/${url}/report.md`, target: "_blank" }, "Open the full text report")),
    ].filter(Boolean))];
  }
  await update();
}

/** Where a person is now, and whether they carried on, stopped or gave no answer. */
function place(s, label) {
  const lost = s.walk.noAnswer.find((n) => n.label === label);
  if (lost) return { screen: lost.screen, kind: "lost" };
  const steps = s.walk.steps.filter((x) => x.label === label);
  const left = steps.find((x) => x.decision !== "continue");
  if (left) return { screen: left.screen, kind: left.decision === "lost" ? "astray" : "off" };
  return steps.length === s.screens.length ? { screen: s.screens.length + 1, kind: "on" } : { screen: steps.length + 1, kind: "waiting" };
}
const KIND_TEXT = { on: "finished", off: "gave up here", astray: "got lost here", lost: "no answer", waiting: "deciding", plain: "" };
const who = (label, kind) => [`Person ${Number(label.slice(1))}`, KIND_TEXT[kind]].filter(Boolean).join(", ");
const marker = (s, label, kind = place(s, label).kind) => h("button", { className: `person ${kind}`, "data-p": label, "aria-label": who(label, kind), title: who(label, kind), onclick: () => showPerson(s, label) }, String(Number(label.slice(1))));

function lineSection(s) {
  const at = new Map(s.people.map((p) => [p.label, place(s, p.label)]));
  const here = (n) => s.people.filter((p) => at.get(p.label).screen === n);
  const deciding = (n) => here(n).filter((p) => at.get(p.label).kind === "waiting").length;
  const losses = s.screens.map((x) => (x.answered ? x.stopped / x.answered : 0));
  const worst = Math.max(...losses, 0);
  const sameNote = s.notes.length > 1 && s.notes.every((n) => n && n === s.notes[0]) && s.notes[0];
  const stopAt = (x, i) => h("li", { className: `stop${worst > 0 && losses[i] === worst ? " worst" : ""}` },
    h("button", { className: `shot${s.hasImages ? "" : " none"}`, onclick: () => showScreen(s, x.screen), "aria-label": `Open screen ${x.screen} and every decision made there` }, s.hasImages ? h("img", { src: `/api/studies/${encodeURIComponent(s.id)}/screens/${x.screen}`, alt: "" }) : h("span", {}, `Open screen ${x.screen}`)),
    h("div", { className: "track" }, h("span", { className: "mark" }, x.screen)),
    h("div", {}, !sameNote && s.notes[i] && h("div", { className: "soft" }, s.notes[i]), x.answered ? h("div", {}, h("strong", {}, x.stopped ? `${x.stopped} of ${x.answered} got off` : x.answered === 1 ? "1 went on" : `All ${x.answered} went on`), x.lost > 0 && h("div", {}, x.lost === x.stopped ? (x.lost === 1 ? "Got lost" : "All got lost") : `${x.lost} got lost, ${x.stopped - x.lost} gave up`), x.recovered > 0 && h("div", { className: "soft" }, `${x.recovered} tapped the wrong thing first`)) : h("div", { className: "soft" }, deciding(x.screen) ? `${deciding(x.screen)} ${isLive(s) ? "deciding" : "had not decided"}` : isLive(s) ? "Nobody here yet" : "Nobody got here"), x.noAnswer > 0 && h("div", { className: "soft" }, `${x.noAnswer} gave no answer`)),
    h("div", { className: "people" }, here(x.screen).map((p) => marker(s, p.label, at.get(p.label).kind))));
  const end = here(s.screens.length + 1);
  const top = s.screens.filter((x, i) => worst > 0 && losses[i] === worst);
  const heading = s.state !== "done" ? "Where people got off" : !top.length ? "Nobody got off" : top.length === 1 ? `${top[0].stopped} of ${top[0].answered} got off at screen ${top[0].screen}` : `Most got off at screens ${listOf(top.map((x) => x.screen))}`;
  return h("section", { className: "stack result" }, h("h2", {}, heading),
    h("p", {}, "Each number is one person. Select a person to see what they decided at every screen and why, or a screen to see everyone's decision there. Someone who taps the wrong thing twice got lost."),
    sameNote && h("p", { className: "soft" }, `Told to everyone: ${sameNote}`),
    s.walk.unchecked?.length > 0 && h("p", { className: "alert" }, `Taps could not be checked on screen ${listOf(s.walk.unchecked)}, so people may have got lost there without being counted.`),
    h("div", { className: "key" }, [["on", "Finished"], ["off", "Gave up"], ["astray", "Got lost"], ["waiting", "Deciding"], ["lost", "No answer"]].map(([k, t]) => h("span", {}, h("i", { className: `person ${k}` }), t))),
    h("div", { className: "scroll", style: "width:100%" }, h("ol", { className: "line" }, s.screens.map(stopAt),
      h("li", { className: "stop" }, h("div", { className: "end-note" }, "Finished"), h("div", { className: "track" }, h("span", { className: "mark" })), h("strong", {}, plural(end.length, "person", "people")), h("div", { className: "people" }, end.map((p) => marker(s, p.label, "on")))))));
}

function fixes(s) {
  const byId = new Map(s.walk.steps.map((x) => [x.commentId, x]));
  return h("section", { className: "stack" }, h("h2", {}, "What to fix"), s.summary.findings.length ? h("ol", { className: "fixes" }, s.summary.findings.map((f, i) => h("li", {}, h("div", { className: "stack" },
    h("h3", {}, `Screen ${f.screen}: ${f.problem}`), h("p", {}, f.fix),
    h("details", { "data-keep": `fix-${i}` }, h("summary", {}, `See the ${plural(f.commentIds.length, "comment")} behind this`), h("ul", { className: "quotes" }, f.commentIds.map((c) => quote(s, byId.get(c)))))))))
    : h("p", {}, "No problems were backed by comments."));
}
const OFF = { stop: "off", lost: "astray" };
const extras = (step) => [step.triedFirst && h("p", {}, h("strong", {}, "Tapped first, the wrong way: "), step.triedFirst), step.tap && step.decision !== "stop" && h("p", {}, h("strong", {}, step.decision === "lost" ? "Then tapped, also the wrong way: " : step.triedFirst ? "Then tapped: " : "Tapped: "), step.tap), step.confusing.length > 0 && h("p", { className: "soft" }, `Confusing: ${step.confusing.join("; ")}`), step.worries.length > 0 && h("p", { className: "soft" }, `Worried about: ${step.worries.join("; ")}`)];
const quote = (s, step) => h("li", {}, marker(s, step.label, OFF[step.decision] ?? "plain"), h("div", {}, h("p", {}, step.reason), extras(step)));

const byNumber = (a, b) => a.slice(1) - b.slice(1);
const votes = (d, side) => Object.keys(d.after).filter((l) => d.after[l] === side && d.before[l]).sort(byNumber);
const changed = (d) => Object.keys(d.after).filter((l) => d.before[l] && d.before[l] !== d.after[l]).sort(byNumber);
function debates(s) {
  return h("section", { className: "stack" }, h("h2", {}, "The debate"), s.debates.length ? s.debates.map((d) => {
    const done = Object.keys(d.after).length > 0, moved = changed(d), unsure = votes(d, "unsure");
    const side = (key, text) => h("div", {}, h("strong", {}, text), done && h("div", { className: "people" }, votes(d, key).map((l) => marker(s, l, "plain"))), done && h("span", { className: "soft" }, plural(votes(d, key).length, "person", "people"), " at the end"));
    return h("article", { className: "debate" }, h("h3", {}, `Screen ${d.screen}: ${d.question}`), h("div", { className: "sides" }, side("A", d.sideA), side("B", d.sideB)),
      done && h("p", {}, moved.length ? `${moved.length} of ${votes(d, "A").length + votes(d, "B").length + unsure.length} changed their mind: person ${listOf(moved.map((l) => Number(l.slice(1))))}.` : "Nobody changed their mind.", unsure.length ? ` ${plural(unsure.length, "person was", "people were")} unsure at the end.` : ""),
      h("details", { open: !done, "data-keep": `debate-${d.screen}` }, h("summary", {}, "Read what they said"), h("ul", { className: "quotes" }, d.transcript.map((t) => h("li", {}, marker(s, t.label, "plain"), h("p", {}, t.says))))));
  }) : h("p", {}, "No debate took place. People did not clearly disagree, or too few reached the screen."));
}

function compare(s, update) {
  const c = s.comparison;
  const inputs = [...s.screens.map((x, i) => h("input", { type: "number", min: 0, step: 1, required: true, value: c?.reached[i] ?? "", "aria-label": `Real people who reached screen ${x.screen}` })), h("input", { type: "number", min: 0, step: 1, required: true, value: c?.finished ?? "", "aria-label": "Real people who finished" })];
  const error = h("p", { className: "alert", role: "alert" });
  // A funnel copied or downloaded from an analytics tool, which every tool allows.
  const paste = h("textarea", { rows: 4, placeholder: "Step\tUsers\nOpen app\t1200\nEnter code\t910", oninput: () => read(paste.value) });
  const said = h("p", { role: "status" }), matches = h("div", { className: "step-picks" });
  let asked = 0;
  const read = async (text) => {
    const turn = ++asked;
    if (!text.trim()) { said.textContent = ""; matches.replaceChildren(); return; }
    let found;
    try { found = await api("funnel", { text }); } catch (err) { if (turn === asked) { said.textContent = err.message; matches.replaceChildren(); } return; }
    if (turn === asked) match(found);
  };
  const match = ({ steps, column }) => {
    const exact = steps.length === inputs.length;
    said.textContent = `Found ${steps.length} steps${column ? `, using the numbers under “${column}”` : ""}. ${exact ? "Check that each one is next to the right screen." : `This study has ${s.screens.length} screens and a finish, so choose the step for each.`}`;
    const label = (i) => (i < s.screens.length ? `Reached screen ${s.screens[i].screen}` : "Finished");
    matches.replaceChildren(...inputs.map((input, i) => {
      const pick = h("select", { "aria-label": label(i), onchange: () => { input.value = pick.value === "" ? "" : steps[pick.value].count; } }, h("option", { value: "" }, "Choose a step"), steps.map((x, k) => h("option", { value: k }, `${x.name} (${x.count.toLocaleString("en")})`)));
      pick.value = exact ? String(i) : "";
      input.value = exact ? steps[i].count : "";
      return h("label", {}, label(i), pick);
    }));
  };
  // Or read straight from the tool, with keys set on this computer.
  const day = (back) => { const d = new Date(Date.now() - back * 86_400_000); return new Date(d - d.getTimezoneOffset() * 60_000).toISOString().slice(0, 10); };
  const from = h("input", { type: "date", value: day(30) }), to = h("input", { type: "date", value: day(1) });
  const saved = h("select", {}), chart = h("input", { placeholder: "https://app.amplitude.com/analytics/…/chart/abc123" }), events = h("textarea", { rows: 4, placeholder: "app_open\nsign_up\nfirst_payment" });
  const direct = h("div", { className: "stack", hidden: true }), byHand = h("div", { className: "stack" });
  const source = h("select", { onchange: () => choose() }, h("option", { value: "" }, "Paste a table or add a file"), Object.entries(TOOL_NAMES).map(([id, name]) => h("option", { value: id }, name)));
  async function choose() {
    const id = source.value, turn = ++asked, name = TOOL_NAMES[id], now = () => turn === asked;
    byHand.hidden = !!id; direct.hidden = !id; said.textContent = ""; matches.replaceChildren(); direct.replaceChildren();
    if (!id) { read(paste.value); return; }
    try {
      const { missing } = (await api("connect")).tools.find((t) => t.id === id);
      if (!now()) return;
      if (missing.length) { direct.replaceChildren(h("p", {}, `${name} is not connected yet. `, h("a", { href: "#/connect" }, "See how to connect it"), ".")); return; }
      if (id === "mixpanel") {
        said.textContent = "Getting your funnels";
        const list = await api("analytics/mixpanel");
        if (!now()) return;
        said.textContent = list.length ? "" : "This Mixpanel project has no saved funnels.";
        if (!list.length) return;
        saved.replaceChildren(...list.map((f) => h("option", { value: f.id }, f.name)));
      }
    } catch (e) { if (now()) said.textContent = e.message; return; }
    const get = h("button", { type: "button", onclick: async () => {
      const mine = ++asked;
      get.disabled = true; matches.replaceChildren(); said.textContent = `Reading from ${name}`;
      try {
        const found = await api(`analytics/${id}`, { from: from.value, to: to.value, ...(id === "mixpanel" ? { funnel: saved.value } : id === "amplitude" ? { funnel: chart.value } : { events: events.value.split("\n").map((x) => x.trim()).filter(Boolean) }) });
        if (mine === asked) match(found);
      } catch (e) { if (mine === asked) said.textContent = e.message; }
      get.disabled = false;
    } }, "Get the numbers");
    direct.replaceChildren(
      id === "mixpanel" ? h("label", {}, "Funnel", saved) : id === "amplitude" ? h("label", {}, "Link to the funnel chart", chart) : h("label", {}, "Event names, one per line, in order", events),
      id === "amplitude" ? h("p", {}, "Uses the dates set on the chart.") : h("div", { className: "dates" }, h("label", {}, "From", from), h("label", {}, "To", to)), get);
  }
  const load = async (file) => { if (file) { paste.value = await file.text(); await read(paste.value); } };
  const file = h("input", { type: "file", accept: ".csv,.tsv,.txt,text/csv", "aria-label": "Funnel file", onchange: () => load(file.files[0]) });
  const funnel = h("div", { className: "stack funnel", ondragover: (e) => e.preventDefault(), ondrop: (e) => { if (e.dataTransfer.files[0]) { e.preventDefault(); load(e.dataTransfer.files[0]); } } },
    h("h3", {}, "Bring in a funnel from your analytics tool"),
    h("p", {}, "The numbers are read on this computer and not sent to an AI."),
    h("label", {}, "Where is the funnel?", source), direct, byHand, said, matches);
  byHand.append(h("p", {}, "Copy the funnel's table and paste it here, or add the CSV file you downloaded. This works with any tool."), h("label", {}, "Funnel table", paste), file);
  const bars = (i) => h("div", { className: "bars" }, [["", "Simulated", c.simulated[i]], ["real", "Real", c.real[i]]].map(([k, name, v]) => h("div", { className: `bar ${k}`, style: `width:${(v ?? 0) * 100}%`, title: `${name}: ${percent(v)} lost on screen ${i + 1}` })));
  const name = (w) => (w.length ? `screen ${listOf(w)}` : "no screen");
  return h("section", {}, h("details", { className: "more", open: !!c, "data-keep": "compare" }, h("summary", {}, h("h2", {}, "Compare with real people")), h("div", { className: "stack" },
    h("p", {}, "See if real people leave where the simulated ones did. The simulated people never see these numbers."),
    funnel, h("h3", {}, "Check or type the numbers"),
    c && h("p", {}, h("strong", {}, `Real people left most at ${name(c.worstReal)}. The simulation said ${name(c.worstSimulated)}.`)),
    c && h("div", { className: "key" }, h("span", {}, h("i", { className: "swatch" }), "Simulated"), h("span", {}, h("i", { className: "swatch real" }), "Real")),
    h("form", { className: "scroll", style: "width:100%", onsubmit: async (e) => {
      e.preventDefault();
      error.textContent = "";
      const values = inputs.map((i) => Number(i.value));
      try { await update(await api(`studies/${encodeURIComponent(s.id)}/real`, { reached: values.slice(0, -1), finished: values.at(-1) })); } catch (err) { error.textContent = err.message; }
    } }, h("table", { className: "compare" },
      h("thead", {}, h("tr", {}, h("th", { scope: "col" }, "Screen"), h("th", { scope: "col" }, "Real people who reached it"), c && [h("th", { scope: "col" }, "Share lost here"), h("th", { scope: "col" }, "Simulated"), h("th", { scope: "col" }, "Real")])),
      h("tbody", {}, s.screens.map((x, i) => h("tr", {}, h("th", { scope: "row" }, x.screen), h("td", {}, inputs[i]), c && [h("td", {}, bars(i)), h("td", { className: "num" }, percent(c.simulated[i])), h("td", { className: "num" }, percent(c.real[i]))])),
        h("tr", {}, h("th", { scope: "row" }, "Finished"), h("td", {}, inputs.at(-1)), c && h("td", { colSpan: 3 })))),
      h("button", { type: "submit", style: "margin-top:1rem" }, c ? "Update comparison" : "Compare")), error)));
}

/** How many people stopped, for each answer to the study's own questions. */
function byAnswer(s) {
  const asked = [...new Set(s.people.flatMap((p) => (p.answers ?? []).map((a) => a.question)))];
  if (!asked.length) return null;
  const group = (question) => {
    const answers = new Map();
    for (const p of s.people) {
      const given = p.answers.find((a) => a.question === question)?.answer;
      const kind = place(s, p.label).kind;
      const row = answers.get(given) ?? { stopped: 0, all: 0 };
      if (kind === "on" || kind === "off" || kind === "astray") { row.all++; if (kind !== "on") row.stopped++; }
      answers.set(given, row);
    }
    const order = s.questions.find((q) => q.question === question)?.answers ?? [];
    return [...answers].sort((a, b) => order.indexOf(a[0]) - order.indexOf(b[0]));
  };
  return h("section", { className: "stack" }, h("h2", {}, "Who got off"),
    h("p", {}, "These groups are small and simulated, so look at the reasons rather than the size of the gaps."),
    h("div", { className: "answer-groups" }, asked.map((q) => h("table", { className: "answers" }, h("caption", {}, q), h("tbody", {}, group(q).map(([answer, r]) => h("tr", {}, h("th", { scope: "row" }, answer), h("td", {}, r.all ? `${r.stopped} of ${r.all} stopped` : "No result"))))))));
}

const sketch = (p) => `${p.age}, ${p.sex.toLowerCase()}, ${p.occupation === "No Occupation / Retired / Homemaker" ? "not in paid work" : p.occupation}, ${[p.district, p.state].filter(Boolean).join(", ")}`;
const everyone = (s) => h("section", { className: "stack" }, h("h2", {}, "The people"), h("p", {}, s.peopleSource),
  h("details", { className: "wide", "data-keep": "people" }, h("summary", {}, `Show all ${s.people.length}`), h("ul", { className: "quotes cast" }, s.people.map((p) => h("li", {}, marker(s, p.label), h("div", {}, h("strong", {}, sketch(p)), h("p", {}, p.personality)))))));

// ---------- Side panel
function show(title, ...content) {
  panel.replaceChildren(h("div", { className: "head" }, h("h2", { id: "panel-title" }, title), h("button", { onclick: () => panel.close() }, "Close")), ...content.flat(Infinity).filter(Boolean));
  if (!panel.open) panel.showModal();
  panel.scrollTop = 0;
}
panel.addEventListener("click", (e) => { if (e.target === panel) panel.close(); });
const verdict = (step) => h("span", { className: `said ${step.decision === "continue" ? "on" : "off"}` }, { stop: "Gave up", lost: "Got lost", continue: "Carried on" }[step.decision], ` (${step.confidence} confidence)`);

function showPerson(s, label) {
  const p = s.people.find((x) => x.label === label);
  const steps = s.walk.steps.filter((x) => x.label === label).sort((a, b) => a.screen - b.screen);
  const about = [["Personality", p.personality], ["Phone and apps", p.phoneHabits], ["Money", p.moneyAttitude], ["Trust", p.trust], ["Past with this industry", p.industryHistory], ["Today", p.today]].filter(([, v]) => v);
  const sideText = (d, v) => (v === "A" ? d.sideA : v === "B" ? d.sideB : "Unsure");
  const took = s.debates.filter((d) => d.before[label]);
  show(`Person ${Number(label.slice(1))}`, h("p", {}, h("strong", {}, sketch(p)), `. ${p.maritalStatus}. ${p.language ? `Speaks ${p.language}. ` : ""}${p.education}.`), p.answers?.length > 0 && h("ul", { className: "facts" }, p.answers.map((a) => h("li", {}, a.question, " ", h("strong", {}, a.answer)))),
    h("h3", { style: "margin:1.5rem 0 .5rem" }, "Their decisions"),
    h("ul", { className: "history" }, steps.map((x) => h("li", {}, h("div", {}, h("strong", {}, `Screen ${x.screen}: `), verdict(x)), h("p", {}, x.reason), extras(x))), !steps.length && h("li", {}, "Nothing yet."),
      took.map((d) => h("li", {}, h("strong", {}, `Debate: ${d.question}`), h("p", {}, d.after[label] === undefined ? `Started with: ${sideText(d, d.before[label])}` : d.after[label] === d.before[label] ? `Kept their view: ${sideText(d, d.after[label])}` : `Changed their mind from "${sideText(d, d.before[label])}" to "${sideText(d, d.after[label])}"`), d.transcript.filter((t) => t.label === label).map((t) => h("p", { className: "soft" }, `Said: ${t.says}`))))),
    h("h3", { style: "margin:1.5rem 0 .5rem" }, "Who they are (invented)"), h("ul", { className: "history" }, about.map(([k, v]) => h("li", {}, h("strong", {}, k), h("p", {}, v)))));
}
function showScreen(s, n) {
  const steps = s.walk.steps.filter((x) => x.screen === n).sort((a, b) => (a.decision === b.decision ? a.label.localeCompare(b.label, "en", { numeric: true }) : ["stop", "lost", "continue"].indexOf(a.decision) - ["stop", "lost", "continue"].indexOf(b.decision)));
  show(`Screen ${n}`, s.hasImages && h("img", { className: "big", src: `/api/studies/${encodeURIComponent(s.id)}/screens/${n}`, alt: `Screen ${n}` }),
    h("h3", { style: "margin:1.5rem 0 .25rem" }, "Everyone's decision here"), steps.length ? h("ul", { className: "quotes" }, steps.map((x) => quote(s, x))) : h("p", {}, "Nobody has decided yet."));
}

route();
