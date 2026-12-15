// Browser interaction test of the built export (../dist), served under /preview/ to prove the
// relative base works. The public RPC URLs from imd-deployment.json are intercepted and answered
// by an in-memory Sidenotes model; a mock EIP-1193 wallet is announced by EIP-6963. No real chain,
// wallet or funds are involved.
//
//   PLAYWRIGHT_MODULE=/path/to/playwright/index.mjs node tests/e2e.mjs [screenshot-dir]
import { createServer } from "node:http";
import { readFileSync, existsSync, mkdirSync } from "node:fs";
import { join, extname, dirname } from "node:path";
import { fileURLToPath } from "node:url";
import assert from "node:assert/strict";
import {
  decodeFunctionData, encodeAbiParameters, multicall3Abi, encodeEventTopics, encodeFunctionResult, keccak256, toBytes, toHex, numberToHex,
} from "viem";

const here = dirname(fileURLToPath(import.meta.url));
const dist = join(here, "../../dist");
const shots = process.argv[2];
if (shots) mkdirSync(shots, { recursive: true });
const manifest = JSON.parse(readFileSync(join(dist, "imd-deployment.json"), "utf8"));
const abi = JSON.parse(readFileSync(join(dist, manifest.contracts[0].abiPath), "utf8"));
const CONTRACT = manifest.contracts[0].address.toLowerCase();
const ev = abi.find((x) => x.type === "event" && x.name === "Note");
const ME = "0x00000000000000000000000000000000000000a1";
const OTHER = "0x00000000000000000000000000000000000000b2";
const THREAD = `eip155:1:${CONTRACT}`;
const FEED = JSON.parse(readFileSync(join(here, "../config/price-feed.json"), "utf8"));
const FEED_ABI = [
  { type: "function", name: "description", stateMutability: "view", inputs: [], outputs: [{ type: "string" }] },
  { type: "function", name: "latestRoundData", stateMutability: "view", inputs: [], outputs: [{ type: "uint80" }, { type: "int256" }, { type: "uint256" }, { type: "uint256" }, { type: "uint80" }] },
];
// 0x30000 gas at 1 gwei and $2400 per ETH: 196608e9 wei * 2400 / 1e18 = $0.47.
const COST = "About 47 cents right now";

// ---- In-memory Sidenotes model ----
// Pointers follow the contract: each Note carries the target's, author's and global last block from
// before it, so the second log in a block points at that same block and a walker follows the first.
const THIRD = "0x00000000000000000000000000000000000000c3";
const chain = {};
function reset(seed) {
  Object.assign(chain, { block: 26631400, logs: [], receipts: new Map(), targets: new Map(), authors: new Map(), lastGlobal: 0, sends: 0, fail: false, batching: false, noPrice: false, gasPrice: 10n ** 9n, holdBlocks: null, holdEstimate: null });
  seed?.();
}
/** Emits everything `fn` emits into one new block, with increasing log indices. */
function sameBlock(fn) { chain.block += 1; chain.batching = true; try { fn(); } finally { chain.batching = false; } }
function emit(author, text, target, parent, kind, { fail = false } = {}) {
  author = author.toLowerCase();
  const a = chain.authors.get(author) ?? { nonce: 0n, last: 0 };
  const th = keccak256(toBytes(target));
  const t = chain.targets.get(th) ?? { first: 0, last: 0, count: 0n };
  if (!chain.batching) chain.block += 1;
  const block = chain.block;
  const hash = keccak256(toBytes(`tx${block}${Math.random()}`));
  if (fail) {
    chain.receipts.set(hash, { status: "0x0", blockNumber: numberToHex(block), logs: [] });
    return { hash };
  }
  const logIndex = chain.logs.filter((l) => parseInt(l.blockNumber, 16) === block).length;
  const id = keccak256(encodeAbiParameters([{ type: "uint256" }, { type: "address" }, { type: "address" }, { type: "uint256" }], [1n, CONTRACT, author, a.nonce]));
  const topics = encodeEventTopics({ abi, eventName: "Note", args: { id, author, targetHash: th } });
  const data = encodeAbiParameters(ev.inputs.filter((i) => !i.indexed),
    [parent, kind, BigInt(t.last), BigInt(a.last), BigInt(chain.lastGlobal), a.nonce, target, text]);
  const log = { address: CONTRACT, topics, data, blockNumber: numberToHex(block), logIndex: numberToHex(logIndex), transactionHash: hash,
    transactionIndex: numberToHex(logIndex), blockHash: keccak256(toBytes(`b${block}`)), removed: false };
  chain.logs.push(log);
  chain.authors.set(author, { nonce: a.nonce + 1n, last: block });
  chain.targets.set(th, { first: t.first || block, last: block, count: t.count + (kind === 0 ? 1n : 0n) });
  chain.lastGlobal = block;
  chain.receipts.set(hash, { status: "0x1", blockNumber: numberToHex(block), logs: [log] });
  return { hash, id };
}
const Z = `0x${"0".repeat(64)}`;
// Nine visible kind-0 notes about the contract; ME has posted three times (nonce 3).
function seedDefault() {
  const n1 = emit(OTHER, "The event layout is easy to index.", THREAD, Z, 0);
  chain.n1 = n1.id;
  emit(ME, "<b>Plain text only</b> https://example.com", THREAD, Z, 0);
  emit(OTHER, "Agreed.", THREAD, n1.id, 0); // reply
  emit(ME, "", THREAD, n1.id, 1); // like by ME
  const bad = emit(OTHER, "This one gets hidden by its author.", THREAD, Z, 0);
  emit(OTHER, "", THREAD, bad.id, 2); // own hide: honoured
  emit(ME, "", THREAD, n1.id, 2); // hide by someone else: ignored
  emit(OTHER, "A note about another site.", "https://name.imd.site", Z, 0);
  const hp = emit(OTHER, "Parent its author hides.", THREAD, Z, 0);
  emit(THIRD, "Reply that outlives its hidden parent.", THREAD, hp.id, 0); // another author's reply stays
  emit(OTHER, "", THREAD, hp.id, 2);
  emit(OTHER, "Older linked note <i>x</i>", THREAD, Z, 0);
  sameBlock(() => {
    emit(OTHER, "Same block, first log. https://example.org", THREAD, Z, 0);
    emit(THIRD, "Same block, second log.", THREAD, Z, 0);
  });
}
// One post about the contract and one about imd:job:1, then 70 likes: more than one page's block budget.
function seedLikes() {
  const p = emit(OTHER, "The only note about this contract.", THREAD, Z, 0);
  emit(OTHER, "A note about job 1.", "imd:job:1", Z, 0);
  for (let i = 0; i < 70; i++) emit(`0x${(0x1000 + i).toString(16).padStart(40, "0")}`, "", THREAD, p.id, 1);
}
// A chain of 20 replies, each to the one before.
function seedDeep() {
  let parent = Z;
  for (let i = 0; i < 20; i++) parent = emit(OTHER, `Reply depth ${i} with a few words to wrap.`, THREAD, parent, 0).id;
}
reset(seedDefault);

function receiptOf(hash) {
  const r = chain.receipts.get(hash);
  if (!r) return null;
  return { transactionHash: hash, transactionIndex: "0x0", blockHash: keccak256(toBytes(`b${r.blockNumber}`)), blockNumber: r.blockNumber,
    from: ME, to: CONTRACT, cumulativeGasUsed: "0x1", gasUsed: "0x1", effectiveGasPrice: "0x1", contractAddress: null,
    logs: r.logs, logsBloom: `0x${"0".repeat(512)}`, status: r.status, type: "0x2" };
}
const revertData = () => {
  const e = abi.find((x) => x.type === "error" && x.inputs.length === 0);
  return e ? keccak256(toBytes(`${e.name}()`)).slice(0, 10) : "0x";
};

