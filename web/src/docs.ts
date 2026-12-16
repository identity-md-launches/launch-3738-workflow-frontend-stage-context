import "./site.css";
import { sidenotes } from "./ready";
import type { EmbedNote, RawLog, SidenotesApi } from "./sidenotes.d";
import { thingOf } from "./thing";

const PAGE = 25; // notes per read
const MAX_BLOCKS = 60; // blocks per read, so a run of likes and hides cannot stall the list


const list = document.getElementById("feed") as HTMLOListElement;
const status = document.getElementById("feed-status") as HTMLParagraphElement;
const more = document.getElementById("feed-more") as HTMLButtonElement;

const all = new Map<string, EmbedNote>();
const times = new Map<number, number>();
let next = 0;

function el<K extends keyof HTMLElementTagNameMap>(tag: K, cls?: string, text?: string) {
  const e = document.createElement(tag);
  if (cls) e.className = cls;
  if (text != null) e.textContent = text;
  return e;
}

/** Reads blocks backwards from `start` along prevGlobalBlock until PAGE notes or MAX_BLOCKS blocks. */
async function walk(s: SidenotesApi, start: number): Promise<number> {
  let block = start, posts = 0;
  for (let reads = 0; block > 0 && posts < PAGE && reads < MAX_BLOCKS; reads++) {
    const h = "0x" + block.toString(16);
    const logs = await s.call<RawLog[]>("eth_getLogs", [{ address: s.config.address, fromBlock: h, toBlock: h, topics: [s.topic] }]);
    const ns = logs.map((l) => s.decodeNote(l)).sort((a, b) => a.logIndex - b.logIndex);
    if (!ns.length) return 0;
    for (const n of ns) { all.set(n.id, n); if (n.kind === 0) posts++; }
    const prev = ns[0].prevGlobalBlock;
    if (prev >= block) return 0;
    block = prev;
  }
  return block;
}

function draw(s: SidenotesApi) {
  const notes = [...all.values()];
  const hidden = new Set<string>();
  for (const n of notes) if (n.kind === 2 && all.get(n.parent)?.author === n.author) hidden.add(n.parent);
  const shown = notes.filter((n) => n.kind === 0 && !hidden.has(n.id)).sort((a, b) => b.block - a.block || b.logIndex - a.logIndex);
  list.textContent = "";
  for (const n of shown) {
    const li = el("li");
    const who = el("div", "feed-who");
    who.appendChild(s.mark(n.author));
    const name = el("span", "name", s.short(n.author));
    name.title = n.author;
    s.name(n.author).then((v) => { if (v) name.textContent = v; });
    const thing = thingOf(n.target, n.author, s.config.address);
    who.append(name, document.createTextNode(" on "), el("span", undefined, thing.label), document.createTextNode(" "));
    if (thing.kind) who.appendChild(el("span", "kind", thing.kind));
    const t = el("time", undefined, "…");
    t.title = `block ${n.block}`;
    t.dataset.block = String(n.block);
    who.appendChild(t);
    li.append(who, el("p", "feed-text", n.text));
    list.appendChild(li);
  }
  status.textContent = shown.length ? "" : next ? "no visible notes in this batch." : "no notes yet.";
  more.hidden = !next;
  fillTimes(s, shown);
}

async function fillTimes(s: SidenotesApi, notes: EmbedNote[]) {
  const need = [...new Set(notes.map((n) => n.block))].filter((b) => !times.has(b));
  await Promise.all(need.map((b) => s.call<{ timestamp: string } | null>("eth_getBlockByNumber", ["0x" + b.toString(16), false])
    .then((blk) => { if (blk) times.set(b, parseInt(blk.timestamp, 16)); }, () => {})));
  for (const t of list.querySelectorAll<HTMLElement>("time[data-block]")) {
    const sec = times.get(Number(t.dataset.block));
    if (sec) { t.textContent = s.ago(sec); t.setAttribute("datetime", new Date(sec * 1000).toISOString()); }
  }
}

async function start() {
  let s: SidenotesApi;
  try { s = await sidenotes(); } catch { status.textContent = "sidenotes.js did not load, so the newest notes cannot be read here."; return; }
  const read = async (from: number) => {
    more.disabled = true;
    more.textContent = "reading…";
    try {
      next = await walk(s, from);
      draw(s);
    } catch (e) {
      status.textContent = "unable to read notes from the public rpc: " + String((e as Error).message || e).toLowerCase();
    } finally {
      more.disabled = false;
      more.textContent = "show older notes ↓";
    }
  };
  more.addEventListener("click", () => { if (next) read(next); });
  try {
    const last = parseInt(await s.call<string>("eth_call", [{ to: s.config.address, data: s.keccak("lastGlobal()").slice(0, 10) }, "latest"]), 16);
    if (!last) { status.textContent = "no notes yet."; return; }
    await read(last);
  } catch (e) {
    status.textContent = "unable to read notes from the public rpc: " + String((e as Error).message || e).toLowerCase();
  }
}
start();
