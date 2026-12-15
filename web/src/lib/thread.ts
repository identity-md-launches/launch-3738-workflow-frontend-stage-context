// Pure note logic: no network, so it is unit-tested directly.
export type Note = {
  id: `0x${string}`;
  author: `0x${string}`;
  targetHash: `0x${string}`;
  parent: `0x${string}`;
  kind: number;
  prevBlock: bigint;
  prevAuthorBlock: bigint;
  prevGlobalBlock: bigint;
  nonce: bigint;
  target: string;
  text: string;
  block: bigint;
  logIndex: number;
  tx: `0x${string}`;
};

export const ZERO32 = `0x${"0".repeat(64)}` as const;

export type ThreadItem = { note: Note; likes: number; likedByMe: boolean; replies: ThreadItem[] };

const lc = (a: string) => a.toLowerCase();

/** Newest first, then log order within a block reversed. */
export const newestFirst = (a: Note, b: Note) =>
  a.block === b.block ? b.logIndex - a.logIndex : a.block > b.block ? -1 : 1;

/**
 * Applies the conventions: kind 1 likes (one per author), kind 2 hides honoured only from the
 * hidden note's own author, replies nested under a loaded parent. Returns top-level notes newest
 * first, replies oldest first.
 */
export function buildThread(notes: Note[], me?: string): { items: ThreadItem[]; hidden: Set<string> } {
  const byId = new Map(notes.map((n) => [n.id, n]));
  const likers = new Map<string, Set<string>>();
  const hidden = new Set<string>();
  for (const n of notes) {
    if (n.kind === 1 && n.parent !== ZERO32) {
      if (!likers.has(n.parent)) likers.set(n.parent, new Set());
      likers.get(n.parent)!.add(lc(n.author));
    }
    if (n.kind === 2) {
      const p = byId.get(n.parent);
      if (p && lc(p.author) === lc(n.author)) hidden.add(p.id);
    }
  }
  const items = new Map<string, ThreadItem>();
  const shown = notes.filter((n) => n.kind === 0 && !hidden.has(n.id)).sort((a, b) => -newestFirst(a, b));
  for (const n of shown)
    items.set(n.id, {
      note: n,
      likes: likers.get(n.id)?.size ?? 0,
      likedByMe: !!me && !!likers.get(n.id)?.has(lc(me)),
      replies: [],
    });
  const top: ThreadItem[] = [];
  for (const n of shown) {
    const it = items.get(n.id)!;
    const parent = n.parent !== ZERO32 ? items.get(n.parent) : undefined;
    if (parent) parent.replies.push(it);
    else top.push(it);
  }
  top.reverse();
  return { items: top, hidden };
}

/** Bytes of a string as UTF-8, for the 4000/200 byte limits. */
export const byteLength = (s: string) => new TextEncoder().encode(s).length;

export const shortAddress = (a: string) => `${a.slice(0, 6)}…${a.slice(-4)}`;

export const kindName = (k: number) => (k === 0 ? "note" : k === 1 ? "like" : k === 2 ? "hide" : `kind ${k}`);

/** Sidenotes target convention for an address on a chain. */
export const addressTarget = (chainId: number, address: string) => `eip155:${chainId}:${address.toLowerCase()}`;

/** Notes a thread shows, replies included: hidden notes, likes and hides are not counted. */
export const countShown = (items: ThreadItem[]): number => items.reduce((n, it) => n + 1 + countShown(it.replies), 0);
