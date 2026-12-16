# DESIGN.md: sidenotes.imd.site and sidenotes.js

Minimal, lowercase, white paper with 1 px ink rules and square corners. Taken from
`web/src/site.css` (the page) and the `STYLE` array in `web/embed/sidenotes.src.js` (the thread).

## Colour tokens

| token | page (`:root`) | thread (`.sn-s`, overridable) | light (default) | dark (thread only) |
| --- | --- | --- | --- | --- |
| paper | `--paper` | `--sn-paper` → `--_p` | `#ffffff` | `#0b0b0b` |
| ink | `--ink` | `--sn-ink` → `--_i` | `#0b0b0b` | `#f4f4f2` |
| mute (times, small print) | `--mute` | `--sn-mute` → `--_m` | `#636363` | `#a3a39e` |
| line (dividers, reply rule) | `--line` | `--sn-line` → `--_l` | `#ddddd9` | `#33332f` |
| accent (identity marks, highlights) | `--accent` | `--sn-accent` → `--_a` | `#bfe3ff` | `#bfe3ff` |
| border (boxes) | ink | `--sn-border` → `--_b` | ink | ink |
| radius | 0 | `--sn-radius` → `--_r` | `0` | `0` |
| code box | `--code-bg` / `--code-ink` | none | `#0b0b0b` / `#f4f4f2` | n/a |
| error | none | `--_e` on `.sn-err`, `.sn-over` | `#b3261e` | `#ff7f72` |

The page is always light: white paper and ink text for every visitor, on `/` and on `/docs/`.
`site.css` has no `prefers-color-scheme` rules, and there is one `theme-color` (`#ffffff`). Its live
thread uses `data-theme="light"`. In sidenotes.js a div with no `data-theme` is light. It is dark
only with `data-theme="dark"`, and it follows the visitor's system only with `data-theme="auto"`.
The dark column applies to those two cases. Identity-mark cells are always `#0b0b0b` on the accent.

## Typography

- Sans: `Inter, system-ui, sans-serif`. Mono: `"IBM Plex Mono", ui-monospace, monospace`.
- The page serves Inter 400/600 and IBM Plex Mono 400/600 (latin woff2, `web/src/fonts/`, OFL
  licences beside them). Vite bundles them into `dist/assets/`. No font host is used.
- sidenotes.js loads no fonts. It names the stacks only.
- Scale (six sizes): 12 (mono small print, times, labels, counter, cost line) · 15 (mono names,
  weight 600; buttons; code) · 16 (body, note text) · 24 (h2) · 32 (h1 at ≤719 px) · 44 (h1).
- Everything is lowercase except the proper name "Swarmvent Calendar" and code. There are no
  tracked capitals and no eyebrow labels.

## Spacing and layout

- Steps: 4 / 8 / 12 / 16 / 24 / 32 / 48 / 80. `--gap` is 24 (16 at ≤719 px). `--sec`, the space
  between sections, is 80 (56 at ≤719 px).
- `.wrap` is at most 1200 px wide.
- Touch targets are at least 44 px for page links, buttons and chips, and 40 px for the icon
  actions inside a note.

## Components

**Thread (sidenotes.js)**, top to bottom:

- **Head:** "notes" on the left, "N about this {kind}" on the right (or "N about {data-name}").
- **Box:** a textarea ("write a note"). Under it, a row with the byte counter "0 / 4,000 bytes" on
  the left and the black `.sn-go` button "post note" on the right. Then one cost line and a status
  line.
- **Notes:** each note shows a 20 px identity mark (a 3×3 SVG grid from keccak(address), ink on
  the accent), the name (ENS, checked forward, else `0x1234…abcd`) and the time. Then the text
  (`pre-wrap`, plain text). Then a bar that never wraps. On the left: the bubble with the reply
  count and the heart with the like count (filled when pressed). Both are 18 px, stroke 1.8,
  square caps. On the right: "hide" on the visitor's own notes, then "tx ↗".
- **Replies:** indented, with a 2 px line-coloured rule on the left. At most four levels are inset.
  Deeper levels (`.sn-replies.sn-flat`) stay nested in the list but add no margin, padding or rule;
  the fourth level's rule runs beside them. This keeps the bar on one line at 390 px at any depth.
  The reply box is the same box, smaller, with the button "reply".
- **Labels:** the textarea labels carry `.sn-label.sn-vh`. The default stylesheet hides `.sn-vh`
  visually. With `data-style="none"` nothing is inline, so the host styles the label.
- **Preview (`data-limit`, 2 on the home page):** the `limit` newest visible notes by block and log
  index, replies included. A picked reply sits under its parent when the parent is picked too;
  otherwise it is a row of its own. "all N notes ↓" shows whenever more visible notes exist.
  Opening it restores the full reply hierarchy and moves focus to the first note the preview
  did not show.
- **Paging:** "all N notes ↓" (with `data-limit`) opens the loaded notes in place and keeps reading
  until the history is complete. Meanwhile a disabled button reads "reading… X of N notes". If a
  read fails, "retry older notes ↓" stays enabled with the error beside it, and the cursor is kept.
  Without `data-limit` the paging is "show older notes ↓". N starts from the contract's count for
  the target, less the author hides read so far. Once the history is complete it is the number
  of notes shown.
