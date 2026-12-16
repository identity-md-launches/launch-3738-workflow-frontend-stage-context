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
