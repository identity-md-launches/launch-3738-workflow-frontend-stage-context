// What sidenotes.js exposes on window.Sidenotes (see embed/sidenotes.src.js).
export type RawLog = { data: string; topics: string[]; blockNumber: string; logIndex: string; transactionHash: string };
export type EmbedNote = {
  id: string; author: string; parent: string; kind: number; prevBlock: number; prevGlobalBlock: number;
  nonce: string; target: string; text: string; block: number; logIndex: number; tx: string;
};
export type SidenotesApi = {
  init(): void;
  keccak(s: string): string;
  decodeNote(log: RawLog): EmbedNote;
  config: { address: string; chainId: number; rpcUrls: string[]; explorer: string };
  topic: string;
  call<T = unknown>(method: string, params: unknown[]): Promise<T>;
  /** The Note logs of one block (optionally one target), by eth_getLogs or, when refused, eth_getBlockReceipts. */
  blockNotes(block: number, targetHash?: string | null): Promise<EmbedNote[]>;
  name(address: string): Promise<string | null>;
  mark(address: string): SVGSVGElement;
  ago(seconds: number): string;
  short(address: string): string;
  kindOf(target: string, account?: string | null): string | null;
};
declare global {
  interface Window { Sidenotes?: SidenotesApi }
}
