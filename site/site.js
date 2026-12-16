// Marks the current page in the menu.
document.querySelector(`nav a[data-for="${document.body.dataset.page}"]`)?.classList.add("here");
document.querySelector("nav a.here")?.setAttribute("aria-current", "page");

const line = document.querySelector(".line");
if (line) {
  const people = [...line.querySelectorAll(".person")], said = document.querySelector(".said");
  const show = (button) => {
    people.forEach((p) => p.setAttribute("aria-pressed", String(p === button)));
    const left = button.classList.contains("left");
    const name = document.createElement("strong"), quote = document.createElement("blockquote");
    name.textContent = `Person ${button.dataset.n}: ${button.dataset.who}. ${left ? "Stopped at the ID check." : "Finished."}`;
    quote.textContent = button.dataset.says;
    said.replaceChildren(name, quote);
  };
  people.forEach((p) => p.addEventListener("click", () => show(p)));
  show(people.find((p) => p.dataset.n === "7"));

  // Replays the recorded study: everyone walks the line and gets off where they really did.
  const calm = matchMedia("(prefers-reduced-motion: reduce)");
  const marks = [...line.querySelectorAll(".mark")];
  function play() {
    if (calm.matches) return;
    const style = getComputedStyle(document.documentElement), ground = style.getPropertyValue("--ground"), ink = style.getPropertyValue("--ink"), on = style.getPropertyValue("--on");
    people.forEach((p) => {
      p.getAnimations().forEach((a) => a.cancel());
      const home = p.getBoundingClientRect(), last = p.classList.contains("left") ? 3 : 6;
      const at = (m) => { const r = m.getBoundingClientRect(); return `translate(${r.left - home.left + 2}px, ${r.top - home.top + 2}px)`; };
      const walking = { background: ground, color: ink, borderColor: on, borderRadius: "50%" };
      const frames = [{ transform: at(marks[0]), opacity: 0, ...walking }, { transform: at(marks[0]), opacity: 1, offset: 0.06, ...walking }];
      for (let i = 1; i < last; i++) {
        const t = 0.06 + (0.8 * i) / (last - 1);
        frames.push({ transform: at(marks[i]), opacity: 1, offset: t - 0.04, easing: "linear", ...walking }, { transform: at(marks[i]), opacity: 1, offset: t, easing: "ease-in-out", ...walking });
      }
      frames.push({ transform: "none", opacity: 1 });
      p.style.zIndex = 1;
      p.animate(frames, { duration: 900 + last * 520, delay: 250 + (Number(p.dataset.n) - 1) * 170, easing: "ease-in-out", fill: "backwards" });
    });
  }
  document.querySelector(".replay").addEventListener("click", play);
  if (calm.matches) document.querySelector(".replay").hidden = true;
  // Wait until the line is in view, so the one replay is not missed.
  const seen = new IntersectionObserver((entries) => { if (entries.some((e) => e.isIntersecting)) { seen.disconnect(); play(); } }, { threshold: 0.35 });
  document.fonts.ready.then(() => seen.observe(line));
}