function handle(method, params) {
  if (chain.fail && method !== "eth_chainId") throw { code: -32000, message: "mock: RPC unavailable" };
  switch (method) {
    case "eth_chainId": return "0x1";
    case "net_version": return "1";
    case "eth_blockNumber": return numberToHex(chain.block);
    case "eth_gasPrice": case "eth_maxPriorityFeePerGas": return numberToHex(chain.gasPrice);
    case "eth_estimateGas": return "0x30000";
    case "eth_getTransactionCount": return "0x0";
    case "eth_getBlockByNumber": {
      // Ten minutes per mock block, the newest one just now, so older notes read "1h ago" and so on.
      const n = /^0x/.test(params[0]) ? parseInt(params[0], 16) : chain.block;
      return { number: numberToHex(n), hash: keccak256(toBytes(`b${n}`)), baseFeePerGas: "0x3b9aca00", timestamp: numberToHex(Math.floor(Date.now() / 1000) - (chain.block - n) * 600), transactions: [] };
    }
    case "eth_getTransactionReceipt": return receiptOf(params[0]);
    case "eth_getTransactionByHash": { const r = chain.receipts.get(params[0]); return r ? { hash: params[0], blockNumber: r.blockNumber, from: ME, to: CONTRACT } : null; }
    case "eth_getLogs": {
      const f = params[0];
      return chain.logs.filter((l) => l.address === f.address.toLowerCase()
        && parseInt(l.blockNumber, 16) >= parseInt(f.fromBlock, 16) && parseInt(l.blockNumber, 16) <= parseInt(f.toBlock, 16)
        && (f.topics ?? []).every((t, i) => t == null || (Array.isArray(t) ? t.includes(l.topics[i]) : t === l.topics[i])));
    }
    case "eth_call": {
      const { to, data } = params[0];
      if (to?.toLowerCase() === "0xca11bde05977b3631167028862be2a173976ca11") {
        // Multicall3 aggregate3, as wagmi batches reads on mainnet.
        const { args } = decodeFunctionData({ abi: multicall3Abi, data });
        const result = args[0].map((c) => {
          try { return { success: true, returnData: handle("eth_call", [{ to: c.target, data: c.callData }]) }; }
          catch (e) { return { success: false, returnData: e.data ?? "0x" }; }
        });
        return encodeFunctionResult({ abi: multicall3Abi, functionName: "aggregate3", result });
      }
      if (to?.toLowerCase() === FEED.address.toLowerCase()) {
        if (chain.noPrice) throw { code: 3, message: "execution reverted", data: "0x" };
        const { functionName } = decodeFunctionData({ abi: FEED_ABI, data });
        const now = BigInt(Math.floor(Date.now() / 1000));
        return functionName === "description" ? encodeFunctionResult({ abi: FEED_ABI, functionName, result: "ETH / USD" })
          : encodeFunctionResult({ abi: FEED_ABI, functionName, result: [1n, 2400n * 10n ** 8n, now, now, 1n] });
      }
      if (to?.toLowerCase() !== CONTRACT) throw { code: 3, message: "execution reverted", data: "0x" };
      const { functionName, args } = decodeFunctionData({ abi, data });
      if (functionName === "target") { const t = chain.targets.get(args[0]) ?? { first: 0, last: 0, count: 0n }; return encodeFunctionResult({ abi, functionName, result: [BigInt(t.first), BigInt(t.last), t.count] }); }
      if (functionName === "author") { const a = chain.authors.get(args[0].toLowerCase()) ?? { nonce: 0n, last: 0 }; return encodeFunctionResult({ abi, functionName, result: [a.nonce, BigInt(a.last)] }); }
      if (functionName === "lastGlobal") return encodeFunctionResult({ abi, functionName, result: BigInt(chain.lastGlobal) });
      const text = functionName === "post" ? args[0] : args[1];
      if (text === "FORCE_REVERT") throw { code: 3, message: "execution reverted", data: revertData() };
      return "0x";
    }
    case "mock_send": {
      chain.sends++;
      const { from, data } = params[0];
      const { functionName, args } = decodeFunctionData({ abi, data });
      if (functionName === "post") return emit(from, args[0], args[1], args[2], Number(args[3]), { fail: args[0] === "FAIL_ONCHAIN" }).hash;
      return emit(args[0], args[1], args[2], args[3], Number(args[4])).hash; // postWithSig: signature checked on chain, not here
    }
    default: throw { code: -32601, message: `mock: ${method} unsupported` };
  }
}

// ---- Static server for dist under /preview/ ----
const types = { ".html": "text/html", ".js": "text/javascript", ".css": "text/css", ".json": "application/json", ".svg": "image/svg+xml", ".png": "image/png", ".sol": "text/plain" };
const embedPage = `<!doctype html><meta charset="utf-8"><meta name=viewport content="width=device-width"><title>embed</title><body style="font:16px system-ui;margin:16px">
<h1>Host page</h1><div data-sidenotes="EIP155:1:${CONTRACT.toUpperCase().replace("0X", "0x")}"></div><script src="/preview/sidenotes.js" defer></script>`;
const server = createServer((req, res) => {
  const url = decodeURIComponent(req.url.split("?")[0]);
  if (url === "/embed.html") { res.writeHead(200, { "content-type": "text/html" }); return res.end(embedPage); }
  if (!url.startsWith("/preview/")) { res.writeHead(404); return res.end(); }
  let p = join(dist, url.slice("/preview/".length) || "index.html");
  if (!p.startsWith(dist) || !existsSync(p)) { res.writeHead(404); return res.end("missing"); }
  res.writeHead(200, { "content-type": types[extname(p)] ?? "application/octet-stream" });
  res.end(readFileSync(p));
});
await new Promise((r) => server.listen(0, "127.0.0.1", r));
const base = `http://127.0.0.1:${server.address().port}`;

// ---- Mock wallet, injected before page scripts ----
const walletScript = ({ me, rpc, startChain, authorized, global }) => {
  const listeners = {};
  const state = { chainId: startChain, known: new Set([startChain]), reject: false, added: [], calls: [], authorized, sent: [] };
  window.__wallet = state;
  const rpcCall = async (method, params) => {
    const r = await fetch(rpc, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ jsonrpc: "2.0", id: 1, method, params }) });
    const j = await r.json();
    if (j.error) throw Object.assign(new Error(j.error.message), j.error);
    return j.result;
  };
  const emitEv = (e, v) => (listeners[e] || []).forEach((f) => f(v));
  const provider = {
    isMetaMask: false,
    on: (e, f) => { (listeners[e] ||= []).push(f); },
    removeListener: (e, f) => { listeners[e] = (listeners[e] || []).filter((x) => x !== f); },
    async request({ method, params }) {
      state.calls.push(method);
      switch (method) {
        case "eth_requestAccounts": state.authorized = true; emitEv("accountsChanged", [me]); return [me];
        case "eth_accounts": return state.authorized ? [me] : [];
        case "wallet_requestPermissions": case "wallet_getPermissions": return [{ parentCapability: "eth_accounts" }];
        case "wallet_revokePermissions": return null;
        case "eth_chainId": return state.chainId;
        case "wallet_switchEthereumChain": {
          if (state.reject) throw Object.assign(new Error("User rejected the request."), { code: 4001 });
          const id = params[0].chainId;
          if (!state.known.has(id)) throw Object.assign(new Error("Unrecognized chain ID"), { code: 4902 });
          state.chainId = id; emitEv("chainChanged", id); return null;
        }
        case "wallet_addEthereumChain": state.added.push(params[0]); state.known.add(params[0].chainId); return null;
        case "eth_signTypedData_v4": state.typed = JSON.parse(params[1]); return "0x" + "11".repeat(64) + "1b";
        case "eth_sendTransaction":
          // A test can hold one send's answer, then decide it (reject or not) later.
          if (state.holdNext) { state.holdNext = false; await new Promise((r) => { state.release = r; }); }
          if (state.reject) throw Object.assign(new Error("User rejected the request."), { code: 4001 });
          state.sent.push(params[0]);
          return rpcCall("mock_send", [params[0]]);
        default: return rpcCall(method, params);
      }
    },
  };
  if (global) window.ethereum = provider;
  const info = { uuid: "00000000-0000-4000-8000-000000000001", name: "Test Wallet", rdns: "dev.test.wallet",
    icon: "data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' width='28' height='28'%3E%3Crect width='28' height='28' fill='%23333'/%3E%3C/svg%3E" };
  const announce = () => window.dispatchEvent(new CustomEvent("eip6963:announceProvider", { detail: Object.freeze({ info, provider }) }));
  window.addEventListener("eip6963:requestProvider", announce);
  announce();
};

