import { useState } from "react";
import { keepPreviousData, useInfiniteQuery } from "@tanstack/react-query";
import { useAccount, usePublicClient, useReadContract } from "wagmi";
import { useApp } from "../app-context";
import { targetHash, walk } from "../lib/read";
import { buildThread, type Note } from "../lib/thread";
import type { TxState } from "../lib/useNoteTx";
import { ThreadReport } from "../lib/thread-report";
import { Composer } from "./Composer";
import { NoteView } from "./NoteView";
import { TxStatus } from "./TxStatus";

const PAGE = 25;

export function useTargetStats(target: string) {
  const { address, abi, chain } = useApp();
  return useReadContract({
    address, abi, functionName: "target", args: [targetHash(target)], chainId: chain.id,
    query: { refetchInterval: 30_000 },
  }) as { data?: readonly [bigint, bigint, bigint]; isLoading: boolean; error: Error | null; refetch: () => void };
}

export function Thread({ target }: { target: string }) {
  const { address: contract, abi, chain } = useApp();
  const client = usePublicClient({ chainId: chain.id });
  const { address: me } = useAccount();
  const hash = targetHash(target);
  const stats = useTargetStats(target);
  const last = stats.data?.[1];
  const pages = useInfiniteQuery({
    queryKey: ["walk", "target", hash, String(last)],
    enabled: last !== undefined && !!client,
    initialPageParam: last ?? 0n,
    queryFn: ({ pageParam }) => walk(client!, contract, abi, pageParam, "prevBlock", PAGE, hash),
    getNextPageParam: (p) => (p.next > 0n ? p.next : undefined),
    // Keep the list on screen while a newer walk loads, so per-note status survives a refresh.
    placeholderData: keepPreviousData,
  });
  const seen = new Map<string, Note>();
  for (const p of pages.data?.pages ?? []) for (const n of p.notes) seen.set(n.id, n);
  const { items } = buildThread([...seen.values()], me);
  const [latest, setLatest] = useState<TxState>({ phase: "idle" });

  return (
    <ThreadReport.Provider value={setLatest}>
    <div className="thread">
      <Composer target={target} />
      <AuthorLine />
      {stats.error || pages.error ? (
        <p className="status failed" role="alert">
          Unable to read notes from the public RPC. <button className="link-btn" onClick={() => { stats.refetch(); pages.refetch(); }}>Try again</button>
        </p>
      ) : stats.isLoading || pages.isLoading ? (
        <p className="meta" role="status">Reading notes…</p>
      ) : last === 0n ? (
        <p className="empty">No notes about this contract yet. Yours would be the first.</p>
      ) : items.length === 0 ? (
        <p className="empty">{pages.hasNextPage ? "No visible notes in this batch." : "No visible notes."}</p>
      ) : (
        <ol className="notes">{items.map((it) => <NoteView key={it.note.id} item={it} />)}</ol>
      )}
      {pages.hasNextPage && (
        <button className="secondary" disabled={pages.isFetchingNextPage} onClick={() => pages.fetchNextPage()}>
          {pages.isFetchingNextPage ? "Reading…" : "Show older notes"}
        </button>
      )}
      <div className="thread-status">
        {latest.phase !== "idle" && <span className="meta">Latest reply, like or hide:</span>}
        <TxStatus state={latest} />
      </div>
    </div>
    </ThreadReport.Provider>
  );
}

/** Live author(address) for the connected account. */
function AuthorLine() {
  const { address: contract, abi, chain } = useApp();
  const { address, chainId } = useAccount();
  const { data } = useReadContract({
    address: contract, abi, functionName: "author", args: address ? [address] : undefined, chainId: chain.id,
    query: { enabled: !!address },
  }) as { data?: readonly [bigint, bigint] };
  if (!address || chainId !== chain.id || !data) return null;
  const [nonce, lastBlock] = data;
  return (
    <p className="meta">
      Your account has posted <span className="num">{nonce.toString()}</span> {nonce === 1n ? "note" : "notes"} of any kind
      {lastBlock > 0n ? <>, most recently in block <span className="num">{lastBlock.toString()}</span></> : null}.
    </p>
  );
}
