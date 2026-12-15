// Pure formatting: no network, so it is unit-tested directly.

/** "just now", "5m ago", "2h ago", "3d ago", then a date. */
export function timeAgo(seconds: number, now = Date.now() / 1000): string {
  const d = Math.max(0, Math.floor(now - seconds));
  if (d < 60) return "just now";
  if (d < 3600) return `${Math.floor(d / 60)}m ago`;
  if (d < 86_400) return `${Math.floor(d / 3600)}h ago`;
  if (d < 30 * 86_400) return `${Math.floor(d / 86_400)}d ago`;
  return new Date(seconds * 1000).toLocaleDateString("en-US", { month: "short", day: "numeric", year: "numeric" });
}

const group = (n: bigint) => n.toString().replace(/\B(?=(\d{3})+(?!\d))/g, ",");

/** Gwei with at most two decimals, trimmed. */
export function gwei(wei: bigint): string {
  const hundredths = (wei + 5_000_000n) / 10_000_000n; // round to 0.01 gwei
  const whole = hundredths / 100n;
  const frac = (hundredths % 100n).toString().padStart(2, "0").replace(/0+$/, "");
  return frac ? `${group(whole)}.${frac}` : group(whole);
}

/**
 * "about 24 cents right now" from gas units, a gas price in wei and the ETH/USD answer (with its
 * decimals). Without a price it falls back to gas and gwei only.
 */
export function costLine(gas: bigint, gasPrice: bigint, usd?: { answer: bigint; decimals: number }): string {
  if (!usd || usd.answer <= 0n) return `About ${group(gas)} gas at ${gwei(gasPrice)} gwei right now`;
  // cents = gas * price(wei) * answer / 10^decimals / 10^18 * 100
  const scaled = gas * gasPrice * usd.answer * 100n; // cents * 10^(18+decimals)
  const denom = 10n ** BigInt(18 + usd.decimals);
  const cents = Number((scaled * 100n) / denom) / 100; // two decimals of a cent
  if (cents < 1) return "Less than a cent right now";
  if (cents < 99.5) { const c = Math.round(cents); return `About ${c} ${c === 1 ? "cent" : "cents"} right now`; }
  return `About $${(cents / 100).toFixed(2)} right now`;
}

export type TargetLabel = { label: string; href?: string; title: string };

const HEX40 = /^0x[0-9a-f]{40}$/;
const HEX64 = /^0x[0-9a-f]{64}$/;
const short = (h: string) => `${h.slice(0, 6)}…${h.slice(-4)}`;

/**
 * A short, readable label for a Sidenotes target. Only these shapes become links, and each link is
 * built from validated parts, never from the target string itself.
 */
export function targetLabel(target: string, contractTarget: string, explorer: string): TargetLabel {
  const t = target.trim().toLowerCase();
  const title = target;
  if (t === contractTarget.toLowerCase()) {
    const own = /^eip155:\d+:(0x[0-9a-f]{40})$/.exec(t);
    return own ? { label: "this contract", href: `${explorer}/address/${own[1]}`, title } : { label: "this contract", title };
  }
  const site = /^https:\/\/([a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?)\.imd\.site$/.exec(t);
  if (site) return { label: site[1], href: `https://${site[1]}.imd.site`, title };
  const job = /^imd:job:([0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}|[0-9a-z-]{1,64})$/.exec(t);
  if (job) return { label: `job ${job[1].slice(0, 8)}`, href: `https://explorer.imd.fun/jobs/${encodeURIComponent(job[1])}`, title };
  const m = /^eip155:1:(.+)$/.exec(t);
  if (m) {
    const rest = m[1];
    if (HEX40.test(rest)) return { label: short(rest), href: `${explorer}/address/${rest}`, title };
    const tx = /^tx:(0x[0-9a-f]{64})$/.exec(rest);
    if (tx && HEX64.test(tx[1])) return { label: `tx ${short(tx[1])}`, href: `${explorer}/tx/${tx[1]}`, title };
    const tok = /^(0x[0-9a-f]{40})\/(\d{1,78})$/.exec(rest);
    if (tok) {
      const id = tok[2].length > 8 ? `${tok[2].slice(0, 4)}…${tok[2].slice(-4)}` : tok[2];
      return { label: `${short(tok[1])} #${id}`, href: `${explorer}/nft/${tok[1]}/${tok[2]}`, title };
    }
  }
  return { label: target, title };
}

/** The first `n` characters (by code point) of a note, on one line. */
export function excerpt(text: string, n = 40): string {
  const one = text.replace(/\s+/g, " ").trim();
  const cps = [...one];
  return cps.length > n ? `${cps.slice(0, n).join("")}…` : one;
}
