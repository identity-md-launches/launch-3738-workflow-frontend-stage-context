import { useEnsName } from "wagmi";
import { useApp } from "../app-context";
import { shortAddress } from "../lib/thread";

/** An ENS name when the address has a verified primary name, otherwise 0x1234…abcd. */
export function Name({ address }: { address: `0x${string}` }) {
  const { chain } = useApp();
  const { data } = useEnsName({ address, chainId: chain.id, query: { enabled: chain.id === 1, staleTime: 3_600_000, retry: false } });
  return <span className="name mono" title={address}>{data ?? shortAddress(address)}</span>;
}
