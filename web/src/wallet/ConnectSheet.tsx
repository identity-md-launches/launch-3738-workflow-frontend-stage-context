import { useEffect, useRef, useState } from "react";
import { useAccount, useConnect, useDisconnect, type Connector } from "wagmi";
import { WALLET_ICONS } from "./wallet-icons";
import { OPEN_IN, isMobileBrowser } from "./open-in";
import { useApp } from "../app-context";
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

/** The connect control and its sheet. Connected on the wrong chain it becomes "Switch to <chain>". */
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
  const sheet = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!open && !menu) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") { setOpen(false); setMenu(false); opener.current?.focus(); }
    };
    addEventListener("keydown", onKey);
    return () => removeEventListener("keydown", onKey);
  }, [open, menu]);
  useEffect(() => { if (open) sheet.current?.querySelector<HTMLElement>("button, a")?.focus(); }, [open]);
  useEffect(() => { if (isConnected) setOpen(false); }, [isConnected]);
  useEffect(() => {
    if (error) setNote(/reject|denied/i.test(error.message) ? "The request was rejected in the wallet." : "The wallet could not connect. Try again.");
  }, [error]);

  const named = connectors.some((c) => c.type === "injected" && c.id !== "injected");
  const listed = [...connectors.filter((c) => c.type === "injected"), ...connectors.filter((c) => c.type !== "injected")]
    .filter((c) => !(c.id === "injected" && named));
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
      <button ref={opener} className="cta" onClick={() => { setNote(""); setOpen(true); }}>Connect</button>
      {open && (
        <div className="sheet-bg" onClick={() => { setOpen(false); opener.current?.focus(); }}>
          <div ref={sheet} className="sheet" role="dialog" aria-modal="true" aria-labelledby="sheet-title" onClick={(e) => e.stopPropagation()}>
            <div className="sheet-head">
              <h2 id="sheet-title">Connect a wallet</h2>
              <button className="x" aria-label="Close" onClick={() => { setOpen(false); opener.current?.focus(); }}>×</button>
            </div>
            {mobile && OPEN_IN.map((w) => (
              <a key={w.id} className="row" href={w.href(location.href)}>
                <span className="ic"><img width={28} height={28} src={svg(WALLET_ICONS[w.id])} alt="" /></span>
                <span>Open in {w.name}</span>
              </a>
            ))}
            {listed.filter((c) => !mobile || c.type !== "injected").map((c) => (
              <button key={c.uid} className="row" onClick={() => { setNote(""); connect({ connector: c }); }} disabled={isPending}>
                <span className="ic">{icon(c) ? <img width={28} height={28} src={icon(c)} alt="" /> : null}</span>
                <span>{label(c)}{isPending && variables?.connector === c ? " · opening…" : ""}</span>
              </button>
            ))}
            {note && <p className="wallet-note" role="status">{note}</p>}
            <p className="meta">Sidenotes asks your wallet only to post or sign a note on its contract.</p>
          </div>
        </div>
      )}
    </div>
  );
}
