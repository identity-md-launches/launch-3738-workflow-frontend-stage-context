// Re-checks dist/imd-deployment.json against the handoff, network.json, the ABI files and every
// listed asset's bytes. Exits non-zero on any mismatch.
import { readFileSync, readdirSync, statSync } from "node:fs";
import { createHash } from "node:crypto";
import { dirname, join, relative, sep } from "node:path";
import { fileURLToPath } from "node:url";
import { abiHash } from "./canonical.mjs";

const web = join(dirname(fileURLToPath(import.meta.url)), "..");
const dist = join(web, "..", "dist");
const handoff = JSON.parse(readFileSync(join(web, "config/handoff.json"), "utf8"));
const net = JSON.parse(readFileSync(join(web, "config/network.json"), "utf8"));
const m = JSON.parse(readFileSync(join(dist, "imd-deployment.json"), "utf8"));
const fail = (msg) => { console.error("FAIL", msg); process.exitCode = 1; };
const eq = (a, b) => JSON.stringify(a) === JSON.stringify(b);

const allowed = ["version", "launchId", "chainId", "sourceCommit", "attestationHash", "contracts", "assets", "poolKey", "network", "walletAddChain"];
for (const k of Object.keys(m)) if (!allowed.includes(k)) fail(`extra key ${k}`);
if (m.version !== 1) fail("version");
for (const k of ["launchId", "chainId", "sourceCommit", "attestationHash"]) if (m[k] !== handoff[k]) fail(k);
if (!!handoff.poolKey !== !!m.poolKey || (handoff.poolKey && !eq(handoff.poolKey, m.poolKey))) fail("poolKey");
if (!eq(m.network, net.network)) fail("network differs from network.json");
if (!eq(m.walletAddChain, net.walletAddChain)) fail("walletAddChain differs");
if (m.contracts.length !== handoff.contracts.length) fail("contract count");
for (const c of handoff.contracts) {
  const e = m.contracts.find((x) => x.name === c.name);
  if (!e || e.address !== c.address || e.abiHash !== c.abiHash) { fail(`contract ${c.name}`); continue; }
  if (/^(\/|[a-z]+:)|\.\./i.test(e.abiPath)) fail(`abiPath ${e.abiPath}`);
  const h = abiHash(JSON.parse(readFileSync(join(dist, e.abiPath), "utf8")));
  if (h !== c.abiHash) fail(`abi hash ${c.name} ${h}`);
}
const files = [];
(function walk(d) { for (const n of readdirSync(d)) { const p = join(d, n); statSync(p).isDirectory() ? walk(p) : files.push(relative(dist, p).split(sep).join("/")); } })(dist);
const listed = new Set(m.assets.map((a) => a.path));
for (const f of files) if (f !== "imd-deployment.json" && !listed.has(f)) fail(`unlisted ${f}`);
for (const a of m.assets) {
  if (!/^[0-9a-f]{64}$/.test(a.sha256)) fail(`hash format ${a.path}`);
  if (/^(\/|[a-z]+:)|\.\./i.test(a.path)) fail(`path ${a.path}`);
  const h = createHash("sha256").update(readFileSync(join(dist, a.path))).digest("hex");
  if (h !== a.sha256) fail(`sha256 ${a.path}`);
}
if (m.assets.length > 128) fail("too many assets");
const total = files.reduce((n, f) => n + statSync(join(dist, f)).size, 0);
console.log(`checked ${m.assets.length} assets, ${(total / 1048576).toFixed(2)} MiB; ${process.exitCode ? "FAILED" : "OK"}`);
