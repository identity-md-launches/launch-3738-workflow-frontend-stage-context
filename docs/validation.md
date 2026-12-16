# Validation: the sidenotes redesign (sidenotes.imd.site and sidenotes.js 2.0)

All commands ran on this machine, 2026-12-16, from `web/` unless noted.

## Build, typecheck, unit tests

| command | result |
| --- | --- |
| `npm ci` | installed |
| `npm run build` | prepare (ABI hash `2f28721b…62aa` matches the handoff; embed config written; hidelists icon fetched from https://hidelists.imd.site/favicon.svg), then `tsc --noEmit` clean, then `vite build` (2 pages). Manifest: 16 assets, about 190 KiB |
| `npm run typecheck` | runs as part of the build: no errors |
| `npm test` | 6/6 pass. Embed keccak, `encodePost` and `decodeNote` match viem; target kinds; cost-line wording; the docs feed's "{who} on {thing}" labels |

## Browser checks (`web/tests/e2e.mjs`, Playwright Chromium, headless)

Result: **106/106 checks pass.**

- **Pages and widths:** home at 1280 and 390, light and dark (through `prefers-color-scheme`),
  without a wallet. Home with a mock wallet at 1280 and 390. A fixture page with seven embeds
  (each kind, `data-theme=dark`, `data-accent`, `data-font=inherit`, `data-style=none`, CSS
  variables, `data-name`). Docs at 1280 and 390, light and dark.
- **What is checked:**
  - the head text and the single cost line;
  - the 2 newest notes, then "all N notes ↓", which opens the rest in place;
  - note bars on one line, with and without "hide";
  - names in mono 600 15 px;
  - no "connect wallet";
  - box words, the byte counter and the foot;
  - no horizontal overflow;
  - the h1 and the main button inside the first 844 px;
  - Inter and IBM Plex Mono loaded from this site;
  - no "we/our/us" on the page;
  - no console errors;
  - no requests to any host other than the page and the two public RPCs.
- **Interactions:**
  - the bubble opens a reply box with the button "reply";
  - the counter counts bytes ("héllo" is 6);
  - "add it to a page" scrolls to the snippet;
  - "copy" puts the two lines on the clipboard;
  - posting without a wallet explains that a wallet is needed.
- **Wallet (mock):**
  - only `eth_accounts` is called before an action, never `eth_requestAccounts`;
  - "hide" shows only on the mock account's own note;
  - a like sends `post()` to `0x6225…5898` with no value;
  - a refusal (4001) reads "you rejected the request in your wallet. nothing was sent.";
  - no signing method is requested.

**Limitation: RPC data is a fixture.** The two public RPCs in `network.json` would not serve
history to this machine. publicnode answers `eth_getLogs` for these blocks with 403 "Archive
requests require a personal token". drpc rejects ranges over 100 blocks and rate-limits this IP
after about 4 log reads (429 for a long stretch). So the browser checks answer RPC calls from
`web/tests/fake-rpc.mjs`: real ABI encoding, six fixture notes. `E2E_LIVE=1` runs the same checks
against the live contract, but that run could not complete here.

sidenotes.js now queues RPC calls (2 in flight), skips a node that refuses a method, and retries
429 and network errors with a back-off. The thread is read before the cost line. It is not
verified against live data from this machine:

- live note reads;
- live ENS names (the fixture has no resolvers, so names fall back to `0x…`);
- the live receipt-based cost range.

## Design review: Better Interface (six domains), no browser tool beyond the scripts above

- **Accessibility:**
  - skip link; one h1 per page;
  - labelled textareas (visually hidden labels);
  - `aria-pressed` on the heart and `aria-expanded` on the bubble, with aria-labels that carry
    the counts;
  - `role=status` for results; focus outlines; reduced-motion guard.
  - Finding: the reply box lost focus on redraw. Fixed: focus is restored by `data-sn-for` in
    `web/embed/sidenotes.src.js`, in `render`.
- **Layout:**
  - the one-column top below 900 px; the flow drawing becomes a list at ≤719 px;
  - tables scroll inside `.scroll`.
  - Finding: long code lines overflowed at 390. Fixed: `.code pre` wraps at ≤719 px
    (`web/src/site.css`).
- **Writing:**
  - lowercase throughout; no "we/our/us" (checked);
  - errors say what happened and what to do.
  - Finding: the feed rows read "0xdddd…ddddonsidenotes". Fixed: spaces added around "on" in
    `web/src/docs.ts`.
- **Typography:**
  - six sizes (12/15/16/24/32/44); two families served locally;
  - `text-wrap: balance` on the h1.
- **Colours:**
  - the taste probe's contrast check passes;
  - mute `#636363` on white and `#a3a39e` on `#0b0b0b` both pass;
  - the accent is used only behind ink text.
- **UI:**
  - one black primary button per area; 44 px targets (40 px for in-note icons);
  - empty, loading and error states for thread and feed.
  - Finding: `data-accent` was ignored because a local `CSS` variable shadowed `window.CSS`.
    Fixed: renamed to `STYLE`.

## Revision: review findings (Playwright Chromium, headless, scratch harness)

The harness (`test/scratch/findings.mjs`, not submitted) serves the export and answers the RPC
hosts from a configurable fixture: real ABI encoding, a per-target and global prevBlock chain,
`eth_getBlockReceipts`, Chainlink and receipts. It was run on the previously accepted export
(`git archive HEAD dist`) and on this one.

| finding | before (accepted export) | after |
| --- | --- | --- |
| history: publicnode 403 on `eth_getLogs`, drpc 429 on two blocks | head stuck at "reading…", 0 notes | "6 about sidenotes", 2 shown, all 6 after expanding (through `eth_getBlockReceipts`) |
| 23 notes, blocks 100–122 | "20 about", "all 20 notes ↓", then 20 notes and "show older notes ↓" | "23 about", "all 23 notes ↓", then 23 notes and no further button |
| 1 note + 24 chained replies at 390, wallet is the author | scrollWidth 465, actions end at x=464 | scrollWidth 390, rightmost action 367, every bar under 48 px tall |
| `data-rpc="/rpc"` | 0 requests to `/rpc` | `eth_call` and `eth_getLogs` sent to `/rpc` |
| cost: kind 0 at 100–102 and 127–128, likes in between | 2 receipts asked, "posting costs gas" | 5 receipts, "recent notes cost 18 to 72 cents · public forever" |
| `data-style="none"` label | inline position/width/height/clip | no `style`, class `sn-label sn-vh` |
| docs feed: `imd:launch:3738` and "free words" | no row read (429 on logs) | 2 rows, kinds `launch` and `target` |
| example author | `name.eth` | `snowwriter.example` ×4 |
| chips at 390 | several rows | 1 row, page scrollWidth 390, region focusable (`tabindex=0`, named) |
| pending like, `eth_requestAccounts` never resolves | heart re-enabled, 2 wallet requests | heart disabled, 1 wallet request |
| retry after a failed older page (block 102 fails) | no enabled retry control | enabled "retry older notes ↓" with the error, "23 about" kept; the retry reads all 23 |
| dark over-limit counter | `rgb(179, 38, 30)` | `rgb(255, 127, 114)` |

Result: **2/16 before, 16/16 after.** `web/tests/e2e.mjs` still passes 106/106 on the new
export, and `npm test` 6/6.

Browser setup on this machine: Playwright and Chromium are installed in `/tmp/pw`. The missing
shared libraries and fonts were extracted from Debian packages into `/tmp/libs`, outside the
repository.

## Second revision: review findings (Playwright Chromium headless, scratch harness)

A scratch harness served `dist/` and answered RPC calls from a scripted chain. It ran on the
previously accepted export (`git archive HEAD dist`) and then on this one.

| finding | before | after |
|---|---|---|
| docs feed, 40-char target, 390 px | scrollWidth 553 vs 390 | 390 vs 390, kind chips intact |
| collapsed preview, notes in 100/101, reply in 102 | "note 2", "note 1", "note 3", no button | "note 3", "note 2", "all 3 notes ↓"; expanded: "note 3" nested under "note 1" |
| cost, global read of block 101 fails | "posting costs gas · public forever", 0 receipts read | "recent notes cost 18 to 72 cents · public forever", 3 receipts read |
| times, block 102 timestamp delayed 1.1 s | "2h ago", "…"; asked 102 only | "2h ago", "2h ago"; asked 102, then 101 and 100 |
| docs end of history | `#feed-more` hidden but `display: inline-flex`, 44 px tall | `display: none`, 0 px |

After the change: `npm run build` (including `tsc --noEmit`) passes. `npm test` passes 6/6,
`npm run verify` passes, and `node tests/e2e.mjs` passes 106/106. The taste probe is still 14/16,
with the same two failures the brief requires (eyebrows, repetition). WebKit was not run.

## Taste probe

`node .imd/reads/skills/design-critic/scripts/taste.mjs --out test/scratch/taste`, run on the
final export: **14/16 pass.**

- Pass: render, layout, targets, contrast, casing, tracking, type-sizes, type-faces, glyphs,
  slogans, copy-budget, chrome, motion, share.
- **eyebrows (fail):** the probe reads the bar's "sidenotes" wordmark as a kicker above the h1.
  The brief asks for that bar ("the mark and 'sidenotes' at the left"), so it stays.
- **repetition (fail):** "add it to a page" is both the hero button and the section 6 heading,
  and the two-line snippet appears in section 6 and in the hide-list example. The brief asks for
  both, so they stay.

Re-run after the revision: still **14/16**, the same two brief-required failures. I checked the
390 px first-screen screenshot. The h1, the lede, "add it to a page" and the live thread are all
visible: the head "3 about sidenotes", the box with "post note", "recent notes cost 4 to 24 cents
· public forever", and the first live notes. This time the probe's page read the live contract
through the public RPCs.

## Not done here

- **No real wallet transaction:** nothing was signed or sent.
- **Hosting:** the "Hosted" row and sidenotes.imd.site serving `/sidenotes.js` come from the
  publishing step after this job. This job commits `dist/` only.

## Fix pass (16 dec 2026)

### Commands and results

- `cd web && npm ci && npm run build`: passes (ABI hash check, `tsc --noEmit`, vite build,
  manifest with 16 assets).
- `npm test`: 6/6.
- `node tests/e2e.mjs test/scratch/shots`: **138/138**, against the fixture nodes in
  `tests/fake-rpc.mjs`. The fixture now uses mainnet-sized blocks (head 26640110) and ENS answers
  for two authors: one through the universal resolver, and one long name through the registry path.
  This machine lacks Playwright Chromium's system libraries (`libglib-2.0` and others) and cannot
  install them, so the run used Playwright 1.x with the `@sparticuz/chromium` build, both in
  `/tmp` (`IMD_CHROMIUM`, `LD_LIBRARY_PATH`, `FONTCONFIG_FILE`). Checks added in this pass:
  - `failover-390-dark` and `failover-1280-light`: mevblocker answers 403 and flashbots 429.
    The thread ("4 about sidenotes", 3.8 to 3.9 s after navigation), both ENS names and "recent
    notes cost 9 to 54 cents · public forever" still appear, from publicnode. The request log
    shows `rpc.mevblocker.io:403 rpc.flashbots.net:429 ethereum-rpc.publicnode.com:200`.
  - With every node answering: all requests go to mevblocker, and the widest `eth_getLogs` is
    2,000 blocks.
  - The thread's notes are saved under
    `sidenotes:1:0x6225…5898:eip155:1:0x6225…5898`. After a reload the notes show at once, and
    the thread makes 0 target log reads (1 on the first visit).
  - At 390: a 66-character ENS name shows whole (`text-overflow: clip`, `overflow-wrap:
    anywhere`, right edge at 307 px), with no horizontal overflow.
  - At 1280, after "all 4 notes ↓": `.top-text` is sticky at `top: 24px` with the page scrolled
    300 px. At 390 it is `static`.
  - Two copy buttons. The moderation one puts three lines on the clipboard.
  - Links: the home page links to `./docs/index.html` and `./docs/index.html#newest`. The docs
    page links to `../index.html`, `../index.html#add`, `./index.html` and
    `./index.html#newest`.
  - Home at 1280 and 390, with the system light and dark: body `rgb(255,255,255)` with ink
    `rgb(11,11,11)`, and the thread is `data-theme="light"` and white. In the fixture page with
    the system dark, a div with no `data-theme` is white, and `auto` and `dark` are
    `rgb(11,11,11)`.
- **Live nodes** (`test/scratch/live.mjs`, not committed, real network, 390 dark and 1280 light):
  - The thread "3 about sidenotes" shows 0.5 to 0.9 s after navigation.
  - Names read `pegzeus.eth`.
  - The cost line "recent notes cost 4 to 25 cents · public forever" filled in at 2.5 s and at
    9.8 s.
  - The docs feed showed 7 rows in 1.2 s.
  - Log ranges were 1,594, 2,000 and 1,617 blocks.
  - Before the ENS change the same run showed `0xb9aa…421d`. The registry's `addr.reverse` node
    for that address has no resolver, and the universal resolver's `reverse()` returns
    `pegzeus.eth` on mevblocker.
  - flashbots answers `eth_call` with 403 "rpc method is not whitelisted".

### Better Interface review of the changed parts (six domains, static reading plus the checks above)

- **Accessibility:** the new copy button is a real `<button>` with a `role="status"` line
  (`web/index.html`, moderation box). The sticky column keeps DOM order. Long names wrap instead
  of hiding text, so the full name is read and seen. Nothing needed fixing.
- **Layout:** the sticky left column is limited to the two-column layout
  (`web/src/site.css`, `@media (min-width: 900px)`). There is no overflow at 390 with the long
  name.
- **Writing:** the copy status names what was copied ("copied the three lines"). No "we", "our"
  or "us" (checked by e2e).
- **Typography:** no new sizes. The probe still finds 5 sizes per width.
- **Colors:** one light palette for the page. The dark tokens stay only for `data-theme="dark"`
  and `"auto"` threads. The probe's contrast check passes.
- **UI:** links between the pages name their files, so no host file listing is shown.
- **Not performed:** contrast ratios and screenshots were not inspected beyond the probe and the
  e2e assertions.

### Taste probe (`node .imd/reads/skills/design-critic/scripts/taste.mjs --out test/scratch/taste`)

**14/16.** Passed: render, layout, targets, contrast, casing, tracking, type sizes, type faces,
glyphs, slogans, copy budget, chrome, motion and share. Failed:

- **eyebrows:** the bar's "sidenotes" wordmark is read as a kicker above the h1.
- **repetition:** "add it to a page" and the snippet's two lines appear twice. The brief's
  moderation example repeats them.

Both were present before this pass and were not listed for change, so they stay. The 390
first-screen screenshot shows the h1, the lede, "add it to a page" and the start of the live
thread.

### Not done here

- The "Hosted" row and sidenotes.imd.site serving `/sidenotes.js` come from the publishing step
  after this job. It pins the committed `dist/`. Nothing was published from this machine.
