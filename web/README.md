# Sidenotes site and sidenotes.js

The one-page site for the Sidenotes contract on Ethereum mainnet, and the standalone `sidenotes.js` embed. It uses Vite, React, TypeScript, wagmi and viem. The static export lives in `../dist/` and the publisher pins it as committed.

## Configuration: one source

| File | What it holds | Where it goes |
| --- | --- | --- |
| `config/handoff.json` | Verbatim copy of the deployment handoff: launch ID, chain 1, source commit, attestation hash, Sidenotes address `0x6225e2eacdf209fa4c28c14e645135176b805898` and ABI hash | `dist/imd-deployment.json` |
| `config/network.json` | Verbatim copy of the vetted chain table: public RPCs, explorer, `walletAddChain` | `network` and `walletAddChain` in `dist/imd-deployment.json`, plus the embed |
| `../docs/abi/Sidenotes.json` | The implementation-derived ABI at the pinned commit | `dist/abi/Sidenotes.json`, after its canonical Keccak is checked against the handoff |
| `src/config.ts` | Site metadata only (name, URL, description) and the wagmi setup | — |

At runtime the app fetches `./imd-deployment.json` and the `abiPath` it names. It holds no other address, chain or ABI map. `sidenotes.js` has to be one file with no dependencies, so `scripts/prepare.mjs` writes the address, chain, RPCs and `walletAddChain` into it from the same two config files at build time. There are no private RPC URLs, keys or WalletConnect project ID. Wallets connect through EIP-6963 browser wallets, "Open in" links on phones, and Coinbase Wallet.

This handoff is `evm_contracts` with no token or pool, so the site has no swap, quote, approval or liquidity flow. It uses none of the Uniswap addresses in `network`, and it asks a wallet only to post or sign a note.

## Install, build, preview

```sh
cd web
npm ci                 # installs from package-lock.json
npm run build          # prepare.mjs (ABI hash check, embed, source copy) -> tsc -> vite build -> manifest.mjs
npm run verify         # re-checks dist/imd-deployment.json, every asset hash and the ABI hash
npm run preview        # serves ../dist locally
```

`vite.config.ts` sets `base: "./"`, so the export works from an IPFS gateway subpath or an ENS name without server rewrites. Rebuild after any change to `src/`, `embed/`, `config/` or `public/`. The build regenerates `dist/imd-deployment.json`, then you commit `dist/` together with the source.

## Tests

```sh
npm run typecheck
npm test                                                   # unit: note conventions; embed Keccak/ABI vs viem
PLAYWRIGHT_MODULE=/path/to/playwright/index.mjs node tests/e2e.mjs [screenshot-dir]
```

`tests/e2e.mjs` serves `../dist` under `/preview/` and answers the configured public RPC URLs with an in-memory Sidenotes model. It announces a mock EIP-1193 wallet by EIP-6963, then drives the following:

- reads while disconnected
- the connect sheet
- the wrong-chain switch, including the fallback to `wallet_addEthereumChain`
- post, reply, like and hide
- a simulation revert, an on-chain failure and a wallet rejection
- an EIP-712 signature sent with `postWithSig`
- the wallet flow above at both 390 and 1280 px
- the embed at 390 and 1280 px: reads, post, reply, like and hide, with the wallet already authorized (silent `eth_accounts`) or connected from the embed
- same-block history (two logs in one block plus an older linked block), with order and inert markup checked on the site and in the embed
- a reply whose parent its author hid, a history that starts with 70 likes, a 20-deep reply chain at 320 and 390 px, and an RPC failure

Run it with Chromium (default) or `BROWSER=webkit`.

It needs no real chain, wallet or funds. See `../docs/validation.md` for results and limitations.

## Embed

```html
<script src="https://sidenotes.imd.site/sidenotes.js" defer></script>
<div data-sidenotes="https://name.imd.site"></div>
```

The embed lowercases the target and reads `target(keccak256(target))`. It then walks `Note` logs back through `prevBlock`, reading every log in each block in log-index order and following the earliest log's pointer. Text is rendered with `textContent` and is never treated as HTML. The default RPC is the first entry in `network.rpcUrls`; set `data-rpc` on the div to use another, such as `https://rpc.mevblocker.io`. Posting uses `window.ethereum`.

Omitted from the embed: ENS names (it shows `0x1234…abcd`; the site itself resolves ENS). On load the embed reads `eth_accounts` without a prompt, so an already authorized wallet sees Hide on its own notes. Otherwise a "Connect wallet" button asks for the account. Before sending a hide, the embed checks that the wallet's account is the note's author. Reading older notes replaces only the list, so an unsent draft stays.
