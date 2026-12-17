// node render.mjs tall|wide [seconds...]  With seconds it saves stills; without, the whole video.
import { chromium } from "playwright-core"; import { spawn } from "node:child_process"; import { once } from "node:events";
// Needs the train clip as pictures: ffmpeg -i art/train-walk.mp4 -q:v 1 -start_number 0 .frames/%03d.jpg
const [format, ...stills] = process.argv.slice(2), here = import.meta.dirname, size = format === "wide" ? { width: 1920, height: 1080 } : { width: 1080, height: 1920 };
const browser = await chromium.launch({ channel: "chrome", args: ["--allow-file-access-from-files"] }), page = await browser.newPage({ viewport: size });
page.on("pageerror", (e) => { throw e; }); await page.goto(`file://${here}/trailer.html?format=${format}`);
await page.evaluate(() => Promise.all([...["600", "800"].map((w) => document.fonts.load(`${w} 40px Mukta`)), ...[...document.images].map((i) => i.decode())]));
const shot = async (t) => { await page.evaluate(async (x) => { frame(x); await document.querySelector("#end img").decode(); }, t); return page.screenshot({ type: "jpeg", quality: 95 }); };
if (stills.length) { const { writeFileSync } = await import("node:fs"); for (const s of stills) writeFileSync(`${process.env.OUT}/${format}-${s}.jpg`, await shot(Number(s))); }
else {
  const fps = 30, total = (await page.evaluate(() => DURATION)) * fps;
  const ff = spawn("ffmpeg", ["-y", "-loglevel", "error", "-f", "image2pipe", "-c:v", "mjpeg", "-framerate", fps, "-i", "-", "-i", `${here}/sound.wav`, "-vf", "scale=out_color_matrix=bt709:out_range=tv", "-c:v", "libx264", "-preset", "slow", "-crf", "17", "-pix_fmt", "yuv420p", "-colorspace", "bt709", "-color_primaries", "bt709", "-color_trc", "bt709", "-c:a", "aac", "-b:a", "192k", "-shortest", "-movflags", "+faststart", `${here}/charcha-trailer-final-${format}.mp4`], { stdio: ["pipe", "inherit", "inherit"] });
  for (let i = 0; i < total; i++) if (!ff.stdin.write(await shot(i / fps))) await once(ff.stdin, "drain");
  ff.stdin.end(); const [code] = await once(ff, "close"); console.log(format, total, "frames, ffmpeg", code);
}
await browser.close();
