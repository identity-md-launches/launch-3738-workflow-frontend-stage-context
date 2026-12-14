import { StrictMode } from "react";
import { createRoot } from "react-dom/client";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { WagmiProvider } from "wagmi";
import { loadConfig } from "./config";
import { AppContext } from "./app-context";
import { App } from "./App";
import "./styles.css";

const root = createRoot(document.getElementById("root")!);
const queryClient = new QueryClient({ defaultOptions: { queries: { retry: 2, refetchOnWindowFocus: false } } });

loadConfig()
  .then((cfg) =>
    root.render(
      <StrictMode>
        <AppContext.Provider value={cfg}>
          <WagmiProvider config={cfg.wagmi}>
            <QueryClientProvider client={queryClient}>
              <App />
            </QueryClientProvider>
          </WagmiProvider>
        </AppContext.Provider>
      </StrictMode>,
    ),
  )
  .catch((e: Error) =>
    root.render(
      <main>
        <h1>Sidenotes</h1>
        <p className="status failed" role="alert">Unable to load the deployment configuration: {e.message}</p>
      </main>,
    ),
  );
