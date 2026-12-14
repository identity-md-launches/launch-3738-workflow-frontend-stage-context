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
const { chromium } = await import(process.env.PLAYWRIGHT_MODULE ?? "playwright");
const manifest = JSON.parse(readFileSync(join(dist, "imd-deployment.json"), "utf8"));
const abi = JSON.parse(readFileSync(join(dist, manifest.contracts[0].abiPath), "utf8"));
const CONTRACT = manifest.contracts[0].address.toLowerCase();
const ev = abi.find((x) => x.type === "event" && x.name === "Note");
const ME = "0x00000000000000000000000000000000000000a1";
const OTHER = "0x00000000000000000000000000000000000000b2";
const THREAD = `eip155:1:${CONTRACT}`;

// ---- In-memory Sidenotes model ----
const chain = { block: 26631400, logs: [], receipts: new Map(), targets: new Map(), authors: new Map(), lastGlobal: 0, sends: 0 };
function emit(author, text, target, parent, kind, { fail = false } = {}) {
  author = author.toLowerCase();
  const a = chain.authors.get(author) ?? { nonce: 0n, last: 0 };
  const th = keccak256(toBytes(target));
  const t = chain.targets.get(th) ?? { first: 0, last: 0, count: 0n };
  chain.block += 1;
  const block = chain.block;
  const hash = keccak256(toBytes(`tx${block}${Math.random()}`));
  if (fail) {
    chain.receipts.set(hash, { status: "0x0", blockNumber: numberToHex(block), logs: [] });
    return { hash };
  }
  const id = keccak256(encodeAbiParameters([{ type: "uint256" }, { type: "address" }, { type: "address" }, { type: "uint256" }], [1n, CONTRACT, author, a.nonce]));
  const topics = encodeEventTopics({ abi, eventName: "Note", args: { id, author, targetHash: th } });
  const data = encodeAbiParameters(ev.inputs.filter((i) => !i.indexed),
    [parent, kind, BigInt(t.last), BigInt(a.last), BigInt(chain.lastGlobal), a.nonce, target, text]);
  const log = { address: CONTRACT, topics, data, blockNumber: numberToHex(block), logIndex: "0x0", transactionHash: hash,
    transactionIndex: "0x0", blockHash: keccak256(toBytes(`b${block}`)), removed: false };
  chain.logs.push(log);
  chain.authors.set(author, { nonce: a.nonce + 1n, last: block });
  chain.targets.set(th, { first: t.first || block, last: block, count: t.count + (kind === 0 ? 1n : 0n) });
  chain.lastGlobal = block;
  chain.receipts.set(hash, { status: "0x1", blockNumber: numberToHex(block), logs: [log] });
  return { hash, id };
}
const Z = `0x${"0".repeat(64)}`;
const n1 = emit(OTHER, "The event layout is easy to index.", THREAD, Z, 0);
emit(ME, "<b>Plain text only</b> https://example.com", THREAD, Z, 0);
emit(OTHER, "Agreed.", THREAD, n1.id, 0); // reply
emit(ME, "", THREAD, n1.id, 1); // like by ME
const bad = emit(OTHER, "This one gets hidden by its author.", THREAD, Z, 0);
emit(OTHER, "", THREAD, bad.id, 2); // own hide: honoured
emit(ME, "", THREAD, n1.id, 2); // hide by someone else: ignored
emit(OTHER, "A note about another site.", "https://name.imd.site", Z, 0);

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
  switch (method) {
    case "eth_chainId": return "0x1";
    case "net_version": return "1";
    case "eth_blockNumber": return numberToHex(chain.block);
    case "eth_gasPrice": case "eth_maxPriorityFeePerGas": return "0x3b9aca00";
    case "eth_estimateGas": return "0x30000";
    case "eth_getTransactionCount": return "0x0";
    case "eth_getBlockByNumber": return { number: numberToHex(chain.block), hash: keccak256(toBytes(`b${chain.block}`)), baseFeePerGas: "0x3b9aca00", timestamp: numberToHex(Math.floor(Date.now() / 1000)), transactions: [] };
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
const walletScript = ({ me, rpc, startChain }) => {
  const listeners = {};
  const state = { chainId: startChain, known: new Set([startChain]), reject: false, added: [], calls: [] };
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
          if (state.reject) throw Object.assign(new Error("User rejected the request."), { code: 4001 });
          return rpcCall("mock_send", [params[0]]);
        default: return rpcCall(method, params);
      }
    },
  };
  window.ethereum = provider;
  const info = { uuid: "00000000-0000-4000-8000-000000000001", name: "Test Wallet", rdns: "dev.test.wallet",
    icon: "data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' width='28' height='28'%3E%3Crect width='28' height='28' fill='%23333'/%3E%3C/svg%3E" };
  const announce = () => window.dispatchEvent(new CustomEvent("eip6963:announceProvider", { detail: Object.freeze({ info, provider }) }));
  window.addEventListener("eip6963:requestProvider", announce);
  announce();
};

