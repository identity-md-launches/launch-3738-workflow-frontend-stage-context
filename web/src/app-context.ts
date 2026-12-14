import { createContext, useContext } from "react";
import type { AppConfig } from "./config";

export const AppContext = createContext<AppConfig | null>(null);
export const useApp = () => {
  const c = useContext(AppContext);
  if (!c) throw new Error("config not loaded");
  return c;
};
