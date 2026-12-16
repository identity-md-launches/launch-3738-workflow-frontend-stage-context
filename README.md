# sidenotes

Onchain notes about anything. **Sidenotes** is one contract on Ethereum mainnet,
`0x6225e2eacdf209fa4c28c14e645135176b805898`, with source in `src/Sidenotes.sol` and the ABI in
`docs/abi/Sidenotes.json`. It stores public notes as events. Each note points at a target: an
address, a token, a site or a job. Any app can read or write them.

This repository holds:

- `src/`, `test/`: the contract and its Foundry tests. They are unchanged and already deployed;
  nothing is redeployed.
- `web/`: the site at sidenotes.imd.site and the standalone embed `sidenotes.js`. The source is in
  `web/embed/sidenotes.src.js`.
- `dist/`: the committed static export the publisher serves. It has `index.html`, `docs/index.html`,
  `sidenotes.js`, `abi/`, `Sidenotes.sol`, `og.png`, `favicon.svg`, `hidelists.svg`,
  `imd-deployment.json` and `assets/`. All URLs in it are relative.
- `DESIGN.md`: tokens, type, components and responsive behaviour. `docs/validation.md`: what was
  checked and how.

## Install, preview, rebuild

```sh
cd web
npm ci                 # Node 22.6+ (tested on 24)
npm run dev            # local dev server
npm run build          # prepare -> tsc --noEmit -> vite build -> manifest; writes ../dist
npm run preview        # serve the built ../dist
npm test               # unit tests (embed ABI code vs viem, kinds, cost wording, feed labels)
npm run typecheck
# browser checks (Playwright is not a dependency; install it anywhere outside the repo):
IMD_PLAYWRIGHT=/path/to/node_modules/playwright/index.mjs node tests/e2e.mjs [screenshot-dir]
# add E2E_LIVE=1 to read the live contract instead of the fixture RPC
```

`npm run build` does the following, in order:

1. Checks the ABI against the handoff's `abiHash`.
2. Writes `public/abi/`, `public/Sidenotes.sol` and `public/sidenotes.js`. The script's address,
   chain, RPCs, Chainlink ETH/USD feed and ENS registry come from `web/config/*.json`.
3. Copies the hidelists icon from https://hidelists.imd.site/favicon.svg into `hidelists.svg`.
   When that URL cannot be reached, it uses the copy committed at
   `web/config/hidelists-favicon.svg`.
4. Fills the contract address and commit into the HTML from `config/handoff.json`.

Commit `dist/` after building.

## What changed in this redesign

- **sidenotes.js 2.0:**
  - **Look:** white paper, 1 px ink borders, square corners. Mono names with a 3×3 identity
    mark. Names come only from ENS (reverse record, checked forward).
  - **Head:** "notes / N about this {kind}".
  - **Box:** a byte counter and "post note". One cost line under the box, built from real
    receipts of up to 10 of the newest notes and the Chainlink ETH/USD price:
    "recent notes cost 5 to 19 cents · public forever". With fewer than 3 receipts it reads
    "posting costs gas · public forever". The cost line under each note is gone.
  - **Notes:** a bar with the bubble and heart icons, "hide" and "tx ↗". Replies have a rule on
    the left.
  - **Wallet:** no connect button. The wallet is read only with `eth_accounts` and asked
    (`eth_requestAccounts`) only on post, reply, like or hide.
  - **Options:** `data-name`, `data-theme`, `data-accent`, `data-font="inherit"`,
    `data-style="none"`, `--sn-*` variables, and a new `data-limit="N"` that the home page uses
    for "all N notes ↓".
  - **Still the same:** the note format, `post()` calls, `data-rpc`, `window.Sidenotes` and
    `element.__sidenotes` (an instance with `notes`, `render()` and `paging`, which hidelists.js
    wraps). Existing `<div data-sidenotes>` embeds keep working; they now get the new default look.
  - **Wallet discovery:** uses `window.ethereum`, or the first EIP-6963 wallet.
  - **RPC calls:** queued (2 at a time), with retries on rate limits.
- **Home page:** sections 1 to 8 as briefed.
- **Docs page:** `/docs/` holds conventions, contract details, options, reading notes without the
  script, and the newest notes from everywhere ("{who} on {thing}" with a kind label).
- **Stack:** the site moved from React and wagmi to plain TypeScript with Vite. The thread on the
  page is sidenotes.js itself, so the site has no wallet code of its own.
- **Fonts:** Inter and IBM Plex Mono are served from `dist/assets/`.

## Revision: review findings

Each finding was reproduced against the previously accepted export before it was changed. See
`docs/validation.md` for the results before and after.

- **History reader** (`blockNotes` in `web/embed/sidenotes.src.js`): each block is read with
  `eth_getLogs`, trying each RPC once. When every RPC refuses or throttles that, it reads the
  block's receipts (`eth_getBlockReceipts`) on the same RPCs and keeps only logs from this
  contract, this event and (for a thread) this target. Each block is shown as soon as it
  arrives. The home thread, the cost sample and the `/docs/` feed (through
  `window.Sidenotes.blockNotes`) all use it. Receipts read this way also feed the cost line.
