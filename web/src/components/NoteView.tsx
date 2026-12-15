import { useContext, useState } from "react";
import { useAccount } from "wagmi";
import type { ThreadItem } from "../lib/thread";
import { useClearOnAction, useNoteTx, type TxState } from "../lib/useNoteTx";
import { announceAction } from "../lib/action-bus";

const REPLY = Symbol("reply");
import { Composer } from "./Composer";
import { Name } from "./Name";
import { TxStatus } from "./TxStatus";
import { When } from "./When";
import { Cost } from "./Cost";
import { ThreadStatus } from "../lib/thread-status";

export function NoteView({ item }: { item: ThreadItem }) {
  const { note, likes, likedByMe, replies } = item;
  const { address } = useAccount();
  const toThread = useContext(ThreadStatus);
  // The newest state from this note's like, hide or reply: one line under the note.
  const [shown, setShown] = useState<TxState>({ phase: "idle" });
  const report = (s: TxState) => {
    setShown(s);
    // A hidden note leaves the list, so its outcome shows at the top of the thread instead.
    if (s.phase === "done" && s.kind === 2) toThread(s);
  };
  const tx = useNoteTx(report);
  // An error under this note clears when any other action starts, opening a reply box included.
  useClearOnAction(() => setShown((s) => (s.phase === "failed" ? { phase: "idle" } : s)));
  const [replying, setReplying] = useState(false);
  const mine = !!address && address.toLowerCase() === note.author.toLowerCase();
  return (
    <li className="note">
      <div className="meta"><Name address={note.author} /> · <When block={note.block} /></div>
      <p className="note-text">{note.text}</p>
      <div className="actions">
        <button className="link-btn" aria-expanded={replying} onClick={() => { announceAction(REPLY); setReplying((r) => !r); }}>Reply</button>
        <button className="link-btn" disabled={!tx.ready || tx.busy || likedByMe} title={tx.blocker || undefined}
          onClick={() => tx.send("post", ["", note.target, note.id, 1])}>
          {likedByMe ? "Liked" : "Like"}{likes ? ` · ${likes}` : ""}
        </button>
        {mine && (
          <button className="link-btn" disabled={!tx.ready || tx.busy}
            onClick={() => { tx.announce(); if (confirm("Hide this note? Apps stop showing it, but its log stays public.")) tx.send("post", ["", note.target, note.id, 2]); }}>
            Hide
          </button>
        )}
        {!likedByMe || mine ? <Cost prefix={mine ? "Like or hide:" : "Like:"} args={{ text: "", target: note.target, parent: note.id, kind: 1 }} /> : null}
      </div>
      {shown.phase !== "idle" && <TxStatus state={shown} />}
      {replying && <Composer target={note.target} parent={note} autoFocus report={report} onDone={() => setReplying(false)} />}
      {replies.length > 0 && <ol className="replies">{replies.map((r) => <NoteView key={r.note.id} item={r} />)}</ol>}
    </li>
  );
}
