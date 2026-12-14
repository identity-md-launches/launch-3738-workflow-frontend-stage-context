# Validation: Sidenotes frontend

Scope: this covers the static export in `dist/`, its source in `web/`, and the standalone `dist/sidenotes.js`. The contract is Sidenotes at `0x6225e2eacdf209fa4c28c14e645135176b805898` on Ethereum mainnet (chain 1). The handoff's source commit is `ed0e912ab26ecf1e1ef9d6695e7958cbc0734e2e`. This assignment does not publish the site or redeploy anything.

## Deployment binding

| Check | Result |
| --- | --- |
| Canonical Keccak of `docs/abi/Sidenotes.json` (sorted keys, no whitespace) | `2f28721b…6962aa`, equal to the handoff `abiHash`. Checked on every build by `web/scripts/prepare.mjs` |
| `dist/imd-deployment.json` | Keys `version, launchId, chainId, sourceCommit, attestationHash, contracts, assets, network, walletAddChain`. No `poolKey`, because the handoff has none (evm_contracts) |
| `network` / `walletAddChain` | Deep-equal to `.imd/reads/network.json`; checked by `npm run verify` |
| Assets | 12 files (everything except the manifest), with lowercase SHA-256; total 1.37 MiB, largest file 581 KB. `npm run verify` reports `checked 12 assets, 1.37 MiB; OK` |
| Live chain, read through the contributor's mainnet endpoint and named here by the public RPC `https://ethereum-rpc.publicnode.com` | `eth_chainId` = 1. Code at the address is 2,615 bytes, matching the runtime size in ADAPTATION.md. `lastGlobal()` = 0 at block 26631403, so no notes had been posted when this was built |
| Sourcify (`sourcify.dev/server/v2/contract/1/0x6225…5898`) | `match: null` at build time. The site links to a Sourcify lookup and does not claim the contract is verified |

At runtime the app loads `./imd-deployment.json` and `./abi/Sidenotes.json` (`web/src/config.ts`, `loadConfig`).

## Commands run on the final source

| Command | Outcome |
| --- | --- |
| `npm run build` (prepare → `tsc --noEmit` → `vite build` → manifest) | Passed: `abi ok`, `embed ok`, `manifest: 12 assets` |
| `npm run typecheck` | Passed, no errors |
| `npm test` (`tests/unit.test.mjs`) | 7/7 passed: likes, nesting, author-only hides, same-block order, byte limits, and the embed's Keccak, `post()` calldata and `Note` decoding against viem |
| `npm run verify` | OK |
| `node tests/e2e.mjs` (Playwright Chromium, mock RPC and mock EIP-6963 wallet) | 18/18 passed, listed below |
| `node .imd/reads/skills/design-critic/scripts/taste.mjs --out test/scratch/taste` | 16/16 checks passed at 320, 390 and 1440 |

The interaction tests (`web/tests/e2e.mjs`) serve the export under `/preview/`, which proves the relative base works. They cover:

1. Reads while disconnected at 320, 390 and 1440 px:
   - the thread, replies and like count render
   - a hide by the note's own author is honoured, and a hide by another author is ignored
   - `<b>` markup and URLs render as inert text
   - the global feed shows another target's note
   - Post is disabled with "Connect a wallet to post."
   - there is no horizontal overflow and no console errors
2. The connect sheet lists the EIP-6963 wallet by name and Coinbase Wallet, and never the word "Injected".
3. On the wrong chain (Sepolia id), there is one "Switch to Ethereum" control and posting is disabled.
4. When the switch fails with 4902, the page calls `wallet_addEthereumChain` with parameters deep-equal to `walletAddChain`, then switches.
5. Connected reads show `author(address)` state.
6. Posting reports "Note 0x…… recorded in block N (author nonce 3)", parsed from the receipt's `Note` event. The thread and the `target()` count refresh.
7. A reply keeps the parent's target and nests under it. A like records kind 1 and shows as "Liked · 1".
8. Hide is offered only on the connected author's own notes; after confirmation the note disappears.
9. A simulation revert is shown and nothing is sent. A transaction whose simulation passes but whose receipt has status 0 is reported as "The transaction failed in block N. Nothing was posted." This proves the outcome comes from the receipt, not the simulation.
10. A wallet rejection is reported and nothing is sent.
11. An EIP-712 signature is checked: domain `Sidenotes`/`1`/chain 1/contract, and `Post` fields in the README order. It is then sent with `postWithSig` and recorded.
12. `sidenotes.js` on a host page at 390 and 1280 px:
    - an upper-case target is lowercased
    - notes render as plain text with hides honoured
    - a post through `window.ethereum` reports "Posted in block N, note 0x……" and re-reads the thread

