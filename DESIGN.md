# DESIGN.md: Sidenotes site

Taken from the final source: `web/src/styles.css`, `web/src/App.tsx`, `web/src/components/*`, `web/src/wallet/ConnectSheet.tsx`, `web/embed/sidenotes.src.js` and `web/index.html`. This pass kept the earlier look and wording, except where the brief named a change.

## Direction

The page is plain documentation with working controls in it. It has one light theme, one column of at most 46rem, no imagery and no decoration. It should read like a well-set README. The thread comes first, because the post box is the main action.

## Tokens (`:root` in styles.css)

| Token | Value | Role |
| --- | --- | --- |
| `--bg` | `#fbfaf7` | Page background |
| `--surface` | `#f1efe9` | Code blocks, inline code, hover rows |
| `--fg` | `#1b1d21` | Text, focus ring |
| `--muted` | `#565d67` | Meta lines, times, costs, table headers, status |
| `--line` | `#d6d9de` | Section rules, borders of secondary controls |
| `--accent` / `--accent-hover` | `#1d4fa8` / `#173f87` | Primary controls, links |
| `--on-accent` | `#ffffff` | Text on primary controls |
| `--error` / `--ok` | `#a3261b` / `#1d6b3a` | Failed and confirmed status lines |
| `--space-1…8` | 4, 8, 12, 16, 24, 40 px | Spacing scale |
| `--radius` | 8px (12px for the sheet, 6px for small controls) | Corners |
| `--measure` | 46rem | Column width |

The taste probe's contrast check passed at 320, 390 and 1440 px.

## Typography

- **Families.** A `system-ui` stack for prose. A `ui-monospace` stack for addresses, names, targets, code and signed-note JSON. No web fonts.
- **Sizes.** Four: 14px (`--size-meta`: meta lines, times, cost estimates, code), 16px (body and textareas), 20px (h2) and 28px (h1).
- **Weights.** Three: 400 for body; 600 for h2, labels and buttons; 700 for the h1 only.
- **Line height.** 1.55 for body and 1.2 for headings. The h1 is tracked at -0.01em. Counts use `tabular-nums`.
- **Wrapping.** Headings use `balance` and paragraphs use `pretty`. Note text keeps its line breaks (`pre-wrap`) and wraps anywhere. Times (`.when`) never wrap.

## Components

- **Header (`.top`)**
  - The h1 sits at the left.
  - Before connecting, the header has no control. The only connect control is "Connect wallet" beside the post box.
  - Once connected, the right side shows the short address, which opens a one-item "Disconnect" menu. On the wrong chain it shows "Switch to Ethereum" instead.
- **Intro**
  - The existing one-sentence description.
  - The plain line (`.plain`): "Comments for anything onchain or on the web, stored on Ethereum, that any site can show and add to."
  - The "Post a note" button is gone.
- **Thread count**
  - The meta line under "Notes about this contract": "N notes about this contract so far".
  - N counts the notes and replies the thread shows (`countShown` in `lib/thread.ts`). Hidden notes, likes and hides are left out.
  - While older pages are unread, it says "shown so far".
- **Composer**
  - A label, then a 16px textarea with the placeholder "Write a note".
  - A row with "Post note" or "Post reply", the cost estimate (`.cost`) and the byte counter, pushed right.
  - Disconnected, the top-level post box has a secondary "Connect wallet" button that opens the sheet. It is the page's only connect control. A disconnected reply box shows the helper text "Connect your wallet above to reply." instead, and its draft stays when the wallet connects.
  - While a new estimate is pending, the old quote is cleared, the row says "Estimating gas…", and Post stays disabled. The wallet only opens beside the quote for the current draft.
  - A reply composer sends its states to its parent note, so the result shows under that note after the reply box closes.
- **Cost estimate (`Cost`, `lib/chain-data.ts`)**
  - Gas comes from `estimateContractGas` for the exact `post(...)` call, keyed on kind, target, parent and byte length, and debounced by 400ms.
  - The price is `eth_gasPrice`, refreshed every 30s and when the tab regains focus.
  - The dollar rate is used only while the latest feed read succeeded. A failed refresh switches the line to gas and gwei until a later read succeeds.
  - The rate is Chainlink ETH/USD read through the same RPC. The site checks that `description()` is "ETH / USD" and that the answer is under a day old.
  - The line reads "About 24 cents right now", "Less than a cent right now" or "About $1.20 right now".
  - If the feed cannot be read: "About 52,000 gas at 1.23 gwei right now".
  - Under each note, the line reads "Like: …" or, on your own notes, "Like or hide: …".
  - Like and Hide stay disabled until their quote is ready (`CostQuote.ready`: gas and gas price both read). Meanwhile the line reads "Like: estimating gas…". If a read fails, it reads "…gas estimate unavailable, retrying…" and retries every 15s. A missing ETH/USD rate does not hold anything, because the gas-and-gwei line is a ready quote.
