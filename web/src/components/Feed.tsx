import { keepPreviousData, useInfiniteQuery, useQuery } from "@tanstack/react-query";
import { usePublicClient, useReadContract } from "wagmi";
import { useApp } from "../app-context";
import { noteEvent, toNote, walk } from "../lib/read";
import { addressTarget, buildThread, newestFirst, ZERO32, type Note } from "../lib/thread";
import { excerpt, targetLabel } from "../lib/format";
import { Name } from "./Name";
import { When } from "./When";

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
              <div className="meta"><Name address={n.author} /> · <When block={n.block} /> · <Target target={n.target} /></div>
              {n.parent !== ZERO32 ? <p className="meta reply-to">Reply to <Parent note={n} loaded={all.get(n.parent)} /></p> : null}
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

/** A short label for the target; a link only for the shapes `targetLabel` recognises. Plain text otherwise. */
function Target({ target }: { target: string }) {
  const { address, chain, deployment } = useApp();
  const t = targetLabel(target, addressTarget(chain.id, address), deployment.network.explorer);
  return t.href
    ? <a className="target" href={t.href} title={t.title} target="_blank" rel="noreferrer">{t.label}</a>
    : <span className="target" title={t.title}>{t.label}</span>;
}

/** Pages of single-block reads (60 blocks each) a parent lookup may follow after a refused range query. */
const PARENT_PAGES = 5;

/** "{author}: {first 40 characters}" of the note a reply answers, read by id when not already loaded. */
function Parent({ note, loaded }: { note: Note; loaded?: Note }) {
  const { address: contract, abi, chain } = useApp();
  const client = usePublicClient({ chainId: chain.id });
  const stats = useReadContract({
    address: contract, abi, functionName: "target", args: [note.targetHash], chainId: chain.id, query: { enabled: !loaded },
  }) as { data?: readonly [bigint, bigint, bigint] };
  const first = stats.data?.[0];
  const q = useQuery({
    queryKey: ["note", note.parent],
    enabled: !loaded && !!client && first !== undefined && first > 0n,
    staleTime: Infinity,
    queryFn: async () => {
      // A reply carries its parent's target, so the parent lies between that target's first block and the reply.
      try {
        const logs = await client!.getLogs({
          address: contract, event: noteEvent(abi), args: { id: note.parent, targetHash: note.targetHash } as never,
          fromBlock: first!, toBlock: note.block, strict: true,
        });
        return logs.length ? toNote(logs[0] as never) : null;
      } catch {
        // The RPC refused the range: follow the target's prevBlock pointers one block at a time instead.
        let block = note.block;
        for (let pages = 0; block > 0n && pages < PARENT_PAGES; pages++) {
          const page = await walk(client!, contract, abi, block, "prevBlock", Number.MAX_SAFE_INTEGER, note.targetHash);
          const hit = page.notes.find((n) => n.id === note.parent);
          if (hit) return hit;
          block = page.next;
        }
        return null;
      }
    },
  });
  const p = loaded ?? q.data;
  if (!p) return <span className="mono">{q.isLoading ? "…" : "an earlier note"}</span>;
  return <><Name address={p.author} />: <span className="quote">{p.kind === 0 ? excerpt(p.text) || "(empty note)" : "(not a note)"}</span></>;
}