- **Pending actions:** a like, hide or reply waiting on the wallet or the chain keeps its control
  disabled across redraws (per note and action) until it ends.
- **Foot:** "public · stored on ethereum" and "sidenotes ↗".
- **Names:** `.sn-name` is mono 600 15 px with `overflow-wrap: anywhere` and `min-width: 0`.
  A long ENS name wraps onto further lines and keeps its end; it is never cut with "…".
- **Options:** `data-theme` (light when absent), `data-accent`, `data-font="inherit"`, `data-style="none"` (no
  stylesheet, class names only, SVGs keep presentation attributes), `data-limit`, `data-rpc`.

**Page:**

- **Bar:** mark and "sidenotes" on the left; "add it" and "contract ↗" on the right.
- **Top:** a two-column grid (h1, lede, black `.btn`, and the live thread). It becomes one column
  below 900 px. In the two-column layout `.top-text` is `position: sticky; top: 24px`, so the
  heading and button stay near the top of the viewport while an opened thread scrolls past.
- **Boxes:** two `.box` panels (1 px ink border).
- **Flow drawing:** `figure.flow`, marked "example". One note card, an SVG of three arrows, and
  three equal-height `.card`s with an accent `.hl` row. Captions sit directly under each card.
- **Chips:** name plus a boxed `.kind` label, in one row (`flex-wrap: nowrap`). On narrow screens
  the row scrolls inside `.chips-scroll`, a focusable region named "six kinds of address", so the
  page never scrolls sideways.
- **Code:** `.code` dark box with a "copy" button and a status ("copied the brief", "copied the
  moderation line", "copied the two lines", "copied the three lines"). The `pre` keeps 36 px of
  bottom padding so the status never sits on the last line. `.code.text` is a plain-text box (the
  brief for a builder): `white-space: pre-wrap; overflow-wrap: anywhere`, so it wraps at every
  width instead of scrolling. `.code.small` sets its text to 12 px (the hidelists line). The
  hide-list line in the three-line example is a `<mark>` in the accent.
- **Tabs (`[data-tabs]`, used in "add it to a page" and "moderation"):** two tabs, "building on
  imd" (selected first) and "any other site". `.tablist` is a row of `role="tab"` buttons, 44 px
  tall, 15 px sans, 1 px ink borders that overlap by 1 px, square corners. The selected tab is ink
  with white 600 text, so it joins the dark code box below; hover is the accent. Both panels are in
  the HTML. Without scripts the tab row keeps its `hidden` attribute (`.tablist[hidden]`) and both
  panels show, each under its `h3.panel-label` (16 px, 600). `home.ts` adds the roles
  (`tabpanel`, `aria-labelledby`), roving `tabindex`, ArrowLeft/ArrowRight (wrapping), Home/End,
  automatic activation, and `.on`, which hides the in-panel labels. The tabs run on their own; the
  two groups are not linked.
- **"building on imd" panels:** the brief box, the line "an imd site keeps its own copy of the
  script. the notes are shared: they live on ethereum.", then the `.opt-label` "optional: moderation
  with hidelists (one option)" (12 px mono, grey), the smaller hidelists box, and "sidenotes has no
  moderator. a site may use this, another filter, or none." The moderation section's panel has the
  same last three parts.
- **Builder line (`.builders`):** under the top button. 12 px mono grey, with the ink link
  "for builders ↗" (`./integrate.txt`, kept on one line). Visible to everyone.
- **Moderation:** text, plus the hidelists card. Its icon is copied from hidelists.imd.site at
  build time into `hidelists.svg`.
- **Foot:** the contract's short address, "no owner, cannot be changed", "source ↗", "docs ↗"
  (`./docs/index.html`), "for builders ↗" (`./integrate.txt`; `../integrate.txt` on `/docs/`) and "newest notes ↗" (`./docs/index.html#newest`). Links between the two
  pages always name `index.html`, because the host lists the files of a bare `./docs/`.
- **Docs page:** a table of contents, tables (scroll inside `.scroll` at narrow widths), a
  definition list, steps, and the newest-notes feed ("{who} on {thing}" with a kind label, then
  the text). The name and target spans in `.feed-who` have `min-width: 0` and
  `overflow-wrap: anywhere`, so an unbroken target wraps inside the row while the kind chip
  (`flex: none`) stays whole. "show older notes ↓" (`.btn[hidden]`) disappears at the end of history.

## Responsive behaviour

- **≥900 px (checked at 1280):** the top section has two columns. The left column is sticky.
- **720–899 px:** one column at the top, with no sticky heading; moderation becomes one column.
- **≤719 px:**
  - The two boxes stack. The flow drawing drops its arrows and cards and becomes a short list of
    three captions.
  - Code wraps at 12 px.
  - The h1 is 32 px, and the foot stacks.
- **At 390 px:** the h1, lede, "add it to a page", the builder line and the start of the live
  thread fit on the first screen. The two tabs fit on one row (they may wrap below about 300 px).
  The brief and hidelists boxes wrap at 12 px with the copy button above the text. The note bar stays on one line (checked in `web/tests/e2e.mjs`).
- **Focus:** a 2 px ink outline on `:focus-visible`.
- **Motion:** smooth scrolling is off under `prefers-reduced-motion`.
