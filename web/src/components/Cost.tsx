import { useCost } from "../lib/chain-data";

type Args = Parameters<typeof useCost>[0];

/** The gas estimate next to an action. Empty until it can be read. */
export function Cost({ args, id, prefix }: { args: Args; id?: string; prefix?: string }) {
  const line = useCost(args);
  return <span id={id} className="meta cost">{line && prefix ? `${prefix} ${line[0].toLowerCase()}${line.slice(1)}` : line}</span>;
}
