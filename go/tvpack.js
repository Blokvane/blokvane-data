// Blokvane on the phone: this phone's own copy of the TV screens, so it can stand in for the computer while that is off.
//
// The computer (Blokvane's extension, bg-live2.js "tvPack") sends the copy straight to this phone, sealed (or, when the
// phone is not near it, through the person's own Google Drive with Blokvane Sync, tvdrive.js): the player,
// every slideshow as the piece a screen's file is made of, their pictures and videos, the screens with their links and
// passes, and the key the TVs believe. It is kept in this page's own storage (the "bv-anywhere" box, the same shape the
// computer keeps), and nowhere else: never on a server.
//
// With the copy, and only while the computer is not answering:
// - this phone gives a screen one of the slideshows (it writes that screen's file the way the computer would);
// - it hands the TVs their files itself, with the extension's own sender, unchanged (tv-host.js);
// - what was changed here is told to the computer as soon as it is back, so both agree again.
// A screen that plays over the Wi-Fi from the computer (no link) can only be changed while the computer is on.
var BVTVPACK = (function () {
  'use strict';
  const STORE = 'bv-anywhere', ROOT = 'https://bv.invalid/', LS = 'bvgo:tvpack';
  const TYPES = { json: 'application/json', js: 'text/javascript', css: 'text/css', html: 'text/html', png: 'image/png', jpg: 'image/jpeg', webp: 'image/webp', svg: 'image/svg+xml',
    gif: 'image/gif', mp4: 'video/mp4', webm: 'video/webm', mp3: 'audio/mpeg', woff2: 'font/woff2', woff: 'font/woff', ttf: 'font/ttf' };
  const okPath = p => typeof p === 'string' && /^(p|m|w)\/[A-Za-z0-9_][A-Za-z0-9_.-]{0,95}(\/[A-Za-z0-9_][A-Za-z0-9_.-]{0,95}){0,5}$/.test(p) && !p.includes('..');
  const okId = id => typeof id === 'string' && /^[A-Za-z0-9_-]{1,40}$/.test(id);
  const startedAt = Date.now();

  // what is remembered between openings: whether a copy is kept, what it has, and what was changed here meanwhile
  // (added: TVs set up here while the computer was off, each with the spare link it was given, until the computer knows)
  let meta = { on: false, at: 0, pc: '', bytes: 0, tags: {}, pending: {}, added: [] };
  try { const m = JSON.parse(localStorage.getItem(LS) || 'null'); if (m && typeof m === 'object') meta = Object.assign(meta, m, { tags: m.tags && typeof m.tags === 'object' ? m.tags : {}, pending: m.pending && typeof m.pending === 'object' ? m.pending : {}, added: Array.isArray(m.added) ? m.added.filter(x => x && x.screen && okId(x.screen.id) && typeof x.s === 'string') : [] }); } catch (e) {}
  const keep = () => { try { localStorage.setItem(LS, JSON.stringify(meta)); } catch (e) {} };

  let manifest = null, job = null, hosting = false, sentCfg = '', hostP = null;
  const seenAt = {};
  const box = () => caches.open(STORE);
  const readJson = async (cache, path) => { try { const r = await cache.match(ROOT + path); return r ? await r.json() : null; } catch (e) { return null; } };
  const sha16 = async text => [...new Uint8Array(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(text)))].map(b => b.toString(16).padStart(2, '0')).join('').slice(0, 16);

  // the list of the copy: only a whole copy has one (it arrives last), so half a copy is never used
  function okManifest(m) {
    return !!(m && m.format === 1 && m.player && typeof m.player.hash === 'string' && m.player.files && typeof m.player.files === 'object' && Array.isArray(m.shows) && Array.isArray(m.screens) &&
      m.media && typeof m.media === 'object' && m.links && typeof m.links === 'object' && m.files && typeof m.files === 'object');
  }
  const ready = (async () => {
    if (!window.caches || !meta.on) return;
    const m = await readJson(await box(), 'pack.json');
    if (okManifest(m)) manifest = m;
  })().catch(() => {});

  // ---------- the copy arrives, one file at a time (in order), the list last ----------
  let chain = Promise.resolve();
  function fileIn(f) {
    chain = chain.then(() => takeFile(f)).catch(() => {});
    return chain;
  }
  // A whole copy's list is taken into use: every file it names has to be here (or the copy that was whole before
  // stays in use), what it no longer names is let go, and the screens' files are made again. True when it was taken.
  // (The computer sends one; so does this phone after reading newer slideshows from the person's own storage.)
  async function adopt(m) {
    if (!okManifest(m)) return false;
    const cache = await box();
    for (const p of Object.keys(m.files)) if (!okPath(p) || !(await cache.match(ROOT + p))) return false;
    await cache.put(ROOT + 'pack.json', new Response(JSON.stringify(m), { headers: { 'Content-Type': 'application/json' } }));
    for (const req of await cache.keys()) { const p = req.url.slice(ROOT.length); if (/^(p|m|w)\//.test(p) && !m.files[p]) await cache.delete(req); }
    manifest = m;
    meta.at = +m.at || Date.now(); meta.pc = String(m.pc || '').slice(0, 40);
    meta.bytes = Object.values(m.files).reduce((n, x) => n + (Array.isArray(x) ? +x[1] || 0 : 0), 0);
    meta.tags = Object.fromEntries(Object.entries(m.files).map(([p, x]) => [p, Array.isArray(x) ? x[0] : x]));
    // (the computer has the last word on everything it was told: what is still waiting here stays on top)
    meta.added = meta.added.filter(a => !m.screens.some(sc => sc && sc.id === a.screen.id));
    keep();
    await compose();
    return true;
  }
  async function takeFile(f) {
    if (!f || !f.meta || !f.blob || !meta.on) return;
    const path = String(f.meta.path || '');
    const cache = await box();
    if (path === 'pack.json') {
      let m = null;
      try { m = JSON.parse(await f.blob.text()); } catch (e) {}
      if (!(await adopt(m)) && job) { job.state = 'failed'; job.why = job.why || 'Some of the files did not arrive on this phone.'; }
      return;
    }
    if (!okPath(path)) return;
    const ext = (path.split('.').pop() || '').toLowerCase();
    await cache.put(ROOT + path, new Response(f.blob, { headers: { 'Content-Type': String(f.meta.type || '') || TYPES[ext] || 'application/octet-stream' } }));
    meta.tags[path] = String(f.meta.tag || '').slice(0, 80);
    keep();
  }

  // the screens and their links: the computer's, and the TVs set up here that the computer does not know yet
  const screensNow = () => [...manifest.screens.filter(sc => sc && okId(sc.id)), ...meta.added.filter(a => !manifest.screens.some(sc => sc && sc.id === a.screen.id)).map(a => a.screen)];
  const linkOf = id => { const a = meta.added.find(x => x.screen.id === id); return manifest.links[id] || (a ? { s: a.s, pass: a.pass || '', locked: '' } : null); };
  // spare links nobody has yet (the computer made one for each free place on the plan)
  const sparesLeft = () => (Array.isArray(manifest.spares) ? manifest.spares : []).filter(sp => sp && typeof sp.s === 'string' && sp.pass && !meta.added.some(a => a.s === sp.s) && !Object.values(manifest.links).some(l => l && l.s === sp.s));

  // ---------- a screen's file, made here the way the computer makes it ----------
  // (a screen as it should play now: what was changed on this phone and not told to the computer yet is on top)
  function effective(sc) {
    const p = meta.pending[sc.id];
    if (!p) return sc;
    return p.schedule ? Object.assign({}, sc, { mode: 'schedule' }) : Object.assign({}, sc, { mode: 'show', show: String(p.show || '') });
  }
  const showsOf = sc => (sc.mode === 'schedule' ? manifest.shows.filter(s => s.scheduled || s.id === sc.fallback) : manifest.shows.filter(s => s.id === sc.show));
  async function compose() {
    if (!manifest) return;
    const cache = await box();
    const prev = (await readJson(cache, 'index.json')) || {};
    const ix = { player: { hash: manifest.player.hash, files: Object.fromEntries(Object.entries(manifest.player.files).map(([p, n]) => [p, [n]])) }, screens: {}, media: manifest.media };
    for (const sc0 of screensNow()) {
      if (!linkOf(sc0.id)) continue;
      const sc = effective(sc0);
      const parts = [];
      for (const sh of showsOf(sc)) { const w = await readJson(cache, 'w/' + sh.id + '.json'); if (w && w.store && w.store.bvSignage) parts.push([sh, w]); }
      if (!parts.length) continue;
      const base = parts[0][1];
      const shows = [], media = {}, noFrame = new Set(), names = new Set();
      let live = null;
      for (const [sh, w] of parts) {
        for (const x of w.store.bvSignage.shows || []) shows.push(x);
        Object.assign(media, w.media || {});
        for (const x of w.noFrame || []) noFrame.add(x);
        for (const n of sh.media || []) names.add(n);
        if (w.live) live = Object.assign({}, w.live, live || {});
      }
      const store = Object.assign({}, base.store, { bvSignage: Object.assign({}, base.store.bvSignage, { shows }) });
      const body = JSON.stringify({ format: 1, pro: !!base.pro, player: base.player, screens: [sc], media, store, noFrame: [...noFrame], live });
      const etag = await sha16(body);
      const old = prev.screens && prev.screens[sc.id];
      if (!(old && old.etag === etag && await cache.match(ROOT + 's/' + sc.id + '.json'))) await cache.put(ROOT + 's/' + sc.id + '.json', new Response(body, { headers: { 'Content-Type': 'application/json' } }));
      ix.screens[sc.id] = { code: sc.code, size: new Blob([body]).size, etag, media: [...names] };
    }
    for (const id of Object.keys(prev.screens || {})) if (!ix.screens[id]) await cache.delete(ROOT + 's/' + id + '.json');
    const same = JSON.stringify([prev.player && prev.player.hash, prev.screens || null, prev.media || null]) === JSON.stringify([ix.player.hash, ix.screens, ix.media]);
    ix.v = same && prev.v ? prev.v : Date.now();
    await cache.put(ROOT + 'index.json', new Response(JSON.stringify(ix), { headers: { 'Content-Type': 'application/json' } }));
    if (!same && hosting && window.BV_TV_HOST) BV_TV_HOST.tell({ op: 'bump' });
  }

  // ---------- handing the TVs their files (only while the computer is not there) ----------
  function loadHost() {
    if (window.BV_TV_HOST) return Promise.resolve(true);
    return hostP || (hostP = new Promise(res => {
      const s = document.createElement('script');
      s.src = 'tv-host.js?v=1';
      s.onload = () => { try { BV_TV_HOST.onSeen(m => { if (m && m.op === 'seen' && okId(m.id)) seenAt[m.id] = Date.now(); }); } catch (e) {} res(!!window.BV_TV_HOST); };
      s.onerror = () => { hostP = null; res(false); };
      document.head.appendChild(s);
    }));
  }
  const canHost = () => !!(meta.on && manifest && manifest.owner && screensNow().some(sc => linkOf(sc.id)) && window.RTCPeerConnection);
  async function hostOn() {
    if (!canHost() || !(await loadHost())) return;
    const links = [];
    for (const sc of screensNow()) { const l = linkOf(sc.id); if (l && typeof l.s === 'string') links.push({ id: sc.id, s: l.s, code: String(sc.code || ''), pass: l.pass || '', locked: l.locked || '' }); }
    const cfg = JSON.stringify(links);
    if (hosting && cfg === sentCfg) return;
    hosting = true; sentCfg = cfg;
    BV_TV_HOST.tell({ op: 'config', owner: manifest.owner, links });
  }
  function hostOff() {
    if (!hosting) return;
    hosting = false; sentCfg = '';
    if (window.BV_TV_HOST) BV_TV_HOST.tell({ op: 'stop' });
  }

  // ---------- with the computer: getting the copy, and telling it what was changed here ----------
  let replaying = false, wasHere = false;
  async function replay(pc) {
    if (replaying || (!Object.keys(meta.pending).length && !meta.added.length)) return;
    replaying = true;
    try {
      // the TVs set up here first: they become the computer's screens, with the link their TV already has
      for (const a of meta.added.slice()) {
        const sc = effective(a.screen);
        try { await pc.ask('screenAdopt', { id: sc.id, s: a.s, name: sc.name, show: sc.show }, { timeout: 20000 }); }
        catch (e) { if (!pc.here()) return; }
        meta.added = meta.added.filter(x => x !== a);
        delete meta.pending[sc.id];
        keep();
      }
      for (const [id, p] of Object.entries(meta.pending)) {
        try { await pc.ask('screenPlay', p.schedule ? { id, schedule: true } : { id, show: p.show }, { timeout: 15000 }); }
        catch (e) { if (!pc.here()) return; }      // (not there after all: kept for the next time. Refused: let go, the computer knows better)
        delete meta.pending[id];
        keep();
      }
    } finally { replaying = false; }
  }
  async function refresh(pc) {
    if (!meta.on || !pc || (job && (job.state === 'building' || job.state === 'sending'))) return;
    const mine = job = { state: 'building', done: 0, total: 0 };
    try {
      const r = await pc.ask('tvPack', { have: meta.tags }, { timeout: 30000 });
      for (let i = 0; i < 1200 && job === mine; i++) {
        const st = await pc.ask('tvPackState', { job: r.job }, { timeout: 15000 }).catch(() => null);
        if (st) { mine.done = +st.done || 0; mine.total = +st.total || 0; if (st.state === 'done' || st.state === 'failed') { await chain; if (st.state === 'failed') mine.why = 'Your computer says: ' + String(st.error || 'it could not send the files').slice(0, 160); if (mine.state !== 'failed') mine.state = st.state; break; } mine.state = 'sending'; }
        else if (!pc.here()) { mine.state = 'failed'; mine.why = 'Your computer stopped answering.'; break; }
        await new Promise(res => setTimeout(res, 1500));
      }
      if (mine.state !== 'done') { mine.state = 'failed'; mine.why = mine.why || 'It took too long.'; }
    } catch (e) { mine.state = 'failed'; mine.why = 'Your computer did not start it: ' + String((e && e.message) || e).slice(0, 160); }
  }
  // called every few seconds (go.js): here: is the computer answering right now?
  let lastRefresh = 0;
  async function tick(pc, here) {
    await ready;
    if (!meta.on) { hostOff(); return; }
    if (here) {
      hostOff();
      if (!wasHere || Object.keys(meta.pending).length || meta.added.length) { const had = meta.added.length; await replay(pc); if (had && !meta.added.length) lastRefresh = 0; }
      // (a fresh copy when the computer comes back, and now and then while it stays)
      if (!wasHere || Date.now() - lastRefresh > 15 * 60000) { lastRefresh = Date.now(); refresh(pc); }
    } else if (Date.now() - startedAt > 15000) {
      // (the computer gets a moment to answer first: two senders at once would only confuse the TVs)
      hostOn();
    }
    wasHere = !!here;
  }

  // ---------- what the app asks while the computer is off ----------
  const has = () => !!(meta.on && manifest);
  async function local(op, arg) {
    await ready;
    if (!has()) return undefined;
    arg = arg && typeof arg === 'object' ? arg : {};
    if (op === 'screens') {
      const t = Date.now();
      return screensNow().slice(0, 60).map(sc0 => {
        const sc = effective(sc0), sh = sc.mode === 'schedule' ? null : manifest.shows.find(x => x.id === sc.show);
        return { id: sc.id, code: String(sc.code || ''), name: String(sc.name || sc.code || '').slice(0, 40), mode: sc.mode === 'schedule' ? 'schedule' : 'show', pick: String(sc.show || ''),
          on: t - (seenAt[sc.id] || 0) < 120000 ? 1 : 0, show: sh ? sh.name : '', slide: 0, slides: sh ? sh.slides : 0, linked: !!linkOf(sc.id) };
      });
    }
    if (op === 'screenShows') return { shows: manifest.shows.map(s => ({ id: s.id, name: s.name, slides: s.slides })), schedule: manifest.shows.some(s => s.scheduled) };
    if (op === 'screenPreview') return { img: '' };
    if (op === 'screenPlay') {
      const sc = screensNow().find(x => x.id === arg.id);
      if (!sc) throw new Error('That screen is gone.');
      if (!linkOf(sc.id)) throw Object.assign(new Error('needs the computer'), { needsPc: true });
      const sh = arg.schedule ? null : manifest.shows.find(x => x.id === arg.show);
      if (!arg.schedule && !sh) throw new Error('That slideshow is gone.');
      if (arg.schedule && !manifest.shows.some(x => x.scheduled)) throw new Error('No slideshow has a schedule yet.');
      meta.pending[sc.id] = arg.schedule ? { schedule: true, at: Date.now() } : { show: sh.id, at: Date.now() };
      keep();
      await compose();
      await hostOn();
      return { show: sh ? sh.name : '', mode: sh ? 'show' : 'schedule', sent: hosting ? true : null };
    }
    if (op === 'screenAdd') return addStart(arg);
    if (op === 'screenAddState') { const j = addJobs.get(String(arg.job || '')); return j ? { state: j.state, id: j.id, error: j.error } : { state: 'failed', id: '', error: 'This phone lost track of that. Try again.' }; }
    throw Object.assign(new Error('needs the computer'), { needsPc: true });
  }

  // ---------- a TV set up from here, with the 6 letters it shows (the same steps as on the computer) ----------
  const addJobs = new Map();
  const uid = () => Math.random().toString(36).slice(2, 9) + Date.now().toString(36).slice(-3);
  function codeFrom(name, taken) {
    let base = String(name || '').toLowerCase().normalize('NFKD').replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '').slice(0, 20).replace(/-+$/, '');
    if (!/^[a-z0-9][a-z0-9-]{0,31}$/.test(base)) base = 'tv';
    if (!taken.includes(base) && base !== 'tv' && base !== 'here') return base;
    for (let i = 2; i < 1000; i++) if (!taken.includes(base + i)) return base + i;
    return 'tv' + Date.now().toString(36).slice(-4);
  }
  async function addStart(arg) {
    const L = window.BVLIVE, C = window.BVWT_CORE;
    if (!L || !C || !manifest.owner) throw Object.assign(new Error('needs the computer'), { needsPc: true });
    const code = String(arg.code || '').toUpperCase().replace(/[^A-Z0-9]/g, '');
    if (code.length !== 6) throw new Error('The TV shows 6 letters. Type all 6.');
    if ([...addJobs.values()].some(j => j.state === 'looking' || j.state === 'sending')) throw new Error('Still setting up the last TV. Wait a moment, then try again.');
    let id = String(arg.id || '');
    if (id) {
      if (!screensNow().some(x => x.id === id)) throw new Error('That screen is gone.');
      if (!linkOf(id)) throw Object.assign(new Error('needs the computer'), { needsPc: true });
    } else {
      const name = String(arg.name || '').replace(/\s+/g, ' ').trim().slice(0, 60);
      if (!name) throw new Error('Give the new screen a name, like Lobby TV.');
      const sp = sparesLeft()[0];
      // (no spare link: the plan has no free place, or the computer could not get a pass for one)
      if (!sp) throw Object.assign(new Error(manifest.free === 0 ? 'no free place' : 'needs the computer'), manifest.free === 0 ? { full: true } : { needsPc: true });
      const first = manifest.shows[0];
      const sc = { id: uid(), code: codeFrom(name, screensNow().map(x => x.code)), name, mode: 'show', show: first ? first.id : '', fallback: '', rotate: 0, sound: false, cursor: false, identify: 0, reload: 0, sync: 0, added: Date.now() };
      meta.added.push({ screen: sc, s: sp.s, pass: sp.pass, at: Date.now() });
      keep();
      id = sc.id;
    }
    const job = C.hex(C.rand(6));
    const J = { state: 'looking', id, error: '' };
    addJobs.set(job, J);
    (async () => {
      let R = null;
      try {
        const hash = '#s1.' + linkOf(id).s + '.' + (await C.newMember(manifest.owner)).id;
        let ok = false;
        R = await L.room({ secret: await L.codeSecret(code, 'tvpair'), label: 'bvtvpair', me: await C.newMember(), name: 'Slideshows', role: 'host', open: true, owner: '', onMsg: m => { if (m && m.k === 'tv-ok') ok = true; } });
        for (let n = 0; n < 20 && !ok; n++) { await R.send({ k: 'tv-link', hash }); await new Promise(r => setTimeout(r, 1500)); }
        if (!ok) throw new Error('No TV answered. Check the 6 letters, and that the TV still shows them (they change every 10 minutes).');
        J.state = 'sending';
        await compose();
        sentCfg = '';
        await hostOn();
        J.state = 'done';
      } catch (e) { J.state = 'failed'; J.error = String(e && e.message || e).slice(0, 200); }
      finally { if (R) { try { R.close(); } catch (e) {} } }
    })();
    return { job, id };
  }

  // ---------- the switch: keep a copy, or not ----------
  const state = () => ({ on: !!meta.on, saved: !!manifest, at: meta.at || 0, pc: meta.pc || '', bytes: meta.bytes || 0, busy: !!(job && (job.state === 'building' || job.state === 'sending')),
    done: job ? job.done : 0, total: job ? job.total : 0, failed: !!(job && job.state === 'failed'), why: job && job.state === 'failed' ? String(job.why || '') : '', hosting, waiting: Object.keys(meta.pending).length + meta.added.length,
    spares: manifest ? sparesLeft().length : 0, full: !!(manifest && manifest.free === 0) });
  async function save(pc) { meta.on = true; keep(); lastRefresh = Date.now(); refresh(pc); return state(); }
  // (a whole copy is about to come through the person's own Google Drive, tvdrive.js: this phone keeps one from now on)
  function begin() { if (!meta.on) { meta.on = true; keep(); } }
  async function size(pc) { const r = await pc.ask('tvPack', { dry: true, have: meta.on ? meta.tags : {} }, { timeout: 30000 }); return { bytes: +r.all || 0, need: +r.bytes || 0 }; }
  async function drop() {
    hostOff();
    meta = { on: false, at: 0, pc: '', bytes: 0, tags: {}, pending: {}, added: [] };
    manifest = null; job = null;
    keep();
    try { await caches.delete(STORE); } catch (e) {}
    return state();
  }

  // (something was changed on the computer from this phone: the copy is made fresh at the next look)
  const touch = () => { lastRefresh = 0; wasHere = false; };
  return { hasJob: id => addJobs.has(String(id || '')), adopt, begin, list: () => (manifest ? JSON.parse(JSON.stringify(manifest)) : null), fileIn, tick, touch, has, local, state, save, size, drop, ready };
})();
