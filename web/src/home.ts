import "./site.css";
import { sidenotes } from "./ready";

// "add it to a page" and "add it" scroll to the snippet and move focus there.
for (const a of document.querySelectorAll<HTMLAnchorElement>('a[href="#add"]')) {
  a.addEventListener("click", (e) => {
    const target = document.getElementById("add");
    if (!target) return;
    e.preventDefault();
    const smooth = !window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    target.scrollIntoView({ behavior: smooth ? "smooth" : "auto", block: "start" });
    target.focus({ preventScroll: true });
    history.replaceState(null, "", "#add");
  });
}

// "building on imd" / "any other site". Both panels are in the html and, without scripts, both show,
// each under its own label. With scripts they become tabs (ARIA APG: arrows wrap, Home/End, automatic
// activation), the first one selected.
for (const root of document.querySelectorAll<HTMLElement>("[data-tabs]")) {
  const list = root.querySelector<HTMLElement>('[role="tablist"]');
  const tabs = [...root.querySelectorAll<HTMLButtonElement>('[role="tab"]')];
  const panels = tabs.map((t) => document.getElementById(t.getAttribute("aria-controls") ?? ""));
  if (!list || !tabs.length || panels.some((p) => !p)) continue;
  panels.forEach((p, i) => { p!.setAttribute("role", "tabpanel"); p!.setAttribute("aria-labelledby", tabs[i].id); });
  const select = (i: number, focus = false) => {
    tabs.forEach((t, j) => {
      const on = i === j;
      t.setAttribute("aria-selected", String(on));
      t.tabIndex = on ? 0 : -1;
      panels[j]!.hidden = !on;
    });
    if (focus) tabs[i].focus();
  };
  tabs.forEach((t, i) => {
    t.addEventListener("click", () => select(i));
    t.addEventListener("keydown", (e) => {
      const n = tabs.length;
      const to = e.key === "ArrowRight" ? (i + 1) % n : e.key === "ArrowLeft" ? (i - 1 + n) % n : e.key === "Home" ? 0 : e.key === "End" ? n - 1 : -1;
      if (to < 0) return;
      e.preventDefault();
      select(to, true);
    });
  });
  select(0);
  list.hidden = false;
  root.classList.add("on");
}

// "copy" puts the two lines on the clipboard.
for (const box of document.querySelectorAll<HTMLElement>("[data-copy-box]")) {
  const btn = box.querySelector<HTMLButtonElement>(".copy");
  const code = box.querySelector<HTMLElement>("[data-copy]");
  const status = box.querySelector<HTMLElement>(".copied");
  const what = box.dataset.copyWhat || "the two lines";
  if (!btn || !code || !status) continue;
  let timer = 0;
  btn.addEventListener("click", async () => {
    try {
      await navigator.clipboard.writeText(code.textContent ?? "");
      btn.textContent = "copied";
      status.textContent = `copied ${what}`;
    } catch {
      btn.textContent = "copy";
      status.textContent = "copy failed, select the lines instead";
    }
    clearTimeout(timer);
    timer = window.setTimeout(() => { btn.textContent = "copy"; status.textContent = ""; }, 2500);
  });
}

// The live thread is drawn by sidenotes.js itself; this only makes sure it ran.
sidenotes().then((s) => s.init(), () => {
  const live = document.getElementById("live");
  if (live) live.textContent = "the live thread could not load. the notes are still on ethereum; see the docs to read them.";
});
