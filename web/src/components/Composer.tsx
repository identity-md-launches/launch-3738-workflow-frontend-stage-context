import { useContext, useId, useRef, useState } from "react";
import { byteLength, ZERO32, type Note } from "../lib/thread";
import { useNoteTx } from "../lib/useNoteTx";
import { ThreadReport } from "../lib/thread-report";
import { openConnect } from "../wallet/ConnectSheet";
import { TxStatus } from "./TxStatus";
import { Name } from "./Name";

/** Writes post(text, target, parent, 0). A reply keeps its parent's target. */
export function Composer({ target, parent, onDone, autoFocus }: { target: string; parent?: Note; onDone?: () => void; autoFocus?: boolean }) {
  const id = useId();
  const [text, setText] = useState("");
  const report = useContext(ThreadReport);
  const tx = useNoteTx(parent ? report : undefined);
  const connectBtn = useRef<HTMLButtonElement>(null);
  const bytes = byteLength(text);
  const tooLong = bytes > 4000;
  const empty = text.trim() === "";
  return (
    <form className="composer" onSubmit={async (e) => {
      e.preventDefault();
      if (empty || tooLong) return;
      if (await tx.send("post", [text, parent ? parent.target : target, parent ? parent.id : ZERO32, 0])) { setText(""); onDone?.(); }
    }}>
      <label htmlFor={id}>{parent ? <>Reply to <Name address={parent.author} /></> : "Your note about this contract"}</label>
      <textarea id={`${id}`} value={text} autoFocus={autoFocus} rows={parent ? 2 : 3} onChange={(e) => setText(e.target.value)}
        aria-invalid={tooLong} aria-describedby={`${id}-count ${id}-help`} placeholder={parent ? "" : "Agreed, the event layout is easy to index."} />
      <div className="composer-row">
        <button className="cta" type="submit" disabled={!tx.ready || tx.busy || empty || tooLong}>
          {tx.busy ? "Posting…" : parent ? "Post reply" : "Post note"}
        </button>
        <span id={`${id}-count`} className={`meta num${tooLong ? " error" : ""}`}>{bytes} / 4000 bytes</span>
      </div>
      {tx.connected ? (
        <p id={`${id}-help`} className="meta">{tx.blocker || "Posting costs gas and the note is public forever."}</p>
      ) : (
        <p id={`${id}-help`} className="meta composer-connect">
          <button ref={connectBtn} type="button" className="secondary" onClick={() => openConnect(connectBtn.current)}>Connect wallet</button>
          <span>to post. Posting costs gas and the note is public forever.</span>
        </p>
      )}
      <TxStatus state={tx.state} />
    </form>
  );
}
