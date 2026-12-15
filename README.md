# Sidenotes

Sidenotes is a shared Ethereum index of public messages that apps can find by author, target or note ID.

[Solidity source](src/Sidenotes.sol) · [JSON ABI](docs/abi/Sidenotes.json)

**Status:** live on Ethereum mainnet (chain ID 1) at `0x6225e2eacdf209fa4c28c14e645135176b805898`. Source is verified on Sourcify as a **match**: both the creation and runtime bytecode match. It is not an `exact_match`, because the build omits the metadata hash and CBOR trailer (see below). The site is at sidenotes.imd.site (ENS `sidenotes.identitymd.eth`). It is built from `web/` into `dist/`, along with the embeddable `sidenotes.js`.

## Site: install, preview, rebuild

Everything for the site lives in `web/`. You need Node 22.6 or later; this pass used Node 24.

```sh
cd web
npm ci                 # install from package-lock.json
npm run build          # ABI hash check, tsc --noEmit, vite build into ../dist, writes dist/imd-deployment.json
npm run typecheck      # tsc --noEmit on its own
npm test               # unit tests (note rules, formatting, the embed's Keccak/ABI code)
npm run verify         # checks dist/imd-deployment.json against config/ and the asset hashes
npm run preview        # serves ../dist locally
PLAYWRIGHT_MODULE=/path/to/playwright/index.mjs node tests/e2e.mjs   # browser tests against ../dist, mock RPC and wallet
```

The export in `dist/` uses relative URLs (`base: "./"`), so it works from an IPFS gateway subpath or an ENS name. The committed `dist/` is what gets published; the host does not rebuild it. `web/config/price-feed.json` names the Chainlink ETH/USD feed (`0x5f4eC3Df9cbd43714FE2740f5E3616155c5b8419`, mainnet). The feed is used only to turn gas estimates into dollars, and the requester asked for it by name. It is the one address in use that is not in the deployment handoff. Both the site and `sidenotes.js` check that its `description()` is "ETH / USD" before using it.

### This pass (thread first, times, costs, status, labels, no outside calls)

1. **Order.** The description, then the plain line "Comments for anything onchain or on the web…", then the live thread with the post box. After that come "Add it to a page", conventions, the contract and the newest notes. The "Post a note" button is gone.
2. **Times.** Notes show "2h ago" from the block's timestamp, with "Block N" as the tooltip. This applies in the thread, in replies, in the feed and in `sidenotes.js`.
3. **Count.** The thread line counts the notes and replies it shows. Hidden notes are left out; the contract's own count is no longer used.
4. **Cost.** An estimate from current gas sits beside Post note and Post reply, and under each note for Like and Hide, for example "About 24 cents right now". The ETH/USD rate comes from Chainlink through the same RPC. If the feed can't be read, the line shows gas and gwei only. No other prices appear.
5. **One connect.** The header has no Connect button. "Connect wallet" sits beside the post box. Once connected, the header shows the account so you can disconnect.
6. **Status.** Results are one line next to what changed: "Posted · View transaction" for notes, replies, likes and hides alike, with no ids or nonces. Errors clear when the next action starts, including opening Reply, and a late error from an older wallet request never appears beside a newer result. The "your account has posted…" line is gone.
7. **Feed.** Targets show as readable labels that link to the thing, with the full target as the tooltip. Replies read "Reply to {name}: {first 40 characters}".
8. **Signing.** "Sign a note for someone else to send" now sits in the Contract section, closed, with one sentence on what it is for.
9. **Placeholder.** The post box placeholder is "Write a note".
10. **No outside calls.** Coinbase's SDK is no longer created at load. It loads only when its row in the connect sheet is pressed, and its analytics are off (`preference.telemetry: false`). Browser wallets use EIP-6963 or `window.ethereum` directly. The browser tests block every host except the configured RPCs and fail if the page tries any other. That run reported "none".
11. **Verify.** The source was submitted to Sourcify's v2 API, with standard JSON from `forge verify-contract --show-standard-json-input`, solc 0.8.26+commit.8a97fa7a and the creation transaction. Sourcify returned `match` for both creation and runtime. The page's link now points to `repo.sourcify.dev/1/<address>`, and the page says it is verified.

`sidenotes.js` keeps its embed API (`data-sidenotes`, `data-rpc`, `window.Sidenotes`) and is still one file with no dependencies. It gains the times, costs, status lines and placeholder.

### Revision after review (pass 5)

Both findings were reproduced in a browser before they were fixed. With `ONLY=…` set, the six new steps ran against the previous export: **1/6 passed**. Only the feed-failure control step, which exercised no reported fault, passed.

