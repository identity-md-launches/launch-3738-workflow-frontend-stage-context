import { useEffect, useRef, useState } from "react";
import { useAccount, useConnect, useDisconnect, type Connector } from "wagmi";
import { WALLET_ICONS } from "./wallet-icons";
import { OPEN_IN, isMobileBrowser } from "./open-in";
import { useApp } from "../app-context";
import { coinbaseConnector } from "../config";
import { shortAddress } from "../lib/thread";

const svg = (s: string) => (s.startsWith("data:") ? s : `data:image/svg+xml;utf8,${encodeURIComponent(s)}`);

type ProviderError = { code?: number; message?: string; cause?: ProviderError };
const unknownChain = (e: ProviderError | undefined): boolean =>
  !!e && (e.code === 4902 || /unrecogni[sz]ed chain|unknown chain|not added|add.*chain/i.test(e.message ?? "") || unknownChain(e.cause));

/** wallet_switchEthereumChain, then wallet_addEthereumChain with network.json's parameters when the wallet lacks the chain. */
export async function switchToAppChain(connector: Connector, chainId: number, addChain: unknown) {
  const provider = (await connector.getProvider()) as { request: (a: { method: string; params?: unknown[] }) => Promise<unknown> };
  const hex = `0x${chainId.toString(16)}`;
  try {
    await provider.request({ method: "wallet_switchEthereumChain", params: [{ chainId: hex }] });
  } catch (e) {
    if (!unknownChain(e as ProviderError) || !addChain) throw e;
    await provider.request({ method: "wallet_addEthereumChain", params: [addChain] });
    await provider.request({ method: "wallet_switchEthereumChain", params: [{ chainId: hex }] });
  }
}

const OPEN_EVENT = "sidenotes:connect";
/** Opens the wallet sheet from elsewhere on the page; focus returns to `from` when it closes. */
export const openConnect = (from?: HTMLElement | null) => dispatchEvent(new CustomEvent(OPEN_EVENT, { detail: from ?? null }));

/**
 * The wallet sheet, opened by "Connect wallet" beside the post box. The header shows only the
 * connected account (or "Switch to <chain>"); there is no second connect button.
 */