const browserName = process.env.BROWSER ?? "chromium";
const pw = await import(process.env.PLAYWRIGHT_MODULE ?? "playwright");
const browser = await pw[browserName].launch();
console.log("browser:", browserName);
const external = new Set(); // hosts other than the configured RPCs the page tried to reach (blocked here)
const results = [];
async function step(name, fn) {
  // ONLY=<regex> runs just the matching steps (the others are skipped, not counted).
  if (process.env.ONLY && !new RegExp(process.env.ONLY).test(name)) return;
  try { await fn(); results.push(["ok", name]); console.log("ok  ", name); }
  catch (e) { results.push(["FAIL", name, e.message]); console.log("FAIL", name, "\n     ", e.message.split("\n").slice(0, 6).join("\n      ")); }
}
async function newPage(width, { wallet = true, startChain = "0xaa36a7", authorized = false, global = true, userAgent } = {}) {
  const ctx = await browser.newContext({ viewport: { width, height: 844 }, ...(userAgent ? { userAgent } : {}) });
  const page = await ctx.newPage();
  page.errors = [];
  page.on("pageerror", (e) => page.errors.push(e.message));
  page.on("console", (m) => { if (m.type() === "error") page.errors.push(m.text()); });
  const isRpc = (u) => manifest.network.rpcUrls.some((r) => String(u).replace(/\/$/, "") === r.replace(/\/$/, ""));
  await page.route(/^https?:\/\/(?!127\.0\.0\.1)/, (r) => { if (isRpc(r.request().url())) return r.fallback(); external.add(new URL(r.request().url()).host); return r.abort(); });
  await page.route(isRpc, async (route) => {
      const body = JSON.parse(route.request().postData());
      // A test can hold block reads (timestamps) while everything else answers.
      if (chain.holdBlocks && [body].flat().some((b) => b.method === "eth_getBlockByNumber")) await chain.holdBlocks;
      // ...or hold gas estimates while history and every other read answers.
      if (chain.holdEstimate && [body].flat().some((b) => b.method === "eth_estimateGas")) await chain.holdEstimate;
      const one = (b) => { try { return { jsonrpc: "2.0", id: b.id, result: handle(b.method, b.params ?? []) }; } catch (e) { return { jsonrpc: "2.0", id: b.id, error: e }; } };
      await route.fulfill({ contentType: "application/json", body: JSON.stringify(Array.isArray(body) ? body.map(one) : one(body)) });
    });
  if (wallet) await page.addInitScript(walletScript, { me: ME, rpc: manifest.network.rpcUrls[0], startChain, authorized, global });
  return page;
}
const overflow = (page) => page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
const status = (loc) => loc.locator(".status").last();

// Texts as rendered, newest first, for the top level of the site thread or the embed.
const siteTop = (page) => page.locator("#example .notes > .note > .note-text").allInnerTexts();
const embedTop = (root) => root.locator(":scope > ol > li > .sn-text").allInnerTexts();
function assertOrder(texts, ...wanted) {
  const at = wanted.map((w) => texts.findIndex((t) => t.startsWith(w)));
  assert.ok(at.every((i) => i >= 0), `missing one of ${wanted.join(" | ")} in ${JSON.stringify(texts)}`);
  assert.deepEqual([...at].sort((x, y) => x - y), at, `order ${JSON.stringify(texts)}`);
}
const ORDER = ["Same block, second log.", "Same block, first log.", "Older linked note"];

// 1. Disconnected reads, layout and inert markup.
for (const width of [320, 390, 1440]) {
  await step(`read-only page at ${width}px`, async () => {
    reset(seedDefault);
    const page = await newPage(width, { wallet: false });
    await page.goto(`${base}/preview/`);
    await page.getByRole("heading", { name: "Sidenotes" }).waitFor();
    assert.equal(await page.locator("header").getByRole("button").count(), 0, "header has a connect button");
    const thread = page.locator("#example");
    await thread.getByText("The event layout is easy to index.").waitFor({ timeout: 15000 });
    await thread.getByText("Agreed.").waitFor();
    assert.equal(await thread.getByText("This one gets hidden by its author.").count(), 0, "own hide not honoured");
    assert.equal(await thread.getByText("Parent its author hides.").count(), 0, "hidden parent shown");
    assert.equal(await thread.locator(".notes > .note > .note-text", { hasText: "Reply that outlives its hidden parent." }).count(), 1, "reply to hidden parent not at top level");
    assertOrder(await siteTop(page), ...ORDER);
    assert.match(await thread.locator(".note", { hasText: "The event layout is easy to index." }).first().locator(":scope > .actions").innerText(), /Like · 1/);
    assert.equal(await page.locator("#example b, #example i").count(), 0, "markup rendered as HTML");
    assert.equal(await page.locator('#example a[href^="https://example."]').count(), 0, "link made clickable");
    await page.getByText("A note about another site.").waitFor();
    // The contract counts 9 kind-0 notes; two are hidden by their authors, so the thread shows 7.
    await thread.getByText("7 notes about this contract so far").waitFor();
    assert.match(await page.locator(".intro").innerText(), /Comments for anything onchain or on the web, stored on Ethereum, that any site can show and add to\./);
    assert.equal(await page.getByRole("link", { name: "Post a note" }).count(), 0);
    assert.equal(await thread.locator("textarea").first().getAttribute("placeholder"), "Write a note");
    const sections = await page.locator("main > section h2").allInnerTexts();
    assert.deepEqual(sections, ["Notes about this contract", "Add it to a page", "Conventions", "Contract", "Newest notes from everywhere"]);
    assert.equal(await thread.locator("details.signed").count(), 0, "signing box still in the thread");
    assert.equal(await page.locator("section", { has: page.locator("#contract") }).locator("details.signed:not([open])").count(), 1);
    const when = thread.locator(".note .when").first();
    await thread.locator(".note .when", { hasText: /ago|just now/ }).first().waitFor();
    assert.match(await when.getAttribute("title"), /^Block \d+$/);
    assert.equal(await page.getByText(/· block \d+/).count(), 0, "a block number is still shown as text");
    await thread.locator(".composer-row").getByText(COST).waitFor({ timeout: 15000 });
    await thread.locator(".actions").first().getByText(/Like: about 47 cents right now/).waitFor();
    const feedSec = page.locator("section", { has: page.locator("#feed") });
    const site = feedSec.locator(".note", { hasText: "A note about another site." });
    assert.equal(await site.getByRole("link", { name: "name", exact: true }).getAttribute("href"), "https://name.imd.site");
    assert.equal(await site.locator(".target").getAttribute("title"), "https://name.imd.site");
    await feedSec.locator(".note", { hasText: "Older linked note" }).getByText("this contract", { exact: true }).waitFor();
    const own = feedSec.locator(".note", { hasText: "Older linked note" }).getByRole("link", { name: "this contract", exact: true });
    assert.equal(await own.getAttribute("href"), `${manifest.network.explorer}/address/${CONTRACT}`);
    assert.equal(await own.getAttribute("title"), THREAD);
    await feedSec.locator(".note", { hasText: "Agreed." }).getByText(/Reply to 0x0000…00b2: The event layout is easy to index\./).waitFor();
    assert.equal(await page.getByText(/Your account has posted/).count(), 0);
    assert.ok(await thread.getByRole("button", { name: "Post note" }).isDisabled(), "post enabled without wallet");
    await thread.getByRole("button", { name: "Connect wallet" }).first().waitFor();
    // One connect control: opening Reply adds helper text, not a second button.
    const older = thread.locator(".note", { hasText: "Older linked note" }).first().locator(":scope > .actions").getByRole("button", { name: "Reply" });
    await older.click();
    await thread.getByText("Connect your wallet above to reply.").waitFor();
    assert.equal(await page.getByRole("button", { name: "Connect wallet" }).count(), 1, "a second Connect wallet button");
    await older.click();
    assert.ok((await overflow(page)) <= 0, `horizontal overflow ${await overflow(page)}px`);
    if (shots) await page.screenshot({ path: join(shots, `read-${width}.png`), fullPage: width !== 1440 });
    assert.deepEqual(page.errors.filter((e) => !/ERR_FAILED|net::|Analytics SDK/.test(e)), []);
    await page.context().close();
  });
}

