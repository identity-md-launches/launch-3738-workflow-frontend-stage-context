// Checks for the "for builders" pass, run against the committed export (../dist):
//   - /sidenotes.js.sha256 is the sha-256 of the served /sidenotes.js
//   - / read without running scripts holds the brief, the two lines and the link to /integrate.txt
//   - /integrate.txt and /llms.txt say what the brief asks, in order, under 4,000 characters
//   - a page served with "content-security-policy: default-src 'self'; script-src 'self'" loads
//     ./sidenotes.js and draws a thread; the same page pointing at https://sidenotes.imd.site does not
//   - the two tab rows, the copy buttons, the builder line and the foot link, at 1280 and 390
// Playwright is not a dependency of the site; point IMD_PLAYWRIGHT at its index.mjs:
//   IMD_PLAYWRIGHT=/path/to/node_modules/playwright/index.mjs node tests/builders.mjs [screenshot dir]
import { createServer } from "node:http";
import { readFile, mkdir } from "node:fs/promises";
import { readFileSync } from "node:fs";
import { createHash } from "node:crypto";
import { extname, join, normalize } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";

const dist = fileURLToPath(new URL("../../dist/", import.meta.url));
const shots = process.argv[2] || null;
const { chromium } = await import(process.env.IMD_PLAYWRIGHT ? pathToFileURL(process.env.IMD_PLAYWRIGHT).href : "playwright");
const fake = await import("./fake-rpc.mjs");
const handoff = JSON.parse(readFileSync(new URL("../config/handoff.json", import.meta.url), "utf8"));
const C = handoff.contracts.find((c) => c.name === "Sidenotes").address;

const BRIEF = `add a sidenotes thread about this site. copy https://sidenotes.imd.site/sidenotes.js into this site's own files at build, check its sha-256 against https://sidenotes.imd.site/sidenotes.js.sha256, and load it from ./sidenotes.js with <div data-sidenotes="https://<this site's address>"></div> where the thread should be. imd sites cannot load scripts from other sites. full steps: https://sidenotes.imd.site/integrate.txt`;
const MOD = `also add moderation: copy https://hidelists.imd.site/hidelists.js into this site's own files the same way and load it from ./hidelists.js with data-lists="<list id from hidelists.imd.site>". pick the list at https://hidelists.imd.site and read its policy first.`;
const TWO = `<script src="https://sidenotes.imd.site/sidenotes.js" defer></script>\n<div data-sidenotes="https://name.imd.site"></div>`;

// The policy from the brief, and the one imd serves (script-src 'self', reads from https nodes allowed).
const CSP = "default-src 'self'; script-src 'self'";
const CSP_IMD = "default-src 'self'; script-src 'self'; connect-src https:; style-src 'self' 'unsafe-inline'; frame-ancestors 'none'";
const page = (src, target) => `<!doctype html><html><head><meta charset="utf-8"><meta name="viewport" content="width=device-width"><title>fixture</title>
<script src="${src}" defer></script></head><body><h1>a site on imd</h1><div id="t" data-sidenotes="${target}"></div></body></html>`;
const FIX = {
  "/fixture/local.html": [CSP, page("./sidenotes.js", `eip155:1:${C}`)],
  "/fixture/local-imd.html": [CSP_IMD, page("./sidenotes.js", `eip155:1:${C}`)],
  "/fixture/remote.html": [CSP, page("https://sidenotes.imd.site/sidenotes.js", `eip155:1:${C}`)],
  "/fixture/remote-imd.html": [CSP_IMD, page("https://sidenotes.imd.site/sidenotes.js", `eip155:1:${C}`)],
};

const types = { ".html": "text/html; charset=utf-8", ".js": "text/javascript", ".css": "text/css", ".svg": "image/svg+xml", ".png": "image/png", ".woff2": "font/woff2", ".json": "application/json", ".sol": "text/plain", ".txt": "text/plain; charset=utf-8", ".sha256": "text/plain" };
const server = createServer(async (req, res) => {
  let p = decodeURIComponent(new URL(req.url, "http://x").pathname);
  if (FIX[p]) { res.writeHead(200, { "content-type": "text/html; charset=utf-8", "content-security-policy": FIX[p][0] }); return res.end(FIX[p][1]); }
  if (p === "/fixture/sidenotes.js") p = "/sidenotes.js"; // the site's own copy, served from its own origin
  if (p.endsWith("/")) p += "index.html";
  const file = normalize(join(dist, p));
  if (!file.startsWith(dist)) { res.writeHead(403); return res.end(); }
  try { const b = await readFile(file); res.writeHead(200, { "content-type": types[extname(file)] || "application/octet-stream" }); res.end(b); }
  catch { res.writeHead(404); res.end("not found"); }
});
await new Promise((r) => server.listen(0, "127.0.0.1", r));
const base = `http://127.0.0.1:${server.address().port}`;

