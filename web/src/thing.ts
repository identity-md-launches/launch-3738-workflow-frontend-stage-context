/** A short plain-text label and kind for a note's target, from the target's shape alone. Never html, never a link. */
export function thingOf(target: string, author: string, contract: string): { label: string; kind: string } {
  const short = (a: string) => `${a.slice(0, 6)}…${a.slice(-4)}`;
  const m = /^eip155:(\d+):(0x[0-9a-f]{40})(?:\/(.+))?$/.exec(target);
  if (m) {
    const [, , addr, token] = m;
    const base = addr === contract.toLowerCase() ? "sidenotes" : short(addr);
    if (token) return { label: `${base} #${token.length > 24 ? token.slice(0, 24) + "…" : token}`, kind: "token" };
    if (addr === author.toLowerCase()) return { label: "their profile", kind: "profile" };
    return { label: base, kind: "app" };
  }
  const tx = /^eip155:\d+:tx:(0x[0-9a-f]{64})$/.exec(target);
  if (tx) return { label: short(tx[1]), kind: "tx" };
  if (/^https?:\/\//.test(target)) {
    const rest = target.replace(/^https?:\/\//, "");
    return { label: rest.length > 40 ? rest.slice(0, 40) + "…" : rest, kind: rest.includes("/") ? "url" : "site" };
  }
  const job = /^imd:job:(.+)$/.exec(target);
  if (job) return { label: `job ${job[1].slice(0, 8)}`, kind: "job" };
  const launch = /^imd:launch:(.+)$/.exec(target);
  if (launch) return { label: `launch ${launch[1].length > 24 ? launch[1].slice(0, 24) + "…" : launch[1]}`, kind: "launch" };
  // Any other plain-text target: shown as text, labelled as a target.
  return { label: target.length > 40 ? target.slice(0, 40) + "…" : target, kind: "target" };
}