- **Time (`When`)**
  - "just now", "5m ago", "2h ago" or "3d ago", then a date, from the block's own timestamp. It re-renders every 30s.
  - It is a `<time>` element with a `title` of "Block N".
- **Note (`.note`)**
  - A meta line ("name · 2h ago"), then the text, then actions: Reply, Like · n, Hide (own notes only, with a confirm) and the cost.
  - Two levels of replies are indented 16px behind a 2px rule. From the third level on, replies are not indented.
- **Status line (`TxStatus`)**
  - Progress shows as "Checking the transaction…", then "Confirm in your wallet.", then "Waiting for the transaction to be included…".
  - The outcome is one short line next to what changed: "Posted · View transaction" for a note, reply, like or hide alike. It never shows ids or nonces.
  - An error clears when any other action starts, including opening a Reply box. A late error from an older wallet request, including a failed or note-less receipt, is dropped if a newer action has started since. The older action goes back to idle.
  - Where it appears:
    - a new note: under the post box
    - a reply or a like: under that note
    - a hide: at the top of the thread, because the note leaves the list
  - Errors such as "You rejected the request in your wallet. Nothing was sent." clear as soon as any other action starts (`lib/action-bus.ts`). They never stay next to a later success.
- **Feed note**
  - The meta line is "name · time · target label".
  - The target label (`targetLabel` in `lib/format.ts`) is one of:
    - "this contract"
    - the site name for `https://name.imd.site`
    - "job 5cb1ebbe", linking to `explorer.imd.fun/jobs/<id>`
    - a short address, transaction or token, linking to Etherscan
    - plain text for anything else
  - The full target is the tooltip. Links are built only from validated parts.
  - A reply adds "Reply to {name}: {first 40 characters}". If the parent is not loaded, it is read by id.
- **Signed-note panel (`details.signed`)**
  - It sits in the Contract section and is closed by default.
  - It opens with one sentence on its purpose: a sponsor pays the gas.
- **Connect sheet (`.sheet`)**
  - A native modal `<dialog>`. Tab wraps inside it, and Escape, the backdrop or × closes it and returns focus to the opener.
  - It lists named EIP-6963 wallets, or "Browser wallet", "Open in …" links on phones, and a Coinbase row.
  - The Coinbase SDK is created only when that row is pressed, with `telemetry: false`.
- **Snippet, tables, facts list**
  - These are unchanged from the earlier pass.
  - The facts list drops to one column at 480px and below.

## Layout and responsive behaviour

- One column (`main`, at most 46rem, 16px side padding). Sections are separated by a 1px rule and 24px of padding.
- The order is:
  1. The description and the plain line.
  2. Notes about this contract: count, post box, thread, then the "A working example…" line.
  3. Add it to a page.
  4. Conventions.
  5. Contract, with the signing panel.
  6. Newest notes from everywhere.
- At 390 the first screen shows the h1, both intro lines, the count, the post box, "Post note" with its cost, and "Connect wallet" (`test/scratch/taste/shots/390.png`, not committed).
- There is no horizontal scroll at 320, 390, 1280 or 1440. The probe and `web/tests/e2e.mjs` both measure this.
- The composer row wraps: at 390 the byte counter drops to its own line, aligned right.
- Motion is limited to 120ms colour transitions, which are removed under `prefers-reduced-motion`.

## Embed (`sidenotes.js`)

- The embed's own styles are unchanged, still overridable through `--sn-*`.
- Times read "2h ago" with "Block N" as the tooltip.
- `.sn-cost` estimates appear beside "Post note"/"Post reply" and under each note. They are re-priced in place every 15s once the cached gas price (30s) or ETH/USD answer (60s) has expired, and when the tab regains focus, so drafts and focus stay. Editing a draft shows "Estimating gas…" and holds Post until the new estimate arrives. Like and Hide start disabled beside "Like: estimating gas…" and are enabled when their quote arrives.
- Block times are written into the existing time elements when they arrive, so an open reply box and its draft survive.
- Result lines (`.sn-status`) carry the same wording and the same placement rules as the site. They are cleared in place on the next action, so an open reply box keeps its text.
- The placeholder is "Write a note".

## Share metadata (`web/index.html`)

The page has a title, a description, an SVG favicon, `og:title`, `og:description`, `og:image` (`./og.png`, 1200×630) and `twitter:card`.