const browser = await chromium.launch();
const external = new Set(); // hosts other than the configured RPCs the page tried to reach (blocked here)
const results = [];
async function step(name, fn) {
  try { await fn(); results.push(["ok", name]); console.log("ok  ", name); }
  catch (e) { results.push(["FAIL", name, e.message]); console.log("FAIL", name, "\n     ", e.message.split("\n").slice(0, 6).join("\n      ")); }
}
async function newPage(width, { wallet = true, startChain = "0xaa36a7" } = {}) {
  const ctx = await browser.newContext({ viewport: { width, height: 844 } });
  const page = await ctx.newPage();
  page.errors = [];
  page.on("pageerror", (e) => page.errors.push(e.message));
  page.on("console", (m) => { if (m.type() === "error") page.errors.push(m.text()); });
  const isRpc = (u) => manifest.network.rpcUrls.some((r) => String(u).replace(/\/$/, "") === r.replace(/\/$/, ""));
  await page.route(/^https?:\/\/(?!127\.0\.0\.1)/, (r) => { if (isRpc(r.request().url())) return r.fallback(); external.add(new URL(r.request().url()).host); return r.abort(); });
  await page.route(isRpc, async (route) => {
      const body = JSON.parse(route.request().postData());
      const one = (b) => { try { return { jsonrpc: "2.0", id: b.id, result: handle(b.method, b.params ?? []) }; } catch (e) { return { jsonrpc: "2.0", id: b.id, error: e }; } };
      await route.fulfill({ contentType: "application/json", body: JSON.stringify(Array.isArray(body) ? body.map(one) : one(body)) });
    });
  if (wallet) await page.addInitScript(walletScript, { me: ME, rpc: manifest.network.rpcUrls[0], startChain });
  return page;
}
const overflow = (page) => page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
const status = (loc) => loc.locator(".status").last();

// 1. Disconnected reads, layout and inert markup.
for (const width of [320, 390, 1440]) {
  await step(`read-only page at ${width}px`, async () => {
    const page = await newPage(width, { wallet: false });
    await page.goto(`${base}/preview/`);
    await page.getByRole("button", { name: "Connect" }).waitFor();
    const thread = page.locator("#example");
    await thread.getByText("The event layout is easy to index.").waitFor({ timeout: 15000 });
    await thread.getByText("Agreed.").waitFor();
    assert.equal(await thread.getByText("This one gets hidden by its author.").count(), 0, "own hide not honoured");
    assert.match(await thread.locator(".note", { hasText: "The event layout is easy to index." }).first().locator(":scope > .actions").innerText(), /Like · 1/);
    assert.equal(await page.locator("#example b").count(), 0, "markup rendered as HTML");
    assert.equal(await page.locator('#example a[href="https://example.com"]').count(), 0, "link made clickable");
    await page.getByText("A note about another site.").waitFor();
    assert.match(await page.locator(".intro").innerText(), /4 notes about this contract so far/);
    assert.ok(await thread.getByRole("button", { name: "Post note" }).isDisabled(), "post enabled without wallet");
    await thread.getByText("Connect a wallet to post.").waitFor();
    assert.ok((await overflow(page)) <= 0, `horizontal overflow ${await overflow(page)}px`);
    if (shots) await page.screenshot({ path: join(shots, `read-${width}.png`), fullPage: width !== 1440 });
    assert.deepEqual(page.errors.filter((e) => !/ERR_FAILED|net::|Analytics SDK/.test(e)), []);
    await page.context().close();
  });
}

