# Validation: Sidenotes frontend

Scope: this covers the static export in `dist/`, its source in `web/`, and the standalone `dist/sidenotes.js`. The contract is Sidenotes at `0x6225e2eacdf209fa4c28c14e645135176b805898` on Ethereum mainnet (chain 1). The handoff's source commit is `ed0e912ab26ecf1e1ef9d6695e7958cbc0734e2e`. This assignment does not publish the site or redeploy anything.

## Pass 5: revision after review

Both findings were reproduced before anything changed. The six new steps in `web/tests/e2e.mjs` (section "2b") ran against the previous export with `ONLY='^(site|sidenotes\.js): (Like and Hide|a late failed)'`: **1/6 passed**. The one that passed is the ETH/USD-failure control step, which checks the gas-and-gwei fallback for Like and Hide. On the previous export the failures were:

- "Like enabled before its estimate" on the site at 390 and 1280.
- The embed showed no "Like: estimating gas…" line while estimates were held.
- "late failed receipt shown beside a newer success" (1 !== 0) on the site and in the embed.

| Finding | Reproduced on the previous export | Fix |
| --- | --- | --- |
| Like and Hide could open the wallet before their gas estimate appeared | Yes. With `eth_estimateGas` held, the site showed "Like: estimating gas…" with Like and Hide enabled; the embed's cost span was empty and its buttons were enabled | Site: `NoteView` reads the quote itself (`useCost`) and disables Like and Hide until `quote.ready` is true, meaning gas and gas price are both read. The click handlers check the same flag. The composer now waits on `ready` instead of `!pending`. Embed: Like and Hide start disabled beside "Like: estimating gas…" and are enabled only when a quote line arrives. Both sides keep the gas-and-gwei quote usable when only the ETH/USD feed fails. If gas or gas price can't be read, the line says "gas estimate unavailable, retrying…"; the site retries every 15s and the embed after 15s |
| A late failed receipt appeared beside a newer successful receipt | Yes. A held `FAIL_ONCHAIN` post released after a newer Like showed "The transaction failed in block …" next to the Like's "Posted · View transaction", on the site and in the embed | `useNoteTx.ts`: the status-0 and no-`Note` branches check `latestAction() === mine` before they publish a failure. An older action is set back to idle, so its "Posting…" is released and the newer receipt stays. Embed: the same check against `seq` before `show()` |

New steps (mock RPC holds only `eth_estimateGas` via `chain.holdEstimate`; history and other reads answer):

1. Site at 390 and at 1280. Connect, then check that "Older linked note" shows "Like: estimating gas…" and the own note shows "Like or hide: estimating gas…", with both buttons disabled. Force-click Like and Hide (confirm accepted): the wallet receives **0** `eth_sendTransaction`. Release, then check that "Like: about 47 cents right now" appears, both buttons are enabled, and one Like sends once and shows "Posted · View transaction".
2. Site at 390 with the ETH/USD feed reverting: "Like or hide: about 196,608 gas at 1 gwei right now" appears and Hide is enabled.
3. Site at 390. Post "FAIL_ONCHAIN" with the wallet's send held, Like "Older linked note" and wait for its receipt, then release the post (status `0x0` receipt). Two sends happen, "Post note" is no longer "Posting…", no "The transaction failed in block" text appears, and the Like's "Posted · View transaction" stays.
4. Embed at 390: the same hold as step 1 for its Like and Hide. Zero sends before the estimate, then a quote and enabled buttons, then one send.
5. Embed at 390: the same race as step 3, waiting 4.5s for the 3s receipt poll. No failure text, the Like's receipt stays, and Post note is enabled.

| Command | Outcome |
| --- | --- |
| `npm run build` | Passed: abi ok, embed ok, `tsc --noEmit` clean, 12 assets, 1419 KiB |
| `npm run typecheck` | Passed |
| `npm test` | 12/12 passed |
| `npm run verify` | Passed: 12 assets, 1.39 MiB |
| `node tests/e2e.mjs` (full run on the new export) | **60/60 passed. Blocked outside hosts: none** |
| `taste.mjs --out test/scratch/taste` (Playwright from `IMD_PLAYWRIGHT`) | 15/16, unchanged from pass 4. `copy-budget`: 72 prose words on the first screen at 390 (bar 60) and 72 at 1440 (bar 90), from the two required description lines. The 390 screenshot, viewed, shows the h1, both lines, the count, the post box, "Post note" with "About 1 cent right now" and "Connect wallet" |

