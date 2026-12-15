import { useId, useState } from "react";
import { isAddress, isHex, type Hex } from "viem";
import { useAccount, useReadContract, useSignTypedData } from "wagmi";
import { useApp } from "../app-context";
import { byteLength, ZERO32 } from "../lib/thread";
import { explainError, useClearOnAction, useNoteTx } from "../lib/useNoteTx";
import { announceAction } from "../lib/action-bus";
import { TxStatus } from "./TxStatus";

const TYPES = {
  Post: [
    { name: "author", type: "address" }, { name: "text", type: "string" }, { name: "target", type: "string" },
    { name: "parent", type: "bytes32" }, { name: "kind", type: "uint8" }, { name: "nonce", type: "uint256" },
    { name: "deadline", type: "uint256" },
  ],
} as const;

type Signed = { author: `0x${string}`; text: string; target: string; parent: Hex; kind: number; deadline: string; signature: Hex };

const SIGN = Symbol("sign");

/** postWithSig: sign a note now (EIP-712), let anyone submit it and pay the gas. */
export function SignedPost({ target }: { target: string }) {
  const { address: contract, abi, chain } = useApp();
  const { address, chainId, isConnected } = useAccount();
  const id = useId();
  const [text, setText] = useState("");
  const [out, setOut] = useState("");
  const [signError, setSignError] = useState("");
  const [incoming, setIncoming] = useState("");
  const [parseError, setParseError] = useState("");
  const { signTypedDataAsync, isPending } = useSignTypedData();
  const tx = useNoteTx();
  useClearOnAction(() => { setSignError(""); setParseError(""); });
  const { data: author } = useReadContract({
    address: contract, abi, functionName: "author", args: address ? [address] : undefined, chainId: chain.id, query: { enabled: !!address },
  }) as { data?: readonly [bigint, bigint] };
  const canSign = isConnected && chainId === chain.id && !!author && text.trim() !== "" && byteLength(text) <= 4000;

  async function sign() {
    if (!address || !author) return;
    announceAction(SIGN); setSignError(""); setOut("");
    const deadline = BigInt(Math.floor(Date.now() / 1000) + 86_400);
    try {
      const signature = await signTypedDataAsync({
        domain: { name: "Sidenotes", version: "1", chainId: chain.id, verifyingContract: contract },
        types: TYPES, primaryType: "Post",
        message: { author: address, text, target, parent: ZERO32, kind: 0, nonce: author[0], deadline },
      });
      const signed: Signed = { author: address, text, target, parent: ZERO32, kind: 0, deadline: deadline.toString(), signature };
      setOut(JSON.stringify(signed, null, 2));
    } catch (e) { setSignError(explainError(e)); }
  }

  function parse(): Signed | null {
    try {
      const s = JSON.parse(incoming) as Signed;
      if (!isAddress(s.author) || typeof s.text !== "string" || typeof s.target !== "string" || !isHex(s.parent) || !isHex(s.signature) || !/^\d+$/.test(s.deadline)) throw new Error();
      return s;
    } catch { return null; }
  }

  return (
    <details className="signed">
      <summary>Sign a note for someone else to send</summary>
      <p>This lets a sponsor pay the gas: you sign a note for free, and someone else sends it to the contract.</p>
      <p>
        <code>postWithSig</code> lets anyone send a note you signed and pay its gas. Signing costs nothing. The signature uses your
        current nonce and expires in 24 hours; post anything else first and it stops working.
      </p>
      <label htmlFor={`${id}-t`}>Note to sign</label>
      <textarea id={`${id}-t`} rows={2} value={text} onChange={(e) => setText(e.target.value)} />
      <div className="composer-row">
        <button className="secondary" disabled={!canSign || isPending} onClick={sign}>{isPending ? "Signing…" : "Sign note"}</button>
        {!isConnected || chainId !== chain.id ? <span className="meta">Connect on {chain.name} to sign.</span> : null}
      </div>
      {signError && <p className="status failed" role="alert">{signError}</p>}
      {out && (<><label htmlFor={`${id}-o`}>Signed note: give this to the sender</label><textarea id={`${id}-o`} className="mono" readOnly rows={8} value={out} /></>)}
      <label htmlFor={`${id}-i`}>Send a signed note (you pay the gas)</label>
      <textarea id={`${id}-i`} className="mono" rows={4} value={incoming} aria-invalid={!!parseError}
        onChange={(e) => { setIncoming(e.target.value); setParseError(""); }} placeholder='{"author":"0x…","text":"…","signature":"0x…"}' />
      <div className="composer-row">
        <button className="secondary" disabled={!tx.ready || tx.busy || incoming.trim() === ""} onClick={() => {
          const s = parse();
          if (!s) { announceAction(SIGN); setParseError("This is not a signed note. Paste the whole JSON block the signer gave you."); return; }
          tx.send("postWithSig", [s.author, s.text, s.target, s.parent, s.kind, BigInt(s.deadline), s.signature]);
        }}>{tx.busy ? "Sending…" : "Send signed note"}</button>
      </div>
      {parseError && <p className="status failed" role="alert">{parseError}</p>}
      <TxStatus state={tx.state} />
    </details>
  );
}
