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
  `sidenotes.js`, `sidenotes.js.sha256`, `integrate.txt`, `llms.txt`, `abi/`, `Sidenotes.sol`, `og.png`, `favicon.svg`, `hidelists.svg`,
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
# on a machine without Chromium's system libraries, add IMD_CHROMIUM=/path/to/chromium
# add E2E_LIVE=1 to read the live contract instead of the fixture RPC
IMD_PLAYWRIGHT=/path/to/node_modules/playwright/index.mjs node tests/builders.mjs [screenshot-dir]
# the "for builders" checks: digest, page without scripts, content-security-policy fixture, tabs
```

`npm run build` does the following, in order:

1. Checks the ABI against the handoff's `abiHash`.
2. Writes `public/abi/`, `public/Sidenotes.sol` and `public/sidenotes.js`. The script's address,
   chain, RPCs, Chainlink ETH/USD feed and ENS registry come from `web/config/*.json`.
3. Copies the hidelists icon from https://hidelists.imd.site/favicon.svg into `hidelists.svg`.
   When that URL cannot be reached, it uses the copy committed at
   `web/config/hidelists-favicon.svg`.
4. Fills the contract address and commit into the HTML from `config/handoff.json`.
5. After `vite build`, `scripts/manifest.mjs` writes `dist/sidenotes.js.sha256` (the hex sha-256 of
   the `dist/sidenotes.js` it serves, one line) and `dist/integrate.txt` (from
   `web/builders/integrate.txt`, with the address and chain from `config/handoff.json`; the build
   fails at 4,000 characters or more). Then it writes `dist/imd-deployment.json`, which lists both.
   `dist/llms.txt` is copied from `web/public/llms.txt`.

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

## Fix pass (16 dec): nodes, docs links, long names, light by default

- **Nodes (sidenotes.js, `rpcCall`, `readBack`):**
  - Reads go to `https://rpc.mevblocker.io` first and `https://rpc.flashbots.net` second
    (`web/config/rpc.json`). publicnode and drpc (`network.json`) follow, and they are asked only
    about recent blocks: `"latest"`, or within 100 blocks of the head. The head is read with
    `eth_blockNumber` and kept for 30 s.
  - A 403, a 429, a 400 (such as drpc's range limit), a json error, a network failure or 8 s
    without an answer moves that call to the next node at once. A 403 skips that node for that
    method. A 429 puts the node last for 10 s.
  - Log reads cover at most 2,000 blocks. A thread or the cost walk reads one range back from a
    block known to hold a note, then follows the earliest note's `prevBlock` (`prevGlobalBlock`
    for all notes). A range never goes below the contract's first block, 26631398. If a range
    fails everywhere, that one block is read with the receipts fallback.
  - ENS names, the cost line and the docs feed use the same order. `data-rpc` on a div still
    replaces the list for that thread.
- **Saved notes:** each thread saves what it has read in `sessionStorage`. The key is
  `sidenotes:{chain}:{contract}:{target}` and the value holds the notes, the block range read and
  block times. When storage is blocked, an in-memory copy is used. On the next visit the saved
  notes show at once, and only blocks above the newest one read are asked for. A saved note is
  never read again.
- **ENS names:** this fixes `0xb9aa…421d` staying as is. That address's primary name,
  `pegzeus.eth`, is not on the registry's `addr.reverse` node, so the old path found nothing on
  any node. sidenotes.js now asks the ENS universal resolver first
  (`reverse(bytes,uint256)` at `0xeeeeeeee14d718c2b47d9923deab1335e144eeee`, the address viem
  ships for mainnet, kept in `web/config/ens.json`). That resolver checks that the name resolves
  back to the address. When it gives nothing, the old registry path still runs.
- **Docs links:** "docs ↗" and "newest notes ↗" go to `./docs/index.html` and
  `./docs/index.html#newest`. The docs page links back to `../index.html` and `../index.html#add`,
  and its own foot to `./index.html` and `./index.html#newest`. The noscript link is
  `./docs/index.html#read`.
- **Long names:** `.sn-name` drops `white-space: nowrap`, `overflow: hidden` and
  `text-overflow: ellipsis` for `overflow-wrap: anywhere`, and keeps `min-width: 0`.
- **Light by default:** the `prefers-color-scheme` rules are gone from `web/src/site.css`, on `/`
  and on `/docs/`, and so is the dark `theme-color`. The top thread is `data-theme="light"`. In
  sidenotes.js a div with no `data-theme` is light, `dark` is dark, and `auto` follows the system.
- **Sticky heading:** in the two-column layout (900 px and wider, checked at 1280), the heading,
  line and button stay 24 px from the top while an opened thread scrolls past. At 390 px the
  layout is one column, so nothing is pinned.
- **Copy under "moderation":** the example box has the same "copy" button. It copies the three
  lines and says "copied the three lines".
- **Not changed:** `element.__sidenotes` (the same instance; `notes`, `render()` and `paging`
  are kept, plus `hi` for the range read). Text and targets are still set with `textContent`.
  The wallet is still asked only to post on this contract.

## For builders pass (16 dec): adding sidenotes to a site hosted on imd

Every `*.imd.site` page is served with `script-src 'self'` and `frame-ancestors 'none'`. A
`<script src="https://sidenotes.imd.site/sidenotes.js">` or an iframe never loads there. The page
now tells a builder to put a copy of the script in the site's own files.

- **"add it to a page":** the heading stays. The line under it is "copy it in, or paste two lines".
  Two small tabs sit above the code box, "building on imd" (selected first) and "any other site".
  - **"building on imd":** the brief for a builder, in a plain-text box with "copy", and the line
    under it. Then a smaller box labelled "optional: moderation with hidelists (one option)" with
    its own "copy", and the line under that.
  - **"any other site":** today's two lines and today's line under them.
  - Both versions are in the HTML. Without scripts the tab row stays hidden and both versions show,
    each under its label (`h3.panel-label`).
  - Tabs: `web/src/home.ts` (ARIA tabs: arrows wrap, Home/End). Markup: `web/index.html`.
- **"moderation":** the same two tabs. "building on imd" shows the same optional hidelists box and
  line. "any other site" shows today's three lines.
- **Findable:**
  - The head of `/` has `<link rel="alternate" type="text/plain" href="./integrate.txt" title="how to add sidenotes to a site">`.
  - Under the top button: "building on imd, or with an agent? start at for builders ↗".
  - The foot has "for builders ↗" after "docs ↗". All of these link to `./integrate.txt`.
  - Nothing on the page is hidden text.
- **New files:**
  - `/integrate.txt` (3,177 characters, source `web/builders/integrate.txt`), in the briefed order.
  - `/sidenotes.js.sha256`, written at build.
  - `/llms.txt`, three lines.
- **sidenotes.js is unchanged:** sha-256
  `7c5d33d57495b1702c71001c89622c6bcaf7eeaac509c882f60b987dcebb2274`, the same as the previous
  export.
- **Fix found while checking:** each "copy" box's status ("copied …") sat over the last line of a
  long text at 390 px. The code `pre` now keeps 36 px of bottom padding (`web/src/site.css:115`, `:215`).

### Left out or changed in this pass, and why

- **Link on `/docs/index.html`:** the brief gives `href="./integrate.txt"` for both pages. From
  `/docs/index.html` that would point to `/docs/integrate.txt`, which does not exist, so the docs
  head and foot use `../integrate.txt`, the same file. `/` uses `./integrate.txt` as briefed.
- **"for builders ↗" in the foot of `/docs/`:** added there too, because the two pages share one foot.
- **The exact fixture policy (`default-src 'self'; script-src 'self'`):** `./sidenotes.js` loads,
  runs and draws the thread (head, post box). That policy also blocks the script's inline
  `<style>` and its reads from ethereum nodes, so that thread is unstyled and says the notes are
  unavailable. With imd's `connect-src https:` and inline styles allowed, the same copy reads and
  shows the notes. The test checks both cases. imd's full header is not given in the brief, so
  `integrate.txt` does not say anything about `style-src`. If a site's policy blocks inline styles,
  `data-style="none"` with its own CSS still works.
- **Content type of `.sha256`:** the host decides it; the file is one line of hex plus a newline.
- **Hosting:** the "Hosted" row and sidenotes.imd.site serving `/sidenotes.js`,
  `/sidenotes.js.sha256`, `/integrate.txt` and `/llms.txt` depend on the publishing step after this
  job. That step pins the committed `dist/`, which has all four files.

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
- **ENS addresses:** the registry `0x00000000000C2E074eC69A0dFb2997BA6C7d2e1e` and the universal
  resolver `0xeeeeeeee14d718c2b47d9923deab1335e144eeee` are the addresses used that are not in
  `deployment.json`. They are needed for "names only from ens" and are kept in
  `web/config/ens.json`. The Chainlink feed in `web/config/price-feed.json` was already there.
- **Nodes:** mevblocker and flashbots are not in `network.json`. They come from the brief and
  are kept in `web/config/rpc.json`. flashbots answers `eth_call` with 403 ("rpc method is not
  whitelisted"), so names and the cost line skip it for that method. If both history nodes fail,
  older blocks have no fallback: publicnode and drpc are asked only about recent blocks, as
  briefed. The thread then shows "retry older notes ↓".
- **Cost line timing:** in two live runs from this machine it filled in 2.5 s and 9.8 s after
  load. It needs up to 10 receipts plus the price feed, at 2 requests in flight.
- **Live data:** the browser checks run against fixture RPCs. A separate scratch run against the
  live nodes on 16 dec showed the live thread in 0.5 to 0.9 s, the name `pegzeus.eth`, and
  "recent notes cost 4 to 25 cents · public forever". See `docs/validation.md`.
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

- **Fix pass (16 dec):** `npm run build` passes, including `tsc --noEmit`. `npm test` is 6/6.
  `node tests/e2e.mjs` is 138/138 (fixture nodes; 1280 and 390, system light and dark). It
  includes the 403 → 429 → third-node test, the 2,000-block cap, saved notes, long names, the
  sticky heading, both copy buttons, the docs links and the themes. The taste probe is 14/16,
  with the same two failures as before.

- **For builders pass (16 dec):**
  - `npm run build` passes, including `tsc --noEmit`. `npm test` is 6/6.
  - `node tests/builders.mjs` is 74/74 and `node tests/e2e.mjs` is 138/138 (three checks were
    updated for the tabs).
  - Taste probe: 14/16. The failures are the bar wordmark read as an eyebrow, and the hidelists
    text repeated in both tabs, which the brief asks for.

Details are in `docs/validation.md`.