Better Interface review of the changed parts:

- **UI.** A held action shows why it is held, through the visible "Like: estimating gas…" or "…gas estimate unavailable, retrying…" next to it. It is not a silent disabled state.
- **Writing.** The new text follows the existing lowercase-after-prefix pattern.
- **Accessibility.** The buttons use the native `disabled` attribute, so assistive technology reports them as unavailable.
- **Layout, typography and colors.** No changes.

Not performed: a real wallet, WebKit, and rendered contrast beyond the probe's passing `contrast` check.

## Pass 4: revision after review

Each reported finding was reproduced with a browser test before it was fixed. Every new test fails on the previous export and passes on this one.

| Finding | Fix |
| --- | --- |
| Feed's "this contract" was not a link | `web/src/lib/format.ts`: the contract's own target links to `{explorer}/address/{address}`, keeping its label and tooltip |
| A failed ETH/USD refresh kept the old dollar quote | `web/src/lib/chain-data.ts` (`usableUsd`): the rate is used only while the latest feed query succeeded. Otherwise the line shows gas and gwei, and the dollar quote comes back after a good read |
| The embed kept an expired gas quote | `web/embed/sidenotes.src.js`: shown quotes are re-priced in place every 15s once the cache expires, and on focus or visibility. The draft and focus stay |
| A rejection stayed visible when Reply opened, and a late rejection could sit beside a newer success | Opening Reply announces an action. Errors under a note clear on any action. Actions are numbered (`lib/action-bus.ts`), and an error from an older request is dropped once a newer action has started. The embed does the same with `clearFlash()` and `seq` |
| Block times arriving deleted an open embed reply | The embed writes times into existing `[data-sn-block]` elements in place instead of re-rendering |
| Post note stayed enabled beside the previous draft's quote | `useCost` returns `pending` until the estimate matches the current draft. The composer shows "Estimating gas…" and holds Post. The embed holds its button the same way |
| Opening Reply added a second Connect wallet button | A disconnected reply box shows "Connect your wallet above to reply." The one button stays beside Post note |
| (advisory) Range-limited RPC lost a reply's parent | If the range query is refused, the parent is found by following the target's `prevBlock` pointers, one block per read, for up to 300 blocks |
| (advisory) The address example repeated the warning on the first screen | The paragraph moved, unchanged, to Contract under the address and source details |
| (advisory) Like and hide receipts used their own wording | All four kinds now say "Posted · View transaction", on the site and in the embed |
| (advisory) The signing panel explained the sponsor twice | The repeated sentences were removed. The nonce, 24-hour expiry and invalidation warning remain |

Not covered by a browser test: the range-limit fallback for a reply's parent. The code path was type-checked but not exercised against a refusing RPC.

