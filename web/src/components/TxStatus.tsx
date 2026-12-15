import { useApp } from "../app-context";
import type { TxState } from "../lib/useNoteTx";

/** One short line: progress, an error, or "Posted · View transaction". No ids or nonces. */
export function TxStatus({ state }: { state: TxState }) {
  const { deployment } = useApp();
  if (state.phase === "idle") return <p className="status" role="status" aria-live="polite" />;
  const hash = "hash" in state ? state.hash : undefined;
  const link = hash && (state.phase === "done" || state.phase === "failed" || state.phase === "pending");
  return (
    <p className={`status ${state.phase}`} role="status" aria-live="polite">
      {state.message}
      {link && <>{state.phase === "done" ? " · " : " "}<a href={`${deployment.network.explorer}/tx/${hash}`} target="_blank" rel="noreferrer">View transaction</a></>}
    </p>
  );
}
