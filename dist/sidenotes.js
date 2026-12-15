/*! sidenotes.js 1.1 - one file, no dependencies.
 * Add it with <script src="sidenotes.js" defer></script> and <div data-sidenotes="{target}"></div>.
 * Reads the Sidenotes contract through a public RPC (set data-rpc on the div to use another) and
 * shows the notes about that target as plain text. A wallet is asked only to post a note.
 */
(function () {
  "use strict";
  var CONFIG = {"address":"0x6225e2eacdf209fa4c28c14e645135176b805898","chainId":1,"rpcUrls":["https://ethereum-rpc.publicnode.com","https://eth.drpc.org"],"explorer":"https://etherscan.io","addChain":{"chainId":"0x1","chainName":"Ethereum","rpcUrls":["https://ethereum-rpc.publicnode.com","https://eth.drpc.org"],"nativeCurrency":{"name":"Ether","symbol":"ETH","decimals":18},"blockExplorerUrls":["https://etherscan.io"]},"priceFeed":{"address":"0x5f4eC3Df9cbd43714FE2740f5E3616155c5b8419","description":"ETH / USD","decimals":8}};
  var PAGE = 20; // notes read per "Show older"

  // ---- Keccak-256 (64-bit lanes as BigInt) ----
  var M64 = (BigInt(1) << BigInt(64)) - BigInt(1);
  var RC = ["0000000000000001", "0000000000008082", "800000000000808a", "8000000080008000", "000000000000808b",
    "0000000080000001", "8000000080008081", "8000000000008009", "000000000000008a", "0000000000000088",
    "0000000080008009", "000000008000000a", "000000008000808b", "800000000000008b", "8000000000008089",
    "8000000000008003", "8000000000008002", "8000000000000080", "000000000000800a", "800000008000000a",
    "8000000080008081", "8000000000008080", "0000000080000001", "8000000080008008"].map(function (h) { return BigInt("0x" + h); });
  var ROT = [0, 1, 62, 28, 27, 36, 44, 6, 55, 20, 3, 10, 43, 25, 39, 41, 45, 15, 21, 8, 18, 2, 61, 56, 14];
  function rotl(x, n) { if (!n) return x; var b = BigInt(n); return ((x << b) | (x >> (BigInt(64) - b))) & M64; }
  function keccakF(s) {
    var c = new Array(5), b = new Array(25), x, y, r, d;
    for (r = 0; r < 24; r++) {
      for (x = 0; x < 5; x++) c[x] = s[x] ^ s[x + 5] ^ s[x + 10] ^ s[x + 15] ^ s[x + 20];
      for (x = 0; x < 5; x++) { d = c[(x + 4) % 5] ^ rotl(c[(x + 1) % 5], 1); for (y = 0; y < 25; y += 5) s[x + y] ^= d; }
      for (x = 0; x < 5; x++) for (y = 0; y < 5; y++) b[y + 5 * ((2 * x + 3 * y) % 5)] = rotl(s[x + 5 * y], ROT[x + 5 * y]);
      for (y = 0; y < 25; y += 5) for (x = 0; x < 5; x++) s[x + y] = b[x + y] ^ (~b[(x + 1) % 5 + y] & M64 & b[(x + 2) % 5 + y]);
      s[0] ^= RC[r];
    }
  }
  function keccak(bytes) {
    var rate = 136, s = [], i, j, lane, out = "";
    for (i = 0; i < 25; i++) s.push(BigInt(0));
    var padded = new Uint8Array(Math.floor(bytes.length / rate) * rate + rate);
    padded.set(bytes); padded[bytes.length] ^= 1; padded[padded.length - 1] ^= 0x80;
    for (i = 0; i < padded.length; i += rate) {
      for (j = 0; j < rate / 8; j++) {
        lane = BigInt(0);
        for (var k = 7; k >= 0; k--) lane = (lane << BigInt(8)) | BigInt(padded[i + j * 8 + k]);
        s[j] ^= lane;
      }
      keccakF(s);
    }
    for (j = 0; j < 4; j++) for (var q = 0; q < 8; q++) out += Number((s[j] >> BigInt(8 * q)) & BigInt(255)).toString(16).padStart(2, "0");
    return "0x" + out;
  }
  var enc = new TextEncoder(), dec = new TextDecoder();
  function utf8(s) { return enc.encode(s); }
  function hexOf(bytes) { var h = ""; for (var i = 0; i < bytes.length; i++) h += bytes[i].toString(16).padStart(2, "0"); return h; }
  function bytesOf(hex) { hex = hex.replace(/^0x/, ""); var a = new Uint8Array(hex.length / 2); for (var i = 0; i < a.length; i++) a[i] = parseInt(hex.substr(i * 2, 2), 16); return a; }
  function sel(sig) { return keccak(utf8(sig)).slice(0, 10); }

  // ---- ABI ----
  var TOPIC = keccak(utf8("Note(bytes32,address,bytes32,bytes32,uint8,uint64,uint64,uint64,uint256,string,string)"));
  var SEL_TARGET = sel("target(bytes32)"), SEL_POST = sel("post(string,string,bytes32,uint8)");
  function word(n) { return BigInt(n).toString(16).padStart(64, "0"); }
  function encString(s) { var b = utf8(s), h = hexOf(b); while (h.length % 64) h += "0"; return word(b.length) + h; }
  function encodePost(text, target, parent, kind) {
    var t = encString(text);
    return SEL_POST + word(128) + word(128 + t.length / 2) + parent.replace(/^0x/, "").padStart(64, "0") + word(kind) + t + encString(target);
  }
  function wordAt(hex, i) { return hex.substr(i * 64, 64); }
  function strAt(hex, off) { var len = parseInt(hex.substr(off * 2, 64), 16); return dec.decode(bytesOf(hex.substr(off * 2 + 64, len * 2))); }
  function decodeNote(log) {
    var d = log.data.replace(/^0x/, "");
    return {
      id: log.topics[1], author: "0x" + log.topics[2].slice(26), parent: "0x" + wordAt(d, 0),
      kind: parseInt(wordAt(d, 1), 16), prevBlock: parseInt(wordAt(d, 2), 16), nonce: BigInt("0x" + wordAt(d, 5)).toString(),
      target: strAt(d, parseInt(wordAt(d, 6), 16)), text: strAt(d, parseInt(wordAt(d, 7), 16)),
      block: parseInt(log.blockNumber, 16), logIndex: parseInt(log.logIndex, 16), tx: log.transactionHash,
    };
  }
  var ZERO = "0x" + word(0);

  // ---- RPC ----
  function rpcCall(urls, method, params) {
    var i = 0;
    function attempt() {
      return fetch(urls[i], { method: "POST", headers: { "content-type": "application/json" },
        body: JSON.stringify({ jsonrpc: "2.0", id: 1, method: method, params: params }) })
        .then(function (r) { if (!r.ok) throw new Error("RPC answered " + r.status); return r.json(); })
        .then(function (j) { if (j.error) throw new Error(j.error.message || "RPC error"); return j.result; })
        .catch(function (e) { if (++i < urls.length) return attempt(); throw e; });
    }
    return attempt();
  }

  // ---- Time and cost ----
  function ago(sec) {
    var d = Math.max(0, Math.floor(Date.now() / 1000 - sec));
    if (d < 60) return "just now";
    if (d < 3600) return Math.floor(d / 60) + "m ago";
    if (d < 86400) return Math.floor(d / 3600) + "h ago";
    if (d < 30 * 86400) return Math.floor(d / 86400) + "d ago";
    return new Date(sec * 1000).toLocaleDateString("en-US", { month: "short", day: "numeric", year: "numeric" });
  }
  function group(n) { return n.toString().replace(/\B(?=(\d{3})+(?!\d))/g, ","); }
  function gweiOf(wei) {
    var h = (wei + BigInt(5000000)) / BigInt(10000000), w = h / BigInt(100), f = (h % BigInt(100)).toString().padStart(2, "0").replace(/0+$/, "");
    return f ? group(w) + "." + f : group(w);
  }
  // "About 24 cents right now"; without an ETH/USD answer, gas and gwei only.
  function costLine(gas, price, usd) {
    if (!usd) return "About " + group(gas) + " gas at " + gweiOf(price) + " gwei right now";
    var cents = Number(gas * price * usd.answer * BigInt(10000) / (BigInt(10) ** BigInt(18 + usd.decimals))) / 100;
    if (cents < 1) return "Less than a cent right now";
    if (cents < 99.5) { var c = Math.round(cents); return "About " + c + (c === 1 ? " cent" : " cents") + " right now"; }
    return "About $" + (cents / 100).toFixed(2) + " right now";
  }
  function decodeStr(hex) { var d = hex.replace(/^0x/, ""); return d.length < 128 ? "" : strAt(d, parseInt(d.substr(0, 64), 16)); }

  // ---- Styles (override the --sn-* properties on the host page) ----
  function injectStyle() {
    if (document.getElementById("sidenotes-style")) return;
    var st = document.createElement("style");
    st.id = "sidenotes-style";
    st.textContent = ".sn{--sn-fg:currentColor;--sn-muted:#5c6470;--sn-line:#d9dde3;--sn-accent:#1f5fbf;font:inherit;color:var(--sn-fg);max-width:100%;overflow-wrap:anywhere}" +
      ".sn ol{list-style:none;margin:0;padding:0}.sn li{padding:12px 0;border-top:1px solid var(--sn-line)}.sn li li{border:0;padding:8px 0 0 16px}.sn li li li li{padding-left:0}" +
      ".sn-meta{color:var(--sn-muted);font-size:.875em}.sn-text{white-space:pre-wrap;margin:4px 0}" +
      ".sn button{font:inherit;min-height:32px;padding:4px 12px;border:1px solid var(--sn-line);border-radius:6px;background:transparent;color:inherit;cursor:pointer;margin:4px 8px 0 0}" +
      ".sn button:disabled{opacity:.6;cursor:default}.sn button:focus-visible{outline:2px solid var(--sn-accent);outline-offset:2px}" +
      ".sn textarea{font:inherit;font-size:max(16px,1em);width:100%;box-sizing:border-box;min-height:72px;padding:8px;border:1px solid var(--sn-line);border-radius:6px;background:transparent;color:inherit}" +
      ".sn-status{min-height:1.5em;color:var(--sn-muted);font-size:.875em;margin:4px 0}.sn-err{color:#a3261b}.sn-cost{color:var(--sn-muted);font-size:.875em}" +
      ".sn-status a{color:var(--sn-accent)}";
    document.head.appendChild(st);
  }

  function short(a) { return a.slice(0, 6) + "\u2026" + a.slice(-4); }
  function el(tag, cls, text) { var e = document.createElement(tag); if (cls) e.className = cls; if (text != null) e.textContent = text; return e; }

  // ---- One embed ----
  function Thread(root) {
    var self = this;
    this.root = root;
    this.target = (root.getAttribute("data-sidenotes") || "").trim().toLowerCase();
    var rpc = root.getAttribute("data-rpc");
    this.rpc = rpc ? [rpc] : CONFIG.rpcUrls;
    this.hash = keccak(utf8(this.target));
    this.notes = [];
    this.next = null; // next block to read, 0 when the history is complete
    this.account = null;
    this.times = {}; // block -> unix seconds
    this.flash = null; // { at: note id or "top", text, hash, error }: one line next to what changed
    this.est = {}; // estimate cache: kind|bytes -> gas
    this.quotes = []; // shown cost lines: { node, refresh } re-priced in place when gas prices expire
    this.seq = 0; // number of the newest action (post, reply, like, hide or opening a reply box)
    // The composer and status stay mounted; a read replaces only the heading, list, paging and wallet line.
    root.classList.add("sn");
    root.textContent = "";
    this.head = el("p", "sn-meta"); root.appendChild(this.head);
    this.list = el("ol"); root.appendChild(this.list);
    this.paging = el("div"); root.appendChild(this.paging);
    this.walletLine = el("div", "sn-meta"); root.appendChild(this.walletLine);
    this.compose(root, null);
    this.status = el("p", "sn-status"); this.status.setAttribute("role", "status"); root.appendChild(this.status);
    var eth = window.ethereum;
    if (eth && eth.request) {
      // A silent read: an already authorized wallet shows Hide on its own notes without a prompt.
      eth.request({ method: "eth_accounts" }).then(function (a) { self.setAccount(a); }, function () {});
      if (eth.on) eth.on("accountsChanged", function (a) { self.setAccount(a); });
    }
    this.render();
    this.load(true);
    // Quotes say "right now": re-price them when the cached gas price expires and when the tab
    // comes back. Only the text of each quote changes, so drafts and focus stay as they are.
    setInterval(function () { self.refreshQuotes(); }, 15000);
    document.addEventListener("visibilitychange", function () { if (document.visibilityState === "visible") self.refreshQuotes(); });
    window.addEventListener("focus", function () { self.refreshQuotes(); });
  }
  Thread.prototype.quote = function (node, refresh, later) { this.quotes.push({ node: node, refresh: refresh }); if (!later) refresh(); };
  Thread.prototype.refreshQuotes = function () {
    this.quotes = this.quotes.filter(function (q) { return q.node.isConnected; });
    this.quotes.forEach(function (q) { q.refresh(); });
  };
  Thread.prototype.call = function (m, p) { return rpcCall(this.rpc, m, p); };
  Thread.prototype.setAccount = function (accs) {
    this.account = accs && accs[0] ? String(accs[0]).toLowerCase() : null;
    this.render();
  };

  // Reads the newest notes first: start at target(hash).last, read every Note log for this target
  // in that block, then follow the earliest log's prevBlock. A read stops after PAGE visible notes
  // or MAX_BLOCKS blocks, so a run of likes and hides cannot make a batch look empty.
  var MAX_BLOCKS = 60;
  Thread.prototype.load = function (fresh) {
    var self = this;
    if (!this.target || utf8(this.target).length > 200) { this.say("This target is empty or longer than 200 bytes."); return Promise.resolve(); }
    this.say("Reading notes…");
    var start = fresh
      ? this.call("eth_call", [{ to: CONFIG.address, data: SEL_TARGET + this.hash.slice(2) }, "latest"]).then(function (r) { var b = parseInt(r.slice(66, 130), 16); self.never = b === 0; return b; })
      : Promise.resolve(this.next);
    var got = 0, blocks = 0, fetched = [];
    function step(block) {
      if (!block || got >= PAGE || blocks >= MAX_BLOCKS) { self.next = block; return; }
      blocks++;
      var h = "0x" + block.toString(16);
      return self.call("eth_getLogs", [{ address: CONFIG.address, fromBlock: h, toBlock: h, topics: [TOPIC, null, null, self.hash] }]).then(function (logs) {
        var ns = logs.map(decodeNote).sort(function (a, b) { return a.logIndex - b.logIndex; });
        if (!ns.length) { self.next = 0; return; }
        ns.forEach(function (n) { fetched.push(n); if (n.kind === 0) got++; });
        return step(ns[0].prevBlock < block ? ns[0].prevBlock : 0);
      });
    }
    return start.then(step).then(function () {
      var have = fresh ? [] : self.notes;
      fetched.forEach(function (n) { if (!have.some(function (o) { return o.id === n.id; })) have.push(n); });
      self.notes = have;
      self.say(""); self.render();
    }, function (e) { self.say("Unable to read notes: " + e.message); });
  };

  Thread.prototype.say = function (msg) { if (this.status) this.status.textContent = msg; };

  Thread.prototype.show = function (at, text, hash, error) {
    this.clearFlash();
    this.flash = { at: at, text: text, hash: hash, error: error };
    // A new note's result goes under the post box; others go next to the note (or above the list for a hide).
    if (at === "compose") { this.status.textContent = ""; this.status.className = "sn-status" + (error ? " sn-err" : ""); this.fillFlash(this.status); this.flashNode = null; }
    else this.render();
  };
  // Removes the shown line in place, without re-rendering, so an open reply box keeps its text.
  Thread.prototype.clearFlash = function () {
    if (this.flashNode && this.flashNode.parentNode) this.flashNode.parentNode.removeChild(this.flashNode);
    this.flash = null; this.flashNode = null;
    this.status.textContent = ""; this.status.className = "sn-status";
  };
  // "Posted · View transaction": the link is built from a checked hash, never from note text.
  Thread.prototype.flashEl = function () {
    var p = el("p", "sn-status" + (this.flash.error ? " sn-err" : ""));
    p.setAttribute("role", "status");
    this.fillFlash(p);
    this.flashNode = p;
    return p;
  };
  Thread.prototype.fillFlash = function (p) {
    var f = this.flash;
    p.appendChild(document.createTextNode(f.text));
    if (f.hash && /^0x[0-9a-fA-F]{64}$/.test(f.hash) && /^https:\/\//.test(CONFIG.explorer)) {
      p.appendChild(document.createTextNode(f.error ? " " : " \u00b7 "));
      var a = el("a", null, "View transaction"); a.href = CONFIG.explorer + "/tx/" + f.hash; a.target = "_blank"; a.rel = "noreferrer";
      p.appendChild(a);
    }
  };

  // Block timestamps for "2h ago", read once per block.
  Thread.prototype.loadTimes = function () {
    var self = this, need = [];
    this.notes.forEach(function (n) { if (!self.times[n.block] && need.indexOf(n.block) < 0) need.push(n.block); });
    if (!need.length || this.timing) return;
    this.timing = true;
    Promise.all(need.map(function (b) {
      return self.call("eth_getBlockByNumber", ["0x" + b.toString(16), false]).then(function (blk) { if (blk) self.times[b] = parseInt(blk.timestamp, 16); }, function () {});
    })).then(function () { self.timing = false; self.fillTimes(); });
  };
  // Writes known block times into the shown notes in place, so an open reply box keeps its draft.
  Thread.prototype.fillTimes = function () {
    var self = this, spans = this.list.querySelectorAll("[data-sn-block]");
    for (var i = 0; i < spans.length; i++) {
      var t = self.times[spans[i].getAttribute("data-sn-block")];
      if (t) spans[i].textContent = ago(t);
    }
  };

  // Shared across embeds on a page: gas price for 30 s, ETH/USD for 60 s (null when it cannot be read).
  var priceCache = { gas: null, gasAt: 0, usd: null, usdAt: 0 };
  Thread.prototype.prices = function () {
    var self = this, now = Date.now();
    if (!priceCache.gas || now - priceCache.gasAt >= 30000) {
      priceCache.gasAt = now;
      priceCache.gas = this.call("eth_gasPrice", []).then(function (g) { return BigInt(g); }, function (e) { priceCache.gas = null; throw e; });
    }
    var gas = priceCache.gas;
    var f = CONFIG.priceFeed;
    if (!priceCache.usd || now - priceCache.usdAt >= 60000) {
      priceCache.usdAt = now;
      priceCache.usd = !f ? Promise.resolve(null) : Promise.all([
          this.call("eth_call", [{ to: f.address, data: "0x7284e416" }, "latest"]), // description()
          this.call("eth_call", [{ to: f.address, data: "0xfeaf968c" }, "latest"]), // latestRoundData()
        ]).then(function (r) {
          var d = r[1].replace(/^0x/, ""), answer = BigInt("0x" + d.substr(64, 64)), updated = parseInt(d.substr(192, 64), 16);
          var ok = decodeStr(r[0]) === f.description && d.substr(64, 1) < "8" && answer > BigInt(0) && Date.now() / 1000 - updated < 86400;
          return ok ? { answer: answer, decimals: f.decimals } : null;
        }, function () { return null; });
    }
    return Promise.all([gas, priceCache.usd]);
  };
  // Estimates post(text, target, parent, kind) from current gas and calls back with one line ("" when unknown).
  Thread.prototype.cost = function (kind, text, parent, cb) {
    var self = this, key = kind + "|" + utf8(text).length + "|" + (this.account || "");
    var gas = this.est[key] || (this.est[key] = this.call("eth_estimateGas", [{ from: this.account || CONFIG.address, to: CONFIG.address, data: encodePost(text, this.target, parent, kind) }])
      .then(function (g) { return BigInt(g); }, function (e) { delete self.est[key]; throw e; }));
    Promise.all([gas, this.prices()]).then(function (r) { cb(costLine(r[0], r[1][0], r[1][1])); }, function () { cb(""); });
  };

  Thread.prototype.render = function () {
    var self = this;
    var byId = {}, likes = {}, liked = {}, hidden = {}, top = [], replies = {};
    this.notes.forEach(function (n) { byId[n.id] = n; });
    this.notes.forEach(function (n) {
      if (n.kind === 1 && n.parent !== ZERO) { (likes[n.parent] = likes[n.parent] || {})[n.author] = 1; if (n.author === self.account) liked[n.parent] = 1; }
      // A hide counts only when it comes from the author of the note it names.
      if (n.kind === 2 && byId[n.parent] && byId[n.parent].author === n.author) hidden[n.parent] = 1;
    });
    this.notes.slice().sort(function (a, b) { return a.block - b.block || a.logIndex - b.logIndex; }).forEach(function (n) {
      if (n.kind !== 0 || hidden[n.id]) return;
      // Nest only under a parent that is shown; a reply to a hidden or unloaded note stays at the top.
      var p = n.parent !== ZERO ? byId[n.parent] : null;
      if (p && p.kind === 0 && !hidden[p.id]) (replies[n.parent] = replies[n.parent] || []).push(n); else top.push(n);
    });
    top.reverse();
    var count = this.notes.filter(function (n) { return n.kind === 0 && !hidden[n.id]; }).length;
    this.head.textContent = count ? count + (count === 1 ? " note" : " notes") + " about " + this.target
      : this.never ? "No notes about " + this.target + " yet."
      : this.next ? "No visible notes about " + this.target + " in this batch."
      : this.next === 0 ? "No visible notes about " + this.target + "." : "";
    function item(n) {
      var li = el("li");
      var meta = el("div", "sn-meta", short(n.author) + " · ");
      var when = el("span", null, self.times[n.block] ? ago(self.times[n.block]) : "\u2026"); when.title = "Block " + n.block; when.setAttribute("data-sn-block", String(n.block));
      meta.appendChild(when); li.appendChild(meta);
      li.appendChild(el("p", "sn-text", n.text));
      var lc = Object.keys(likes[n.id] || {}).length;
      if (lc) li.appendChild(el("div", "sn-meta", lc + (lc === 1 ? " like" : " likes")));
      var reply = el("button", null, "Reply"); reply.type = "button"; reply.onclick = function () { self.seq++; self.clearFlash(); self.compose(li, n); }; li.appendChild(reply);
      // Like and Hide show their cost before the wallet opens: both stay held until the quote is shown.
      var held = [];
      function hold(b) { b.__held = true; b.disabled = true; held.push(b); }
      if (!liked[n.id]) { var like = el("button", null, "Like"); like.type = "button"; hold(like); like.onclick = function () { if (!like.__held) self.send("", n.id, 1, like); }; li.appendChild(like); }
      if (self.account && self.account === n.author) {
        var hide = el("button", null, "Hide"); hide.type = "button"; hold(hide);
        hide.onclick = function () { if (!hide.__held) self.send("", n.id, 2, hide, n.author); }; li.appendChild(hide);
      }
      var c = el("span", "sn-cost"), label = self.account === n.author ? " Like or hide: " : " Like: ";
      if (!liked[n.id] || self.account === n.author) li.appendChild(c);
      if (held.length) c.textContent = label + "estimating gas\u2026";
      var retry = null;
      function price() {
        self.cost(1, "", n.id, function (line) {
          if (line) {
            c.textContent = label + line[0].toLowerCase() + line.slice(1);
            held.forEach(function (b) { b.__held = false; b.disabled = !!b.__sending; });
          } else if (held.some(function (b) { return b.__held; })) {
            // Gas or gas price could not be read: keep the actions held and try again shortly.
            c.textContent = label + "gas estimate unavailable, retrying\u2026";
            clearTimeout(retry); retry = setTimeout(function () { if (c.isConnected) price(); }, 15000);
          } else c.textContent = "";
        });
      }
      self.quote(c, price);
      if (self.flash && self.flash.at === n.id) li.appendChild(self.flashEl());
      var kids = el("ol"); li.appendChild(kids);
      (replies[n.id] || []).forEach(function (r) { kids.appendChild(item(r)); });
      if (!kids.firstChild) li.removeChild(kids);
      return li;
    }
    this.list.textContent = "";
    if (this.flash && this.flash.at === "top") this.list.appendChild(this.flashEl());
    top.forEach(function (n) { self.list.appendChild(item(n)); });
    this.loadTimes();
    this.paging.textContent = "";
    if (this.next) { var more = el("button", null, "Show older notes"); more.type = "button"; more.onclick = function () { self.load(false); }; this.paging.appendChild(more); }
    this.walletLine.textContent = "";
    var eth = window.ethereum;
    if (this.account) this.walletLine.textContent = "Wallet " + short(this.account) + ". Hide appears on your own notes.";
    else if (eth && eth.request) {
      var connect = el("button", null, "Connect wallet"); connect.type = "button";
      connect.onclick = function () {
        connect.disabled = true;
        eth.request({ method: "eth_requestAccounts" }).then(function (a) { self.setAccount(a); self.say(""); },
          function (e) { connect.disabled = false; self.say(e && e.code === 4001 ? "You rejected the request in your wallet." : "Unable to connect: " + ((e && e.message) || e)); });
      };
      this.walletLine.appendChild(connect);
      this.walletLine.appendChild(document.createTextNode(" to like, reply and hide your own notes."));
    }
  };

  Thread.prototype.compose = function (host, parent) {
    var self = this;
    var old = this.root.querySelector(".sn-reply"); if (old && parent) old.remove();
    var form = el("form", parent ? "sn-reply" : "sn-compose");
    var id = "sn-" + Math.random().toString(36).slice(2);
    var label = el("label", "sn-meta", parent ? "Reply to " + short(parent.author) : "Add a note about " + this.target);
    label.htmlFor = id;
    var ta = el("textarea"); ta.id = id; ta.maxLength = 4000; ta.placeholder = "Write a note";
    var btn = el("button", null, parent ? "Post reply" : "Post note"); btn.type = "submit";
    var est = el("span", "sn-cost");
    var cost = el("p", "sn-meta", "Posting costs gas and the note is public forever.");
    form.appendChild(label); form.appendChild(ta); form.appendChild(btn); form.appendChild(est); form.appendChild(cost);
    var timer = null, ask = 0;
    // The shown quote always belongs to the current draft: while a new estimate is pending the old
    // line is cleared and Post waits, so the wallet never opens beside another draft's cost.
    function hold(on) { btn.__held = on; btn.disabled = on || !!btn.__sending; }
    function estimate() {
      var mine = ++ask;
      self.cost(0, ta.value || "Write a note", parent ? parent.id : ZERO, function (line) {
        if (mine !== ask) return;
        est.textContent = line; hold(false);
      });
    }
    ta.oninput = function () {
      clearTimeout(timer); ask++;
      est.textContent = "Estimating gas\u2026"; hold(true);
      timer = setTimeout(estimate, 400);
    };
    est.textContent = "Estimating gas\u2026"; hold(true);
    estimate();
    this.quote(est, function () { if (!btn.__held) estimate(); }, true);
    form.onsubmit = function (e) {
      e.preventDefault();
      if (btn.__held) return;
      if (!ta.value.trim()) { self.say("Write something before posting."); ta.focus(); return; }
      if (utf8(ta.value).length > 4000) { self.say("A note can hold up to 4000 bytes."); return; }
      var sent = ta.value;
      self.send(sent, parent ? parent.id : ZERO, 0, btn, null, function () { if (ta.value === sent) ta.value = ""; }, parent ? parent.id : "compose");
    };
    host.appendChild(form);
    if (parent) ta.focus();
  };

  // Asks the wallet to send post(text, target, parent, kind) to this contract, then reports what
  // the receipt shows.
  // A hide passes the note's author: the wallet's account must be that author before anything is sent.
  Thread.prototype.send = function (text, parent, kind, btn, author, onPosted, at) {
    var self = this, eth = window.ethereum;
    // Where the outcome shows: under the liked or replied-to note, or above the list for a new note or a hide.
    at = at || (kind === 1 ? parent : "top");
    this.clearFlash(); // a new action clears any earlier error or result
    var mine = ++this.seq;
    if (!eth) { this.say("Posting needs a browser wallet. Reading works without one."); return; }
    var chainHex = "0x" + CONFIG.chainId.toString(16);
    btn.__sending = true; btn.disabled = true;
    function ensureChain() {
      return eth.request({ method: "eth_chainId" }).then(function (c) {
        if (parseInt(c, 16) === CONFIG.chainId) return;
        return eth.request({ method: "wallet_switchEthereumChain", params: [{ chainId: chainHex }] }).catch(function (e) {
          if (e && (e.code === 4902 || /unrecognized|unknown chain/i.test(e.message || "")) && CONFIG.addChain)
            return eth.request({ method: "wallet_addEthereumChain", params: [CONFIG.addChain] }).then(function () {
              return eth.request({ method: "wallet_switchEthereumChain", params: [{ chainId: chainHex }] });
            });
          throw e;
        });
      });
    }
    eth.request({ method: "eth_requestAccounts" }).then(function (accs) {
      self.account = (accs[0] || "").toLowerCase();
      if (author && self.account !== author) throw new Error("the connected account " + short(self.account || "0x") + " is not this note's author, so it cannot hide it");
      return ensureChain();
    }).then(function () {
      self.say("Confirm the note in your wallet.");
      return eth.request({ method: "eth_sendTransaction", params: [{ from: self.account, to: CONFIG.address, data: encodePost(text, self.target, parent, kind) }] });
    }).then(function (hash) {
      self.say("Waiting for the transaction to be included\u2026");
      return new Promise(function (res, rej) {
        var tries = 0;
        (function poll() {
          self.call("eth_getTransactionReceipt", [hash]).then(function (r) {
            if (r) return res(r);
            if (++tries > 100) return rej(new Error("No receipt yet for " + hash + ". Check the explorer."));
            setTimeout(poll, 3000);
          }, rej);
        })();
      });
    }).then(function (r) {
      var note = (r.logs || []).filter(function (l) { return l.address.toLowerCase() === CONFIG.address.toLowerCase() && l.topics[0] === TOPIC; })[0];
      var block = parseInt(r.blockNumber, 16);
      return self.load(true).then(function () {
        var failed = r.status !== "0x1" ? "The transaction failed in block " + block + ". Nothing was posted."
          : !note ? "The transaction was included in block " + block + " but posted no note." : "";
        // A failed receipt from an older action never shows beside a newer action's outcome.
        if (failed && mine !== self.seq) return;
        self.say("");
        if (failed) self.show(at, failed, r.transactionHash, true);
        else {
          if (onPosted) onPosted();
          self.show(at, "Posted", r.transactionHash, false);
        }
      });
    }).catch(function (e) {
      // A late error from an older request never shows beside a newer action's outcome.
      if (mine !== self.seq) return;
      self.say("");
      self.show(at, e && e.code === 4001 ? "You rejected the request in your wallet. Nothing was sent." : "Unable to post: " + ((e && e.message) || e), null, true);
    }).then(function () { btn.__sending = false; btn.disabled = !!btn.__held; });
  };

  function init() {
    injectStyle();
    var nodes = document.querySelectorAll("[data-sidenotes]");
    for (var i = 0; i < nodes.length; i++) if (!nodes[i].__sidenotes) nodes[i].__sidenotes = new Thread(nodes[i]);
  }
  window.Sidenotes = { init: init, keccak: function (s) { return keccak(utf8(s)); }, encodePost: encodePost, decodeNote: decodeNote, config: CONFIG };
  if (document.readyState === "loading") document.addEventListener("DOMContentLoaded", init); else init();
})();
