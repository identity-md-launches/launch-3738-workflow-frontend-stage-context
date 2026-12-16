// A stand-in for the public RPCs in browser checks: answers the calls sidenotes.js makes with a small,
// fixed set of notes encoded by viem. Used unless E2E_LIVE=1.
import { readFileSync } from "node:fs";
import { encodeAbiParameters, encodeEventTopics, keccak256, toBytes, toHex } from "viem";

const abi = JSON.parse(readFileSync(new URL("../../docs/abi/Sidenotes.json", import.meta.url)));
const ev = abi.find((x) => x.type === "event" && x.name === "Note");
export const C = "0x6225e2eacdf209fa4c28c14e645135176b805898";
export const A = "0xaaaa00000000000000000000000000000000aaaa";
const B = "0xbbbb00000000000000000000000000000000bbbb", D = "0xdddd00000000000000000000000000000000dddd";
const T = `eip155:1:${C}`, TH = keccak256(toBytes(T)), ZERO = "0x" + "0".repeat(64), BLOCK = 100;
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
    return "0x" + word(0); // ENS: no resolver, so names fall back to 0x1234…abcd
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
  if (method === "eth_blockNumber") return toHex(BLOCK + 10);
  if (method === "eth_chainId") return "0x1";
  return null;
}