await step("without an ETH/USD answer the cost shows gas and gwei only", async () => {
  reset(seedDefault);
  chain.noPrice = true;
  const page = await newPage(390, { wallet: false });
  await page.goto(`${base}/preview/`);
  await page.locator("#example .composer-row").getByText("About 196,608 gas at 1 gwei right now").waitFor({ timeout: 20000 });
  assert.equal(await page.getByText(/cents?|\$/).count(), 0, "a dollar price shown without the feed");
  await page.context().close();
});

await step("a failed ETH/USD refresh drops the dollar quote; a later good read restores it", async () => {
  reset(seedDefault);
  const page = await newPage(390, { wallet: false });
  await page.clock.install();
  await page.goto(`${base}/preview/`);
  const row = page.locator("#example .composer-row");
  await row.getByText(COST).waitFor({ timeout: 20000 });
  chain.noPrice = true;
  await page.clock.runFor(61_000); await page.clock.runFor(5_000);
  await row.getByText("About 196,608 gas at 1 gwei right now").waitFor({ timeout: 15000 });
  chain.noPrice = false;
  await page.clock.runFor(61_000);
  await row.getByText(COST).waitFor({ timeout: 15000 });
  await page.context().close();
});

await step("a new draft clears the old quote and holds Post note until its estimate arrives", async () => {
  reset(seedDefault);
  const page = await newPage(390, { startChain: "0x1", authorized: true });
  await page.goto(`${base}/preview/`);
  const thread = page.locator("#example");
  await thread.locator(".composer-row").getByText(COST).waitFor({ timeout: 20000 });
  await thread.locator("textarea").first().fill("x".repeat(64));
  assert.equal(await thread.locator(".composer-row").getByText(COST).count(), 0, "old quote still shown");
  await thread.locator(".composer-row").getByText("Estimating gas…").waitFor();
  assert.ok(await thread.getByRole("button", { name: "Post note" }).isDisabled(), "Post enabled beside a stale quote");
  await thread.locator(".composer-row").getByText(COST).waitFor({ timeout: 15000 });
  await page.context().close();
});

await step("sidenotes.js re-prices its quotes when gas changes, keeping the draft", async () => {
  reset(seedDefault);
  const p = await newPage(1280, { wallet: false });
  await p.clock.install();
  await p.goto(`${base}/embed.html`);
  const root = p.locator("[data-sidenotes]");
  await root.locator("form.sn-compose .sn-cost", { hasText: COST }).waitFor({ timeout: 20000 });
  await root.locator("form.sn-compose textarea").fill("x");
  await root.locator("form.sn-compose .sn-cost", { hasText: COST }).waitFor({ timeout: 20000 });
  chain.gasPrice = 4n * 10n ** 9n;
  await p.clock.runFor(120_000);
  await root.locator("form.sn-compose .sn-cost", { hasText: "About $1.89 right now" }).waitFor({ timeout: 15000 });
  assert.equal(await root.locator("form.sn-compose textarea").inputValue(), "x");
  await p.context().close();
});

await step("sidenotes.js keeps an open reply draft when timestamps arrive", async () => {
  reset(seedDefault);
  let release; chain.holdBlocks = new Promise((r) => { release = r; });
  const p = await newPage(390, { wallet: false });
  await p.goto(`${base}/embed.html`);
  const root = p.locator("[data-sidenotes]");
  const first = root.locator(":scope > ol > li").first();
  await first.locator(":scope > button", { hasText: "Reply" }).waitFor({ timeout: 20000 });
  await first.locator(":scope > button", { hasText: "Reply" }).click();
  await root.locator("form.sn-reply textarea").fill("Draft matters");
  chain.holdBlocks = null; release();
  await root.locator("li .sn-meta span[title^='Block ']", { hasText: /ago|just now/ }).first().waitFor({ timeout: 10000 });
  assert.equal(await root.locator("form.sn-reply textarea").count(), 1, "reply box lost");
  assert.equal(await root.locator("form.sn-reply textarea").inputValue(), "Draft matters");
  await p.context().close();
});

await step("sidenotes.js: opening Reply clears a wallet rejection", async () => {
  reset(seedDefault);
  const p = await newPage(390, { startChain: "0x1", authorized: true });
  await p.goto(`${base}/embed.html`);
  const root = p.locator("[data-sidenotes]");
  await root.locator("form.sn-compose .sn-cost", { hasText: COST }).waitFor({ timeout: 20000 });
  await p.evaluate(() => { window.__wallet.reject = true; });
  await root.locator("form.sn-compose textarea").fill("Rejected in the embed");
  await root.locator("form.sn-compose .sn-cost", { hasText: COST }).waitFor({ timeout: 20000 });
  await root.getByRole("button", { name: "Post note" }).click();
  await root.getByText("You rejected the request in your wallet. Nothing was sent.").waitFor({ timeout: 15000 });
  await root.locator(":scope > ol > li").first().locator(":scope > button", { hasText: "Reply" }).click();
  await root.locator("form.sn-reply textarea").waitFor();
  assert.equal(await root.getByText("You rejected the request in your wallet. Nothing was sent.").count(), 0, "rejection stayed after Reply opened");
  assert.equal(await root.locator("form.sn-compose textarea").inputValue(), "Rejected in the embed");
  await p.context().close();
});

