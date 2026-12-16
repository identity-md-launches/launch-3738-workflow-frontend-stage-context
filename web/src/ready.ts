import type { SidenotesApi } from "./sidenotes.d";

/** Resolves once sidenotes.js (a deferred classic script) has run, whatever order the scripts load in. */
export function sidenotes(): Promise<SidenotesApi> {
  return new Promise((resolve, reject) => {
    const done = () => (window.Sidenotes ? resolve(window.Sidenotes) : reject(new Error("sidenotes.js did not load")));
    if (window.Sidenotes) resolve(window.Sidenotes);
    else if (document.readyState === "complete") done();
    else window.addEventListener("load", done, { once: true });
  });
}
