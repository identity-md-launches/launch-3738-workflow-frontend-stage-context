import { createContext } from "react";
import type { TxState } from "./useNoteTx";

/** Lets a reply, like or hide report its settled receipt to the thread, which outlives the note. */
export const ThreadReport = createContext<(s: TxState) => void>(() => {});
