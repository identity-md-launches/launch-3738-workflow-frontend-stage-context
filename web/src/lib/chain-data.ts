// Reads that decorate notes: block times, the current gas price, the Chainlink ETH/USD answer and
// gas estimates. All go through the same public RPC as everything else.
import { useEffect, useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { useAccount, usePublicClient } from "wagmi";
import type { Address } from "viem";
import { useApp } from "../app-context";
import { byteLength } from "./thread";
import { costLine } from "./format";
import feed from "../../config/price-feed.json";

const FEED_ABI = [
  { type: "function", name: "description", stateMutability: "view", inputs: [], outputs: [{ type: "string" }] },
  {
    type: "function", name: "latestRoundData", stateMutability: "view", inputs: [],
    outputs: [{ type: "uint80" }, { type: "int256" }, { type: "uint256" }, { type: "uint256" }, { type: "uint80" }],
  },
] as const;

/** Unix seconds of a block, cached for the session. */
export function useBlockTime(block: bigint) {
  const { chain } = useApp();
  const client = usePublicClient({ chainId: chain.id });
  return useQuery({
    queryKey: ["blockTime", block.toString()],
    enabled: !!client && block > 0n,
    staleTime: Infinity,
    gcTime: Infinity,
    queryFn: async () => Number((await client!.getBlock({ blockNumber: block })).timestamp),
  });
}

/** Re-renders every 30 seconds so "2h ago" stays true. */
export function useNow() {
  const [now, setNow] = useState(() => Date.now() / 1000);
  useEffect(() => { const t = setInterval(() => setNow(Date.now() / 1000), 30_000); return () => clearInterval(t); }, []);
  return now;
}

function useGasPrice() {
  const { chain } = useApp();
  const client = usePublicClient({ chainId: chain.id });
  return useQuery({ queryKey: ["gasPrice"], enabled: !!client, refetchInterval: 30_000, refetchOnWindowFocus: true, queryFn: () => client!.getGasPrice() });
}

/** ETH/USD from the Chainlink feed, or undefined when it cannot be read (then costs show gas and gwei). */
function useEthUsd() {
  const { chain } = useApp();
  const client = usePublicClient({ chainId: chain.id });
  return useQuery({
    queryKey: ["ethUsd"],
    enabled: !!client && chain.id === feed.chainId,
    refetchInterval: 60_000,
    retry: 1,
    queryFn: async () => {
      const address = feed.address as Address;
      const desc = await client!.readContract({ address, abi: FEED_ABI, functionName: "description" });
      if (desc !== feed.description) throw new Error(`price feed says ${desc}`);
      const [, answer, , updatedAt] = await client!.readContract({ address, abi: FEED_ABI, functionName: "latestRoundData" });
      if (answer <= 0n || Date.now() / 1000 - Number(updatedAt) > 86_400) throw new Error("stale price");
      return { answer, decimals: feed.decimals };
    },
  });
}

/** The ETH/USD value to price with: only while the latest feed read succeeded. A failed refresh drops it. */
export function usableUsd<T>(q: { status: string; data?: T }): T | undefined {
  return q.status === "success" ? q.data : undefined;
}

/**
 * `ready` is true only when `line` holds an estimate for the current arguments (gas and gas price
 * both read; dollars only when the feed also answered). Every action holds until its quote is ready,
 * so the wallet never opens before the cost is shown. `unavailable` is set while a read failed and
 * is being retried.
 */
export type CostQuote = { line: string; pending: boolean; ready: boolean; unavailable?: boolean };

/**
 * "About 24 cents right now" for post(text, target, parent, kind), estimated from current gas.
 * The estimate is keyed on the text's byte length, so typing does not send a request per key.
 * `pending` is true while the shown quote does not yet belong to the current arguments: the old
 * line is cleared at once and the caller holds its action until the new estimate arrives.
 */
export function useCost(args: { text: string; target: string; parent: `0x${string}`; kind: number } | null): CostQuote {
  const { address: contract, abi, chain } = useApp();
  const client = usePublicClient({ chainId: chain.id });
  const { address } = useAccount();
  const [debounced, setDebounced] = useState(args);
  const keyOf = (a: typeof args) => (a ? `${a.kind}|${a.target}|${a.parent}|${byteLength(a.text)}` : "");
  const key = keyOf(args);
  useEffect(() => { const t = setTimeout(() => setDebounced(args), 400); return () => clearTimeout(t); }, [key]); // eslint-disable-line react-hooks/exhaustive-deps
  const gas = useQuery({
    queryKey: ["estimate", keyOf(debounced), address ?? ""],
    enabled: !!client && !!debounced,
    staleTime: 60_000,
    retry: 1,
    // A failed estimate is retried, so an action held on it is not held for good.
    refetchInterval: (q) => (q.state.status === "error" ? 15_000 : false),
    queryFn: () => client!.estimateContractGas({
      address: contract, abi, functionName: "post",
      args: [debounced!.text, debounced!.target, debounced!.parent, debounced!.kind],
      // post() writes as msg.sender and rejects the zero address, so an estimate needs a sender.
      account: (address ?? contract) as Address,
    }),
  });
  const price = useGasPrice();
  const usd = useEthUsd();
  if (!args) return { line: "", pending: false, ready: false };
  // The draft changed since the last estimate, or the estimate for it is still loading.
  if (keyOf(debounced) !== key || gas.isFetching && gas.data === undefined || (gas.isPending && gas.fetchStatus !== "idle"))
    return { line: "", pending: true, ready: false };
  if (gas.data === undefined || price.data === undefined) {
    const loading = price.data === undefined && price.fetchStatus !== "idle" && !price.isError;
    return { line: "", pending: loading, ready: false, unavailable: !loading && (gas.isError || price.isError) };
  }
  // Only the ETH/USD feed can be missing here: the quote is then gas and gwei, and still usable.
  return { line: costLine(gas.data, price.data, usableUsd(usd)), pending: false, ready: true };
}
