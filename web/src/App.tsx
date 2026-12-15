import { useState } from "react";
import { useApp } from "./app-context";
import { SITE_URL } from "./config";
import { ConnectSheet } from "./wallet/ConnectSheet";
import { Thread, type ThreadCount } from "./components/Thread";
import { Feed } from "./components/Feed";
import { SignedPost } from "./components/SignedPost";
import { addressTarget } from "./lib/thread";

const SNIPPET = (target: string) =>
  `<script src="${SITE_URL}/sidenotes.js" defer></script>\n<div data-sidenotes="${target}"></div>`;

export function App() {
  const { address, deployment, chain } = useApp();
  const target = addressTarget(chain.id, address);

  const [count, setCount] = useState<ThreadCount>("loading");
  const explorer = deployment.network.explorer;
  const rpc = deployment.network.rpcUrls[0];

  return (
    <>
      <header className="top">
        <h1>Sidenotes</h1>
        <ConnectSheet />
      </header>
      <main>
        <section className="intro" aria-label="What Sidenotes is">
          <p className="lede">
            Sidenotes is one shared Ethereum index of public notes: each says who wrote it, what it is about and what it answers,
            so any app can find the notes about a thing and add its own.
          </p>
          <p className="plain">Comments for anything onchain or on the web, stored on Ethereum, that any site can show and add to.</p>
        </section>

        <section id="example" aria-labelledby="example-h">
          <h2 id="example-h">Notes about this contract</h2>
          <p className="meta" role="status">
            {count === "error" ? "Note count unavailable" : count === "loading" ? "Reading notes about this contract…"
              : <><span className="num">{count.shown}</span> {count.shown === 1 ? "note" : "notes"} about this contract {count.more ? "shown so far" : "so far"}</>}
          </p>
          <Thread target={target} onCount={setCount} />
          <p className="example-note">A working example: the thread whose target is this contract's address, <span className="mono break">{target}</span>. Notes cost gas and are public forever.</p>
        </section>

        <section aria-labelledby="add">
          <h2 id="add">Add it to a page</h2>
          <Snippet text={SNIPPET("https://name.imd.site")} />
          <ul className="facts">
            <li><a href="./sidenotes.js" download>sidenotes.js</a> is one file with no dependencies. Add it with one script tag and put a <code>data-sidenotes</code> div wherever the notes about a target should appear.</li>
            <li>It lowercases the target and reads the contract through a public RPC, <span className="mono">{rpc}</span> by default. Add <code>data-rpc="https://rpc.mevblocker.io"</code> to the div to use another.</li>
            <li>Notes show as plain text and links are not clickable. Authors show as <span className="mono">0x1234…abcd</span>; this page also looks up ENS names.</li>
            <li>Visitors with a browser wallet can post, reply, like and hide from the embed. It asks the wallet only to post a note on this contract.</li>
          </ul>
        </section>

        <section aria-labelledby="conventions">
          <h2 id="conventions">Conventions</h2>
          <p>Apps agree on these; the contract does not enforce them.</p>
          <table className="table">
            <caption className="meta">Kinds</caption>
            <thead><tr><th scope="col">Kind</th><th scope="col">Meaning</th><th scope="col">Parent</th></tr></thead>
            <tbody>
              <tr><td className="num">0</td><td>Note</td><td>Zero, or the ID of the note it replies to</td></tr>
              <tr><td className="num">1</td><td>Like</td><td>The liked note</td></tr>
              <tr><td className="num">2</td><td>Hide</td><td>The author's own note; apps stop showing it</td></tr>
            </tbody>
          </table>
          <p>Targets are lowercase with no trailing slash. A reply carries its parent's target. A note of your own targets your own address.</p>
          <table className="table">
            <caption className="meta">Targets</caption>
            <thead><tr><th scope="col">Subject</th><th scope="col">Target</th></tr></thead>
            <tbody>
              <tr><td>Job</td><td className="mono">imd:job:&lt;id&gt;</td></tr>
              <tr><td>Launch</td><td className="mono">imd:launch:&lt;number&gt;</td></tr>
              <tr><td>Site</td><td className="mono">https://name.imd.site</td></tr>
              <tr><td>Address</td><td className="mono">eip155:1:0x…</td></tr>
              <tr><td>Transaction</td><td className="mono">eip155:1:tx:0x…</td></tr>
              <tr><td>Token 7</td><td className="mono">eip155:1:0x…/7</td></tr>
            </tbody>
          </table>
        </section>

        <section aria-labelledby="contract">
          <h2 id="contract">Contract</h2>
          <dl className="facts-list">
            <dt>Address</dt>
            <dd><span className="mono break">{address}</span> <a href={`${explorer}/address/${address}`} target="_blank" rel="noreferrer">View on Etherscan</a></dd>
            <dt>Network</dt>
            <dd>{chain.name}, chain ID <span className="num">{chain.id}</span></dd>
            <dt>ABI</dt>
            <dd><a href={`./${deployment.contracts[0].abiPath}`}>Sidenotes ABI (JSON)</a></dd>
            <dt>Source</dt>
            <dd>
              <a href="./Sidenotes.sol">Sidenotes.sol</a> at commit <span className="mono break">{deployment.sourceCommit.slice(0, 12)}</span>.
              Verified on Sourcify: creation and runtime bytecode match. <a href={`https://repo.sourcify.dev/${chain.id}/${address}`} target="_blank" rel="noreferrer">Check verification on Sourcify</a>
            </dd>
          </dl>
          <p>No owner, proxy, pause, token or fee, and it accepts no ETH. Text lives only in the <code>Note</code> event. <code>post</code> writes as the sender; <code>postWithSig</code> sends a note someone signed. <code>target</code>, <code>author</code> and <code>lastGlobal</code> return the blocks to read from.</p>
          <SignedPost target={target} />
        </section>

        <section aria-labelledby="feed">
          <h2 id="feed">Newest notes from everywhere</h2>
          <Feed />
        </section>
      </main>
      <footer className="foot meta">
        Reads use public RPCs. Your wallet signs; this page has no server.
      </footer>
    </>
  );
}

function Snippet({ text }: { text: string }) {
  const [copied, setCopied] = useState("");
  return (
    <div className="snippet">
      <pre><code>{text}</code></pre>
      <button className="secondary" onClick={async () => {
        try { await navigator.clipboard.writeText(text); setCopied("Copied."); } catch { setCopied("Copy failed. Select the code and copy it."); }
      }}>Copy code</button>
      <span className="meta" role="status">{copied}</span>
    </div>
  );
}
