import { useContext, useState } from "react";
import { useAccount } from "wagmi";
import type { ThreadItem } from "../lib/thread";
import { useNoteTx } from "../lib/useNoteTx";
import { Composer } from "./Composer";
import { Name } from "./Name";
import { TxStatus } from "./TxStatus";
import { ThreadReport } from "../lib/thread-report";

export function NoteView({ item }: { item: ThreadItem }) {
  const { note, likes, likedByMe, replies } = item;
  const { address } = useAccount();
  const tx = useNoteTx(useContext(ThreadReport));
  const [replying, setReplying] = useState(false);
  const mine = !!address && address.toLowerCase() === note.author.toLowerCase();
  return (
    <li className="note">
      <div className="meta"><Name address={note.author} /> · block <span className="num">{note.block.toString()}</span></div>
      <p className="note-text">{note.text}</p>
      <div className="actions">
        <button className="link-btn" aria-expanded={replying} onClick={() => setReplying((r) => !r)}>Reply</button>
        <button className="link-btn" disabled={!tx.ready || tx.busy || likedByMe} title={tx.blocker || undefined}
          onClick={() => tx.send("post", ["", note.target, note.id, 1])}>
          {likedByMe ? "Liked" : "Like"}{likes ? ` · ${likes}` : ""}
        </button>
        {mine && (
          <button className="link-btn" disabled={!tx.ready || tx.busy}
            onClick={() => { if (confirm("Hide this note? Apps stop showing it, but its log stays public.")) tx.send("post", ["", note.target, note.id, 2]); }}>
            Hide
          </button>
        )}
      </div>
      {tx.state.phase !== "idle" && <TxStatus state={tx.state} />}
      {replying && <Composer target={note.target} parent={note} autoFocus onDone={() => setReplying(false)} />}
      {replies.length > 0 && <ol className="replies">{replies.map((r) => <NoteView key={r.note.id} item={r} />)}</ol>}
    </li>
  );
}