// 1b. Wallet sheet: a native modal keeps Tab inside, Escape returns focus to whichever control opened it.
await step("connect sheet traps Tab and returns focus (header and composer openers)", async () => {
  reset(seedDefault);
  const page = await newPage(390, { wallet: false });
  await page.goto(`${base}/preview/`);
  const opener = page.locator("#example").getByRole("button", { name: "Connect wallet" }).first();
  await opener.click();
  const sheet = page.getByRole("dialog", { name: "Connect a wallet" });
  await sheet.waitFor();
  for (let i = 0; i < 6; i++) {
    await page.keyboard.press("Tab");
    assert.ok(await page.evaluate(() => !!document.activeElement?.closest("dialog[open]")), `Tab ${i + 1} left the dialog`);
  }
  await page.keyboard.press("Escape");
  await sheet.waitFor({ state: "hidden" });
  assert.equal(await page.evaluate(() => document.activeElement?.textContent), "Connect wallet");
  await opener.click();
  await sheet.waitFor();
  await sheet.getByRole("button", { name: "Close" }).click();
  await sheet.waitFor({ state: "hidden" });
  assert.equal(await page.evaluate(() => document.activeElement?.textContent), "Connect wallet");
  await page.context().close();
});

await step("phone browser lists an EIP-6963 wallet that has no window.ethereum", async () => {
  reset(seedDefault);
  const page = await newPage(390, { global: false, userAgent: "Mozilla/5.0 (iPhone; CPU iPhone OS 17_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/17.0 Mobile/15E148 Safari/604.1" });
  await page.goto(`${base}/preview/`);
  await page.locator("#example").getByRole("button", { name: "Connect wallet" }).first().click();
  const sheet = page.getByRole("dialog", { name: "Connect a wallet" });
  await sheet.getByRole("button", { name: "Test Wallet" }).waitFor();
  await sheet.getByRole("button", { name: "Coinbase Smart Wallet" }).waitFor();
  assert.equal(await sheet.getByRole("button", { name: "Test Wallet" }).count(), 1);
  assert.equal(await sheet.getByText("Browser wallet").count(), 0);
  await sheet.getByRole("link", { name: "Open in MetaMask" }).waitFor();
  await page.context().close();
});

await step("an RPC failure says the count is unavailable, and Try again recovers", async () => {
  reset(seedDefault);
  chain.fail = true;
  const page = await newPage(390, { wallet: false });
  await page.goto(`${base}/preview/`);
  await page.locator("#example").getByText("Note count unavailable").waitFor({ timeout: 45000 });
  await page.locator("#example").getByText("Unable to read notes from the public RPC.").waitFor({ timeout: 45000 });
  chain.fail = false;
  await page.locator("#example").getByRole("button", { name: "Try again" }).click();
  await page.locator("#example").getByText(/7 notes about this contract so far/).waitFor({ timeout: 20000 });
  await page.context().close();
});

// 1c. History that starts with only likes: the count, the example and the feed must agree.
await step("a run of likes is walked past, and a batch with none visible keeps Show older", async () => {
  reset(seedLikes);
  const page = await newPage(390, { wallet: false });
  await page.goto(`${base}/preview/`);
  const thread = page.locator("#example");
  await thread.getByText(/0 notes about this contract shown so far/).waitFor({ timeout: 15000 });
  const feed = page.locator("section", { has: page.locator("#feed") });
  await thread.getByText("No visible notes in this batch.").waitFor({ timeout: 20000 });
  await feed.getByText("No visible notes in this batch.").waitFor({ timeout: 20000 });
  assert.equal(await page.getByText("Yours would be the first").count(), 0);
  assert.equal(await page.getByText("No notes have been posted anywhere yet.").count(), 0);
  await thread.getByRole("button", { name: "Show older notes" }).click();
  await thread.getByText("The only note about this contract.").waitFor({ timeout: 20000 });
  await thread.getByText(/^1 note about this contract so far$/).waitFor({ timeout: 20000 });
  await feed.getByRole("button", { name: "Show older notes" }).click();
  await feed.getByText("A note about job 1.").waitFor({ timeout: 20000 });
  await feed.getByText("The only note about this contract.").waitFor();
  await page.context().close();
});

for (const width of [320, 390]) {
  await step(`a 20-deep reply chain stays readable at ${width}px`, async () => {
    reset(seedDeep);
    const page = await newPage(width, { wallet: false });
    await page.goto(`${base}/preview/`);
    const deepest = page.locator("#example .note-text", { hasText: "Reply depth 19" });
    await deepest.waitFor({ timeout: 20000 });
    const box = await deepest.boundingBox();
    assert.ok(box.width >= width - 120, `deepest text is ${box.width}px wide`);
    assert.ok(box.x + box.width <= width, "deepest text past the viewport");
    assert.ok((await overflow(page)) <= 0, `horizontal overflow ${await overflow(page)}px`);
    if (shots) await page.screenshot({ path: join(shots, `deep-${width}.png`), fullPage: true });
    await page.context().close();
  });
}

