// Browser checks of the committed export (../dist) against the live contract through the public RPC.
// Playwright is not a dependency of the site; point IMD_PLAYWRIGHT at its index.mjs:
//   IMD_PLAYWRIGHT=/path/to/node_modules/playwright/index.mjs node tests/e2e.mjs [screenshot dir]
// A mock wallet (window.ethereum) records every request; it never signs or sends anything.
import { createServer } from "node:http";
import { readFile, mkdir } from "node:fs/promises";
import { extname, join, normalize } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";

const dist = fileURLToPath(new URL("../../dist/", import.meta.url));
const shots = process.argv[2] || null;
const { chromium } = await import(process.env.IMD_PLAYWRIGHT ? pathToFileURL(process.env.IMD_PLAYWRIGHT).href : "playwright");
const C = "0x6225e2eacdf209fa4c28c14e645135176b805898";
// The public RPCs refuse or throttle history reads from many machines, so by default the checks answer
// RPC calls from tests/fake-rpc.mjs. E2E_LIVE=1 reads the live contract instead.
const LIVE = process.env.E2E_LIVE === "1";
const fake = LIVE ? null : await import("./fake-rpc.mjs");

const FIXTURE = `<!doctype html><html><head><meta name="viewport" content="width=device-width"><script src="./sidenotes.js" defer></script></head>
<body style="margin:16px;font-family:Georgia,serif">
<div id="dark" data-sidenotes="eip155:1:${C}" data-theme="dark" data-limit="1"></div>
<div id="token" data-sidenotes="eip155:1:${C}/15" data-accent="#ffd6a5" data-font="inherit"></div>
<div id="site" data-sidenotes="https://name.imd.site"></div>
<div id="job" data-sidenotes="imd:job:00000000-0000-0000-0000-000000000000"></div>
<div id="named" data-sidenotes="https://name.imd.site" data-name="door 15"></div>
<div id="bare" data-sidenotes="https://name.imd.site" data-style="none"></div>
<div id="vars" data-sidenotes="https://name.imd.site" style="--sn-paper:#fffbe6;--sn-radius:8px"></div>
<div id="auto" data-sidenotes="https://name.imd.site" data-theme="auto"></div>
</body></html>`;

