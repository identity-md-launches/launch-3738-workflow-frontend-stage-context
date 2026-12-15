import { useBlockTime, useNow } from "../lib/chain-data";
import { timeAgo } from "../lib/format";

/** "2h ago" from the block's own timestamp; the block number is the tooltip. */
export function When({ block }: { block: bigint }) {
  const t = useBlockTime(block);
  const now = useNow();
  const title = `Block ${block.toString()}`;
  if (t.data === undefined) return <span className="when" title={title}>{t.isError ? title.toLowerCase() : "…"}</span>;
  return <time className="when" dateTime={new Date(t.data * 1000).toISOString()} title={title}>{timeAgo(t.data, now)}</time>;
}