// 2. Connect, wrong chain, switch with add fallback, then every write, at a phone and a desktop width.
for (const width of [390, 1280]) {
reset(seedDefault);
const page = await newPage(width);
await page.goto(`${base}/preview/`);
const thread = page.locator("#example");
const W = `@${width}`;
await step(`connect sheet lists the EIP-6963 wallet and Coinbase ${W}`, async () => {
  await thread.getByRole("button", { name: "Connect wallet" }).first().click();
  const sheet = page.getByRole("dialog", { name: "Connect a wallet" });
  await sheet.getByRole("button", { name: "Test Wallet" }).waitFor();
  await sheet.getByRole("button", { name: /Coinbase Wallet/ }).waitFor();
  assert.equal(external.size, 0, `outside hosts before connecting: ${[...external]}`);
  assert.equal(await sheet.getByText("Injected").count(), 0);
  if (shots) await page.screenshot({ path: join(shots, `sheet-${width}.png`) });
  await sheet.getByRole("button", { name: "Test Wallet" }).click();
});
await step(`wrong chain shows one Switch control and blocks posting ${W}`, async () => {
  await page.getByRole("button", { name: "Switch to Ethereum" }).waitFor();
  await thread.getByText("Switch your wallet to Ethereum to post.").waitFor();
  assert.ok(await thread.getByRole("button", { name: "Post note" }).isDisabled());
});
await step(`switch falls back to wallet_addEthereumChain with network.json's parameters ${W}`, async () => {
  await page.getByRole("button", { name: "Switch to Ethereum" }).click();
  await page.getByRole("button", { name: /0x0000…00a1/i }).waitFor();
  const w = await page.evaluate(() => ({ added: window.__wallet.added, chainId: window.__wallet.chainId }));
  assert.deepEqual(w.added, [manifest.walletAddChain]);
  assert.equal(w.chainId, "0x1");
});
await step(`connected page has no author-history line ${W}`, async () => {
  await thread.getByText("The note is public forever.").first().waitFor();
  assert.equal(await page.getByText(/Your account has posted/).count(), 0);
});
await step(`post a note: status comes from the receipt's Note event ${W}`, async () => {
  await thread.locator("textarea").first().fill("Hello from the test wallet.\nSecond line.");
  await thread.getByRole("button", { name: "Post note" }).click();
  const st = thread.locator("form.composer > .status").first();
  await st.getByText(/^Posted · View transaction$/).waitFor({ timeout: 20000 });
  assert.match(await st.getByRole("link").getAttribute("href"), new RegExp(`/tx/${chain.logs.at(-1).transactionHash}$`));
  await thread.getByText("Hello from the test wallet.", { exact: false }).waitFor({ timeout: 15000 });
  await thread.getByText(/8 notes about this contract/).waitFor({ timeout: 15000 });
});
const latest = thread.locator(".thread > .status");
await step(`reply keeps the parent's target, nests, and its receipt stays in the thread status ${W}`, async () => {
  const parent = thread.locator(".note", { hasText: "The event layout is easy to index." }).first();
  await parent.getByRole("button", { name: "Reply" }).first().click();
  await parent.locator("textarea").fill("A reply.");
  await parent.getByRole("button", { name: "Post reply" }).click();
  await parent.locator(".replies").getByText("A reply.").waitFor({ timeout: 20000 });
  assert.equal(chain.logs.at(-1).topics[3], keccak256(toBytes(THREAD)));
  const under = parent.locator(":scope > .status");
  await under.getByText(/^Posted · View transaction$/).waitFor({ timeout: 15000 });
  assert.equal(await parent.locator("textarea").count(), 0, "reply composer should close");
  assert.match(await under.getByRole("link").getAttribute("href"), new RegExp(`/tx/${chain.logs.at(-1).transactionHash}$`));
});
await step(`like records kind 1 ${W}`, async () => {
  const target = thread.locator(".note", { hasText: "Hello from the test wallet." }).first();
  await target.getByRole("button", { name: /^Like/ }).first().click();
  await target.locator(":scope > .status").getByText(/^Posted · View transaction$/).waitFor({ timeout: 20000 });
  await thread.locator(".note", { hasText: "Hello from the test wallet." }).getByRole("button", { name: /Liked · 1/ }).waitFor({ timeout: 15000 });
});
await step(`hide is offered only on own notes, removes the note, and its receipt stays ${W}`, async () => {
  const others = thread.locator(".note", { hasText: "The event layout is easy to index." }).first().locator(":scope > .actions");
  assert.equal(await others.getByRole("button", { name: "Hide" }).count(), 0);
  page.once("dialog", (d) => d.accept());
  await thread.locator(".note", { hasText: "Hello from the test wallet." }).first().getByRole("button", { name: "Hide" }).click();
  await page.waitForFunction(() => ![...document.querySelectorAll("#example .note-text")].some((e) => e.textContent.startsWith("Hello from the test wallet.")), null, { timeout: 20000 });
  await latest.getByText(/^Posted · View transaction$/).waitFor({ timeout: 15000 });
  assert.match(await latest.getByRole("link").getAttribute("href"), new RegExp(`/tx/${chain.logs.at(-1).transactionHash}$`));
});
await step(`a contract revert in simulation is shown and nothing is sent ${W}`, async () => {
  const before = chain.sends;
  await thread.locator("textarea").first().fill("FORCE_REVERT");
  await thread.getByRole("button", { name: "Post note" }).click();
  await thread.getByText(/would reject this|reverted/i).first().waitFor({ timeout: 15000 });
  assert.equal(chain.sends, before);
});
await step(`a transaction that fails on chain is reported from its receipt, not the simulation ${W}`, async () => {
  await thread.locator("textarea").first().fill("FAIL_ONCHAIN");
  await thread.getByRole("button", { name: "Post note" }).click();
  await thread.getByText(/The transaction failed in block \d+\. Nothing was posted\./).waitFor({ timeout: 20000 });
});
await step(`wallet rejection is reported and nothing is sent ${W}`, async () => {
  const before = chain.sends;
  await page.evaluate(() => { window.__wallet.reject = true; });
  await thread.locator("textarea").first().fill("Rejected note");
  await thread.getByRole("button", { name: "Post note" }).click();
  await thread.getByText("You rejected the request in your wallet. Nothing was sent.").waitFor({ timeout: 15000 });
  assert.equal(chain.sends, before);
  await page.evaluate(() => { window.__wallet.reject = false; });
});
await step(`an error clears on the next action and never sits next to a later success ${W}`, async () => {
  const other = thread.locator(".note", { hasText: "Older linked note" }).first();
  await other.getByRole("button", { name: /^Like/ }).first().click();
  await other.locator(":scope > .status").getByText(/^Posted · View transaction$/).waitFor({ timeout: 20000 });
  assert.equal(await page.getByText("You rejected the request in your wallet. Nothing was sent.").count(), 0, "old error still shown");
});
await step(`opening Reply clears a wallet rejection ${W}`, async () => {
  await page.evaluate(() => { window.__wallet.reject = true; });
  await thread.locator("textarea").first().fill("Rejected again");
  await thread.getByRole("button", { name: "Post note" }).click();
  await thread.getByText("You rejected the request in your wallet. Nothing was sent.").waitFor({ timeout: 15000 });
  await page.evaluate(() => { window.__wallet.reject = false; });
  const other = thread.locator(".note", { hasText: "Older linked note" }).first();
  const reply = other.locator(":scope > .actions").getByRole("button", { name: "Reply" });
  await reply.click();
  await other.locator("textarea").waitFor();
  assert.equal(await page.getByText("You rejected the request in your wallet. Nothing was sent.").count(), 0, "rejection stayed after Reply opened");
  await reply.click();
});
await step(`a late rejection of an older post never shows beside a newer success ${W}`, async () => {
  await page.evaluate(() => { window.__wallet.holdNext = true; });
  const before = chain.sends;
  await thread.locator("textarea").first().fill("Held post");
  await thread.getByRole("button", { name: "Post note" }).click();
  await page.waitForFunction(() => typeof window.__wallet.release === "function");
  const like = thread.locator(".note", { hasText: "Reply that outlives its hidden parent." }).first();
  await like.locator(":scope > .actions").getByRole("button", { name: /^Like/ }).click();
  await like.locator(":scope > .status").getByText(/^Posted · View transaction$/).waitFor({ timeout: 20000 });
  await page.evaluate(() => { window.__wallet.reject = true; const r = window.__wallet.release; window.__wallet.release = null; r(); });
  await page.waitForTimeout(1500);
  await page.evaluate(() => { window.__wallet.reject = false; });
  assert.equal(await page.getByText("You rejected the request in your wallet. Nothing was sent.").count(), 0, "late rejection shown beside a newer success");
  await like.locator(":scope > .status").getByText(/^Posted · View transaction$/).waitFor();
  assert.equal(chain.sends, before + 1, "exactly one send (the like)");
});
await step(`sign a note (EIP-712) and send it with postWithSig ${W}`, async () => {
  const box = page.locator("details.signed");
  await box.locator("summary").click();
  await box.getByLabel("Note to sign").fill("Signed, sponsored.");
  await box.getByRole("button", { name: "Sign note" }).click();
  const out = box.getByLabel("Signed note: give this to the sender");
  await out.waitFor();
  const typed = await page.evaluate(() => window.__wallet.typed);
  assert.equal(typed.domain.name, "Sidenotes");
  assert.equal(typed.domain.version, "1");
  assert.equal(Number(typed.domain.chainId), 1);
  assert.equal(typed.domain.verifyingContract.toLowerCase(), CONTRACT);
  assert.deepEqual(typed.types.Post.map((f) => `${f.type} ${f.name}`).join(","), "address author,string text,string target,bytes32 parent,uint8 kind,uint256 nonce,uint256 deadline");
  await box.getByLabel("Send a signed note (you pay the gas)").fill(await out.inputValue());
  await box.getByRole("button", { name: "Send signed note" }).click();
  await box.getByText(/^Posted · View transaction$/).waitFor({ timeout: 20000 });
  assert.match(await box.innerText(), /sponsor pays the gas|lets a sponsor pay the gas/);
  await thread.locator(".notes").getByText("Signed, sponsored.").waitFor({ timeout: 15000 });
});
await step(`connected page has no horizontal overflow and no errors ${W}`, async () => {
  assert.ok((await overflow(page)) <= 0);
  if (shots) await page.screenshot({ path: join(shots, `connected-${width}.png`), fullPage: true });
  assert.deepEqual(page.errors.filter((e) => !/ERR_FAILED|net::|Analytics SDK/.test(e)), []);
});
await page.context().close();
}

