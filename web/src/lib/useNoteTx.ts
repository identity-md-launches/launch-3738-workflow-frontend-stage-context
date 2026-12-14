import { useState } from "react";
import { BaseError, ContractFunctionRevertedError, UserRejectedRequestError, parseEventLogs, type Hash } from "viem";
import { useAccount, usePublicClient, useWriteContract } from "wagmi";
import { useQueryClient } from "@tanstack/react-query";
import { useApp } from "../app-context";
import { shortAddress } from "./thread";

export type TxState =
  | { phase: "idle" }
  | { phase: "checking" | "signing"; message: string }
  | { phase: "pending"; message: string; hash: Hash }
  | { phase: "done" | "failed"; message: string; hash?: Hash };

export function explainError(e: unknown): string {
  if (e instanceof BaseError) {
    if (e.walk((x) => x instanceof UserRejectedRequestError) || /reject|denied/i.test(e.message)) return "You rejected the request in your wallet. Nothing was sent.";
    const revert = e.walk((x) => x instanceof ContractFunctionRevertedError) as ContractFunctionRevertedError | null;
    if (revert) return `The contract would reject this: ${revert.data?.errorName ?? revert.reason ?? "reverted"}. Nothing was sent.`;
    return e.shortMessage;
  }
  return (e as Error)?.message ?? String(e);
}

/**
 * Sends one write to the Sidenotes contract: simulate first (to show a revert before the wallet
 * opens), then ask the wallet, then report only what the receipt shows.
 */
export function useNoteTx(report?: (s: TxState) => void) {
  const { address: contract, abi, chain } = useApp();
  const { address, chainId, isConnected } = useAccount();
  const client = usePublicClient({ chainId: chain.id });
  const { writeContractAsync } = useWriteContract();
  const qc = useQueryClient();
  const [state, setLocal] = useState<TxState>({ phase: "idle" });
  const setState = (s: TxState) => { setLocal(s); if (report && (s.phase === "done" || (s.phase === "failed" && s.hash))) report(s); };

  const ready = isConnected && chainId === chain.id;
  const blocker = !isConnected ? "Connect a wallet to post." : chainId !== chain.id ? `Switch your wallet to ${chain.name} to post.` : "";

  async function send(functionName: "post" | "postWithSig", args: readonly unknown[]): Promise<boolean> {
    if (!ready || !client || !address) { setState({ phase: "failed", message: blocker }); return false; }
    try {
      setState({ phase: "checking", message: "Checking the transaction…" });
      await client.simulateContract({ address: contract, abi, functionName, args, account: address });
      setState({ phase: "signing", message: "Confirm in your wallet." });
      const hash = await writeContractAsync({ address: contract, abi, functionName, args, chainId: chain.id });
      setState({ phase: "pending", message: "Waiting for the transaction to be included…", hash });
      const receipt = await client.waitForTransactionReceipt({ hash });
      await qc.invalidateQueries();
      if (receipt.status !== "success") {
        setState({ phase: "failed", message: `The transaction failed in block ${receipt.blockNumber}. Nothing was posted.`, hash });
        return false;
      }
      const notes = parseEventLogs({ abi, logs: receipt.logs, eventName: "Note" })
        .filter((l) => l.address.toLowerCase() === contract.toLowerCase()) as unknown as { args: { id: Hash; kind: number; nonce: bigint; parent: Hash } }[];
      if (!notes.length) {
        setState({ phase: "failed", message: `The transaction was included in block ${receipt.blockNumber} but emitted no note.`, hash });
        return false;
      }
      const n = notes[0].args;
      const what = n.kind === 1 ? "Like" : n.kind === 2 ? "Hide" : /^0x0+$/.test(n.parent) ? "Note" : "Reply";
      setState({ phase: "done", message: `${what} ${shortAddress(n.id)} recorded in block ${receipt.blockNumber} (author nonce ${n.nonce}).`, hash });
      return true;
    } catch (e) {
      setState({ phase: "failed", message: explainError(e) });
      return false;
    }
  }
  const busy = state.phase === "checking" || state.phase === "signing" || state.phase === "pending";
  return { state, send, ready, blocker, busy, connected: isConnected, reset: () => setLocal({ phase: "idle" }) };
}