## Better Interface review

Guide: `.imd/reads/skills/better-interface/REFERENCE.md`. I read the workflow section and the core principles of all six domains and applied them while building. There was no MCP browser tool in this assignment. Rendered checks used Playwright Chromium screenshots and DOM measurements from `tests/e2e.mjs` and the taste probe; I viewed the screenshots at 390 (first screen and full connected page).

| Domain | Coverage |
| --- | --- |
| Accessibility | Checked. Native buttons, links, labels, tables with captions and `scope`. `:focus-visible` ring. The dialog has `aria-modal`, closes on Escape and returns focus to the opener. Status lines use `role=status`/`aria-live`, and errors use `role=alert`. Textareas carry `aria-invalid`. Controls are at least 36px (probe: all targets pass and one control is under 44px). Not performed: screen-reader session, full keyboard-only walk, native 200% zoom. |
| Layout | Checked. One column in the brief's order; controls sit next to what they explain; no overflow at 320, 390 or 1440. |
| Writing | Checked. Verb-first buttons ("Post note", "Sign note", "Switch to Ethereum"). Errors say what happened and that nothing was sent. Empty states point forward. No slogan, per the brief. |
| Typography | Checked by the probe: 4 sizes, 3 weights, 2 families, natural tracking, mono only for code and data. |
| Colors | Checked by the probe: every measured text pair passes contrast. State is never shown by colour alone; status lines are worded. |
| UI | Checked. One surface style, no border-plus-shadow, no nested cards, no `transition: all`, reduced motion respected. |

### Findings and fixes

| Severity | Where | Finding | Fix and recheck |
| --- | --- | --- | --- |
| Medium | `web/src/components/Thread.tsx`, `Feed.tsx` (`useInfiniteQuery`) | After each transaction the list was replaced by "Reading notes…", which unmounted the note and lost its status line ("Like … recorded" never stayed visible) | `placeholderData: keepPreviousData`; e2e "like records kind 1" passes |
| Medium | `web/src/styles.css`, `.table th, .table td` | At 390, the "Kind" and "Meaning" headers broke mid-word (seen on the connected-390 screenshot) | `overflow-wrap: break-word` for cells, `anywhere` only for `td.mono`; rebuilt and rechecked by probe and e2e |
| Low | `web/embed/sidenotes.src.js` | Literal `…` and `·` showed as mojibake on a host page without a charset | Escaped as `…` and `·`, so the file is pure ASCII; embed e2e passes |
| Low (left) | `web/src/App.tsx`, `SNIPPET` | At 390 the script URL in the snippet wraps mid-word. This is needed to avoid sideways scroll, and Copy code copies it intact | None |
| Low (left) | `web/embed/sidenotes.src.js`, `render` | The embed learns the visitor's address only from their first post request (it never asks the wallet on load), so Hide appears after that | Documented |

## Not tested, and limitations

- **Live chain:** no real wallet was connected, no mainnet transaction was sent and no note was posted. The RPC and wallet were mocks; only read calls were made against mainnet. A first live post, live `postWithSig` with an ERC-1271 or EIP-7702 wallet, and live log-walking over many blocks are untested.
- **ENS:** the mock reverted ENS lookups, so only the `0x1234…abcd` fallback was exercised. ENS names on the live site are untested.
- **Wallets and browsers:** Coinbase Wallet / Smart Wallet, the phone "Open in" links, real extensions, WebKit/Safari and physical devices were not tested.
- **Third-party request:** the Coinbase Wallet SDK (required by the network's wallet-connector standard) sent an analytics request to `cca-lite.coinbase.com` in one test run. The test blocks it, and the page does not depend on it.
- **Gas:** the page sets no gas limit, so the wallet estimates it. Sidenotes' only external call is the ERC-1271 `STATICCALL` in `postWithSig`, and a failed or under-gassed check reverts (`InvalidSignature`) without consuming a nonce. No path was found that succeeds with its work skipped. This was not run against a local fork.
- **Root files:** `DESIGN.md` is at `docs/DESIGN.md`, not the repository root, because of the write scope. The root `README.md` was not changed; frontend instructions are in `web/README.md`.
- **Omitted:** the embed has no ENS names.
- **Pending after review:** the og:image path is relative until the hosted URL is known, and publication checks (CID, gateway, ENS name) run after submission.

Completion: complete for the stated scope, with the untested live-chain and device behaviour listed above.
