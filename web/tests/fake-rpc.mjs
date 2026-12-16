// A stand-in for the public RPCs in browser checks: answers the calls sidenotes.js makes with a small,
// fixed set of notes encoded by viem. Used unless E2E_LIVE=1.
import { readFileSync } from "node:fs";
import { encodeAbiParameters, encodeEventTopics, keccak256, toBytes, toHex } from "viem";
import { namehash } from "viem/ens";

const abi = JSON.parse(readFileSync(new URL("../../docs/abi/Sidenotes.json", import.meta.url)));
const ev = abi.find((x) => x.type === "event" && x.name === "Note");
export const C = "0x6225e2eacdf209fa4c28c14e645135176b805898";
export const A = "0xaaaa00000000000000000000000000000000aaaa";
export const D = "0xdddd00000000000000000000000000000000dddd";
const B = "0xbbbb00000000000000000000000000000000bbbb", D_ = "0xdddd00000000000000000000000000000000dddd";
const T = `eip155:1:${C}`, TH = keccak256(toBytes(T)), ZERO = "0x" + "0".repeat(64);
// Mainnet-sized numbers, a few blocks below the fake head, so the recent-only fallback nodes may answer.
export const BLOCK = 26_640_100, HEAD = BLOCK + 10;
const id = (n) => "0x" + n.toString(16).padStart(64, "0");
const notes = [
  { n: 1, author: A, kind: 0, parent: ZERO, text: "first note on the contract." },
  { n: 2, author: B, kind: 0, parent: ZERO, text: "guessing the word is going to be snow" },
  { n: 3, author: B, kind: 0, parent: id(1), text: "a reply under the first note." },
  { n: 4, author: B, kind: 1, parent: id(1), text: "" },
  { n: 5, author: A, kind: 1, parent: id(2), text: "" },
  { n: 6, author: D, kind: 0, parent: ZERO, text: "links stay text: https://example.com <b>not bold</b>\nand a second line." },
];
const logs = notes.map((x, i) => ({
  address: C, blockNumber: toHex(BLOCK), logIndex: toHex(i), transactionHash: id(0x1000 + x.n), removed: false,
  topics: encodeEventTopics({ abi, eventName: "Note", args: { id: id(x.n), author: x.author, targetHash: TH } }),
  data: encodeAbiParameters(ev.inputs.filter((p) => !p.indexed), [x.parent, x.kind, 0n, 0n, 0n, BigInt(i), T, x.text]),
}));
// ENS: A and D have reverse records that resolve forward to the same address; B has none.
export const NAMES = { [A]: "alice.eth", [D]: "a-very-long-name-that-keeps-its-whole-end-visible-in-the-thread.eth" };
const UR = "0xeeeeeeee14d718c2b47d9923deab1335e144eeee";
const ENS = "0x00000000000c2e074ec69a0dfb2997ba6c7d2e1e", R = "0x4976fb03c32e5b8cfe2b6ccb31c09ba78ebaba41";
const reverse = {}, forward = {};
for (const [a, n] of Object.entries(NAMES)) { reverse[namehash(a.slice(2) + ".addr.reverse")] = n; forward[namehash(n)] = a; }
const word = (n) => BigInt(n).toString(16).padStart(64, "0");
const str = (s) => { const h = Buffer.from(s).toString("hex"); return "0x" + word(32) + word(h.length / 2) + h.padEnd(64, "0"); };

export function answer({ method, params }) {
  const p = params || [];
  if (method === "eth_call") {
    const { to, data } = p[0];
    const sel = data.slice(0, 10);
    if (to.toLowerCase() === C) {
      if (data.startsWith("0x" + keccak256(toBytes("lastGlobal()")).slice(2, 10))) return "0x" + word(BLOCK);
      const hash = "0x" + data.slice(10);
      return hash === TH ? "0x" + word(BLOCK) + word(BLOCK) + word(notes.length) : "0x" + word(0) + word(0) + word(0);
    }
    if (sel === "0x7284e416") return str("ETH / USD");
    if (sel === "0xfeaf968c") return "0x" + word(1) + word(3000n * 10n ** 8n) + word(0) + word(Math.floor(Date.now() / 1000) - 60) + word(1);
    // universal resolver: knows A only (an empty name for others), so D's name comes through the registry path
    if (to.toLowerCase() === UR) {
      const who = "0x" + data.slice(10 + 192, 10 + 192 + 40);
      return encodeAbiParameters([{ type: "string" }, { type: "address" }, { type: "address" }], [who === A ? NAMES[A] : "", R, R]);
    }
    const node = "0x" + data.slice(10, 74);
    if (to.toLowerCase() === ENS && sel === "0x0178b8bf") return "0x" + (reverse[node] || forward[node] ? R.slice(2).padStart(64, "0") : word(0));
    if (to.toLowerCase() === R && sel === "0x691f3431" && reverse[node]) return str(reverse[node]);
    if (to.toLowerCase() === R && sel === "0x3b3b57de" && forward[node]) return "0x" + forward[node].slice(2).padStart(64, "0");
    return "0x" + word(0); // no resolver, so other names fall back to 0x1234…abcd
  }
  if (method === "eth_getLogs") {
    const f = p[0];
    if (parseInt(f.fromBlock, 16) > BLOCK || parseInt(f.toBlock, 16) < BLOCK) return [];
    return f.topics && f.topics[3] && f.topics[3] !== TH ? [] : logs;
  }
  if (method === "eth_getBlockByNumber") return { number: p[0], timestamp: toHex(Math.floor(Date.now() / 1000) - 7200) };
  if (method === "eth_getTransactionReceipt") {
    const n = parseInt(p[0].slice(-4), 16) - 0x1000;
    return { transactionHash: p[0], status: "0x1", blockNumber: toHex(BLOCK), gasUsed: toHex(60000), effectiveGasPrice: toHex(BigInt(n) * 500000000n), logs: [] };
  }
  if (method === "eth_blockNumber") return toHex(HEAD);
  if (method === "eth_chainId") return "0x1";
  return null;
}
