import { useEffect, useRef, useState } from "react";
import { BaseError, ContractFunctionRevertedError, UserRejectedRequestError, parseEventLogs, type Hash } from "viem";
import { useAccount, usePublicClient, useWriteContract } from "wagmi";
import { useQueryClient } from "@tanstack/react-query";
import { useApp } from "../app-context";
import { announceAction, latestAction, onAction } from "./action-bus";

export type TxState =
  | { phase: "idle" }
  | { phase: "checking" | "signing"; message: string }
  | { phase: "pending"; message: string; hash: Hash }
  | { phase: "done"; message: string; hash: Hash; kind: number }
  | { phase: "failed"; message: string; hash?: Hash };

export function explainError(e: unknown): string {
  if (e instanceof BaseError) {
    if (e.walk((x) => x instanceof UserRejectedRequestError) || /reject|denied/i.test(e.message)) return "You rejected the request in your wallet. Nothing was sent.";
    const revert = e.walk((x) => x instanceof ContractFunctionRevertedError) as ContractFunctionRevertedError | null;
    if (revert) return `The contract would reject this: ${revert.data?.errorName ?? revert.reason ?? "reverted"}. Nothing was sent.`;
    return e.shortMessage;
  }
  return (e as Error)?.message ?? String(e);
}

/** Clears a shown error as soon as any other action on the page starts. */
export function useClearOnAction(clear: () => void) {
  const ref = useRef(clear);
  ref.current = clear;
  useEffect(() => onAction(() => ref.current()), []);
}

/**
 * Sends one write to the Sidenotes contract: simulate first (to show a revert before the wallet
 * opens), then ask the wallet, then report only what the receipt shows. `report` receives every
 * state, so a parent can show the outcome next to what changed.
 */
export function useNoteTx(report?: (s: TxState) => void) {
  const { address: contract, abi, chain } = useApp();
  const { address, chainId, isConnected } = useAccount();
  const client = usePublicClient({ chainId: chain.id });
  const { writeContractAsync } = useWriteContract();
  const qc = useQueryClient();
  const [state, setLocal] = useState<TxState>({ phase: "idle" });
  const me = useRef(Symbol("tx")).current;
  const setState = (s: TxState) => { setLocal(s); report?.(s); };
  const current = useRef(state);
  current.current = state;
  useEffect(() => onAction((from) => {
    if (from !== me && current.current.phase === "failed") setState({ phase: "idle" });
  }), []); // eslint-disable-line react-hooks/exhaustive-deps

  const ready = isConnected && chainId === chain.id;
  const blocker = !isConnected ? "Connect a wallet to post." : chainId !== chain.id ? `Switch your wallet to ${chain.name} to post.` : "";

  async function send(functionName: "post" | "postWithSig", args: readonly unknown[]): Promise<boolean> {
    const mine = announceAction(me);
    if (!ready || !client || !address) { setState({ phase: "failed", message: blocker }); return false; }
    try {
      setState({ phase: "checking", message: "Checking the transaction…" });
      await client.simulateContract({ address: contract, abi, functionName, args, account: address });
      setState({ phase: "signing", message: "Confirm in your wallet." });
      const hash = await writeContractAsync({ address: contract, abi, functionName, args, chainId: chain.id });
      setState({ phase: "pending", message: "Waiting for the transaction to be included…", hash });
      const receipt = await client.waitForTransactionReceipt({ hash });
      // A failed receipt from an older action must not sit beside a newer action's outcome: if
      // another action started since this one, release this one's pending state and show nothing.
      const fail = (message: string) => { setState(latestAction() === mine ? { phase: "failed", message, hash } : { phase: "idle" }); return false; };
      if (receipt.status !== "success") return fail(`The transaction failed in block ${receipt.blockNumber}. Nothing was posted.`);
      const notes = parseEventLogs({ abi, logs: receipt.logs, eventName: "Note" })
        .filter((l) => l.address.toLowerCase() === contract.toLowerCase()) as unknown as { args: { kind: number } }[];
      if (!notes.length) return fail(`The transaction was included in block ${receipt.blockNumber} but emitted no note.`);
      const kind = Number(notes[0].args.kind);
      setState({ phase: "done", message: "Posted", hash, kind });
      await qc.invalidateQueries({ predicate: (q) => !["blockTime", "ethUsd", "gasPrice"].includes(String(q.queryKey[0])) });
      return true;
    } catch (e) {
      // Nothing was sent. If a newer action started meanwhile, this late error must not sit next to
      // that action's outcome, so it is dropped.
      setState(latestAction() === mine ? { phase: "failed", message: explainError(e) } : { phase: "idle" });
      return false;
    }
  }
  const busy = state.phase === "checking" || state.phase === "signing" || state.phase === "pending";
  return { state, send, ready, blocker, busy, connected: isConnected, announce: () => announceAction(me) };
}
