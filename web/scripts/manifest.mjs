// Runs after `vite build`: writes dist/imd-deployment.json, the app's runtime deployment
// configuration, listing every other exported file with its SHA-256.
import { readFileSync, writeFileSync, readdirSync, statSync } from "node:fs";
import { createHash } from "node:crypto";
import { dirname, join, relative, sep } from "node:path";
import { fileURLToPath } from "node:url";

const web = join(dirname(fileURLToPath(import.meta.url)), "..");
const dist = join(web, "..", "dist");
const handoff = JSON.parse(readFileSync(join(web, "config/handoff.json"), "utf8"));
const net = JSON.parse(readFileSync(join(web, "config/network.json"), "utf8"));

// For builders: /sidenotes.js.sha256 is the hex digest of the sidenotes.js this export serves (one
// line), and /integrate.txt is builders/integrate.txt with the address and chain from the handoff.
const served = readFileSync(join(dist, "sidenotes.js"));
const digest = createHash("sha256").update(served).digest("hex");
writeFileSync(join(dist, "sidenotes.js.sha256"), digest + "\n");
const sn = handoff.contracts.find((c) => c.name === "Sidenotes");
const guide = readFileSync(join(web, "builders/integrate.txt"), "utf8")
  .replaceAll("%SN_ADDRESS%", sn.address)
  .replaceAll("%SN_CHAIN%", String(handoff.chainId));
if (/%SN_[A-Z]+%/.test(guide)) throw new Error("integrate.txt: unfilled placeholder");
if (guide.length >= 4000) throw new Error(`integrate.txt is ${guide.length} characters, over 4,000`);
writeFileSync(join(dist, "integrate.txt"), guide);
console.log(`sidenotes.js sha-256 ${digest}; integrate.txt ${guide.length} characters`);

const files = [];
(function walk(d) {
  for (const n of readdirSync(d).sort()) {
    const p = join(d, n);
    if (statSync(p).isDirectory()) walk(p);
    else files.push(relative(dist, p).split(sep).join("/"));
  }
})(dist);

const assets = files
  .filter((f) => f !== "imd-deployment.json")
  .map((f) => ({ path: f, sha256: createHash("sha256").update(readFileSync(join(dist, f))).digest("hex") }));
const total = files.reduce((n, f) => n + statSync(join(dist, f)).size, 0);
for (const f of files) if (statSync(join(dist, f)).size > 8 * 1024 * 1024) throw new Error(`${f} exceeds 8 MiB`);
if (assets.length > 128) throw new Error(`${assets.length} assets exceed 128`);
if (!assets.some((a) => a.path === "index.html")) throw new Error("index.html missing");

const manifest = {
  version: 1,
  launchId: handoff.launchId,
  chainId: handoff.chainId,
  sourceCommit: handoff.sourceCommit,
  attestationHash: handoff.attestationHash,
  contracts: handoff.contracts.map((c) => ({
    name: c.name,
    address: c.address,
    abiHash: c.abiHash,
    abiPath: `abi/${c.name}.json`,
  })),
  assets,
  ...(handoff.poolKey ? { poolKey: handoff.poolKey } : {}),
  network: net.network,
  walletAddChain: net.walletAddChain,
};
writeFileSync(join(dist, "imd-deployment.json"), JSON.stringify(manifest, null, 2) + "\n");
console.log(`manifest: ${assets.length} assets, ${(total / 1024).toFixed(0)} KiB total`);
