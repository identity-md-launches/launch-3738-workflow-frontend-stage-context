# DESIGN.md: Sidenotes site

> Placement: the brief asks for `DESIGN.md` at the repository root. This assignment's write scope is limited to `web/**`, `dist/**` and `docs/**`, so the file is here instead.

Extracted from the final source: `web/src/styles.css`, `web/src/App.tsx`, `web/src/components/*`, `web/src/wallet/ConnectSheet.tsx`, `web/index.html`.

## Direction

The brief asks for plain documentation with no slogan. That means one light theme, one column of at most 46rem, no imagery on the page and no decorative devices. The one visual idea is that the page reads like a well-set README with working controls in it.

## Tokens (`:root` in styles.css)

| Token | Value | Role |
| --- | --- | --- |
| `--bg` | `#fbfaf7` | Page background |
| `--surface` | `#f1efe9` | Code blocks, inline code, hover rows |
| `--fg` | `#1b1d21` | Text, focus ring |
| `--muted` | `#565d67` | Meta lines, table headers, status |
| `--line` | `#d6d9de` | Section rules, borders of secondary controls |
| `--accent` / `--accent-hover` | `#1d4fa8` / `#173f87` | Primary controls, links |
| `--on-accent` | `#ffffff` | Text on primary controls |
| `--error` / `--ok` | `#a3261b` / `#1d6b3a` | Failed and confirmed status lines |
| `--space-1…8` | 4, 8, 12, 16, 24, 40 px | Spacing scale |
| `--radius` | 8px (sheet 12px, small controls 6px) | Corners |
| `--measure` | 46rem | Column width |

The taste probe measured every rendered text pair at 4.5:1 contrast or better (large text at 3:1 or better).

## Typography

- Families: `system-ui` stack for prose, `ui-monospace` stack for addresses, targets, code and the JSON fields of signed notes. No web fonts are loaded.
- Scale, four sizes: 14px (`--size-meta`: meta lines, code, table headers), 16px (body, textareas, which also prevents iOS zoom), 20px (h2), 28px (h1).
- Weights, three: 400 for body, 600 for h2, labels and buttons, 700 for the h1 only. The headline is the heaviest type on the page.
- Line-height is 1.55 for body text and 1.2 for headings. h1 tracking is -0.01em; all other text uses natural spacing. Numbers use `tabular-nums` (`.num`).
- Wrapping: headings use `text-wrap: balance` and paragraphs use `pretty`. Addresses, targets and note text use `overflow-wrap: anywhere`, so long values wrap and are never clipped. Note text keeps line breaks (`pre-wrap`).

## Components

- **Header (`.top`)**: the h1 "Sidenotes" sits at the left edge and the wallet control at the right edge, with no box around either.
- **Primary control (`.cta`)**: accent fill, at least 44px tall, 600 weight. It has rest, hover (darker), disabled (60% opacity, `not-allowed`) and `:focus-visible` (2px `--fg` ring, 2px offset) states.
- **Secondary control (`.secondary`)**: transparent with a 1px `--line` border, 44px tall. **Small action (`.link-btn`)**: 36px tall, bordered, 14px text. Used for Reply, Like and Hide.
- **Wallet control (`ConnectSheet`)**:
  - Before connecting it shows "Connect", which opens the sheet.
  - Connected, it shows the short checksummed address, which opens a one-item "Disconnect" menu anchored to the right edge.
  - On the wrong chain it shows "Switch to Ethereum". This sends `wallet_switchEthereumChain`, then `wallet_addEthereumChain` with `walletAddChain` if the wallet does not know the chain.
- **Connect sheet (`.sheet`)**: a native `<dialog>` opened with `showModal()`, so the page behind it is inert; Tab and Shift+Tab wrap inside it. It is at most 420px wide, with rows 48px tall (28px icon, then name), and a `::backdrop` at 45% black. It is a bottom sheet under 640px and centred above. It closes on Escape, the backdrop or ×, and returns focus to whichever control opened it (header "Connect" or a composer's "Connect wallet"). Named EIP-6963 wallets always get a row. The generic "Browser wallet" row is hidden when a named wallet exists or when a phone browser has no `window.ethereum`; there the "Open in" links stand in for it.
- **Composer**: label, 16px textarea, "Post note"/"Post reply" with a live byte counter (`n / 4000 bytes`). The prerequisite or cost line sits under the button. Disconnected, that line starts with a secondary "Connect wallet" button that opens the connect sheet from the composer. On the wrong chain it reads "Switch your wallet to Ethereum to post.", and otherwise "Posting costs gas and the note is public forever.". A polite live status line sits below.
- **Note (`.note`)**: meta line (ENS name or `0x1234…abcd` · block), text, then actions. The first two reply levels are indented 16px behind a 2px `--line` rule. From the third level on, replies keep their nested list but lose indent and rule (`.replies .replies .replies`), so a 20-deep chain keeps the full column width at 320px. Hide appears only on the connected author's own notes and asks for confirmation.
- **Status line (`TxStatus`)**: phases are checking → confirm in wallet → waiting for inclusion → done or failed. Done and failed are worded from the receipt. Each line links to the transaction on the explorer. The thread also has a **thread status** (`.thread-status`, "Latest reply, like or hide:"). It keeps the last settled reply, like or hide receipt and its link, even after the reply composer closes or the hidden note leaves the list.
- **Empty history states**: "No notes about this contract yet. Yours would be the first." (thread) and "No notes have been posted anywhere yet." (feed) appear only when the contract's pointer is zero. A loaded batch with no visible notes reads "No visible notes in this batch." and keeps "Show older notes". Once the history is fully read it reads "No visible notes.". The intro count says "Note count unavailable" after a failed read.
- **Snippet**: a `--surface` code block that wraps, with a "Copy code" button and a status line.
- **Tables (`.table`)**: full width with row rules; mono value cells may break anywhere. **Facts list (`.facts-list`)**: a two-column grid that becomes one column at 480px and below.
- **Signed-note panel (`details.signed`)**: a 44px summary row. Inside are the note to sign, the signed JSON (read-only, mono) and a field for sending someone else's signed note.

## Layout and responsive behaviour

- One column (`main`, max 46rem, 16px side padding). Sections are separated by a 1px rule and 24px vertical padding.
- Order follows the brief:
  1. One sentence on what Sidenotes is, with the "Post a note" control and the live count of notes about this contract.
  2. Add it to a page.
  3. Conventions.
  4. Contract.
  5. Notes about this contract (the working example, plus signed notes).
  6. Newest notes from everywhere.
- At 390 the first screen shows the product sentence, "Post a note", the live count and Connect (`test/scratch/taste/shots/390.png`, not committed).
- At 320, 390 and 1440 there is no horizontal scroll, measured by both the taste probe and `tests/e2e.mjs`. The facts list collapses at 480px or narrower, and the connect sheet becomes a bottom sheet under 640px. Reply indentation stops after two levels at every width.
- Motion: only 120ms colour transitions on controls, removed under `prefers-reduced-motion`.

## Share metadata (`web/index.html`)

The page has a title, a description, an SVG favicon, `og:title`, `og:description`, `og:image` (`./og.png`, 1200×630) and `twitter:card`. The og:image path stays relative until the hosted URL is known.
