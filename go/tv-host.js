// Blokvane on the phone: the sender for TV screens, for a phone that keeps a copy of the slideshows (go/tvpack.js).
// MADE BY A TOOL (blokvane-app: tools/make-tv-host.js) from the extension's screens-host.js. Do not change it here.
// BV_TV_HOST.tell({ op: 'config', owner, links }) starts it, { op: 'bump' } says something changed, { op: 'stop' } ends it.
// BV_TV_HOST.onSeen(fn) hears which screens are on.
var BV_TV_HOST = (function () {
  var handler = null, seen = null;
  var port = { postMessage: function (m) { if (seen) { try { seen(m); } catch (e) {} } }, onMessage: { addListener: function (fn) { handler = fn; } }, onDisconnect: { addListener: function () {} } };
  var shim = { runtime: { connect: function () { return port; }, lastError: null } };
  (function (chrome) {
/* ==== blokvane/screens-host.js, unchanged ==== */
// Blokvane Screens anywhere, your computer's side. Runs in Blokvane's hidden page (offscreen.html) while you have TV
// screens with a link ("anywhere" screens). With no Blokvane server in between:
// - it waits for those screens on the free public relays (the same ones Watch together uses), on a channel only each
//   link knows, with every message sealed with that link's secret and signed with your computer's own key (the TV
//   page only believes messages with that signature);
// - when a screen says hello, it connects straight to it (WebRTC, encrypted by the browser) and sends it what it asks
//   for: the slideshow player, that screen's own slideshows, and their pictures and videos. They come from the copies
//   lib/signage-screens.js keeps for this in Blokvane's own storage (the "bv-anywhere" box), so only what a screen
//   needs, and only what changed, goes out;
// - it reads websites for a screen that can't read them itself (no addresses inside your own network, ever);
// - it tells Blokvane's background which screens are on and what they play (for the TV screens page).
// The background (bg-screens.js) sends the links and your computer's key, and says when something changed.
(() => {
  'use strict';
  const C = BVWT_CORE, NET = BVWT_NET;
  const ICE = [{ urls: ['stun:stun.l.google.com:19302', 'stun:stun1.l.google.com:19302'] }, { urls: ['stun:stun.cloudflare.com:3478'] }];
  const STORE = 'bv-anywhere', ROOT = 'https://bv.invalid/';
  const CHUNK = 64 * 1024, HIGH = 2 * 1024 * 1024, LOW = 512 * 1024;
  const MAX_TVS_LINK = 8, MAX_TVS = 40, PROXY_MAX = 5 * 1024 * 1024;
  const okPath = p => typeof p === 'string' && /^[A-Za-z0-9_][A-Za-z0-9_.-]{0,95}(\/[A-Za-z0-9_][A-Za-z0-9_.-]{0,95}){0,5}$/.test(p) && !p.includes('..');
  const okId = id => typeof id === 'string' && /^[0-9a-f]{16}$/.test(id);
  let port = null, me = null, net = null, version = 0;
  const links = new Map();   // topic -> { id (the screen), code, key, topic, gate, tvs: Map(tv id -> peer) }

  // ---------- the copies (written by lib/signage-screens.js) ----------
  async function box() { return caches.open(STORE); }
  async function index() {
    try { const r = await (await box()).match(ROOT + 'index.json'); return r ? await r.json() : null; } catch (e) { return null; }
  }
  // what a screen gets: the player, its own slideshows (as d/state.json), their pictures and videos, and the game
  function listFor(ix, L) {
    const files = {};
    if (!ix || !ix.player || !ix.screens || !ix.screens[L.id]) return null;
    for (const [p, x] of Object.entries(ix.player.files || {})) if (okPath(p)) files[p] = [x[0], 'p' + ix.player.hash];
    const sc = ix.screens[L.id];
    files['d/state.json'] = [sc.size, sc.etag];
    for (const name of sc.media || []) { const x = ix.media && ix.media[name]; if (x && okPath('m/' + name)) files['m/' + name] = [x[0], name + ':' + x[0]]; }
    if (ix.game) files['d/game.json'] = [ix.game[0], ix.game[1]];
    return { v: ix.v || 0, code: sc.code || L.code, files };
  }
  // where a screen's file is kept here
  function whereIs(path, L) {
    if (path === 'd/state.json') return 's/' + L.id + '.json';
    if (path === 'd/game.json') return 'g/game.json';
    if (path.startsWith('m/')) return path;
    return 'p/' + path;
  }

  // ---------- the channel to Blokvane's background ----------
  const toBg = m => { if (port) { try { port.postMessage(m); } catch (e) {} } };
  function connectBg() {
    try { port = chrome.runtime.connect({ name: 'bv-host' }); } catch (e) { return; }
    port.onMessage.addListener(m => { onBg(m).catch(() => {}); });
    port.onDisconnect.addListener(() => {
      void chrome.runtime.lastError;
      port = null;
      // (the background restarted: it sends the links again when this page connects back)
      setTimeout(connectBg, 1000);
    });
  }
  async function onBg(m) {
    if (!m || typeof m.op !== 'string') return;
    if (m.op === 'config') await configure(m);
    else if (m.op === 'bump') await bump();
    else if (m.op === 'stop') stopAll();
  }
  async function configure(m) {
    if (!m.owner || !Array.isArray(m.links)) { stopAll(); return; }
    try { me = await C.newMember(m.owner); } catch (e) { stopAll(); return; }
    // (what was learned about the relays is kept between restarts, so a relay that is down isn't tried again and again)
    const memory = { load: () => { try { return JSON.parse(localStorage.getItem('bvRelayHealth') || 'null'); } catch (e) { return null; } }, save: h => { try { localStorage.setItem('bvRelayHealth', JSON.stringify(h)); } catch (e) {} } };
    if (!net) net = NET.create({ onMessage: (topic, bytes) => onRelay(topic, bytes).catch(() => {}), memory });
    const want = new Map();
    for (const l of m.links.slice(0, 60)) {
      if (!l || typeof l.id !== 'string' || !/^[A-Za-z0-9_-]{1,40}$/.test(l.id)) continue;
      let secret;
      try { secret = C.unb64url(String(l.s || '')); } catch (e) { continue; }
      if (secret.length < 16) continue;
      const k = await C.secretKeys(secret, 'bvtv');
      // pass: the signed pass of this screen's place on the plan (the TV page checks it); locked: why it has no place
      want.set(k.topic, { id: l.id, code: String(l.code || '').slice(0, 40), key: k.key, topic: k.topic,
        pass: typeof l.pass === 'string' ? l.pass.slice(0, 1200) : '', locked: typeof l.locked === 'string' ? l.locked.slice(0, 200) : '' });
    }
    for (const [t, L] of [...links]) if (!want.has(t)) { closeLink(L); links.delete(t); net.leave(t); }
    const ix = await index();
    version = ix ? +ix.v || 0 : 0;
    for (const [t, w] of want) {
      let L = links.get(t);
      if (L) {
        const was = L.locked;
        L.id = w.id; L.code = w.code; L.pass = w.pass; L.locked = w.locked;
        // (its place on the plan changed: the screens hear it at once)
        if (was !== w.locked) { if (w.locked) closeLink(L); say(L, vMsg(L)); }
        continue;
      }
      L = Object.assign(w, { tvs: new Map() });
      L.gate = NET.gate({ key: L.key, topic: t, check: C.verifier(), known: id => L.tvs.has(id) });
      links.set(t, L);
      net.join(t, { idle: true });     // (waiting for its TVs: 2 lines open until one says hello)
      // (screens already waiting hear that this computer is here)
      setTimeout(() => say(L, vMsg(L)), 2500);
    }
  }
  function stopAll() {
    for (const L of links.values()) closeLink(L);
    links.clear();
    if (net) { net.close(); net = null; }
  }
  function closeLink(L) { for (const tv of L.tvs.values()) { try { tv.pc.close(); } catch (e) {} } L.tvs.clear(); }
  // something changed: every screen hears it (straight away if connected, through the relays if not)
  async function bump() {
    const ix = await index();
    version = ix ? +ix.v || 0 : version;
    for (const L of links.values()) {
      let direct = 0;
      for (const tv of L.tvs.values()) if (tv.files && tv.files.readyState === 'open') { try { tv.files.send(JSON.stringify({ op: 'v', v: version })); direct++; } catch (e) {} }
      if (direct < L.tvs.size || !L.tvs.size) say(L, vMsg(L));
    }
  }

  // ---------- the relays ----------
  // "this computer is here": with the screen's pass, or why it has no place on the plan
  const vMsg = (L, to) => Object.assign({ k: 'v', v: version }, to ? { to } : {}, L.locked ? { locked: L.locked } : { pass: L.pass || '' });
  async function say(L, m) {
    if (!net || !me) return;
    m.f = me.id;
    m.at = Date.now();
    try { await net.publish(L.topic, await C.sealSigned(L.key, L.topic, m, me)); } catch (e) {}
  }
  async function onRelay(topic, bytes) {
    const L = links.get(topic);
    if (!L) return;
    const m = await L.gate(bytes);
    if (!m || !okId(m.f) || (me && m.f === me.id)) return;
    if (m.k === 'hi') say(L, vMsg(L, m.f));
    else if (m.k === 'offer' && typeof m.sdp === 'string' && m.sdp.length < 9000 && typeof m.sid === 'string' && /^[0-9a-f]{4,24}$/.test(m.sid)) await answer(L, m);
    else if (m.k === 'st') seen(L, m.f, m);
  }

  // ---------- one screen ----------
  const gathered = pc => new Promise(res => {
    if (pc.iceGatheringState === 'complete') { res(); return; }
    const done = () => { clearTimeout(t); pc.removeEventListener('icegatheringstatechange', ch); res(); };
    const ch = () => { if (pc.iceGatheringState === 'complete') done(); };
    const t = setTimeout(done, 2500);
    pc.addEventListener('icegatheringstatechange', ch);
  });
  const trim = sdp => { let n = 0; return String(sdp || '').split('\r\n').filter(l => !l.startsWith('a=candidate') || (!/ tcp /i.test(l) && ++n <= 10)).join('\r\n'); };
  async function answer(L, m) {
    const old = L.tvs.get(m.f);
    if (old) { try { old.pc.close(); } catch (e) {} L.tvs.delete(m.f); }
    if (L.locked) { say(L, vMsg(L, m.f)); return; }
    let total = 0;
    for (const x of links.values()) total += x.tvs.size;
    // (a TV that is one too many is told so, in place of nothing at all)
    if (L.tvs.size >= MAX_TVS_LINK) { say(L, { k: 'full', to: m.f, why: 'link', n: MAX_TVS_LINK }); return; }
    if (total >= MAX_TVS) { say(L, { k: 'full', to: m.f, why: 'all', n: MAX_TVS }); return; }
    const pc = new RTCPeerConnection({ iceServers: ICE });
    const tv = { id: m.f, pc, files: null, net: null, proxyAt: [] };
    L.tvs.set(m.f, tv);
    const gone = () => { if (L.tvs.get(m.f) === tv) L.tvs.delete(m.f); try { pc.close(); } catch (e) {} };
    pc.onconnectionstatechange = () => {
      if (pc.connectionState === 'failed' || pc.connectionState === 'closed') gone();
      else if (pc.connectionState === 'disconnected') setTimeout(() => { if (pc.connectionState !== 'connected') gone(); }, 10000);
    };
    pc.ondatachannel = e => {
      const ch = e.channel;
      ch.binaryType = 'arraybuffer';
      if (ch.label === 'files') { tv.files = ch; serve(ch, L, tv, filesAsk); }
      else if (ch.label === 'net') { tv.net = ch; serve(ch, L, tv, netAsk); }
      else ch.close();
    };
    // (no connection within a minute: let it go)
    setTimeout(() => { if (pc.connectionState !== 'connected') gone(); }, 60000);
    try {
      await pc.setRemoteDescription({ type: 'offer', sdp: m.sdp });
      await pc.setLocalDescription(await pc.createAnswer());
      await gathered(pc);
      if (L.tvs.get(m.f) !== tv) return;
      await say(L, { k: 'answer', to: m.f, sid: m.sid, sdp: trim(pc.localDescription.sdp) });
    } catch (e) { gone(); }
  }
  // one question at a time on each channel, answered in order
  function serve(ch, L, tv, handler) {
    let chain = Promise.resolve();
    ch.onmessage = e => {
      if (typeof e.data !== 'string' || e.data.length > 4096) return;
      let m;
      try { m = JSON.parse(e.data); } catch (er) { return; }
      if (!m || typeof m.op !== 'string') return;
      if (m.op === 'ping') { try { ch.send('{"op":"pong"}'); } catch (er) {} return; }
      if (m.op === 'st') { seen(L, tv.id, m); return; }
      chain = chain.then(() => handler(ch, L, tv, m)).catch(() => {});
    };
  }
  const head = (ch, o) => ch.send(JSON.stringify(o));
  const drained = ch => new Promise(res => {
    ch.bufferedAmountLowThreshold = LOW;
    const t = setTimeout(done, 15000);
    function done() { clearTimeout(t); ch.removeEventListener('bufferedamountlow', done); res(); }
    ch.addEventListener('bufferedamountlow', done);
  });
  async function stream(ch, blob) {
    for (let at = 0; at < blob.size; at += CHUNK) {
      if (ch.readyState !== 'open') throw new Error('closed');
      if (ch.bufferedAmount > HIGH) await drained(ch);
      ch.send(await blob.slice(at, at + CHUNK).arrayBuffer());
    }
  }
  async function filesAsk(ch, L, tv, m) {
    const ix = await index();
    const list = listFor(ix, L);
    if (m.op === 'man') {
      if (!list) { head(ch, { op: 'nofile', path: '__man' }); return; }
      const blob = new Blob([JSON.stringify(list)], { type: 'application/json' });
      head(ch, { op: 'file', path: '__man', size: blob.size, type: blob.type });
      await stream(ch, blob);
    } else if (m.op === 'get') {
      // only what this screen's list has
      const path = String(m.path || '');
      if (!list || !okPath(path) || !list.files[path]) { head(ch, { op: 'nofile', path }); return; }
      const r = await (await box()).match(ROOT + whereIs(path, L));
      if (!r) { head(ch, { op: 'nofile', path }); return; }
      const blob = await r.blob();
      head(ch, { op: 'file', path, size: blob.size, type: r.headers.get('Content-Type') || blob.type || '' });
      await stream(ch, blob);
    } else head(ch, { op: 'error' });
  }

  // ---------- reading a website for a screen ----------
  // Only websites on the internet: never this computer or anything else inside your own network (a link could
  // otherwise be used to look around in it). At most 30 a minute per screen, 5 MB each, no cookies.
  function privateHost(h) {
    h = String(h || '').toLowerCase().replace(/^\[|\]$/g, '');
    if (!h || h === 'localhost' || h.endsWith('.localhost') || h.endsWith('.local') || h.endsWith('.lan') || h.endsWith('.home') || h.endsWith('.internal') || h.endsWith('.arpa') || !h.includes('.') && !h.includes(':')) return true;
    const v4 = /^(\d{1,3})\.(\d{1,3})\.(\d{1,3})\.(\d{1,3})$/.exec(h);
    if (v4) {
      const [a, b] = [+v4[1], +v4[2]];
      return a === 0 || a === 10 || a === 127 || (a === 100 && b >= 64 && b <= 127) || (a === 169 && b === 254) || (a === 172 && b >= 16 && b <= 31) || (a === 192 && b === 168) || a >= 224;
    }
    if (h.includes(':')) return h === '::' || h === '::1' || /^f[cd]/.test(h) || /^fe[89ab]/.test(h) || h.startsWith('::ffff:');
    return false;
  }
  async function netAsk(ch, L, tv, m) {
    if (m.op !== 'proxy') { head(ch, { op: 'error' }); return; }
    const t = Date.now();
    tv.proxyAt = tv.proxyAt.filter(x => t - x < 60000);
    let u = null;
    try { u = new URL(String(m.url || '')); } catch (e) {}
    if (!u || !/^https?:$/.test(u.protocol) || u.username || u.password || privateHost(u.hostname) || tv.proxyAt.length >= 30) { head(ch, { op: 'proxied', status: 403, type: 'text/plain', size: 0 }); return; }
    tv.proxyAt.push(t);
    const ac = new AbortController();
    const timer = setTimeout(() => ac.abort(), 15000);
    try {
      const accept = typeof m.accept === 'string' && m.accept.length < 300 ? m.accept : '';
      const r = await fetch(u.href, { credentials: 'omit', cache: 'no-store', redirect: 'follow', signal: ac.signal, headers: accept ? { Accept: accept } : {} });
      // (a redirect into your own network is refused too)
      try { if (privateHost(new URL(r.url).hostname)) throw new Error('private'); } catch (e) { if (e.message === 'private') throw e; }
      if (+r.headers.get('content-length') > PROXY_MAX) throw new Error('too big');
      const blob = await r.blob();
      if (blob.size > PROXY_MAX) throw new Error('too big');
      head(ch, { op: 'proxied', status: r.status, type: (r.headers.get('content-type') || '').slice(0, 120), size: blob.size });
      await stream(ch, blob);
    } catch (e) {
      head(ch, { op: 'proxied', status: 502, type: 'text/plain', size: 0 });
    } finally { clearTimeout(timer); }
  }

  // ---------- which screens are on (for the TV screens page) ----------
  function seen(L, tvId, m) {
    toBg({ op: 'seen', id: L.id, tv: tvId, p: String(m.p || '').slice(0, 40), d: /^\d{2,5}x\d{2,5}$/.test(m.d || '') ? m.d : '', v: +m.v || 0,
      ua: String(m.ua || '').slice(0, 20), direct: !!(L.tvs.get(tvId) && L.tvs.get(tvId).pc.connectionState === 'connected'), at: Date.now() });
  }

  connectBg();
})();

/* ==== end ==== */
  })(shim);
  return { tell: function (m) { if (handler) { try { handler(m); } catch (e) {} } }, onSeen: function (fn) { seen = fn; } };
})();