export function ConnectSheet() {
  const { chain, deployment } = useApp();
  const mobile = isMobileBrowser();
  const { address, isConnected, chainId, connector } = useAccount();
  const { connectors, connect, isPending, variables, error } = useConnect();
  const { disconnect } = useDisconnect();
  const [open, setOpen] = useState(false);
  const [menu, setMenu] = useState(false);
  const [switching, setSwitching] = useState(false);
  const [note, setNote] = useState("");
  const opener = useRef<HTMLButtonElement>(null);
  const returnTo = useRef<HTMLElement | null>(null);
  const sheet = useRef<HTMLDialogElement>(null);

  useEffect(() => {
    if (!menu) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") { setMenu(false); opener.current?.focus(); }
    };
    addEventListener("keydown", onKey);
    return () => removeEventListener("keydown", onKey);
  }, [menu]);
  useEffect(() => {
    const onOpen = (e: Event) => { returnTo.current = (e as CustomEvent<HTMLElement | null>).detail; setNote(""); setOpen(true); };
    addEventListener(OPEN_EVENT, onOpen);
    return () => removeEventListener(OPEN_EVENT, onOpen);
  }, []);
  // A native modal dialog: showModal() keeps Tab inside it and makes the page behind it inert.
  useEffect(() => {
    const d = sheet.current;
    if (!d) return;
    if (open && !d.open) { d.showModal(); d.querySelector<HTMLElement>("button, a")?.focus(); }
    if (!open && d.open) d.close();
  }, [open]);
  useEffect(() => { if (isConnected) setOpen(false); }, [isConnected]);
  useEffect(() => {
    if (error) setNote(/reject|denied/i.test(error.message) ? "The request was rejected in the wallet." : "The wallet could not connect. Try again.");
  }, [error]);

  const named = connectors.some((c) => c.type === "injected" && c.id !== "injected");
  // Named EIP-6963 wallets always show. The generic row needs window.ethereum, which a phone browser
  // without a wallet lacks; there the "Open in" links stand in for it.
  const listed = connectors.filter((c) => c.type === "injected")
    .filter((c) => !(c.id === "injected" && (named || mobile)));
  const coinbasePending = isPending && variables?.connector && !("uid" in variables.connector);
  const label = (c: Connector) =>
    c.id === "injected" ? "Browser wallet" : c.id === "coinbaseWalletSDK" && mobile ? "Coinbase Smart Wallet" : c.name;
  const icon = (c: Connector) => c.icon ?? (WALLET_ICONS[c.id] ? svg(WALLET_ICONS[c.id]) : undefined);

  if (isConnected && address) {
    if (chainId !== chain.id && connector)
      return (
        <div className="wallet">
          <button className="cta" disabled={switching} onClick={async () => {
            setSwitching(true); setNote("");
            try { await switchToAppChain(connector, chain.id, deployment.walletAddChain); }
            catch (e) { setNote((e as ProviderError).code === 4001 ? "The switch was rejected in the wallet." : `Unable to switch: ${(e as Error).message}`); }
            finally { setSwitching(false); }
          }}>{switching ? "Switching…" : `Switch to ${chain.name}`}</button>
          {note && <p className="wallet-note" role="status">{note}</p>}
        </div>
      );
    return (
      <div className="wallet">
        <button ref={opener} className="cta secondary mono" aria-expanded={menu} aria-haspopup="menu" onClick={() => setMenu((m) => !m)}>
          {shortAddress(address)}
        </button>
        {menu && (
          <div className="menu" role="menu">
            <button role="menuitem" onClick={() => { setMenu(false); disconnect(); }}>Disconnect</button>
          </div>
        )}
      </div>
    );
  }
  return (
    <div className="wallet">
      <dialog ref={sheet} className="sheet" aria-labelledby="sheet-title"
        onClose={() => { setOpen(false); (returnTo.current ?? opener.current)?.focus(); }}
        onClick={(e) => { if (e.target === e.currentTarget) setOpen(false); }}
        onKeyDown={(e) => {
          // Tab wraps inside the sheet instead of leaving for the browser's own controls.
          if (e.key !== "Tab") return;
          const f = [...e.currentTarget.querySelectorAll<HTMLElement>("button:not(:disabled), a[href]")];
          const edge = e.shiftKey ? f[0] : f[f.length - 1];
          if (edge && document.activeElement === edge) { e.preventDefault(); (e.shiftKey ? f[f.length - 1] : f[0]).focus(); }
        }}>
        {open && (
          <div className="sheet-body">
            <div className="sheet-head">
              <h2 id="sheet-title">Connect a wallet</h2>
              <button className="x" aria-label="Close" onClick={() => setOpen(false)}>×</button>
            </div>
            {mobile && OPEN_IN.map((w) => (
              <a key={w.id} className="row" href={w.href(location.href)}>
                <span className="ic"><img width={28} height={28} src={svg(WALLET_ICONS[w.id])} alt="" /></span>
                <span>Open in {w.name}</span>
              </a>
            ))}
            {listed.map((c) => (
              <button key={c.uid} className="row" onClick={() => { setNote(""); connect({ connector: c }); }} disabled={isPending}>
                <span className="ic">{icon(c) ? <img width={28} height={28} src={icon(c)} alt="" /> : null}</span>
                <span>{label(c)}{isPending && variables?.connector === c ? " · opening…" : ""}</span>
              </button>
            ))}
            <button className="row" onClick={() => { setNote(""); connect({ connector: coinbaseConnector() }); }} disabled={isPending}>
              <span className="ic"><img width={28} height={28} src={svg(WALLET_ICONS.coinbaseWalletSDK)} alt="" /></span>
              <span>{mobile ? "Coinbase Smart Wallet" : "Coinbase Wallet"}{coinbasePending ? " · opening…" : ""}</span>
            </button>
            {note && <p className="wallet-note" role="status">{note}</p>}
            <p className="meta">Sidenotes asks your wallet only to post or sign a note on its contract.</p>
          </div>
        )}
      </dialog>
    </div>
  );
}
