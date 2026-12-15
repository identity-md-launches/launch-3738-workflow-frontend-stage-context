import { useId, useRef, useState } from "react";
import { byteLength, ZERO32, type Note } from "../lib/thread";
import { useNoteTx, type TxState } from "../lib/useNoteTx";
import { openConnect } from "../wallet/ConnectSheet";
import { TxStatus } from "./TxStatus";
import { Name } from "./Name";
import { CostLine } from "./Cost";
import { useCost } from "../lib/chain-data";

/**
 * Writes post(text, target, parent, 0). A reply keeps its parent's target and hands its states to
 * `report`, so the outcome shows under the parent note after the reply box closes.
 */
export function Composer({ target, parent, onDone, autoFocus, report }: {
  target: string; parent?: Note; onDone?: () => void; autoFocus?: boolean; report?: (s: TxState) => void;
}) {
  const id = useId();
  const [text, setText] = useState("");
  const tx = useNoteTx(report);
  const connectBtn = useRef<HTMLButtonElement>(null);
  const bytes = byteLength(text);
  const tooLong = bytes > 4000;
  const empty = text.trim() === "";
  const postTarget = parent ? parent.target : target;
  const postParent = parent ? parent.id : ZERO32;
  // The quote must match this draft before the wallet opens: hold Post while a new estimate is pending.
  const quote = useCost(tooLong ? null : { text: text || "Write a note", target: postTarget, parent: postParent, kind: 0 });
  return (
    <form className="composer" onSubmit={async (e) => {
      e.preventDefault();
      if (empty || tooLong || quote.pending) return;
      if (await tx.send("post", [text, postTarget, postParent, 0])) { setText(""); onDone?.(); }
    }}>
      <label htmlFor={id}>{parent ? <>Reply to <Name address={parent.author} /></> : "Your note about this contract"}</label>
      <textarea id={id} value={text} autoFocus={autoFocus} rows={parent ? 2 : 3} onChange={(e) => setText(e.target.value)}
        aria-invalid={tooLong} aria-describedby={`${id}-count ${id}-cost ${id}-help`} placeholder="Write a note" />
      <div className="composer-row">
        <button className="cta" type="submit" disabled={!tx.ready || tx.busy || empty || tooLong || quote.pending}>
          {tx.busy ? "Posting…" : parent ? "Post reply" : "Post note"}
        </button>
        <CostLine id={`${id}-cost`} quote={quote} />
        <span id={`${id}-count`} className={`meta num count${tooLong ? " error" : ""}`}>{bytes} / 4000 bytes</span>
      </div>
      {tx.connected ? (
        <p id={`${id}-help`} className="meta">{tx.blocker || "The note is public forever."}</p>
      ) : parent ? (
        // One connect control on the page: it sits with the top-level post box. The draft stays here.
        <p id={`${id}-help`} className="meta">Connect your wallet above to reply.</p>
      ) : (
        <p id={`${id}-help`} className="meta composer-connect">
          <button ref={connectBtn} type="button" className="secondary" onClick={() => openConnect(connectBtn.current)}>Connect wallet</button>
          <span>to post. Posting costs gas and the note is public forever.</span>
        </p>
      )}
      {!report && <TxStatus state={tx.state} />}
    </form>
  );
}