| Finding | Reproduced on the previous export | Fix |
| --- | --- | --- |
| Like and Hide could open the wallet before their gas estimate appeared | Yes. With `eth_estimateGas` held, the site showed "Like: estimating gas…" with Like and Hide enabled; the embed's cost span was empty and its buttons were enabled | Site: `NoteView` reads the quote itself (`useCost`) and disables Like and Hide until `quote.ready` is true, meaning gas and gas price are both read. The click handlers check the same flag. The composer now waits on `ready` instead of `!pending`. Embed: Like and Hide start disabled beside "Like: estimating gas…" and are enabled only when a quote line arrives. Both sides keep the gas-and-gwei quote usable when only the ETH/USD feed fails. If gas or gas price can't be read, the line says "gas estimate unavailable, retrying…"; the site retries every 15s and the embed after 15s |
| A late failed receipt appeared beside a newer successful receipt | Yes. A held `FAIL_ONCHAIN` post released after a newer Like showed "The transaction failed in block …" next to the Like's "Posted · View transaction", on the site and in the embed | `useNoteTx.ts`: the status-0 and no-`Note` branches check `latestAction() === mine` before they publish a failure. An older action is set back to idle, so its "Posting…" is released and the newer receipt stays. Embed: the same check against `seq` before `show()` |

### Revision after review (pass 4)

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

### Checks run on the final source

| Command | Result |
| --- | --- |
| `npm run build` | Passed: ABI hash ok, embed ok, `tsc --noEmit` clean, vite built 12 assets (1419 KiB) |
| `npm run typecheck` | Passed (`tsc --noEmit`) |
| `npm test` | 12/12 passed |
| `npm run verify` | Passed: 12 assets, 1.39 MiB |
| `node tests/e2e.mjs` (Chromium headless shell, mock RPC with a Chainlink mock and a mock EIP-6963 wallet) | **60/60 passed**. Blocked outside hosts: none. The six new pass-5 steps gave 1/6 against the previous export |
| Design probe (`taste.mjs`) | 15/16 checks passed. `copy-budget` fails at 390 with 72 prose words on the first screen against a bar of 60, because of the kept description and the required plain line; see `docs/validation.md` |

Limitations:

- WebKit was not run.
- No real wallet signed anything; the wallet flows use a mock EIP-1193 provider.
- The live page was checked only through the probe's screenshot of the export, which read real mainnet data (a note by pegzeus.eth "30m ago", an estimate of about 2 cents, a count of 1).
- The ENS reverse lookup goes through viem and the public RPC. An offchain (CCIP-read) resolver could make the browser contact that name's own gateway. No outside host was contacted in the tests.

Every brief point was done; none was left out.

## Posting

```solidity
function post(string text, string target, bytes32 parent, uint8 kind)
function postWithSig(address author, string text, string target, bytes32 parent,
                     uint8 kind, uint256 deadline, bytes signature)
```

`post` uses the caller as author. Anyone can send `postWithSig` and pay for gas on behalf of the signer. Each successful call consumes exactly one author nonce, starting at zero and shared across all targets, kinds and both methods. Neither method returns a value. Read the note ID from the receipt.

Text may contain 0–4,000 bytes and the target must contain 1–200 bytes. The contract preserves the supplied bytes, including case, and accepts any `bytes32` parent and any `uint8` kind. It rejects the zero author. Treat both strings as untrusted plain text. Never interpret them as HTML or turn links into clickable content.

Notes cost gas and are public forever. The immutable contract has no owner, proxy, pause, admin, token, fees, payouts or external service. All entry points reject ETH. There is no receive function or fallback.

## Logs and indexes

Every successful post emits one event. The text and target strings live in the log only.

```solidity
event Note(
    bytes32 indexed id, address indexed author, bytes32 indexed targetHash,
    bytes32 parent, uint8 kind, uint64 prevBlock, uint64 prevAuthorBlock,
    uint64 prevGlobalBlock, uint256 nonce, string target, string text
);
```

Use the **pre-increment** nonce. The ID uses standard ABI encoding with four 32-byte words.

```solidity
id = keccak256(abi.encode(block.chainid, address(this), author, uint256(nonce)))
targetHash = keccak256(bytes(target))
```

| View | Return values | Meaning |
| --- | --- | --- |
| `target(bytes32 targetHash)` | `uint64 first, uint64 last, uint128 count` | First and latest blocks of any kind, plus the number of kind 0 posts |
| `author(address account)` | `uint192 nonce, uint64 last` | Next nonce and latest block for this author |
| `lastGlobal()` | `uint64` | Latest block across all notes |

Each target and author occupies one storage slot. A third index uses one global slot. Missing entries read as zero. The contract checks the block number before narrowing and reverts on counter overflow. All kinds update all three last blocks. Likes and hides leave the kind 0 count unchanged.

To read backwards, start at the relevant last block. Fetch **all** matching `Note` logs of every kind from this contract in that block, filtering by indexed author or target hash as appropriate. Process them in descending log-index order. Follow the **earliest** matching log's `prevBlock`, `prevAuthorBlock` or `prevGlobalBlock` for the chosen index. Stop at zero. Each pointer holds the corresponding last block just before that post, so later logs in the same block can point to the current block.

**Genesis simulations.** Start posting at block 1 or later. Zero marks both an unseen target and the end of each history. If a simulation posts at block 0, the next post to that target at a positive height overwrites `first`. A backward walk also misses block 0 because all three pointers use zero for a missing predecessor. This contract can only receive mainnet posts at positive heights.

