// The site's one configuration. Deployment values (contract address, chain id, ABI, public RPCs,
// explorer, wallet_addEthereumChain parameters) are NOT written here: they are loaded at runtime
// from ./imd-deployment.json, the manifest the build writes from the deployment handoff and
// network.json, and the ABI file it names. Only site metadata lives in this file.
import { createConfig, fallback, http, type Config } from "wagmi";
import { coinbaseWallet, injected } from "wagmi/connectors";
import { defineChain, type Abi, type Address, type Chain } from "viem";
import { mainnet } from "viem/chains";

export const SITE_NAME = "Sidenotes";
export const SITE_URL = "https://sidenotes.imd.site";
export const SITE_DESCRIPTION =
  "A shared Ethereum index of public notes stored as events, so any app can find the notes about a thing and add its own.";
/** Optional: only when a brief supplies one. None was supplied, so no WalletConnect row. */
export const WALLETCONNECT_PROJECT_ID = "";

export type Deployment = {
  version: 1;
  launchId: string;
  chainId: number;
  sourceCommit: string;
  attestationHash: string;
  contracts: { name: string; address: Address; abiHash: string; abiPath: string }[];
  assets: { path: string; sha256: string }[];
  network: {
    chainId: number;
    name: string;
    testnet: boolean;
    rpcUrls: string[];
    explorer: string;
    nativeCurrency: { name: string; symbol: string; decimals: number };
  };
  walletAddChain?: {
    chainId: string;
    chainName: string;
    rpcUrls: string[];
    nativeCurrency: { name: string; symbol: string; decimals: number };
    blockExplorerUrls: string[];
  };
};

export type AppConfig = {
  deployment: Deployment;
  address: Address;
  abi: Abi;
  chain: Chain;
  wagmi: Config;
};

export async function loadConfig(base = "./"): Promise<AppConfig> {
  const res = await fetch(`${base}imd-deployment.json`, { cache: "no-cache" });
  if (!res.ok) throw new Error(`imd-deployment.json answered ${res.status}`);
  const deployment = (await res.json()) as Deployment;
  const c = deployment.contracts.find((x) => x.name === "Sidenotes");
  if (!c) throw new Error("imd-deployment.json lists no Sidenotes contract");
  if (/^(\/|[a-z]+:)|\.\./i.test(c.abiPath)) throw new Error("ABI path must be relative");
  const abiRes = await fetch(`${base}${c.abiPath}`);
  if (!abiRes.ok) throw new Error(`${c.abiPath} answered ${abiRes.status}`);
  const abi = (await abiRes.json()) as Abi;

  const n = deployment.network;
  const chain = defineChain({
    id: deployment.chainId,
    name: n.name,
    nativeCurrency: n.nativeCurrency,
    rpcUrls: { default: { http: n.rpcUrls } },
    blockExplorers: { default: { name: "Explorer", url: n.explorer } },
    testnet: n.testnet,
    // ENS lives on Ethereum mainnet; viem's universal resolver entry is used for names only.
    contracts: deployment.chainId === 1 ? mainnet.contracts : undefined,
  });

  const wagmi = createConfig({
    chains: [chain],
    multiInjectedProviderDiscovery: true,
    // Only the browser's own wallets at load. Coinbase's SDK is created when its row is pressed
    // (see coinbaseConnector), so no visit sends anything to Coinbase before someone connects.
    connectors: [injected()],
    transports: { [chain.id]: fallback(n.rpcUrls.map((u) => http(u))) },
  });
  return { deployment, address: c.address, abi, chain, wagmi };
}

/** Coinbase Wallet / Smart Wallet, created on demand with the SDK's analytics script turned off. */
export const coinbaseConnector = () =>
  coinbaseWallet({ appName: SITE_NAME, preference: { options: "all", telemetry: false } });