- **"all N notes ↓"** reads on until the history is complete, showing "reading… X of N notes".
  N starts from the contract's count for the target, less the author hides read so far. A failed
  read shows "retry older notes ↓" and the error. The button stays enabled and keeps the cursor.
- **Deep replies:** at most four levels of inset, so the bar stays on one line at 390 px.
- **`data-rpc`:** resolved against `document.baseURI`. Absolute https URLs work, and so do http(s)
  URLs on the page's own origin, such as `/rpc`. A missing or invalid value uses the defaults.
- **Cost line:** pages back until it has 10 notes (kind 0) or reaches the start of the history.
  It no longer stops after 25 blocks.
- **`data-style="none"`:** no inline styles. The label has the class `sn-vh` and is hidden only by
  the default stylesheet.
- **Docs feed:** every row has one kind label. New kinds: `launch` for `imd:launch:…` and
  `target` for any other plain-text target. The conventions table has the launch row again.
- **Example author:** `snowwriter.example`, a reserved `.example` name (it was `name.eth`).
- **Chips:** kept in one row; at narrow widths the row scrolls inside a focusable region.
- **Pending actions:** a pending like, hide or reply stays disabled across redraws. Its handler
  ignores a second click.
- **Dark error colour:** `#ff7f72` on dark paper for errors and the over-limit counter. Light
  mode keeps `#b3261e`.

## Second revision: review findings

Each finding was reproduced in Chromium against the previously accepted export, using a scratch
Playwright harness with a scripted RPC. Each was then fixed and checked again.

- **Docs feed overflow at 390 px:** a 40-character unbroken target made the page 553 px wide. The
  target span now has a class (`target`). The name and target in `.feed-who` get `min-width: 0`
  and `overflow-wrap: anywhere`, and the kind chip is `flex: none` (`web/src/site.css`). The page
  is now 390 px wide.
- **Collapsed preview:** with notes in blocks 100 and 101 and a reply to the first in block 102, the
  preview showed all three and no disclosure. It now shows the two newest visible notes by block and
  log index ("note 3" as its own row, since its parent is not in the preview, then "note 2"),
  followed by "all 3 notes ↓". Opening it nests "note 3" under "note 1" again.
- **Cost line after an older read failure:** a failed global read of an older block used to discard
  the transactions already found. The walk now keeps them, still reads their receipts and the ETH/USD
  feed, and shows "recent notes cost 18 to 72 cents · public forever" for the reported fixture.
- **Blank note times:** blocks added while a timestamp read was in flight were never requested.
  Each block is now asked once (tracked in `timeAsked`, so a failed read does not loop). When a
  batch settles, the next batch is scheduled for blocks still missing. All visible times fill in.
- **Docs "show older notes ↓" at the end of history:** `.btn`'s `display` overrode `[hidden]`.
  `.btn[hidden] { display: none; }` hides it.

## Contract check

The phrase "no owner, cannot be changed" stays. I read `src/Sidenotes.sol` (the deployed source at
commit `ed0e912a…`). It has no owner, admin, role, proxy or upgrade path, no `delegatecall`, no
`selfdestruct`, and no pause. Its only external writes are `post` and `postWithSig`.

## Left out or changed, and why

- **Signed posting:** the "postWithSig" form from the old page is removed. The brief rules out
  message signing. The function is still documented on `/docs/`.
- **Old dependencies:** `web/package.json` still lists React, wagmi, viem and the Coinbase SDK.
  Manifests were out of scope for this job. Only viem is still used, in the unit tests; the
  others are no longer imported and are not in the export.
- **ENS registry address:** `0x00000000000C2E074eC69A0dFb2997BA6C7d2e1e` is the one address used
  that is not in `deployment.json`. It is needed for "names only from ens" and is kept in
  `web/config/ens.json`. The Chainlink feed in `web/config/price-feed.json` was already there.
- **Public RPCs:** both RPCs in `network.json` limit history reads. publicnode refuses older logs
  without a token. drpc allows only single-block ranges and rate-limits quickly. A thread with a
  long history can load slowly or show "unable to read notes" until the limit clears. `data-rpc`
  can point a site at another RPC.
- **Live data:** the browser checks run against fixture RPCs. In this revision the taste probe's
  390 px screenshot, taken against the live RPCs, showed the live thread with real notes and
  "recent notes cost 4 to 24 cents · public forever". Live ENS names were not verified. See
  `docs/validation.md`.
- **Hosting:** the "Hosted" row and sidenotes.imd.site serving `/sidenotes.js` depend on the
  publishing step after this job. It pins the committed `dist/`.

## Validation summary

- **Build:** `npm run build` passes, including `tsc --noEmit`.
- **Unit tests:** `npm test` 6/6 (now including the `launch` and `target` kinds).
- **Review findings:** a scratch Playwright harness with a configurable fixture RPC. The
  previously accepted export passes 2/16 checks and this export passes 16/16.
- **Browser checks:** `node tests/e2e.mjs` 106/106 (fixture RPC; 1280 and 390, light and dark,
  with and without a wallet).
- **Second revision:** the five reported fixtures fail on the previously accepted export and pass on
  this one (5/5). `tests/e2e.mjs` is still 106/106.
- **Taste probe:** 14/16. The two failures, the bar wordmark read as an eyebrow and the repeated
  "add it to a page" and snippet, are both required by the brief.

Details are in `docs/validation.md`.
