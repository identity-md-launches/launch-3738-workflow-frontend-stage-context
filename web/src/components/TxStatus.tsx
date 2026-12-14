import { useApp } from "../app-context";
import type { TxState } from "../lib/useNoteTx";

export function TxStatus({ state }: { state: TxState }) {
  const { deployment } = useApp();
  if (state.phase === "idle") return <p className="status" role="status" aria-live="polite" />;
  const hash = "hash" in state ? state.hash : undefined;
  return (
    <p className={`status ${state.phase}`} role="status" aria-live="polite">
      {state.message}
      {hash && (
        <> <a href={`${deployment.network.explorer}/tx/${hash}`} target="_blank" rel="noreferrer">View the transaction on the explorer</a></>
      )}
    </p>
  );
}