const types = { ".html": "text/html", ".js": "text/javascript", ".css": "text/css", ".svg": "image/svg+xml", ".png": "image/png", ".woff2": "font/woff2", ".json": "application/json", ".sol": "text/plain" };
const server = createServer(async (req, res) => {
  let p = decodeURIComponent(new URL(req.url, "http://x").pathname);
  if (p === "/fixture.html") { res.writeHead(200, { "content-type": "text/html" }); return res.end(FIXTURE); }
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

// The mock wallet: eth_accounts answers ACCOUNT silently; eth_sendTransaction is refused (4001) after recording.
const wallet = (account) => `(() => {
  const calls = []; window.__calls = calls;
  window.ethereum = { isMock: true, on() {}, request: async ({ method, params }) => {
    calls.push({ method, params });
    if (method === "eth_accounts") return ${account ? `["${account}"]` : "[]"};
    if (method === "eth_requestAccounts") return ["${account || "0x1111111111111111111111111111111111111111"}"];
    if (method === "eth_chainId") return "0x1";
    if (method === "eth_sendTransaction") { const e = new Error("User rejected the request."); e.code = 4001; throw e; }
    throw new Error("unsupported " + method);
  } };
})();`;

// IMD_CHROMIUM: a Chromium binary to use instead of Playwright's own (for machines without its system libraries).
const browser = await chromium.launch(process.env.IMD_CHROMIUM ? { executablePath: process.env.IMD_CHROMIUM, args: ["--no-sandbox", "--no-zygote", "--use-gl=angle", "--use-angle=swiftshader"] } : {});
const NODES = /rpc\.mevblocker\.io|rpc\.flashbots\.net|publicnode\.com|drpc\.org/;
const cors = { "access-control-allow-origin": "*" };
// fail: { host: status } answers that node with an error instead of the fixture (403, 429, or 400 range).
async function open(path, { width, dark = false, account = undefined, fail = {}, ctx: given = null } = {}) {
  const ctx = given || await browser.newContext({ viewport: { width, height: 900 }, colorScheme: dark ? "dark" : "light" });
  const rpc = []; // every node call: { host, method, params, status }
  if (account !== undefined) await ctx.addInitScript(wallet(account));
  if (fake && !given) await ctx.route(NODES, (route) => {
    const host = new URL(route.request().url()).host;
    const body = JSON.parse(route.request().postData() || "{}");
    const code = Object.entries(fail).find(([h]) => host.includes(h))?.[1];
    ctx.__rpc.push({ host, method: body.method, params: body.params, status: code || 200 });
    if (code === 403) return route.fulfill({ status: 403, contentType: "application/json", headers: cors, body: JSON.stringify({ jsonrpc: "2.0", id: body.id, error: { code: -32000, message: "Archive requests require a personal token" } }) });
    if (code === 429) return route.fulfill({ status: 429, contentType: "application/json", headers: cors, body: JSON.stringify({ jsonrpc: "2.0", id: body.id, error: { code: 429, message: "Too many requests" } }) });
    if (code === 400) return route.fulfill({ status: 400, contentType: "application/json", headers: cors, body: JSON.stringify({ jsonrpc: "2.0", id: body.id, error: { code: 35, message: "ranges over 100 blocks are not supported on free plan" } }) });
    route.fulfill({ status: 200, contentType: "application/json", headers: cors, body: JSON.stringify({ jsonrpc: "2.0", id: body.id, result: fake.answer(body) }) });
  });
  if (!given) ctx.__rpc = rpc;
  const page = await ctx.newPage();
  const errors = [];
  page.on("console", (m) => { if (m.type() === "error") errors.push(m.text()); });
  page.on("pageerror", (e) => errors.push(String(e)));
  page.on("requestfailed", (r) => errors.push("failed " + r.url()));
  const outside = [];
  page.on("request", (r) => { const u = new URL(r.url()); if (u.origin !== base && !NODES.test(u.host)) outside.push(r.url()); });
  await page.goto(base + path, { waitUntil: "load" });
  return { page, ctx, errors, outside, rpc: ctx.__rpc };
}
const overflow = (page) => page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth);
const shot = async (page, name, full = true) => { if (shots) { await mkdir(shots, { recursive: true }); await page.screenshot({ path: join(shots, name + ".png"), fullPage: full }); } };

try {
  // ---- home, four ways, no wallet ----
  let author = null;
  for (const width of [1280, 390]) for (const dark of [false, true]) {
    const tag = `home-${width}-${dark ? "dark" : "light"}`;
    const { page, ctx, errors, outside } = await open("/", { width, dark });
    await page.waitForFunction(() => /\d+ about sidenotes/.test(document.querySelector("#live .sn-hd span")?.textContent || ""), null, { timeout: 150000 });
    await page.waitForFunction(() => /recent notes cost|posting costs gas/.test(document.querySelector("#live .sn-cost")?.textContent || "") && document.querySelector("#live .sn-cost").dataset.done !== "0", null, { timeout: 150000 }).catch(() => {});
    await page.waitForTimeout(4000);
    const info = await page.evaluate(() => {
      const live = document.getElementById("live");
      const t = live.__sidenotes;
      return {
        head: live.querySelector(".sn-hd span").textContent,
        cost: live.querySelector(".sn-cost").textContent,
        costLines: live.querySelectorAll(".sn-cost").length,
        notes: live.querySelectorAll(".sn-list > .sn-note").length,
        more: live.querySelector(".sn-more button")?.textContent || "",
        bars: [...live.querySelectorAll(".sn-bar")].map((b) => b.getBoundingClientRect().height),
        names: [...live.querySelectorAll(".sn-name")].map((n) => getComputedStyle(n).fontFamily + "|" + getComputedStyle(n).fontWeight + "|" + getComputedStyle(n).fontSize),
        connect: /connect wallet/i.test(live.textContent),
        author: t.notes.find((n) => n.kind === 0)?.author || null,
        button: live.querySelector(".sn-go")?.textContent,
        counter: live.querySelector(".sn-row .sn-small")?.textContent,
        foot: live.querySelector(".sn-ft")?.textContent,
        h1: document.querySelector("h1").textContent,
        h1Bottom: document.querySelector("h1").getBoundingClientRect().bottom,
        btnBottom: document.querySelector(".top .btn").getBoundingClientRect().bottom,
        bodyFont: getComputedStyle(document.body).fontFamily,
        fontsLoaded: [...document.fonts].filter((f) => f.status === "loaded").map((f) => f.family + " " + f.weight),
        bg: getComputedStyle(live).backgroundColor,
        pageBg: getComputedStyle(document.body).backgroundColor,
        pageInk: getComputedStyle(document.body).color,
        theme: live.getAttribute("data-theme"),
        weWords: /\b(we|our|us)\b/i.test(document.body.innerText.replace(/\bus\b(?=\/)/, "")),
      };
    });
    author = author || info.author;
    check(`${tag}: head`, /^\d[\d,]* about sidenotes$/.test(info.head), info.head);
    check(`${tag}: one cost line under the box`, info.costLines === 1 && (LIVE ? /· public forever$/ : /^recent notes cost 9 to 54 cents · public forever$/).test(info.cost), info.cost);
    check(`${tag}: 2 newest notes then "all N notes ↓"`, info.notes <= 2 && (info.notes < 2 || /^all \d[\d,]* notes ↓$/.test(info.more)), `${info.notes} notes, more="${info.more}"`);
    check(`${tag}: bars on one line`, info.bars.every((h) => h <= 44), info.bars.join(","));
    check(`${tag}: names mono 600 15px`, info.names.every((n) => /IBM Plex Mono/.test(n) && /\|600\|15px$/.test(n)), info.names[0] || "no notes");
    check(`${tag}: no connect button`, !info.connect);
    check(`${tag}: box words`, info.button === "post note" && info.counter === "0 / 4,000 bytes", `${info.button} / ${info.counter}`);
    check(`${tag}: foot`, /public · stored on ethereum/.test(info.foot) && /sidenotes ↗/.test(info.foot), info.foot);
    check(`${tag}: no horizontal overflow`, (await overflow(page)) <= 0);
    check(`${tag}: h1 and main action in first screen`, info.btnBottom < 844 && info.h1Bottom < 844, `button bottom ${Math.round(info.btnBottom)}px`);
    check(`${tag}: fonts served by the site`, info.fontsLoaded.some((f) => /Inter/.test(f)) && info.fontsLoaded.some((f) => /Plex/.test(f)), info.fontsLoaded.join(", "));
    check(`${tag}: page is light (white paper, ink text)`, info.pageBg === "rgb(255, 255, 255)" && info.pageInk === "rgb(11, 11, 11)", info.pageBg + " / " + info.pageInk);
    check(`${tag}: top thread is light`, info.theme === "light" && info.bg === "rgb(255, 255, 255)", info.theme + " " + info.bg);
    check(`${tag}: no "we/our/us"`, !info.weWords);
    check(`${tag}: no console errors`, errors.length === 0, errors.join(" | "));
    check(`${tag}: no outside requests`, outside.length === 0, outside.join(" "));
    await shot(page, tag, true);
    await shot(page, tag + "-first", false);
    if (width === 1280 && !dark) {
      // "all N notes ↓" opens the rest in place
      const more = page.locator("#live .sn-more button");
      if (await more.count()) {
        await more.click();
        const n = await page.locator("#live .sn-list > .sn-note").count();
        check("all notes opens in place", n > 2, `${n} notes shown`);
      }
      // the bubble opens a reply box under that note with a "reply" button
      await page.locator("#live .sn-list > .sn-note .sn-bar button").first().click();
      check("bubble opens a reply box", (await page.locator("#live .sn-reply .sn-go").textContent()) === "reply");
      // the counter counts bytes
      await page.locator("#live > .sn-box textarea").fill("héllo");
      check("counter counts bytes", (await page.locator("#live > .sn-box .sn-row .sn-small").textContent()) === "6 / 4,000 bytes");
      // "add it to a page" scrolls to section 6
      await page.evaluate(() => window.scrollTo(0, 0));
      await page.locator(".top .btn").click();
      await page.waitForTimeout(1200);
      const y = await page.evaluate(() => document.getElementById("add").getBoundingClientRect().top);
      check("add it to a page scrolls to the snippet", y >= -2 && y < 200, `top ${Math.round(y)}px`);
      await ctx.grantPermissions(["clipboard-read", "clipboard-write"]);
      // the two lines sit under the "any other site" tab
      await page.locator("#add-tab-any").click();
      await page.locator("#add-any .copy").click();
      const clip = await page.evaluate(() => navigator.clipboard.readText()).catch(() => "");
      check("copy puts the two lines on the clipboard", clip.includes("sidenotes.js") && clip.includes('data-sidenotes="https://name.imd.site"'));
      // a posted note without a wallet explains what is needed
      await page.locator("#live > .sn-box textarea").fill("test");
      await page.locator("#live > .sn-box .sn-go").click();
      check("post without a wallet says so", /needs a browser wallet/.test(await page.locator("#live > .sn-box .sn-status").textContent()));
    }
    await ctx.close();
  }

  // ---- home with a wallet that already knows the author of a note ----
  for (const width of [1280, 390]) {
    const { page, ctx, errors } = await open("/", { width, account: author || (fake && fake.A) || "0x2222222222222222222222222222222222222222" });
    await page.waitForFunction(() => document.querySelectorAll("#live .sn-note").length > 0, null, { timeout: 150000 });
    await page.locator("#live .sn-more button").click().catch(() => {});
    await page.waitForTimeout(3000);
    const calls = await page.evaluate(() => window.__calls.map((c) => c.method));
    check(`wallet-${width}: only eth_accounts before an action`, calls.length > 0 && calls.every((m) => m === "eth_accounts"), calls.join(","));
    const hides = await page.locator("#live .sn-act", { hasText: "hide" }).count();
    check(`wallet-${width}: hide on the visitor's own notes`, author ? hides > 0 : hides === 0, `${hides} hide buttons`);
    const bars = await page.evaluate(() => [...document.querySelectorAll("#live .sn-bar")].map((b) => b.getBoundingClientRect().height));
    check(`wallet-${width}: bars with hide stay on one line`, bars.every((h) => h <= 44), bars.join(","));
    await shot(page, `wallet-${width}`, false);
    if (width === 1280) {
      // like: wallet is asked, the transaction goes to this contract only, post(…, kind 1), no value
      const heart = page.locator('#live .sn-note .sn-act[aria-pressed="false"]').first();
      if (await heart.count()) {
        await heart.click();
        await page.waitForFunction(() => window.__calls.some((c) => c.method === "eth_sendTransaction"), null, { timeout: 10000 });
        const tx = await page.evaluate(() => window.__calls.find((c) => c.method === "eth_sendTransaction").params[0]);
        check("like sends post() to the contract, no value", tx.to.toLowerCase() === "0x6225e2eacdf209fa4c28c14e645135176b805898" && tx.data.startsWith("0x") && !tx.value, tx.data.slice(0, 10));
        await page.waitForTimeout(500);
        check("a refusal reads plainly", /you rejected the request/.test(await page.locator("#live .sn-note .sn-status").first().textContent()));
      }
      const signs = await page.evaluate(() => window.__calls.filter((c) => /sign|approve|eth_sign/i.test(c.method)).length);
      check("no message signing requested", signs === 0);
    }
    check(`wallet-${width}: no console errors`, errors.length === 0, errors.join(" | "));
    await ctx.close();
  }

  // ---- fixture: kinds, themes, options ----
  {
    const { page, ctx, errors } = await open("/fixture.html", { width: 390 });
    await page.waitForFunction(() => [...document.querySelectorAll(".sn-hd span")].every((s) => /about/.test(s.textContent)), null, { timeout: 150000 });
    const heads = await page.evaluate(() => Object.fromEntries([...document.querySelectorAll("[data-sidenotes]")].map((d) => [d.id, d.querySelector(".sn-hd span").textContent])));
    check("kind: app", /about this app$/.test(heads.dark), heads.dark);
    check("kind: token", /about this token$/.test(heads.token), heads.token);
    check("kind: site", /about this site$/.test(heads.site), heads.site);
    check("kind: job", /about this job$/.test(heads.job), heads.job);
    check("data-name", /about door 15$/.test(heads.named), heads.named);
    const st = await page.evaluate(() => ({
      dark: getComputedStyle(document.getElementById("dark")).backgroundColor,
      accent: getComputedStyle(document.querySelector("#token")).getPropertyValue("--sn-accent").trim(),
      font: getComputedStyle(document.querySelector("#token textarea")).fontFamily,
      bare: document.getElementById("bare").className,
      bareBorder: getComputedStyle(document.getElementById("bare")).borderTopWidth,
      vars: getComputedStyle(document.getElementById("vars")).backgroundColor + " " + getComputedStyle(document.getElementById("vars")).borderTopLeftRadius,
      hasFontLink: !!document.querySelector('link[href*="font"], style:not(#sidenotes-style)'),
    }));
    check("data-theme=dark", st.dark === "rgb(11, 11, 11)", st.dark);
    check("data-accent", st.accent === "#ffd6a5", st.accent);
    check("data-font=inherit", /Georgia/.test(st.font), st.font);
    check("data-style=none: class names only", st.bare === "sn" && st.bareBorder === "0px", st.bare);
    check("css variables", st.vars === "rgb(255, 251, 230) 8px", st.vars);
    check("script loads no fonts", !st.hasFontLink);
    check("fixture: no console errors", errors.length === 0, errors.join(" | "));
    check("fixture: no horizontal overflow at 390", (await overflow(page)) <= 0);
    await shot(page, "fixture-390", true);
    await ctx.close();
  }

  // ---- nodes: the first refuses (403), the second throttles (429); the third answers ----
  for (const [width, dark] of [[390, true], [1280, false]]) {
    const tag = `failover-${width}-${dark ? "dark" : "light"}`;
    const t0 = Date.now();
    const { page, ctx, errors, rpc } = await open("/", { width, dark, fail: { "mevblocker": 403, "flashbots": 429 } });
    await page.waitForFunction(() => /\d+ about sidenotes/.test(document.querySelector("#live .sn-hd span")?.textContent || "") && document.querySelectorAll("#live .sn-note").length > 0, null, { timeout: 60000 });
    const threadMs = Date.now() - t0;
    await page.waitForFunction(() => /^recent notes cost/.test(document.querySelector("#live .sn-cost")?.textContent || ""), null, { timeout: 30000 }).catch(() => {});
    await page.locator("#live .sn-more button").click().catch(() => {});
    await page.waitForFunction((n) => [...document.querySelectorAll("#live .sn-name")].some((s) => s.textContent === n), fake.NAMES[fake.A], { timeout: 30000 }).catch(() => {});
    const allMs = Date.now() - t0;
    const info = await page.evaluate(() => ({
      head: document.querySelector("#live .sn-hd span").textContent,
      cost: document.querySelector("#live .sn-cost").textContent,
      names: [...document.querySelectorAll("#live .sn-name")].map((s) => s.textContent),
    }));
    check(`${tag}: thread appears from the third node`, /^\d+ about sidenotes$/.test(info.head), `${info.head} after ${threadMs} ms`);
    check(`${tag}: ens names appear`, info.names.includes(fake.NAMES[fake.A]) && info.names.includes(fake.NAMES[fake.D]), info.names.join(", "));
    check(`${tag}: cost line appears`, info.cost === "recent notes cost 9 to 54 cents · public forever", `${info.cost} (all done after ${allMs} ms)`);
    check(`${tag}: no pause after a refusal (thread under 5 s)`, threadMs < 5000, `${threadMs} ms`);
    const hosts = [...new Set(rpc.map((r) => r.host + ":" + r.status))];
    check(`${tag}: nodes asked in order, answered by publicnode`, rpc[0] && /mevblocker/.test(rpc[0].host) && rpc.some((r) => /publicnode/.test(r.host) && r.status === 200), hosts.join(" "));
    check(`${tag}: no console errors`, errors.filter((e) => !/status of 4(03|29)/.test(e)).length === 0, errors.join(" | "));
    await shot(page, tag, false);
    await ctx.close();
  }

  // ---- log ranges, recent-only fallbacks, and the tab's saved notes ----
  {
    const { page, ctx, rpc } = await open("/", { width: 1280 });
    await page.waitForFunction(() => /\d+ about sidenotes/.test(document.querySelector("#live .sn-hd span")?.textContent || ""), null, { timeout: 60000 });
    await page.waitForFunction(() => /^recent notes cost/.test(document.querySelector("#live .sn-cost")?.textContent || ""), null, { timeout: 30000 }).catch(() => {});
    await page.locator("#live .sn-more button").click().catch(() => {});
    await page.waitForTimeout(1500);
    const widest = Math.max(...rpc.filter((r) => r.method === "eth_getLogs").map((r) => parseInt(r.params[0].toBlock, 16) - parseInt(r.params[0].fromBlock, 16) + 1));
    check("no log range wider than 2,000 blocks", widest <= 2000, `widest ${widest} blocks`);
    check("first node answers everything when it can", rpc.every((r) => /mevblocker/.test(r.host)), [...new Set(rpc.map((r) => r.host))].join(" "));
    const first = rpc.filter((r) => r.method === "eth_getLogs" && r.params[0].topics?.[3]).length;
    const saved = await page.evaluate(() => Object.keys(sessionStorage).filter((k) => k.startsWith("sidenotes:")));
    rpc.length = 0;
    await page.reload({ waitUntil: "load" });
    await page.waitForFunction(() => document.querySelectorAll("#live .sn-note").length > 0, null, { timeout: 30000 });
    const early = await page.evaluate(() => document.querySelectorAll("#live .sn-note").length);
    await page.waitForTimeout(2500);
    const again = rpc.filter((r) => r.method === "eth_getLogs" && r.params[0].topics?.[3]).length;
    check("notes saved for the tab, keyed by target", saved.length === 1 && saved[0].endsWith(":eip155:1:" + C), saved.join(" "));
    check("a second visit reads no saved notes again", first > 0 && again === 0, `thread log reads: first visit ${first}, second ${again}; ${early} notes shown at once`);
    // the long ens name wraps and keeps its end
    await page.setViewportSize({ width: 390, height: 844 });
    await page.locator("#live .sn-more button").click().catch(() => {});
    await page.waitForTimeout(1000);
    const nm = await page.evaluate((n) => { const s = [...document.querySelectorAll("#live .sn-name")].find((x) => x.textContent === n); if (!s) return null; const cs = getComputedStyle(s); return { to: cs.textOverflow, ws: cs.whiteSpace, ow: cs.overflowWrap, fits: s.scrollWidth <= s.clientWidth + 1, right: s.getBoundingClientRect().right }; }, fake.NAMES[fake.D]);
    check("390: a long ens name wraps whole, no ellipsis", nm && nm.to !== "ellipsis" && nm.ow === "anywhere" && nm.fits && nm.right <= 390, JSON.stringify(nm));
    check("390: no horizontal overflow with the long name", (await overflow(page)) <= 0);
    await shot(page, "long-name-390", false);
    // sticky heading at 1280 while the opened thread scrolls past
    await page.setViewportSize({ width: 1280, height: 900 });
    await page.waitForTimeout(300);
    const st = await page.evaluate(async () => {
      const left = document.querySelector(".top-text"), right = document.querySelector(".top-live");
      window.scrollTo(0, 300); await new Promise((r) => setTimeout(r, 200));
      const r = { pos: getComputedStyle(left).position, top: left.getBoundingClientRect().top, leftH: left.offsetHeight, rightH: right.offsetHeight };
      window.scrollTo(0, 0); return r;
    });
    check("1280: heading and button pinned while the thread scrolls", st.pos === "sticky" && (st.rightH < st.leftH + 300 || Math.round(st.top) === 24), JSON.stringify(st));
    await page.setViewportSize({ width: 390, height: 844 });
    const st390 = await page.evaluate(() => getComputedStyle(document.querySelector(".top-text")).position);
    check("390: heading not sticky", st390 === "static", st390);
    // copy under "moderation"
    await ctx.grantPermissions(["clipboard-read", "clipboard-write"]);
    const copies = page.locator(".copy");
    check("five copy buttons (brief, hidelists twice, two lines, three lines)", (await copies.count()) === 5, String(await copies.count()));
    await page.locator("#mod-tab-any").click();
    await page.locator("#mod-any .copy").click();
    const clip = await page.evaluate(() => navigator.clipboard.readText()).catch(() => "");
    check("moderation copy puts the three lines on the clipboard", clip.includes("sidenotes.js") && clip.includes("hidelists.js") && clip.split("\n").length === 3, clip.split("\n").length + " lines");
    // links between the two pages use full file names
    const homeLinks = await page.evaluate(() => [...document.querySelectorAll("a[href*='docs']")].map((a) => a.getAttribute("href")));
    check("home links to docs use docs/index.html", homeLinks.length >= 2 && homeLinks.every((h) => /^\.\/docs\/index\.html(#\w+)?$/.test(h)), homeLinks.join(" "));
    await page.goto(base + "/docs/index.html");
    const docLinks = await page.evaluate(() => [...document.querySelectorAll(".brand, .bar nav a:not([target]), .foot-in p:last-child a")].map((a) => a.getAttribute("href")));
    check("docs links use index.html (and ../integrate.txt)", docLinks.every((h) => /index\.html(#\w+)?$/.test(h) || h === "../integrate.txt"), docLinks.join(" "));
    const r = await fetch(base + "/docs/index.html");
    check("docs/index.html is the docs page", r.ok && /<title>sidenotes docs/.test(await r.text()));
    await ctx.close();
  }

  // ---- themes in sidenotes.js with the system in dark mode ----
  {
    const { page, ctx } = await open("/fixture.html", { width: 390, dark: true });
    await page.waitForTimeout(500);
    const bg = await page.evaluate(() => Object.fromEntries(["dark", "site", "auto"].map((id) => [id, getComputedStyle(document.getElementById(id)).backgroundColor])));
    check("system dark: no data-theme is light", bg.site === "rgb(255, 255, 255)", bg.site);
    check("system dark: data-theme=auto follows it", bg.auto === "rgb(11, 11, 11)", bg.auto);
    check("system dark: data-theme=dark is dark", bg.dark === "rgb(11, 11, 11)", bg.dark);
    await ctx.close();
  }

  // ---- docs ----
  for (const width of [1280, 390]) for (const dark of [false, true]) {
    const tag = `docs-${width}-${dark ? "dark" : "light"}`;
    const { page, ctx, errors, outside } = await open("/docs/index.html", { width, dark });
    await page.waitForFunction(() => document.querySelectorAll("#feed li").length > 0 || /unable|no notes/.test(document.getElementById("feed-status").textContent), null, { timeout: 150000 });
    await page.waitForTimeout(2500);
    const rows = await page.evaluate(() => [...document.querySelectorAll("#feed .feed-who")].slice(0, 3).map((r) => r.textContent));
    check(`${tag}: newest notes read "{who} on {thing}"`, rows.length > 0 && rows.every((r) => / on /.test(r)), rows[0] || "");
    check(`${tag}: no horizontal overflow`, (await overflow(page)) <= 0);
    check(`${tag}: no console errors`, errors.length === 0, errors.join(" | "));
    check(`${tag}: no outside requests`, outside.length === 0, outside.join(" "));
    await shot(page, tag, true);
    await ctx.close();
  }
} finally {
  await browser.close();
  server.close();
}
const failed = results.filter((r) => !r.ok);
console.log(`\n${results.length - failed.length}/${results.length} checks passed`);
process.exit(failed.length ? 1 : 0);