// 2b. Review findings: the cost shows before the wallet opens for Like and Hide, and a late failed
// receipt from an older action never sits beside a newer success. Site and embed.
function holdEstimates() { let release; chain.holdEstimate = new Promise((r) => { release = r; }); return () => { chain.holdEstimate = null; release(); }; }
const costLower = `${COST[0].toLowerCase()}${COST.slice(1)}`;
async function connectSite(page) {
  const thread = page.locator("#example");
  await thread.getByRole("button", { name: "Connect wallet" }).first().click();
  await page.getByRole("dialog", { name: "Connect a wallet" }).getByRole("button", { name: "Test Wallet" }).click();
  await thread.getByText("The note is public forever.").first().waitFor({ timeout: 15000 });
  return thread;
}
const sends = (page) => page.evaluate(() => window.__wallet.calls.filter((c) => c === "eth_sendTransaction").length);
for (const width of [390, 1280]) {
  await step(`site: Like and Hide wait for their gas estimate @${width}`, async () => {
    reset(seedDefault);
    const release = holdEstimates();
    const page = await newPage(width, { startChain: "0x1" });
    await page.goto(`${base}/preview/`);
    const thread = await connectSite(page);
    const other = thread.locator(".note", { hasText: "Older linked note" }).first().locator(":scope > .actions");
    const own = thread.locator(".note", { hasText: "<b>Plain text only</b>" }).first().locator(":scope > .actions");
    await other.getByText("Like: estimating gas…").waitFor({ timeout: 15000 });
    await own.getByText("Like or hide: estimating gas…").waitFor({ timeout: 15000 });
    assert.ok(await other.getByRole("button", { name: /^Like/ }).isDisabled(), "Like enabled before its estimate");
    assert.ok(await own.getByRole("button", { name: "Hide" }).isDisabled(), "Hide enabled before its estimate");
    page.on("dialog", (d) => d.accept());
    await other.getByRole("button", { name: /^Like/ }).click({ force: true });
    await own.getByRole("button", { name: "Hide" }).click({ force: true });
    await page.waitForTimeout(800);
    assert.equal(await sends(page), 0, "wallet opened before the estimate");
    release();
    await other.getByText(`Like: ${costLower}`).waitFor({ timeout: 15000 });
    await own.getByText(`Like or hide: ${costLower}`).waitFor({ timeout: 15000 });
    assert.ok(await other.getByRole("button", { name: /^Like/ }).isEnabled());
    assert.ok(await own.getByRole("button", { name: "Hide" }).isEnabled());
    await other.getByRole("button", { name: /^Like/ }).click();
    await thread.locator(".note", { hasText: "Older linked note" }).first().locator(":scope > .status").getByText(/^Posted · View transaction$/).waitFor({ timeout: 20000 });
    assert.equal(await sends(page), 1);
    await page.context().close();
  });
}
await step("site: Like and Hide keep the gas-and-gwei quote usable when only ETH/USD fails", async () => {
  reset(seedDefault);
  chain.noPrice = true;
  const page = await newPage(390, { startChain: "0x1" });
  await page.goto(`${base}/preview/`);
  const thread = await connectSite(page);
  const own = thread.locator(".note", { hasText: "<b>Plain text only</b>" }).first().locator(":scope > .actions");
  await own.getByText("Like or hide: about 196,608 gas at 1 gwei right now").waitFor({ timeout: 20000 });
  assert.ok(await own.getByRole("button", { name: "Hide" }).isEnabled());
  await page.context().close();
});
await step("site: a late failed receipt never shows beside a newer success @390", async () => {
  reset(seedDefault);
  const page = await newPage(390, { startChain: "0x1" });
  await page.goto(`${base}/preview/`);
  const thread = await connectSite(page);
  const like = () => thread.locator(".note", { hasText: "Older linked note" }).first();
  await like().locator(":scope > .actions").getByText(/^Like: about/).waitFor({ timeout: 20000 });
  await page.evaluate(() => { window.__wallet.holdNext = true; });
  const before = chain.sends;
  await thread.locator("textarea").first().fill("FAIL_ONCHAIN");
  await thread.getByRole("button", { name: "Post note" }).click();
  await page.waitForFunction(() => typeof window.__wallet.release === "function");
  await like().locator(":scope > .actions").getByRole("button", { name: /^Like/ }).click();
  await like().locator(":scope > .status").getByText(/^Posted · View transaction$/).waitFor({ timeout: 20000 });
  await page.evaluate(() => { const r = window.__wallet.release; window.__wallet.release = null; r(); });
  await page.waitForFunction(() => window.__wallet.sent.length === 2, null, { timeout: 15000 });
  await thread.getByRole("button", { name: "Post note" }).waitFor({ timeout: 15000 }); // no longer "Posting…"
  await page.waitForTimeout(2000);
  assert.equal(chain.sends, before + 2);
  assert.equal(chain.receipts.get(chain.logs.at(-1).transactionHash).status, "0x1");
  assert.equal(await page.getByText(/The transaction failed in block/).count(), 0, "late failed receipt shown beside a newer success");
  await like().locator(":scope > .status").getByText(/^Posted · View transaction$/).waitFor();
  await page.context().close();
});
await step("sidenotes.js: Like and Hide wait for their gas estimate", async () => {
  reset(seedDefault);
  const release = holdEstimates();
  const p = await newPage(390, { startChain: "0x1", authorized: true });
  await p.goto(`${base}/embed.html`);
  const root = p.locator("[data-sidenotes]");
  const other = () => root.locator("li", { hasText: "Older linked note" }).first();
  const own = () => root.locator("li", { hasText: "<b>Plain text only</b>" }).first();
  await own().locator(":scope > button", { hasText: "Hide" }).waitFor({ timeout: 15000 });
  await other().locator(":scope > .sn-cost", { hasText: "Like: estimating gas…" }).waitFor({ timeout: 15000 });
  assert.ok(await other().locator(":scope > button", { hasText: "Like" }).isDisabled(), "embed Like enabled before its estimate");
  assert.ok(await own().locator(":scope > button", { hasText: "Hide" }).isDisabled(), "embed Hide enabled before its estimate");
  await other().locator(":scope > button", { hasText: "Like" }).click({ force: true });
  await own().locator(":scope > button", { hasText: "Hide" }).click({ force: true });
  await p.waitForTimeout(800);
  assert.equal(await sends(p), 0, "embed wallet opened before the estimate");
  release();
  await other().locator(":scope > .sn-cost", { hasText: `Like: ${costLower}` }).waitFor({ timeout: 15000 });
  await own().locator(":scope > .sn-cost", { hasText: `Like or hide: ${costLower}` }).waitFor({ timeout: 15000 });
  assert.ok(await other().locator(":scope > button", { hasText: "Like" }).isEnabled());
  assert.ok(await own().locator(":scope > button", { hasText: "Hide" }).isEnabled());
  await other().locator(":scope > button", { hasText: "Like" }).click();
  await other().locator(":scope > .sn-status", { hasText: /^Posted · View transaction$/ }).waitFor({ timeout: 20000 });
  assert.equal(await sends(p), 1);
  assert.deepEqual(p.errors, []);
  await p.context().close();
});
await step("sidenotes.js: a late failed receipt never shows beside a newer success", async () => {
  reset(seedDefault);
  const p = await newPage(390, { startChain: "0x1", authorized: true });
  await p.goto(`${base}/embed.html`);
  const root = p.locator("[data-sidenotes]");
  const other = () => root.locator("li", { hasText: "Older linked note" }).first();
  await other().locator(":scope > .sn-cost", { hasText: /Like: about/ }).waitFor({ timeout: 20000 });
  await p.evaluate(() => { window.__wallet.holdNext = true; });
  await root.locator("form.sn-compose textarea").fill("FAIL_ONCHAIN");
  await root.locator("form.sn-compose .sn-cost", { hasText: /^About/ }).waitFor({ timeout: 15000 });
  await root.getByRole("button", { name: "Post note" }).click();
  await p.waitForFunction(() => typeof window.__wallet.release === "function");
  await other().locator(":scope > button", { hasText: "Like" }).click();
  await other().locator(":scope > .sn-status", { hasText: /^Posted · View transaction$/ }).waitFor({ timeout: 20000 });
  await p.evaluate(() => { const r = window.__wallet.release; window.__wallet.release = null; r(); });
  await p.waitForFunction(() => window.__wallet.sent.length === 2, null, { timeout: 15000 });
  await p.waitForTimeout(4500); // the embed polls receipts every 3 s
  assert.equal(await root.getByText(/The transaction failed in block/).count(), 0, "embed: late failed receipt shown beside a newer success");
  await other().locator(":scope > .sn-status", { hasText: /^Posted · View transaction$/ }).waitFor();
  assert.ok(await root.getByRole("button", { name: "Post note" }).isEnabled(), "embed Post note stayed held");
  await p.context().close();
});

