// Unit tests: the standalone embed's Keccak/ABI code checked against viem, its target kinds and
// cost wording, and the docs page's target labels. Run: npm test (Node 22.6+ strips TypeScript types).
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import vm from "node:vm";
import { encodeAbiParameters, encodeEventTopics, encodeFunctionData, keccak256, toBytes } from "viem";
import { thingOf } from "../src/thing.ts";

const abi = JSON.parse(readFileSync(new URL("../../docs/abi/Sidenotes.json", import.meta.url)));
const src = readFileSync(new URL("../embed/sidenotes.src.js", import.meta.url), "utf8");

function loadEmbed() {
  const listeners = {};
  const window = { addEventListener: (t, f) => { listeners[t] = f; }, dispatchEvent: () => true };
  const document = { readyState: "complete", querySelectorAll: () => [], getElementById: () => null };
  const ctx = { window, document, TextEncoder, TextDecoder, BigInt, Event: class { constructor(t) { this.type = t; } }, fetch: () => Promise.reject(new Error("offline")) };
  vm.createContext(ctx);
  vm.runInContext(src, ctx);
  return window.Sidenotes;
}
const S = loadEmbed();
const A = "0x1111111111111111111111111111111111111111";

test("keccak matches viem", () => {
  for (const s of ["", "a", "eip155:1:0x6225e2eacdf209fa4c28c14e645135176b805898", "x".repeat(300), "ünïcode ✓"])
    assert.equal(S.keccak(s), keccak256(toBytes(s)));
});

test("encodePost matches viem's encodeFunctionData", () => {
  const parent = "0x" + "ab".repeat(32);
  for (const [text, target, kind] of [["hello", "https://name.imd.site", 0], ["", "imd:job:1", 1], ["ü".repeat(50), "eip155:1:" + A, 2]]) {
    const ours = S.encodePost(text, target, parent, kind);
    const theirs = encodeFunctionData({ abi, functionName: "post", args: [text, target, parent, kind] });
    assert.equal(ours, theirs);
  }
});

test("decodeNote reads a Note log encoded by viem", () => {
  const ev = abi.find((x) => x.type === "event" && x.name === "Note");
  const id = "0x" + "01".repeat(32), th = keccak256(toBytes("t")), parent = "0x" + "00".repeat(32);
  const topics = encodeEventTopics({ abi, eventName: "Note", args: { id, author: A, targetHash: th } });
  const data = encodeAbiParameters(ev.inputs.filter((i) => !i.indexed), [parent, 0, 7n, 8n, 9n, 3n, "t", "line one\nline two"]);
  const n = S.decodeNote({ topics, data, blockNumber: "0x10", logIndex: "0x2", transactionHash: "0x" + "cd".repeat(32) });
  assert.equal(topics[0], S.topic);
  assert.equal(n.author, A);
  assert.equal(n.prevBlock, 7);
  assert.equal(n.prevGlobalBlock, 9);
  assert.equal(n.text, "line one\nline two");
  assert.equal(n.block, 16);
});

test("the kind of a target comes from its shape", () => {
  assert.equal(S.kindOf("eip155:1:" + A), "app");
  assert.equal(S.kindOf("eip155:1:" + A + "/15"), "token");
  assert.equal(S.kindOf("eip155:1:" + A, A), "profile");
  assert.equal(S.kindOf("https://name.imd.site"), "site");
  assert.equal(S.kindOf("imd:job:abc"), "job");
  assert.equal(S.kindOf("something else"), null);
});

test("cost line wording", () => {
  assert.equal(S.costText(null), "posting costs gas · public forever");
  assert.equal(S.costText({ cents: [5.2, 19.4, 8] }), "recent notes cost 5 to 19 cents · public forever");
  assert.equal(S.costText({ cents: [0.4, 3] }), "recent notes cost under 1 cent to 3 cents · public forever");
  assert.equal(S.costText({ cents: [7.1, 6.9, 7.2] }), "recent notes cost about 7 cents · public forever");
  assert.equal(S.costText({ cents: [40, 150] }), "recent notes cost 40 cents to $1.50 · public forever");
});

test("docs feed labels: who on what", () => {
  const C = "0x6225e2eacdf209fa4c28c14e645135176b805898";
  assert.deepEqual(thingOf("eip155:1:" + C, A, C), { label: "sidenotes", kind: "app" });
  assert.deepEqual(thingOf("eip155:1:" + A, A, C), { label: "their profile", kind: "profile" });
  assert.deepEqual(thingOf("eip155:1:" + C + "/15", A, C), { label: "sidenotes #15", kind: "token" });
  assert.deepEqual(thingOf("https://name.imd.site", A, C), { label: "name.imd.site", kind: "site" });
  assert.deepEqual(thingOf("https://name.imd.site/a/b", A, C), { label: "name.imd.site/a/b", kind: "url" });
  assert.equal(thingOf("imd:job:33809f90-d731", A, C).kind, "job");
  assert.deepEqual(thingOf("imd:launch:3738", A, C), { label: "launch 3738", kind: "launch" });
  assert.equal(thingOf("plain words", A, C).kind, "target"); // every row gets one kind label
  assert.equal(thingOf("<b>x</b>", A, C).label, "<b>x</b>"); // shown with textContent, never as html
});
