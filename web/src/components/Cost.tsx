import { useCost, type CostQuote } from "../lib/chain-data";

type Args = Parameters<typeof useCost>[0];

/** The text of a quote: the estimate, "Estimating gas…" while a new one is pending, a retry note, or nothing. */
export function quoteText(q: CostQuote, prefix?: string): string {
  if (q.pending) return prefix ? `${prefix} estimating gas…` : "Estimating gas…";
  if (q.unavailable) return prefix ? `${prefix} gas estimate unavailable, retrying…` : "Gas estimate unavailable, retrying…";
  if (!q.line) return "";
  return prefix ? `${prefix} ${q.line[0].toLowerCase()}${q.line.slice(1)}` : q.line;
}

/** The gas estimate next to an action. Empty until it can be read. */
export function Cost({ args, id, prefix }: { args: Args; id?: string; prefix?: string }) {
  return <CostLine id={id} quote={useCost(args)} prefix={prefix} />;
}

export function CostLine({ quote, id, prefix }: { quote: CostQuote; id?: string; prefix?: string }) {
  return <span id={id} className="meta cost">{quoteText(quote, prefix)}</span>;
}
