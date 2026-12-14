// Backward walks over the Note log, as the contract README describes: start at the relevant last
// block, read every matching Note log in that block, then follow the earliest log's pointer.
import { keccak256, toBytes, type Abi, type AbiEvent, type Address, type PublicClient } from "viem";
import type { Note } from "./thread";

export const targetHash = (target: string) => keccak256(toBytes(target));

export function noteEvent(abi: Abi): AbiEvent {
  const e = abi.find((x) => x.type === "event" && x.name === "Note");
  if (!e) throw new Error("ABI has no Note event");
  return e as AbiEvent;
}

type Pointer = "prevBlock" | "prevGlobalBlock";

export type Page = { notes: Note[]; next: bigint };

export function toNote(log: { args: Record<string, unknown>; blockNumber: bigint | null; logIndex: number | null; transactionHash: `0x${string}` | null }): Note {
  const a = log.args as Record<string, never>;
  return {
    id: a.id, author: a.author, targetHash: a.targetHash, parent: a.parent, kind: Number(a.kind),
    prevBlock: BigInt(a.prevBlock), prevAuthorBlock: BigInt(a.prevAuthorBlock), prevGlobalBlock: BigInt(a.prevGlobalBlock),
    nonce: BigInt(a.nonce), target: a.target, text: a.text,
    block: log.blockNumber ?? 0n, logIndex: log.logIndex ?? 0, tx: log.transactionHash ?? "0x",
  };
}

/** Blocks one page may read. A run of likes and hides keeps walking up to this many, so a page is rarely empty. */
export const MAX_BLOCKS = 60;

/**
 * Reads blocks from `start` backwards until `limit` kind-0 notes are collected, `MAX_BLOCKS` blocks
 * have been read, or the history ends. Every kind is returned; only kind 0 counts toward `limit`.
 */
export async function walk(
  client: PublicClient, address: Address, abi: Abi, start: bigint, pointer: Pointer, limit: number, hash?: `0x${string}`,
): Promise<Page> {
  const event = noteEvent(abi);
  const notes: Note[] = [];
  let block = start;
  let posts = 0;
  for (let reads = 0; block > 0n && posts < limit && reads < MAX_BLOCKS; reads++) {
    const logs = await client.getLogs({
      address, event, fromBlock: block, toBlock: block, strict: true,
      ...(hash ? { args: { targetHash: hash } } : {}),
    });
    const ns = logs.map((l) => toNote(l as never)).sort((a, b) => a.logIndex - b.logIndex);
    if (!ns.length) return { notes, next: 0n }; // a pointer with no logs: stop rather than loop
    notes.push(...ns);
    posts += ns.filter((n) => n.kind === 0).length;
    const prev = ns[0][pointer];
    if (prev >= block) return { notes, next: 0n }; // pointers only go back; never loop
    block = prev;
  }
  return { notes, next: block };
}