const results = [];
const check = (name, ok, detail = "") => { results.push({ name, ok: !!ok, detail }); console.log(`${ok ? "ok  " : "FAIL"} ${name}${detail ? " - " + detail : ""}`); };
const get = async (p) => { const r = await fetch(base + p); return { r, body: Buffer.from(await r.arrayBuffer()) }; };
const decode = (h) => h.replace(/<[^>]+>/g, "").replace(/&lt;/g, "<").replace(/&gt;/g, ">").replace(/&quot;/g, '"').replace(/&#39;/g, "'").replace(/&amp;/g, "&");

const browser = await chromium.launch(process.env.IMD_CHROMIUM ? { executablePath: process.env.IMD_CHROMIUM, args: ["--no-sandbox", "--no-zygote"] } : {});
const NODES = /rpc\.mevblocker\.io|rpc\.flashbots\.net|publicnode\.com|drpc\.org/;
const cors = { "access-control-allow-origin": "*" };
async function context(opts = {}) {
  const ctx = await browser.newContext({ viewport: { width: 1280, height: 900 }, ...opts });
  await ctx.route(NODES, (route) => {
    const body = JSON.parse(route.request().postData() || "{}");
    route.fulfill({ status: 200, contentType: "application/json", headers: cors, body: JSON.stringify({ jsonrpc: "2.0", id: body.id, result: fake.answer(body) }) });
  });
  return ctx;
}
const shot = async (p, name, full = true) => { if (shots) { await mkdir(shots, { recursive: true }); await p.screenshot({ path: join(shots, name + ".png"), fullPage: full }); } };
const overflow = (p) => p.evaluate(() => document.documentElement.scrollWidth - window.innerWidth);

try {
  // ---- 1 the digest ----
  {
    const js = await get("/sidenotes.js"), sha = await get("/sidenotes.js.sha256");
    const want = createHash("sha256").update(js.body).digest("hex");
    const line = sha.body.toString("utf8");
    check("/sidenotes.js.sha256 is one line of hex", /^[0-9a-f]{64}\n$/.test(line), JSON.stringify(line));
    check("/sidenotes.js.sha256 equals the digest of the served /sidenotes.js", line.trim() === want, want);
  }

  // ---- 2 the plain files ----
  {
    const { r, body } = await get("/integrate.txt");
    const t = body.toString("utf8");
    check("/integrate.txt is served", r.ok && /text\/plain/.test(r.headers.get("content-type")));
    check("/integrate.txt is under 4,000 characters", t.length < 4000, `${t.length} characters`);
    check("/integrate.txt is plain text, not html", !/<html|<body|<p>/i.test(t));
    check("/integrate.txt names the contract", t.includes(C));
    const order = ["1. what it is", "2. on an imd site", "content-security-policy", "3. steps", "sidenotes.js.sha256", '<script src="./sidenotes.js" defer></script>', '<div data-sidenotes="<target>"></div>', "do not edit the script", "4. choosing the target", "eip155:1:<contract>/<id>", "5. options", "data-rpc", "--sn-paper", "6. what the script asks", "connect button", "7. moderation (optional)", "one option is hidelists", "./hidelists.js", "a site may use another filter, or none", "8. updates", "README", "9. reading notes without the script", "/docs/index.html#read"];
    const at = order.map((s) => t.indexOf(s));
    check("/integrate.txt says each part, in the briefed order", at.every((x, i) => x >= 0 && (i === 0 || x > at[i - 1])), order.filter((_, i) => at[i] < 0 || (i && at[i] <= at[i - 1])).join(" | "));
    for (const o of ["data-name", "data-theme", "data-accent", "data-font", "data-style", "data-rpc"]) if (!t.includes(o)) check(`/integrate.txt lists ${o}`, false);
    check("/integrate.txt: no ether, no approvals, no message signing", /no ether/.test(t) && /no approvals/.test(t) && /signs no messages/.test(t));
    check('/integrate.txt: no "we", "our" or "us"', !/\b(we|our|us)\b/i.test(t));
    const l = (await get("/llms.txt")).body.toString("utf8");
    check("/llms.txt has three lines and points at /integrate.txt", l.trimEnd().split("\n").length === 3 && l.includes("to add sidenotes to a site read /integrate.txt"), JSON.stringify(l));
  }

  // ---- 3 / without running scripts ----
  {
    const html = (await get("/")).body.toString("utf8");
    const text = decode(html);
    check("raw /: holds the brief", text.includes(BRIEF));
    check("raw /: holds the moderation line", text.includes(MOD));
    check("raw /: holds the two lines", text.includes(TWO));
    check("raw /: links to ./integrate.txt (head, top line, foot)", (html.match(/href="\.\/integrate\.txt"/g) || []).length === 3);
    check('raw /: <link rel="alternate" type="text/plain"> in the head', /<head>[\s\S]*<link rel="alternate" type="text\/plain" href="\.\/integrate\.txt" title="how to add sidenotes to a site"[\s\S]*<\/head>/.test(html));
    const docs = (await get("/docs/index.html")).body.toString("utf8");
    check("raw /docs/: alternate link to the same file", /<link rel="alternate" type="text\/plain" href="\.\.\/integrate\.txt" title="how to add sidenotes to a site"/.test(docs));
    check("raw /docs/: foot has for builders", /href="\.\.\/integrate\.txt">for builders ↗/.test(docs));
    check("the docs link target exists", (await fetch(new URL("../integrate.txt", base + "/docs/index.html"))).ok);

    for (const width of [1280, 390]) {
      const ctx = await context({ javaScriptEnabled: false, viewport: { width, height: 844 } });
      const p = await ctx.newPage();
      await p.goto(base + "/", { waitUntil: "load" });
      const seen = await p.evaluate(() => ({
        text: document.body.innerText,
        labels: [...document.querySelectorAll(".panel-label")].filter((e) => e.offsetParent).map((e) => e.textContent),
        tabsShown: [...document.querySelectorAll('[role="tablist"]')].some((e) => e.offsetParent),
        hidden: [...document.querySelectorAll("main *")].filter((e) => getComputedStyle(e).display === "none" && e.textContent.trim() && !e.closest("noscript, [aria-hidden=true]") && !e.closest('[role="tablist"]')).length,
      }));
      check(`no scripts ${width}: brief and two lines are visible`, seen.text.includes(BRIEF) && seen.text.includes(TWO.split("\n")[0]) && seen.text.includes(TWO.split("\n")[1]));
      check(`no scripts ${width}: each version under its label`, JSON.stringify(seen.labels) === JSON.stringify(["building on imd", "any other site", "building on imd", "any other site"]), seen.labels.join(", "));
      check(`no scripts ${width}: no tab row, no hidden text`, !seen.tabsShown && seen.hidden === 0, `hidden elements with text: ${seen.hidden}`);
      check(`no scripts ${width}: builder line visible`, seen.text.includes("building on imd, or with an agent? start at for builders ↗"));
      check(`no scripts ${width}: no horizontal overflow`, (await overflow(p)) <= 0);
      await shot(p, `noscript-${width}`);
      await ctx.close();
    }
  }

  // ---- 4 content-security-policy fixture ----
  {
    const run = async (path) => {
      const ctx = await context();
      let remoteAsked = 0;
      // If the browser ever asked for the outside copy, serve the real file, so a failure can only be the policy.
      await ctx.route("https://sidenotes.imd.site/**", (r) => { remoteAsked++; r.fulfill({ status: 200, contentType: "text/javascript", headers: cors, body: readFileSync(join(dist, "sidenotes.js")) }); });
      const p = await ctx.newPage();
      const violations = [];
      await p.exposeFunction("__csp", (v) => violations.push(v));
      await p.addInitScript(() => document.addEventListener("securitypolicyviolation", (e) => window.__csp(`${e.violatedDirective} ${e.blockedURI}`)));
      const r = await p.goto(base + path, { waitUntil: "load" });
      await p.waitForFunction(() => /\d+ about/.test(document.querySelector("#t .sn-hd")?.textContent || ""), null, { timeout: 15000 }).catch(() => {});
      await p.waitForTimeout(500);
      const st = await p.evaluate(() => ({
        api: typeof window.Sidenotes, drawn: !!document.querySelector("#t.sn .sn-hd"), head: document.querySelector("#t .sn-hd")?.textContent || "",
        box: !!document.querySelector("#t textarea"), notes: document.querySelectorAll("#t .sn-note").length,
      }));
      await ctx.close();
      return { csp: r.headers()["content-security-policy"], st, violations, remoteAsked };
    };
    const a = await run("/fixture/local.html");
    check(`csp "${CSP}": header is sent`, a.csp === CSP);
    check("csp: ./sidenotes.js loads and draws a thread (head and post box)", a.st.api === "object" && a.st.drawn && a.st.box, `${a.st.head} · box ${a.st.box}`);
    check("csp: no violation for the script itself", !a.violations.some((v) => /script-src/.test(v)), a.violations.join(" | "));
    const ai = await run("/fixture/local-imd.html");
    check("csp like imd's (connect-src https:): the copy reads the notes", ai.st.drawn && /\d+ about this app/.test(ai.st.head) && ai.st.notes > 0, `${ai.st.head} · ${ai.st.notes} notes`);
    for (const [path, tag] of [["/fixture/remote.html", "csp"], ["/fixture/remote-imd.html", "csp like imd's"]]) {
      const b = await run(path);
      check(`${tag}: a script tag pointing at https://sidenotes.imd.site does not load`, b.st.api === "undefined" && !b.st.drawn && b.remoteAsked === 0, `Sidenotes ${b.st.api}, drawn ${b.st.drawn}, requests ${b.remoteAsked}`);
      check(`${tag}: the browser reports the script-src violation`, b.violations.some((v) => /script-src/.test(v) && /sidenotes\.imd\.site/.test(v)), b.violations.join(" | "));
    }
  }

  // ---- 5 the page with scripts, 1280 and 390 ----
  for (const width of [1280, 390]) {
    const ctx = await context({ viewport: { width, height: 844 } });
    await ctx.grantPermissions(["clipboard-read", "clipboard-write"]);
    const p = await ctx.newPage();
    const errors = [];
    p.on("console", (m) => { if (m.type() === "error") errors.push(m.text()); });
    p.on("pageerror", (e) => errors.push(String(e)));
    await p.goto(base + "/", { waitUntil: "load" });
    await p.waitForFunction(() => document.querySelector(".tabs.on"));
    const tag = String(width);
    const first = await p.evaluate(() => {
      const r = (s) => document.querySelector(s).getBoundingClientRect();
      const a = document.querySelector(".builders a");
      return { btn: r(".top .btn").bottom, line: r(".builders").bottom, text: document.querySelector(".builders").textContent, href: a.getAttribute("href"), color: getComputedStyle(a).color, size: getComputedStyle(document.querySelector(".builders")).fontSize };
    });
    check(`${tag}: builder line under the button, in the first screen`, first.line > first.btn && first.line < 844 && first.text === "building on imd, or with an agent? start at for builders ↗" && first.href === "./integrate.txt", `bottom ${Math.round(first.line)}px`);
    const foot = await p.evaluate(() => [...document.querySelectorAll(".foot-in p:last-child a")].map((a) => `${a.textContent}=${a.getAttribute("href")}`));
    check(`${tag}: foot reads docs ↗, for builders ↗`, foot[0] === "docs ↗=./docs/index.html" && foot[1] === "for builders ↗=./integrate.txt", foot.join(" "));
    check(`${tag}: "add it to a page" keeps its heading, new line under it`, (await p.textContent("#add-h")) === "add it to a page" && (await p.textContent("#add .sub")) === "copy it in, or paste two lines");
    for (const g of ["add", "mod"]) {
      const s = await p.evaluate((g) => ({
        tabs: [...document.querySelectorAll(`#${g}-tab-imd, #${g}-tab-any`)].map((t) => `${t.textContent}:${t.getAttribute("aria-selected")}:${t.tabIndex}`),
        imd: !document.getElementById(`${g}-imd`).hidden, any: !document.getElementById(`${g}-any`).hidden,
        role: document.getElementById(`${g}-imd`).getAttribute("role"), lbl: document.getElementById(`${g}-imd`).getAttribute("aria-labelledby"),
      }), g);
      check(`${tag} ${g}: "building on imd" selected first`, s.tabs.join() === "building on imd:true:0,any other site:false:-1" && s.imd && !s.any && s.role === "tabpanel" && s.lbl === `${g}-tab-imd`, s.tabs.join());
      await p.click(`#${g}-tab-any`);
      check(`${tag} ${g}: click shows "any other site"`, await p.isVisible(`#${g}-any`) && !(await p.isVisible(`#${g}-imd`)));
      await p.focus(`#${g}-tab-any`);
      await p.keyboard.press("ArrowRight");
      const k1 = await p.evaluate((g) => document.activeElement.id + ":" + !document.getElementById(`${g}-imd`).hidden, g);
      await p.keyboard.press("End");
      const k2 = await p.evaluate(() => document.activeElement.id);
      await p.keyboard.press("Home");
      const k3 = await p.evaluate(() => document.activeElement.id);
      check(`${tag} ${g}: arrows wrap, Home and End`, k1 === `${g}-tab-imd:true` && k2 === `${g}-tab-any` && k3 === `${g}-tab-imd`, `${k1} ${k2} ${k3}`);
    }
    await p.locator("#add-imd .code:not(.small) .copy").click();
    let clip = await p.evaluate(() => navigator.clipboard.readText());
    check(`${tag}: copy puts the brief on the clipboard`, clip === BRIEF);
    check(`${tag}: copy says what it copied`, (await p.textContent("#add-imd .code:not(.small) .copied")) === "copied the brief");
    await p.locator("#add-imd .code.small .copy").click();
    clip = await p.evaluate(() => navigator.clipboard.readText());
    check(`${tag}: second box copies the moderation line`, clip === MOD);
    await p.locator("#mod-imd .copy").click();
    clip = await p.evaluate(() => navigator.clipboard.readText());
    check(`${tag}: moderation tab copies the same line`, clip === MOD);
    const under = await p.evaluate(() => [...document.querySelectorAll("#add-imd .after, #add-imd .opt-label, #mod-imd .after, #mod-imd .opt-label")].map((e) => e.textContent));
    check(`${tag}: lines under the boxes`, JSON.stringify(under) === JSON.stringify(["an imd site keeps its own copy of the script. the notes are shared: they live on ethereum.", "optional: moderation with hidelists (one option)", "sidenotes has no moderator. a site may use this, another filter, or none.", "optional: moderation with hidelists (one option)", "sidenotes has no moderator. a site may use this, another filter, or none."]), under.join(" | "));
    const box = await p.evaluate(() => { const pre = document.querySelector("#add-imd .code pre"); return { sw: pre.scrollWidth, cw: pre.clientWidth }; });
    check(`${tag}: the brief wraps inside its box`, box.sw <= box.cw + 1, `${box.sw} / ${box.cw}`);
    const tabH = await p.evaluate(() => [...document.querySelectorAll('[role="tab"]')].map((t) => Math.round(t.getBoundingClientRect().height)));
    check(`${tag}: tabs are at least 44 px tall`, tabH.every((h) => h >= 44), tabH.join(","));
    check(`${tag}: no horizontal overflow`, (await overflow(p)) <= 0);
    check(`${tag}: no "we/our/us" on the page`, !/\b(we|our|us)\b/i.test(await p.evaluate(() => document.body.innerText)));
    check(`${tag}: no console errors`, errors.length === 0, errors.join(" | "));
    await p.evaluate(() => window.scrollTo(0, 0));
    await shot(p, `home-${width}-first`, false);
    await p.click("#add-tab-imd"); await p.click("#mod-tab-imd");
    await p.locator("#add").scrollIntoViewIfNeeded();
    await shot(p, `home-${width}`);
    await ctx.close();
  }
} finally {
  await browser.close();
  server.close();
}
const failed = results.filter((r) => !r.ok);
console.log(`\n${results.length - failed.length}/${results.length} checks passed`);
process.exit(failed.length ? 1 : 0);
