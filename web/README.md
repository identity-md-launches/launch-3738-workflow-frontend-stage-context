# web/: sidenotes.imd.site and sidenotes.js

This is plain TypeScript with Vite. There are two static pages: `index.html` and
`docs/index.html`.

| path | what it is |
| --- | --- |
| `embed/sidenotes.src.js` | the standalone script. It is one file with no dependencies; `scripts/prepare.mjs` writes its config block |
| `src/home.ts`, `src/docs.ts`, `src/site.css`, `src/fonts/` | the page scripts, styles and self-served fonts |
| `config/handoff.json`, `config/network.json` | deployment and chain facts, the only source of the address and RPCs |
| `config/price-feed.json`, `config/ens.json` | the Chainlink ETH/USD feed (cost line) and the ENS registry (names) |
| `config/hidelists-favicon.svg` | the fallback copy of https://hidelists.imd.site/favicon.svg |
| `tests/unit.test.mjs`, `tests/e2e.mjs`, `tests/fake-rpc.mjs` | the unit tests, the browser checks and the fixture RPC |
| `tests/builders.mjs` | browser checks for builders: the digest, `/` without scripts, the content-security-policy fixture, the tabs |
| `builders/integrate.txt` | the source of `/integrate.txt`; `scripts/manifest.mjs` fills in the address and writes it, with `/sidenotes.js.sha256`, after `vite build` |
| `public/llms.txt` | `/llms.txt`, copied as is |

To build: `npm ci && npm run build`. This writes `../dist`. See the root `README.md` for preview
and checks.