// 3. The standalone embed on a host page: reads, order, then post, reply, like and hide.
for (const width of [390, 1280]) {
  for (const authorized of [true, false]) {
    await step(`sidenotes.js embed at ${width}px, wallet ${authorized ? "already authorized" : "connected from the embed"}`, async () => {
      reset(seedDefault);
      const p = await newPage(width, { startChain: "0x1", authorized });
      await p.goto(`${base}/embed.html`);
      const root = p.locator("[data-sidenotes]");
      await root.getByText("The event layout is easy to index.").waitFor({ timeout: 15000 });
      assert.equal(await root.locator("b, i, a").count(), 0, "markup or link rendered");
      assert.equal(await root.getByText("This one gets hidden by its author.").count(), 0);
      assert.equal(await root.getByText("Parent its author hides.").count(), 0);
      assert.equal(await root.locator(":scope > ol > li > .sn-text", { hasText: "Reply that outlives its hidden parent." }).count(), 1, "reply to a hidden parent lost");
      assertOrder(await embedTop(root), ...ORDER);
      assert.equal(await root.locator("form.sn-compose textarea").getAttribute("placeholder"), "Write a note");
      await root.locator("li .sn-meta span[title^='Block ']", { hasText: /ago|just now/ }).first().waitFor({ timeout: 10000 });
      await root.locator("form.sn-compose .sn-cost", { hasText: COST }).waitFor({ timeout: 10000 });
      const mine = root.locator("li", { hasText: "<b>Plain text only</b>" }).first();
      if (authorized) {
        await mine.getByRole("button", { name: "Hide" }).waitFor({ timeout: 10000 });
        assert.ok(await p.evaluate(() => window.__wallet.calls.includes("eth_accounts") && !window.__wallet.calls.includes("eth_requestAccounts")));
      } else {
        assert.equal(await mine.getByRole("button", { name: "Hide" }).count(), 0);
        await root.getByRole("button", { name: "Connect wallet" }).click();
        await mine.getByRole("button", { name: "Hide" }).waitFor({ timeout: 10000 });
      }
      assert.equal(await root.locator("li", { hasText: "The event layout is easy to index." }).first().locator(":scope > button", { hasText: "Hide" }).count(), 0, "Hide on someone else's note");
      await root.locator("textarea").last().fill(`Embed note ${width}`);
      await root.getByRole("button", { name: "Post note" }).click();
      await root.locator(".sn-status", { hasText: /^Posted · View transaction$/ }).waitFor({ timeout: 20000 });
      await root.getByText(`Embed note ${width}`).waitFor();
      assert.equal(await root.locator("form.sn-compose textarea").inputValue(), "", "draft not cleared after the confirmed post");
      assert.equal(chain.logs.at(-1).topics[3], keccak256(toBytes(THREAD)), "embed did not lowercase the target");
      // Reply
      const parent = root.locator("li", { hasText: "The event layout is easy to index." }).first();
      await parent.locator(":scope > button", { hasText: "Reply" }).click();
      await root.locator("form.sn-reply textarea").fill(`Embed reply ${width}`);
      await root.getByRole("button", { name: "Post reply" }).click();
      await root.locator("li .sn-status", { hasText: /^Posted · View transaction$/ }).waitFor({ timeout: 20000 });
      await root.locator("li li", { hasText: `Embed reply ${width}` }).first().waitFor();
      const replyArgs = decodeFunctionData({ abi, data: (await p.evaluate(() => window.__wallet.sent.at(-1))).data }).args;
      assert.equal(replyArgs[1], THREAD, "reply target");
      assert.equal(replyArgs[2], chain.n1, "reply parent");
      // Like
      const likeable = root.locator("li", { hasText: `Embed note ${width}` }).first();
      await likeable.locator(":scope > button", { hasText: "Like" }).click();
      await likeable.locator(":scope > .sn-status", { hasText: /^Posted · View transaction$/ }).waitFor({ timeout: 20000 });
      await root.locator("li", { hasText: `Embed note ${width}` }).first().getByText("1 like").waitFor();
      // Hide own note
      await root.locator("li", { hasText: "<b>Plain text only</b>" }).first().locator(":scope > button", { hasText: "Hide" }).click();
      await root.locator(":scope > ol > .sn-status", { hasText: /^Posted · View transaction$/ }).waitFor({ timeout: 20000 });
      assert.equal(await root.locator(".sn-status", { hasText: /Posted/ }).count(), 1, "an older result stayed next to a newer one");
      assert.equal(await root.getByText("<b>Plain text only</b>", { exact: false }).count(), 0);
      assert.equal(Number(decodeFunctionData({ abi, data: (await p.evaluate(() => window.__wallet.sent.at(-1))).data }).args[3]), 2);
      assert.ok((await overflow(p)) <= 0);
      if (shots) await p.screenshot({ path: join(shots, `embed-${width}-${authorized ? "auth" : "connect"}.png`), fullPage: true });
      assert.deepEqual(p.errors, []);
      await p.context().close();
    });
  }
  await step(`sidenotes.js keeps an unsent draft across Show older at ${width}px`, async () => {
    reset(seedLikes);
    const p = await newPage(width, { startChain: "0x1" });
    await p.goto(`${base}/embed.html`);
    const root = p.locator("[data-sidenotes]");
    await root.getByText(/No visible notes about .* in this batch\./).waitFor({ timeout: 20000 });
    await root.locator("form.sn-compose textarea").fill("Unsent draft before pagination");
    await root.getByRole("button", { name: "Show older notes" }).click();
    await root.getByText("The only note about this contract.").waitFor({ timeout: 20000 });
    assert.equal(await root.locator("form.sn-compose textarea").inputValue(), "Unsent draft before pagination");
    await p.context().close();
  });
}
await step("sidenotes.js: a 20-deep reply chain fits 320px", async () => {
  reset(seedDeep);
  const p = await newPage(320, { wallet: false });
  await p.goto(`${base}/embed.html`);
  const deepest = p.locator("[data-sidenotes] .sn-text", { hasText: "Reply depth 19" });
  await deepest.waitFor({ timeout: 20000 });
  assert.ok((await deepest.boundingBox()).width >= 180);
  assert.ok((await overflow(p)) <= 0);
  await p.context().close();
});

await browser.close();
server.close();
const failed = results.filter((r) => r[0] === "FAIL");
console.log(`\nblocked external hosts: ${[...external].join(", ") || "none"}`);
if (external.size) { console.log("FAIL the page tried to reach hosts other than its RPCs"); process.exit(1); }
console.log(`\n${results.length - failed.length}/${results.length} passed`);
process.exit(failed.length ? 1 : 0);
