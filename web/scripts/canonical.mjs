// Canonical JSON (sorted keys, no whitespace) and its Keccak-256, as the handoff's abiHash uses.
import { keccak256, toBytes } from "viem";
export function canonical(v) {
  if (Array.isArray(v)) return "[" + v.map(canonical).join(",") + "]";
  if (v && typeof v === "object")
    return "{" + Object.keys(v).sort().map((k) => JSON.stringify(k) + ":" + canonical(v[k])).join(",") + "}";
  return JSON.stringify(v);
}
export const abiHash = (abi) => keccak256(toBytes(canonical(abi))).slice(2);
