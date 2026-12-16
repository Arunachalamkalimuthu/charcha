/** Builds the website from site/ into site-dist/. Each page starts with a JSON comment holding its title and description. */
import { cpSync, existsSync, mkdirSync, readdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import sharp from "sharp";

const OUT = "site-dist", URL_BASE = "https://arunachalamkalimuthu.github.io/charcha/";
const escape = (s: string) => s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/"/g, "&quot;");
interface Meta { title: string; description: string; date?: string; cover?: string; alt?: string }
const trial: { n: number; who: string; end: number; says: string }[] = JSON.parse(readFileSync("site/trial.json", "utf8"));

const pages = readdirSync("site/pages", { recursive: true, encoding: "utf8" }).filter((f) => f.endsWith(".html")).map((file) => {
  const text = readFileSync(join("site/pages", file), "utf8");
  const end = text.indexOf("-->");
  return { file, meta: JSON.parse(text.slice(4, end)) as Meta, body: text.slice(end + 3).trim() };
});
const posts = pages.filter((p) => p.meta.date).sort((a, b) => a.file.localeCompare(b.file));
const day = (d: string) => new Date(`${d}T12:00:00Z`).toLocaleDateString("en-GB", { day: "numeric", month: "long", year: "numeric" });

const SCREENS = ["Phone number", "One-time code", "ID check", "Bank account", "First payment"];
const people = (end: number) => trial.filter((p) => p.end === end)
  .map((p) => `<button class="person ${end === 6 ? "done" : "left"}" data-n="${p.n}" data-who="${escape(p.who)}" data-says="${escape(p.says)}" aria-label="Person ${p.n}, ${end === 6 ? "finished" : `stopped at screen ${end}`}. Read why">${p.n}</button>`).join("");
const line = (root: string) => `<ol class="line">${SCREENS.map((name, i) => {
  const gone = trial.filter((p) => p.end === i + 1).length, here = trial.filter((p) => p.end >= i + 1).length;
  return `<li class="stop${gone ? " worst" : ""}"><img src="${root}assets/screen-${i + 1}.webp" alt="${name} screen of the example app" width="360" height="720"><span class="track"><span class="mark">${i + 1}</span></span><div class="where"><strong>${name}</strong><span>${gone ? `${gone} of ${here} stopped` : `All ${here} went on`}</span><div class="people">${people(i + 1)}</div></div></li>`;
}).join("")}<li class="stop end"><span class="track"><span class="mark"></span></span><div class="where"><strong>Finished</strong><span>${trial.filter((p) => p.end === 6).length} of ${trial.length} people</span><div class="people">${people(6)}</div></div></li></ol>`;
const postList = (root: string, except = "") => `<ul class="posts">${posts.filter((p) => p.file !== except).map((p) => `<li><img src="${root}assets/${p.meta.cover}.webp" alt="" width="1600" height="800" loading="lazy"><div><a href="${root}${p.file}">${p.meta.title}</a><p>${p.meta.description}</p></div></li>`).join("")}</ul>`;

const questionsHeight = String((await sharp("site/assets/questions.webp").metadata()).height);
const layout = readFileSync("site/layout.html", "utf8");
if (existsSync(OUT)) rmSync(OUT, { recursive: true });
mkdirSync(OUT);
cpSync("site/assets", join(OUT, "assets"), { recursive: true });
for (const f of ["style.css", "site.js"]) cpSync(join("site", f), join(OUT, "assets", f));
writeFileSync(join(OUT, ".nojekyll"), "");
for (const { file, meta, body } of pages) {
  // The "not found" page is served at any address, so its links cannot be relative.
  const root = file === "404.html" ? "/charcha/" : "../".repeat(file.split("/").length - 1) || "./";
  const main = meta.date
    ? `<article class="post"><header><h1>${meta.title}</h1><p class="date"><time datetime="${meta.date}">${day(meta.date)}</time></p></header><img class="cover" src="${root}assets/${meta.cover}.webp" alt="${escape(meta.alt!)}" width="1600" height="800">${body}<footer class="more"><h2>More from the blog</h2>${postList(root, file)}</footer></article>`
    : body;
  const values: Record<string, string> = {
    title: escape(file === "index.html" ? meta.title : `${meta.title} | Charcha`), description: escape(meta.description), url: URL_BASE + (file === "index.html" ? "" : file),
    main: main.replace("{{questionsHeight}}", questionsHeight).replaceAll("{{line}}", () => line(root)).replaceAll("{{posts}}", () => postList(root)), page: file.startsWith("blog/") ? "blog" : file.replace(".html", ""), base: URL_BASE,
  };
  const html = layout.replace(/\{\{(\w+)\}\}/g, (all, key) => values[key] ?? all).replaceAll("{{root}}", root);
  const left = /\{\{\w+\}\}/.exec(html);
  if (left) throw new Error(`${file} uses an unknown ${left[0]}`);
  mkdirSync(dirname(join(OUT, file)), { recursive: true });
  writeFileSync(join(OUT, file), html);
}
writeFileSync(join(OUT, "sitemap.xml"), `<?xml version="1.0" encoding="UTF-8"?>\n<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">${pages.filter((p) => p.file !== "404.html").map((p) => `<url><loc>${URL_BASE}${p.file === "index.html" ? "" : p.file}</loc></url>`).join("")}</urlset>\n`);
console.log(`Built ${pages.length} pages in ${OUT}`);
