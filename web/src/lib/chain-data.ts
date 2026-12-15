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
  return useQuery({ queryKey: ["gasPrice"], enabled: !!client, refetchInterval: 30_000, queryFn: () => client!.getGasPrice() });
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

/**
 * "About 24 cents right now" for post(text, target, parent, kind), estimated from current gas.
 * The estimate is keyed on the text's byte length, so typing does not send a request per key.
 */
export function useCost(args: { text: string; target: string; parent: `0x${string}`; kind: number } | null) {
  const { address: contract, abi, chain } = useApp();
  const client = usePublicClient({ chainId: chain.id });
  const { address } = useAccount();
  const [debounced, setDebounced] = useState(args);
  const key = args ? `${args.kind}|${args.target}|${byteLength(args.text)}` : "";
  useEffect(() => { const t = setTimeout(() => setDebounced(args), 400); return () => clearTimeout(t); }, [key]); // eslint-disable-line react-hooks/exhaustive-deps
  const gas = useQuery({
    queryKey: ["estimate", debounced ? `${debounced.kind}|${debounced.target}|${byteLength(debounced.text)}` : "", address ?? ""],
    enabled: !!client && !!debounced,
    staleTime: 60_000,
    retry: 1,
    queryFn: () => client!.estimateContractGas({
      address: contract, abi, functionName: "post",
      args: [debounced!.text, debounced!.target, debounced!.parent, debounced!.kind],
      // post() writes as msg.sender and rejects the zero address, so an estimate needs a sender.
      account: (address ?? contract) as Address,
    }),
  });
  const price = useGasPrice();
  const usd = useEthUsd();
  if (gas.data === undefined || price.data === undefined) return "";
  return costLine(gas.data, price.data, usd.data);
}