| Command | Outcome |
| --- | --- |
| `npm run build` | Passed: abi ok, embed ok, `tsc --noEmit` clean, 12 assets, 1418 KiB |
| `npm test` | 12/12 passed. `targetLabel` now expects the contract's own target to link to its Etherscan address |
| `npm run verify` | Passed |
| `node tests/e2e.mjs` (Chromium headless shell 1248 via the taste probe's Playwright) | **54/54 passed. Blocked outside hosts: none.** These steps are new: contract link and tooltip in the feed; one Connect wallet after Reply opens, with the helper text; a failed ETH/USD refresh falls back to "About 196,608 gas at 1 gwei right now" and then returns to cents (Playwright clock); a new draft clears the quote and holds Post on "Estimating gas…"; the embed re-prices to "About $1.89 right now" after gas goes to 4 gwei and two minutes pass, keeping the draft; the embed keeps "Draft matters" in an open reply while timestamps load; Reply clears a rejection on the site (390, 1280) and in the embed; a held post rejected after a newer like completes shows only the like's receipt, with exactly one send |
| The same `e2e.mjs` against the previous export (HEAD `dist/`) | 32/54. Every new step fails there, along with the old receipt-wording assertions |
| `taste.mjs --out test/scratch/taste` | 15/16. `copy-budget`: 72 prose words on the first screen at 390 (bar 60) and 72 at 1440 (bar 90). The two required description lines account for 55 of them. The 390 screenshot, viewed, shows the h1, both lines, the count, the post box, Post note with "About 1 cent right now" from live mainnet reads, and Connect wallet |

Better Interface review of the changed parts: **accessibility**: the reply helper text is linked through `aria-describedby`, and the quote stays in the `aria-describedby` cost span. **Writing**: one receipt wording, and the duplicate signing copy was removed. **UI**: a disabled Post with a visible reason ("Estimating gas…") while the estimate loads. **Layout, typography, colors**: no changes; no new sizes or colors. Rendered contrast was not re-measured beyond the probe's `contrast` check, which passed.

## Pass 3 (this job): thread first, times, costs, status lines, labels, no outside calls, Sourcify

These are the results for the current source. The sections after this one record the earlier pass; rows that have changed since are corrected here.

| Command | Outcome |
| --- | --- |
| Sourcify v2 `POST /server/v2/verify/1/0x6225…5898`, with standard JSON from `forge verify-contract --show-standard-json-input`, solc `0.8.26+commit.8a97fa7a` and the creation tx | Job `22352b80-c475-4c48-8fb1-26b182bcb11a` completed. `GET /server/v2/contract/1/0x6225…5898` now returns `match: "match"`, `creationMatch: "match"`, `runtimeMatch: "match"`. It is not `exact_match`, because the build has no metadata hash or CBOR trailer |
| Chainlink feed `0x5f4eC3Df9cbd43714FE2740f5E3616155c5b8419` through `ethereum-rpc.publicnode.com` | `description()` = "ETH / USD" and `latestRoundData()` answers with 8 decimals |
| `npm run build` | Passed: abi ok, embed ok, `tsc --noEmit` clean, 12 assets, 1415 KiB |
| `npm test` | 12/12 passed. New cases cover `timeAgo`, `costLine` (cents, under a cent, dollars, the gas/gwei fallback), `targetLabel` (each label shape, plus `javascript:`, foreign hosts and other chains staying plain text), `excerpt` and `countShown` |
| `node tests/e2e.mjs` (Chromium headless shell 1248, mock RPC with a Chainlink mock, mock EIP-6963 wallet) | **45/45 passed. Blocked outside hosts: none**; the run now fails if any host other than the configured RPCs is contacted |
| `taste.mjs --root dist` | 15/16. `copy-budget`: 72 prose words on the first screen at 390 (bar 60) and 90 at 1440 (bar 90) |

What the browser tests now assert, at 320/390/1440 read-only and at 390/1280 with a wallet:

- **Order and wording**
  - The section order is thread, add it to a page, conventions, contract, feed.
  - The plain line is present. There is no "Post a note" link and no header button.
  - The placeholder is "Write a note".
  - The signing panel is closed and inside Contract.
- **Times**
  - `.when` shows "…ago" or "just now", with the title "Block N".
  - No "· block N" text remains.
- **Count**
  - "7 notes about this contract so far": the mock contract counts 9, two of them hidden.
  - A history of likes first says "0 notes … shown so far", then "1 note … so far" after Show older.
- **Cost**
  - The composer row shows "About 47 cents right now" (0x30000 gas at 1 gwei, $2400 per ETH).
  - Under each note it reads "Like: about 47 cents right now".
  - With the feed reverting, it shows "About 196,608 gas at 1 gwei right now" and no dollar or cent text anywhere.
- **Status**
  - A new note shows "Posted · View transaction" under the post box, linked to the transaction.
  - A reply shows "Posted · …" under its parent, a like shows "Liked · …" under the note, and a hide shows "Hidden · …" at the top of the thread.
  - After a wallet rejection, a like on another note succeeds and the rejection text is gone.
  - In the embed, after the hide, no older "Posted"/"Liked" line remains.
- **Feed**
  - "name" links to `https://name.imd.site`, with the full target as the title.
  - Contract notes read "this contract".
  - "Reply to 0x0000…00b2: The event layout is easy to index."
- **No outside calls**
  - Before connecting, `external.size === 0`.
  - The sheet still lists "Coinbase Wallet" (or "Coinbase Smart Wallet" on a phone). The connector is created only on click, with `preference.telemetry: false`.
- **Embed**
  - Placeholder, times and the cost line.
  - "Posted/Liked/Hidden · View transaction" at the right place.
  - Draft kept across Show older, and a 20-deep chain fits 320px.

### Better Interface review (this pass)

I applied the guide while building and reviewed the result against all six domains. Rendered checks used Playwright screenshots I viewed (`read-390.png` full page and the probe's `390.png`) and DOM assertions. There was no interactive browser tool.

| Domain | Result |
| --- | --- |
| Accessibility | Times are `<time>` elements with an ISO `dateTime`. Cost lines are part of the textarea's `aria-describedby`. Status lines stay `role=status`. The tooltip (block number) is supplementary; the visible text carries the meaning. Not performed: screen reader, 200% zoom |
| Layout | The main action now comes before the documentation. At 390 the first screen shows the h1, both intro lines, the count, the post box, "Post note" with its cost, and Connect wallet (viewed) |
| Writing | Results are one short line with no ids. Costs are hedged ("About … right now"). Labels are plain words ("this contract", "job 5cb1ebbe") |
| Typography | No new sizes or weights: costs and times use the 14px meta size. The probe's type-sizes and type-faces checks pass |
| Colors | No new colours. The probe's contrast check passes |
| UI | No new surfaces. The cost is muted text, not a badge |

| Finding | Where | Fix |
| --- | --- | --- |
| First-screen prose over budget (90 words at 390) | `web/src/App.tsx`, the "Notes about this contract" section | Moved the "A working example…" line below the thread (now 72 words). The rest is the kept description plus the required plain line. **Left**, because the brief's wording wins |
| The cost line beside every note repeats | `web/src/components/NoteView.tsx` | Kept, because the brief asks for a cost on like and hide. It is muted 14px text and hidden on your own liked notes where no action remains |
| An embed result re-render would have erased an open reply draft | `web/embed/sidenotes.src.js`, `clearFlash` | The line is removed in place instead of re-rendering the list |

## Deployment binding

| Check | Result |
| --- | --- |
| Canonical Keccak of `docs/abi/Sidenotes.json` (sorted keys, no whitespace) | `2f28721b…6962aa`, equal to the handoff `abiHash`. Checked on every build by `web/scripts/prepare.mjs` |
| `dist/imd-deployment.json` | Keys `version, launchId, chainId, sourceCommit, attestationHash, contracts, assets, network, walletAddChain`. No `poolKey`, because the handoff has none (evm_contracts) |
| `network` / `walletAddChain` | Deep-equal to `.imd/reads/network.json`; checked by `npm run verify` |
| Assets | 12 files (everything except the manifest), with lowercase SHA-256; total 1.37 MiB, largest file 581 KB. `npm run verify` reports `checked 12 assets, 1.37 MiB; OK` |
| Live chain, read through the contributor's mainnet endpoint and named here by the public RPC `https://ethereum-rpc.publicnode.com` | `eth_chainId` = 1. `lastGlobal()` = 0 at block 26631403, so no notes had been posted when this was first built |
| Creation transaction | `0x051d9eb84f963f1815158238a202d38e7eeb2c20c9fbc9b1d62ea174f7ef07f9`. `eth_getTransactionReceipt` gives status `0x1` (success) in block **26631398**, the handoff's `blockNumber`. The transaction's `to` is `0xfF03410d0Fe5fa8f7F59F743de35E333D9857120`, a deployer contract, so the receipt's `contractAddress` is null. The deployed address is the handoff's |
| Runtime bytecode against the pinned source | `forge build` of `src/Sidenotes.sol` at the pinned commit uses the root `foundry.toml` settings (solc 0.8.26, cancun, optimizer 200 runs, `via_ir`, `bytecode_hash = "none"`, no CBOR metadata). Output went to `test/scratch/`. Its `deployedBytecode` equals `eth_getCode(0x6225…5898, 26631398)` **byte for byte**. Both are 2,615 bytes with Keccak-256 `0x4bca0ad1a1dbe26027df96c12290cdf3086bcba89c791f9491908cd8f96667fa`. `eth_getCode` at `latest` is identical. The compiled creation code hashes to `a9918995099dacb6248232d1e76bc474ce88a78916bb63bd22e762550174a422`, the handoff's `creationCodeHash` |
| Sourcify (`sourcify.dev/server/v2/contract/1/0x6225…5898`) | `match: null` in pass 2; **`match` since pass 3** (see above) |

At runtime the app loads `./imd-deployment.json` and `./abi/Sidenotes.json` (`web/src/config.ts`, `loadConfig`).

## Commands run on the final source

| Command | Outcome |
| --- | --- |
| `npm run build` (prepare → `tsc --noEmit` → `vite build` → manifest) | Passed: `abi ok`, `embed ok`, `manifest: 12 assets` |
| `npm run typecheck` | Passed, no errors |
| `npm test` (`tests/unit.test.mjs`) | 7/7 passed: likes, nesting, author-only hides, same-block order, byte limits, and the embed's Keccak, `post()` calldata and `Note` decoding against viem |
| `npm run verify` | OK |
| `node tests/e2e.mjs` (Playwright 1.x Chromium headless shell, mock RPC and mock EIP-6963 wallet) | **42/42 passed** on the final export, listed below |
| `BROWSER=webkit node tests/e2e.mjs` | **Not run.** WebKit could not start: this machine lacks its system libraries (WPE WebKit, GStreamer, libsoup 3 and more), and installing them needs root. Chromium ran after its missing libraries were extracted from Ubuntu packages into a temp directory |
| `node .imd/reads/skills/design-critic/scripts/taste.mjs --out test/scratch/taste` | 16/16 checks passed at 320, 390 and 1440 on the final export. The 390 screenshot shows "Sidenotes", Connect, the product sentence, "Post a note" and the note count on the first screen |

The interaction tests (`web/tests/e2e.mjs`) serve the export under `/preview/`, which proves the relative base works. The mock chain follows the contract's pointers: each `Note` carries the target's, author's and global last block from before it. The default history has two logs in one block (log indices 0 and 1) on top of an older linked block, a reply by another author to a note its author later hid, a like, an ignored foreign hide, and `<b>`/`<i>` markup and URLs in note text. The tests cover:

1. Reads while disconnected at 320, 390 and 1440 px:
   - the thread, replies and like count render, and an own-author hide is honoured while a foreign hide is ignored
   - a reply to a hidden parent shows once, at the top level
   - same-block order: "Same block, second log." comes before "Same block, first log.", which comes before "Older linked note"
   - markup and URLs stay inert text, and the feed shows another target's note
   - Post is disabled and the composer offers "Connect wallet"
   - no horizontal overflow and no console errors
2. Connect sheet (390, no wallet): six Tab presses keep focus inside the open `<dialog>`. Escape returns focus to the header "Connect". The composer's "Connect wallet" opens the same sheet, and Close returns focus to it.
3. With an iPhone user agent and an EIP-6963 wallet but no `window.ethereum`, the sheet lists "Test Wallet" once, no "Browser wallet", and the "Open in" links.
4. All reads fail: the intro says "Note count unavailable" and the example shows Try again. After the RPC recovers, Try again shows "9 notes about this contract so far".
5. One post about the contract, one about `imd:job:1`, then 70 likes. The intro says "1 note about this contract so far". The thread and feed each say "No visible notes in this batch." and never say "Yours would be the first" or "No notes have been posted anywhere yet". Show older reveals both posts.
6. A 20-deep reply chain at 320 and 390: the deepest text keeps at least the viewport width minus 120px, ends inside the viewport, and the page does not scroll sideways.
7. The wallet flow, run at **390 and 1280 px**:
   - the sheet lists the EIP-6963 wallet and Coinbase, never "Injected"
   - on the wrong chain (Sepolia id) there is one "Switch to Ethereum" control and posting is blocked
   - a switch that fails with 4902 calls `wallet_addEthereumChain` with parameters deep-equal to `walletAddChain`, then switches
   - connected reads show `author(address)` state
   - posting reports "Note 0x…… recorded in block N (author nonce 3)" from the receipt's `Note` event, and the thread and `target()` count refresh
   - a reply keeps the parent's target and nests. The composer closes, and the thread status keeps "Reply 0x…… recorded in block N" with a link to that transaction
   - a like records kind 1 ("Liked · 1")
   - Hide is offered only on own notes. After confirmation the note disappears, and the thread status keeps "Hide 0x…… recorded…" with its transaction link
   - a simulation revert is shown and nothing is sent
   - a receipt with status 0 is reported as "The transaction failed in block N. Nothing was posted.", so the outcome comes from the receipt, not the simulation
   - a wallet rejection is reported and nothing is sent
   - an EIP-712 `Post` signature is checked (domain, chain, contract, field order) and then sent with `postWithSig`
   - no overflow and no console errors
8. `sidenotes.js` on a host page at **390 and 1280 px**, once with the wallet already authorized and once connected from the embed:
   - the upper-case target is lowercased, and markup and links stay inert
   - the reply to a hidden parent is at the top level, and the same-block order is the same as on the site
   - authorized: Hide shows on the visitor's own note after a silent `eth_accounts`, with no `eth_requestAccounts`
   - otherwise: the embed's "Connect wallet" button makes Hide appear, never on someone else's note
   - post ("Note posted in block N…"; the draft clears after the confirmed post), reply (calldata carries the parent ID and lowercase target), like ("1 like") and hide (kind 2; the note disappears)
   - no overflow and no errors
9. `sidenotes.js` keeps an unsent draft across Show older at 390 and 1280 px, and a 20-deep chain fits 320 px.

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

### Reopened review findings (this revision)

| Finding | Where | Fix and recheck |
| --- | --- | --- |
| Embed lost another author's reply when its parent was hidden | `web/embed/sidenotes.src.js:186` | A reply nests only under a loaded, visible kind-0 parent; otherwise it is top level. e2e 1 and 8 |
| "No notes have been posted" shown when the first batch held only likes | `web/src/lib/read.ts:29`, `web/src/components/Feed.tsx:40`, `Thread.tsx:55` | A page counts only kind-0 posts toward its 25 and reads at most 60 blocks. The never-posted text depends on a zero pointer only. An empty batch says "No visible notes in this batch." and keeps Show older. e2e 5 |
| Release evidence lacked receipt and byte comparison | this file, Deployment binding | Receipt status, block and the byte-for-byte runtime match with its Keccak-256 are recorded above |
| Deep reply chains collapsed at 390 | `web/src/styles.css:137`, embed `:93` | Indent and rule stop after two reply levels. e2e 6 and 9 (screenshot `deep-320.png` checked by eye) |
| Embed could not show Hide without a post first | `web/embed/sidenotes.src.js:128`, `:274` | Silent `eth_accounts` on load plus `accountsChanged`. A "Connect wallet" button calls `eth_requestAccounts`. A hide is refused unless the account is the note's author. e2e 8 |
| Browser evidence lacked desktop wallet, embed writes and same-block history | `web/tests/e2e.mjs` | Wallet flow at 390 and 1280; embed post, reply, like and hide at both widths; a two-log block over an older linked block, with order asserted on site and embed |
| Tab left the wallet sheet | `web/src/wallet/ConnectSheet.tsx:112` | Native `<dialog>` with `showModal()`, Tab wraps inside, and focus returns to the opener. e2e 2 |
| Phone sheet hid a discovered EIP-6963 wallet | `web/src/wallet/ConnectSheet.tsx:75` | Only the generic row is hidden on phones. e2e 3 |
| Composer had no wallet action near it | `web/src/components/Composer.tsx:37` | "Connect wallet" button in the composer opens the sheet and gets focus back. e2e 2 |
| Embed paging erased the draft | `web/embed/sidenotes.src.js:121` | Composer and status are built once; a read replaces the list, paging and wallet line. e2e 9 |
| Intro said "Reading…" after a failed read | `web/src/App.tsx:36` | "Note count unavailable" when the `target()` read has failed. e2e 4 |
| Reply and hide receipts vanished with their controls | `web/src/components/Thread.tsx:67`, `web/src/lib/thread-report.ts` | A thread-level status keeps the last settled reply, like or hide receipt and link. e2e 7 |

## Not tested, and limitations

- **Live chain:** no real wallet was connected, no mainnet transaction was sent and no note was posted. The RPC and wallet were mocks; only read calls were made against mainnet. A first live post, live `postWithSig` with an ERC-1271 or EIP-7702 wallet, and live log-walking over many blocks are untested.
- **ENS:** the mock reverted ENS lookups, so only the `0x1234…abcd` fallback was exercised. ENS names on the live site are untested.
- **Wallets and browsers:** Coinbase Wallet / Smart Wallet, the phone "Open in" links, real extensions and physical devices were not tested. WebKit/Safari did not run (see Commands); all browser results are from Chromium.
- **Third-party request (fixed in pass 3):** the Coinbase SDK used to send analytics to `cca-lite.coinbase.com` on every visit. It is now created only when its row is pressed, with telemetry off, and the e2e run fails on any outside host. The SDK's popup flow after that click was not exercised.
- **Gas:** the page sets no gas limit, so the wallet estimates it. Sidenotes' only external call is the ERC-1271 `STATICCALL` in `postWithSig`, and a failed or under-gassed check reverts (`InvalidSignature`) without consuming a nonce. No path was found that succeeds with its work skipped. This was not run against a local fork.
- **Root files (pass 3):** `DESIGN.md` is now at the repository root, and the root `README.md` explains how to install, preview and rebuild.
- **Omitted:** the embed has no ENS names.
- **Pending after review:** the og:image path is relative until the hosted URL is known, and publication checks (CID, gateway, ENS name) run after submission.

Completion: complete for the stated scope, with the untested live-chain and device behaviour listed above.
