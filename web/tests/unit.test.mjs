// Unit tests: note conventions (src/lib/thread.ts) and the standalone embed's Keccak/ABI code,
// checked against viem. Run: npm test (Node 22.6+ strips the TypeScript types).
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import vm from "node:vm";
import { encodeAbiParameters, encodeEventTopics, encodeFunctionData, keccak256, toBytes } from "viem";
import { buildThread, byteLength, addressTarget, ZERO32 } from "../src/lib/thread.ts";

const abi = JSON.parse(readFileSync(new URL("../../docs/abi/Sidenotes.json", import.meta.url)));
const A = "0x1111111111111111111111111111111111111111", B = "0x2222222222222222222222222222222222222222";
let seq = 0;
const note = (o) => ({ id: `0x${(++seq).toString(16).padStart(64, "0")}`, author: A, targetHash: ZERO32, parent: ZERO32, kind: 0,
  prevBlock: 0n, prevAuthorBlock: 0n, prevGlobalBlock: 0n, nonce: 0n, target: "t", text: "x", block: 10n, logIndex: 0, tx: "0x", ...o });

test("likes count once per author, replies nest, newest first", () => {
  const a = note({ block: 10n, text: "first" });
  const b = note({ block: 12n, text: "second" });
  const r = note({ block: 13n, parent: a.id, author: B, text: "reply" });
  const l1 = note({ block: 14n, kind: 1, parent: a.id, author: B, text: "" });
  const l2 = note({ block: 14n, logIndex: 1, kind: 1, parent: a.id, author: B, text: "" });
  const { items } = buildThread([l2, r, a, b, l1], B);
  assert.deepEqual(items.map((i) => i.note.text), ["second", "first"]);
  assert.equal(items[1].likes, 1);
  assert.equal(items[1].likedByMe, true);
  assert.deepEqual(items[1].replies.map((i) => i.note.text), ["reply"]);
});

test("a hide counts only from the hidden note's author", () => {
  const mine = note({ author: A, text: "mine" });
  const other = note({ author: A, text: "kept" });
  const own = note({ author: A, kind: 2, parent: mine.id, block: 11n });
  const foreign = note({ author: B, kind: 2, parent: other.id, block: 11n });
  const { items, hidden } = buildThread([mine, other, own, foreign]);
  assert.deepEqual(items.map((i) => i.note.text), ["kept"]);
  assert.ok(hidden.has(mine.id) && !hidden.has(other.id));
});

test("same-block notes keep log order", () => {
  const x = note({ block: 20n, logIndex: 3, text: "later" });
  const y = note({ block: 20n, logIndex: 1, text: "earlier" });
  assert.deepEqual(buildThread([y, x]).items.map((i) => i.note.text), ["later", "earlier"]);
});

test("byte length and address target", () => {
  assert.equal(byteLength("é"), 2);
  assert.equal(addressTarget(1, "0xAbC0000000000000000000000000000000000001"), "eip155:1:0xabc0000000000000000000000000000000000001");
});

function loadEmbed() {
  const src = readFileSync(new URL("../public/sidenotes.js", import.meta.url), "utf8");
  const window = {};
  const ctx = { window, document: { readyState: "loading", addEventListener() {} }, TextEncoder, TextDecoder, BigInt, fetch: () => { throw new Error("no network"); } };
  vm.runInNewContext(src, ctx);
  return window.Sidenotes;
}

test("embed keccak matches viem", () => {
  const S = loadEmbed();
  for (const s of ["", "abc", "eip155:1:0x6225e2eacdf209fa4c28c14e645135176b805898", "x".repeat(135), "y".repeat(136), "z".repeat(300), "émoji ✓"])
    assert.equal(S.keccak(s), keccak256(toBytes(s)), JSON.stringify(s.slice(0, 20)));
});

test("embed post() calldata matches viem", () => {
  const S = loadEmbed();
  const parent = "0x" + "ab".repeat(32);
  for (const [text, target, p, kind] of [["hello", "imd:job:7", ZERO32, 0], ["", "t", parent, 1], ["ü".repeat(40), "https://name.imd.site", parent, 2]])
    assert.equal(S.encodePost(text, target, p, kind), encodeFunctionData({ abi, functionName: "post", args: [text, target, p, kind] }));
});

test("embed decodes a Note log like viem encodes it", () => {
  const S = loadEmbed();
  const ev = abi.find((x) => x.type === "event" && x.name === "Note");
  const args = { id: "0x" + "01".repeat(32), author: A, targetHash: keccak256(toBytes("imd:job:7")) };
  const topics = encodeEventTopics({ abi, eventName: "Note", args });
  const data = encodeAbiParameters(ev.inputs.filter((i) => !i.indexed),
    [ZERO32, 1, 100n, 90n, 80n, 5n, "imd:job:7", "<b>not html</b>\nline two"]);
  const n = S.decodeNote({ topics, data, blockNumber: "0x65", logIndex: "0x2", transactionHash: "0x" + "00".repeat(32) });
  assert.equal(n.author, A);
  assert.equal(n.kind, 1);
  assert.equal(n.prevBlock, 100);
  assert.equal(n.nonce, "5");
  assert.equal(n.target, "imd:job:7");
  assert.equal(n.text, "<b>not html</b>\nline two");
  assert.equal(n.block, 101);
  assert.equal(n.logIndex, 2);
});
