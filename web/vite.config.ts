import { defineConfig, type Plugin } from "vite";
import handoff from "./config/handoff.json";

// The contract address and source commit come from the deployment handoff, never from prose:
// %SN_ADDRESS%, %SN_SHORT%, %SN_COMMIT% and %SN_REPO% in the HTML are filled from config/handoff.json.
const c = handoff.contracts.find((x) => x.name === "Sidenotes")!;
const here = (p: string) => decodeURIComponent(new URL(p, import.meta.url).pathname);
const fill: Plugin = {
  name: "sidenotes-handoff",
  transformIndexHtml: (html) =>
    html
      .replaceAll("%SN_ADDRESS%", c.address)
      .replaceAll("%SN_SHORT%", `${c.address.slice(0, 6)}…${c.address.slice(-4)}`)
      .replaceAll("%SN_CHAIN%", String(handoff.chainId))
      .replaceAll("%SN_COMMIT%", handoff.sourceCommit)
      .replaceAll("%SN_REPO%", handoff.repoUrl),
};

// Relative base so the export works from an IPFS gateway subpath or an ENS name.
// Two static pages: / and /docs/.
export default defineConfig({
  base: "./",
  plugins: [fill],
  build: {
    outDir: "../dist",
    emptyOutDir: true,
    assetsDir: "assets",
    sourcemap: false,
    rollupOptions: {
      input: { main: here("./index.html"), docs: here("./docs/index.html") },
    },
  },
});
