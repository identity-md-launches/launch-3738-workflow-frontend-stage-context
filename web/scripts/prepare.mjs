// Runs before `vite build`: verifies the ABI against the deployment handoff, then writes the
// generated public files (ABI JSON, contract source, standalone sidenotes.js) from config/.
import { readFileSync, writeFileSync, mkdirSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { abiHash } from "./canonical.mjs";

const web = join(dirname(fileURLToPath(import.meta.url)), "..");
const root = join(web, "..");
const handoff = JSON.parse(readFileSync(join(web, "config/handoff.json"), "utf8"));
const net = JSON.parse(readFileSync(join(web, "config/network.json"), "utf8"));

mkdirSync(join(web, "public/abi"), { recursive: true });
for (const c of handoff.contracts) {
  const raw = readFileSync(join(root, "docs/abi", `${c.name}.json`), "utf8");
  const abi = JSON.parse(raw);
  if (!Array.isArray(abi)) throw new Error(`${c.name}: ABI is not a JSON array`);
  const h = abiHash(abi);
  if (h !== c.abiHash) throw new Error(`${c.name}: ABI hash ${h} != handoff ${c.abiHash}`);
  writeFileSync(join(web, "public/abi", `${c.name}.json`), raw);
  console.log(`abi ok ${c.name} ${h}`);
}
if (net.network.chainId !== handoff.chainId) throw new Error("network.json chainId differs from handoff");

const sidenotes = handoff.contracts.find((c) => c.name === "Sidenotes");
writeFileSync(join(web, "public/Sidenotes.sol"), readFileSync(join(root, "src/Sidenotes.sol")));

// The embed is one dependency-free file, so it carries its own copy of the address, chain and
// public RPCs, generated here from the same handoff and network files the site loads at runtime.
// Node order: the history nodes in config/rpc.json first, then network.json's public RPCs, which
// sidenotes.js asks only about recent blocks.
const rpc = JSON.parse(readFileSync(join(web, "config/rpc.json"), "utf8"));
if (rpc.chainId !== handoff.chainId) throw new Error("rpc.json chainId differs from handoff");
const embedConfig = {
  address: sidenotes.address,
  chainId: handoff.chainId,
  fromBlock: sidenotes.blockNumber,
  rpcUrls: [...rpc.history, ...net.network.rpcUrls.filter((u) => !rpc.history.includes(u))],
  recentOnly: net.network.rpcUrls.filter((u) => !rpc.history.includes(u)),
  explorer: net.network.explorer,
  addChain: net.walletAddChain,
  priceFeed: (({ address, description, decimals, chainId }) => (chainId === handoff.chainId ? { address, description, decimals } : null))(
    JSON.parse(readFileSync(join(web, "config/price-feed.json"), "utf8"))),
  ens: ((e) => (e.chainId === handoff.chainId ? e.registry : null))(JSON.parse(readFileSync(join(web, "config/ens.json"), "utf8"))),
  ensUniversal: ((e) => (e.chainId === handoff.chainId ? e.universalResolver : null))(JSON.parse(readFileSync(join(web, "config/ens.json"), "utf8"))),
};
const src = readFileSync(join(web, "embed/sidenotes.src.js"), "utf8");
const marker = /\/\*@CONFIG\*\/[\s\S]*?\/\*@END\*\//;
if (!marker.test(src)) throw new Error("embed config marker missing");
writeFileSync(join(web, "public/sidenotes.js"), src.replace(marker, () => JSON.stringify(embedConfig)));
console.log("embed ok", sidenotes.address);

// The hidelists icon is copied, never redrawn: fetched from hidelists.imd.site when reachable,
// otherwise the copy committed at config/hidelists-favicon.svg (taken from the same URL).
const iconUrl = "https://hidelists.imd.site/favicon.svg";
let icon = readFileSync(join(web, "config/hidelists-favicon.svg"), "utf8"), from = "committed copy";
try {
  const r = await fetch(iconUrl, { signal: AbortSignal.timeout(5000) });
  const t = r.ok ? await r.text() : "";
  if (/^\s*<svg[\s>]/.test(t) && !/<script|on[a-z]+=|href=/i.test(t) && t.length < 20000) { icon = t; from = iconUrl; }
} catch { /* offline: keep the committed copy */ }
writeFileSync(join(web, "public/hidelists.svg"), icon);
console.log("hidelists icon from", from);