// 2. Connect, wrong chain, switch with add fallback, then every write.
const page = await newPage(390);
await page.goto(`${base}/preview/`);
const thread = page.locator("#example");
await step("connect sheet lists the EIP-6963 wallet and Coinbase", async () => {
  await page.getByRole("button", { name: "Connect" }).click();
  const sheet = page.getByRole("dialog", { name: "Connect a wallet" });
  await sheet.getByRole("button", { name: "Test Wallet" }).waitFor();
  await sheet.getByRole("button", { name: /Coinbase Wallet/ }).waitFor();
  assert.equal(await sheet.getByText("Injected").count(), 0);
  if (shots) await page.screenshot({ path: join(shots, "sheet-390.png") });
  await sheet.getByRole("button", { name: "Test Wallet" }).click();
});
await step("wrong chain shows one Switch control and blocks posting", async () => {
  await page.getByRole("button", { name: "Switch to Ethereum" }).waitFor();
  await thread.getByText("Switch your wallet to Ethereum to post.").waitFor();
  assert.ok(await thread.getByRole("button", { name: "Post note" }).isDisabled());
});
await step("switch falls back to wallet_addEthereumChain with network.json's parameters", async () => {
  await page.getByRole("button", { name: "Switch to Ethereum" }).click();
  await page.getByRole("button", { name: /0x0000…00a1/i }).waitFor();
  const w = await page.evaluate(() => ({ added: window.__wallet.added, chainId: window.__wallet.chainId }));
  assert.deepEqual(w.added, [manifest.walletAddChain]);
  assert.equal(w.chainId, "0x1");
});
await step("connected reads show author(address) state", async () => {
  await thread.getByText(/Your account has posted 3 notes of any kind/).waitFor();
});
await step("post a note: status comes from the receipt's Note event", async () => {
  await thread.locator("textarea").first().fill("Hello from the test wallet.\nSecond line.");
  await thread.getByRole("button", { name: "Post note" }).click();
  await thread.getByText(/Note 0x[0-9a-f]{4}…[0-9a-f]{4} recorded in block \d+ \(author nonce 3\)/).waitFor({ timeout: 20000 });
  await thread.getByText("Hello from the test wallet.", { exact: false }).waitFor({ timeout: 15000 });
  await page.locator(".intro").getByText(/5 notes about this contract/).waitFor({ timeout: 15000 });
});
await step("reply keeps the parent's target and nests", async () => {
  const parent = thread.locator(".note", { hasText: "The event layout is easy to index." }).first();
  await parent.getByRole("button", { name: "Reply" }).first().click();
  await parent.locator("textarea").fill("A reply.");
  await parent.getByRole("button", { name: "Post reply" }).click();
  await parent.locator(".replies").getByText("A reply.").waitFor({ timeout: 20000 });
  const last = chain.logs.at(-1);
  assert.equal(last.topics[3], keccak256(toBytes(THREAD)));
});
await step("like records kind 1", async () => {
  const target = thread.locator(".note", { hasText: "Hello from the test wallet." }).first();
  await target.getByRole("button", { name: /^Like/ }).first().click();
  await target.getByText(/Like 0x[0-9a-f]{4}…[0-9a-f]{4} recorded in block/).waitFor({ timeout: 20000 }).catch(async (e) => { console.log(await thread.innerText()); throw e; });
  await thread.locator(".note", { hasText: "Hello from the test wallet." }).getByRole("button", { name: /Liked · 1/ }).waitFor({ timeout: 15000 });
});
await step("hide is offered only on own notes and removes the note", async () => {
  const others = thread.locator(".note", { hasText: "The event layout is easy to index." }).first().locator(":scope > .actions");
  assert.equal(await others.getByRole("button", { name: "Hide" }).count(), 0);
  page.once("dialog", (d) => d.accept());
  await thread.locator(".note", { hasText: "Hello from the test wallet." }).first().getByRole("button", { name: "Hide" }).click();
  await page.waitForFunction(() => ![...document.querySelectorAll("#example .note-text")].some((e) => e.textContent.startsWith("Hello from the test wallet.")), null, { timeout: 20000 });
});
await step("a contract revert in simulation is shown and nothing is sent", async () => {
  const before = chain.sends;
  await thread.locator("textarea").first().fill("FORCE_REVERT");
  await thread.getByRole("button", { name: "Post note" }).click();
  await thread.getByText(/would reject this|reverted/i).first().waitFor({ timeout: 15000 });
  assert.equal(chain.sends, before);
});
await step("a transaction that fails on chain is reported from its receipt, not the simulation", async () => {
  await thread.locator("textarea").first().fill("FAIL_ONCHAIN");
  await thread.getByRole("button", { name: "Post note" }).click();
  await thread.getByText(/The transaction failed in block \d+\. Nothing was posted\./).waitFor({ timeout: 20000 });
});
await step("wallet rejection is reported and nothing is sent", async () => {
  const before = chain.sends;
  await page.evaluate(() => { window.__wallet.reject = true; });
  await thread.locator("textarea").first().fill("Rejected note");
  await thread.getByRole("button", { name: "Post note" }).click();
  await thread.getByText("You rejected the request in your wallet. Nothing was sent.").waitFor({ timeout: 15000 });
  assert.equal(chain.sends, before);
  await page.evaluate(() => { window.__wallet.reject = false; });
});
await step("sign a note (EIP-712) and send it with postWithSig", async () => {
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
  await box.getByText(/Note 0x[0-9a-f]{4}…[0-9a-f]{4} recorded in block/).waitFor({ timeout: 20000 });
  await thread.locator(".notes").getByText("Signed, sponsored.").waitFor({ timeout: 15000 });
});
await step("connected page has no horizontal overflow at 390 and no errors", async () => {
  assert.ok((await overflow(page)) <= 0);
  if (shots) await page.screenshot({ path: join(shots, "connected-390.png"), fullPage: true });
  assert.deepEqual(page.errors.filter((e) => !/ERR_FAILED|net::|Analytics SDK/.test(e)), []);
});
await page.context().close();