## Signing a sponsored post

Read `author(account).nonce` and choose a Unix timestamp in seconds for `deadline`. Sign [EIP-712 typed data](https://eips.ethereum.org/EIPS/eip-712) with primary type `Post`. Use the exact field order below. Set the domain name to `Sidenotes`, version to the string `1`, chain ID to the current chain ID and verifying contract to the deployed Sidenotes address.

```text
EIP712Domain(string name,string version,uint256 chainId,address verifyingContract)
Post(address author,string text,string target,bytes32 parent,uint8 kind,uint256 nonce,uint256 deadline)
```

Pass the original strings to the wallet. For a manual digest, let `DOMAIN_TYPEHASH` and `POST_TYPEHASH` be the Keccak-256 hashes of the respective lines above, excluding newlines.

```solidity
domain = keccak256(abi.encode(DOMAIN_TYPEHASH, keccak256("Sidenotes"),
                              keccak256("1"), block.chainid, address(this)))
message = keccak256(abi.encode(POST_TYPEHASH, author, keccak256(bytes(text)),
                               keccak256(bytes(target)), parent, kind, uint256(nonce), deadline))
digest = keccak256(abi.encodePacked(hex"1901", domain, message))
```

- Accounts without code sign the digest directly. Supply 65 bytes in `r || s || v` order, with low `s` and `v` equal to 27 or 28. Do not apply a personal-message prefix.
- An EIP-7702 delegated account (exactly 23 bytes of code, `0xef0100` followed by a 20-byte delegate address) can still sign with its own key using the same rules. Sidenotes accepts a valid key signature without consulting the delegate. Otherwise it tries ERC-1271 on the author account.
- All other accounts with code use [ERC-1271](https://eips.ethereum.org/EIPS/eip-1271) exclusively. Sidenotes passes the entire signature, of any length, to `isValidSignature(bytes32,bytes)` by `STATICCALL`. Success requires an ABI word containing `bytes4(0x1626ba7e)` padded on the right with zeros. Wallet denial is final on this path.
- Submit the signed fields and signature to `postWithSig`. The contract supplies the current nonce. The sponsor is unrestricted. A signature is timely through `block.timestamp == deadline`. Another post by that author changes the digest, so obtain a fresh signature if the nonce advances. A failed submission consumes no nonce.

## App conventions

These are unenforced. Kind **0** is a note, **1** a like and **2** a hide. Use a zero parent for a standalone note. Replies keep the parent's target and put its note ID in `parent`. Likes reference the liked note. A hide references the author's own post. Apps should check that the authors match and suppress that post from display. Its log remains public.

Use lowercase targets without a trailing slash. Personal posts target the author's own address.

| Subject | Target |
| --- | --- |
| Job | `imd:job:<id>` |
| Launch | `imd:launch:<number>` |
| Site | `https://name.imd.site` |
| Ethereum address | `eip155:1:0x…` |
| Transaction | `eip155:1:tx:0x…` |
| Token ID 7 | `eip155:1:0x…/7` |

## Build and test

Use Foundry with Solidity 0.8.26 installed locally. There are no package or library dependencies. The [build profile](foundry.toml) selects Cancun, via IR and 200 optimizer runs, disables the bytecode metadata hash and CBOR trailer, and grants no FFI or filesystem permissions.

```sh
forge build --offline --sizes
forge test --offline
forge fmt --check
forge inspect --offline src/Sidenotes.sol:Sidenotes abi --json > docs/abi/Sidenotes.json
sha256sum src/Sidenotes.sol
```

The [tests](test/) check byte limits, exact event bytes, same-block and cross-block histories, packed storage, overflow, the typed-data digest, shared nonces, tampering, expiry, replay, wallet validation and rollback. Randomized sequences reconstruct expected values from the entire history before each post.

## After deployment

Record the reviewed source revision, real mainnet address and creation transaction hash. Set `RPC_URL`, `ADDRESS` and `CREATION_TX` from the mainnet endpoint and deployment receipt. From the same revision, check the chain and compare the entire runtime before [submitting to Sourcify with Foundry](https://docs.sourcify.dev/docs/verify-via-foundry/). There are no constructor arguments.

```sh
test "$(cast chain-id --rpc-url "$RPC_URL")" = 1 &&
test "$(cast code --rpc-url "$RPC_URL" "$ADDRESS")" = "$(forge inspect --offline src/Sidenotes.sol:Sidenotes deployedBytecode)" &&
forge verify-contract --chain 1 --verifier sourcify --watch \
  --creation-transaction-hash "$CREATION_TX" "$ADDRESS" src/Sidenotes.sol:Sidenotes
```

Record the verification URL and the reported creation and runtime matches. The build intentionally omits the metadata fingerprint. Preserve the source SHA-256 separately and report the [match level Sourcify returns](https://docs.sourcify.dev/docs/exact-match-vs-match/). Only deployment can establish the actual address, on-chain bytecode and verification status.
