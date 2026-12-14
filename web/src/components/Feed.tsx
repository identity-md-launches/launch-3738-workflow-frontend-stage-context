import { keepPreviousData, useInfiniteQuery } from "@tanstack/react-query";
import { usePublicClient, useReadContract } from "wagmi";
import { useApp } from "../app-context";
import { walk } from "../lib/read";
import { buildThread, newestFirst, shortAddress, ZERO32, type Note } from "../lib/thread";
import { Name } from "./Name";

/** The newest notes from every target, walked back through prevGlobalBlock. */
export function Feed() {
  const { address: contract, abi, chain } = useApp();
  const client = usePublicClient({ chainId: chain.id });
  const lastQ = useReadContract({ address: contract, abi, functionName: "lastGlobal", chainId: chain.id, query: { refetchInterval: 30_000 } }) as {
    data?: bigint; isLoading: boolean; error: Error | null; refetch: () => void;
  };
  const last = lastQ.data;
  const pages = useInfiniteQuery({
    queryKey: ["walk", "global", String(last)],
    enabled: last !== undefined && !!client,
    initialPageParam: last ?? 0n,
    queryFn: ({ pageParam }) => walk(client!, contract, abi, pageParam, "prevGlobalBlock", 25),
    getNextPageParam: (p) => (p.next > 0n ? p.next : undefined),
    // Keep the list on screen while a newer walk loads, so per-note status survives a refresh.
    placeholderData: keepPreviousData,
  });
  const all = new Map<string, Note>();
  for (const p of pages.data?.pages ?? []) for (const n of p.notes) all.set(n.id, n);
  const notes = [...all.values()];
  const { hidden } = buildThread(notes);
  const shown = notes.filter((n) => n.kind === 0 && !hidden.has(n.id)).sort(newestFirst);

  if (lastQ.error || pages.error)
    return (
      <p className="status failed" role="alert">
        Unable to read the feed from the public RPC. <button className="link-btn" onClick={() => { lastQ.refetch(); pages.refetch(); }}>Try again</button>
      </p>
    );
  if (lastQ.isLoading || pages.isLoading) return <p className="meta" role="status">Reading notes…</p>;
  return (
    <>
      {last === 0n ? (
        <p className="empty">No notes have been posted anywhere yet.</p>
      ) : shown.length === 0 ? (
        <p className="empty">{pages.hasNextPage ? "No visible notes in this batch." : "No visible notes."}</p>
      ) : (
        <ol className="notes">
          {shown.map((n) => (
            <li key={n.id} className="note">
              <div className="meta"><Name address={n.author} /> · block <span className="num">{n.block.toString()}</span>
                {n.parent !== ZERO32 ? <> · reply to {shortAddress(n.parent)}</> : null}</div>
              <p className="meta target mono">{n.target}</p>
              <p className="note-text">{n.text}</p>
            </li>
          ))}
        </ol>
      )}
      {pages.hasNextPage && (
        <button className="secondary" disabled={pages.isFetchingNextPage} onClick={() => pages.fetchNextPage()}>
          {pages.isFetchingNextPage ? "Reading…" : "Show older notes"}
        </button>
      )}
    </>
  );
}