// 3. The standalone embed on a host page.
for (const width of [390, 1280]) {
  await step(`sidenotes.js embed reads and posts at ${width}px`, async () => {
    const p = await newPage(width, { startChain: "0x1" });
    await p.goto(`${base}/embed.html`);
    const root = p.locator("[data-sidenotes]");
    await root.getByText("The event layout is easy to index.").waitFor({ timeout: 15000 });
    assert.equal(await root.locator("b").count(), 0);
    assert.equal(await root.locator("a").count(), 0);
    assert.equal(await root.getByText("This one gets hidden by its author.").count(), 0);
    await root.locator("textarea").last().fill(`Embed note ${width}`);
    await root.getByRole("button", { name: "Post note" }).click();
    await root.getByText(/Posted in block \d+, note 0x[0-9a-f]{4}…[0-9a-f]{4}\./).waitFor({ timeout: 20000 }).catch(async (e) => { console.log(await root.innerText(), p.errors); throw e; });
    await root.getByText(`Embed note ${width}`).waitFor();
    assert.equal(chain.logs.at(-1).topics[3], keccak256(toBytes(THREAD)), "embed did not lowercase the target");
    assert.ok((await overflow(p)) <= 0);
    if (shots) await p.screenshot({ path: join(shots, `embed-${width}.png`), fullPage: true });
    await p.context().close();
  });
}

await browser.close();
server.close();
const failed = results.filter((r) => r[0] === "FAIL");
console.log(`\nblocked external hosts: ${[...external].join(", ") || "none"}`);
console.log(`\n${results.length - failed.length}/${results.length} passed`);
process.exit(failed.length ? 1 : 0);
