import { useEffect, useState } from "react";
import { keepPreviousData, useInfiniteQuery } from "@tanstack/react-query";
import { useAccount, usePublicClient, useReadContract } from "wagmi";
import { useApp } from "../app-context";
import { targetHash, walk } from "../lib/read";
import { buildThread, countShown, type Note } from "../lib/thread";
import { useClearOnAction, type TxState } from "../lib/useNoteTx";
import { Composer } from "./Composer";
import { NoteView } from "./NoteView";
import { TxStatus } from "./TxStatus";
import { ThreadStatus } from "../lib/thread-status";

const PAGE = 25;

export type ThreadCount = { shown: number; more: boolean } | "loading" | "error";

export function useTargetStats(target: string) {
  const { address, abi, chain } = useApp();
  return useReadContract({
    address, abi, functionName: "target", args: [targetHash(target)], chainId: chain.id,
    query: { refetchInterval: 30_000 },
  }) as { data?: readonly [bigint, bigint, bigint]; isLoading: boolean; error: Error | null; refetch: () => void };
}

export function Thread({ target, onCount }: { target: string; onCount?: (c: ThreadCount) => void }) {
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
  useClearOnAction(() => setLatest({ phase: "idle" }));

  const failed = !!(stats.error || pages.error);
  const loading = stats.isLoading || pages.isLoading;
  const shown = countShown(items);
  const more = !!pages.hasNextPage;
  useEffect(() => {
    onCount?.(failed ? "error" : loading ? "loading" : last === 0n ? { shown: 0, more: false } : { shown, more });
  }, [failed, loading, shown, more, last, onCount]);

  return (
    <ThreadStatus.Provider value={setLatest}>
    <div className="thread">
      <Composer target={target} />
      {latest.phase !== "idle" && <TxStatus state={latest} />}
      {failed ? (
        <p className="status failed" role="alert">
          Unable to read notes from the public RPC. <button className="link-btn" onClick={() => { stats.refetch(); pages.refetch(); }}>Try again</button>
        </p>
      ) : loading ? (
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
    </div>
    </ThreadStatus.Provider>
  );
}
