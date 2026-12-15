import { createContext } from "react";
import type { TxState } from "./useNoteTx";

/** Lets a hide report its outcome to the thread, since the hidden note leaves the list. */
export const ThreadStatus = createContext<(s: TxState) => void>(() => {});
