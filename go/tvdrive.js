// Blokvane on the phone: newer slideshows from the person's own Google Drive, for a phone that keeps a copy of the TV
// screens (tvpack.js) while the computer has been off.
//
// Blokvane Sync on the computer keeps the slideshows, with their pictures and videos, in the app's own hidden folder of
// the person's Drive, locked with their sync password (the extension's lib/cloud-core.js). This page:
// - is handed a short-lived permission for that folder (the person signs in to Google in their browser, drive.html);
// - opens the sync with the sync password, typed once on this phone (the opened key is kept in this page's own
//   storage in a form that can be used but never read out; the password itself is never kept);
// - reads the slideshows, makes their pieces with the extension's own code (tv-build.js, unchanged), fetches only the
//   pictures and videos this phone does not have yet, and hands the new list to the copy (BVTVPACK.adopt).
// The player, the screens, their links and passes stay as the computer last sent them. Nothing goes to a server of
// Blokvane's, and nothing is ever written to the Drive from here.
var BVTVDRIVE = (function () {
  'use strict';
  const STORE = 'bv-anywhere', ROOT = 'https://bv.invalid/', DB = 'bvgo-tvdrive';
  const td = new TextDecoder();
  let token = null;      // { t, exp }
  let keys = null;       // { id (which sync), aes, mac }
  let job = null;        // { state: reading | files | done | failed, done, total, error, code, same (nothing newer there) }
  let buildP = null, lastAt = 0;
  try { lastAt = +localStorage.getItem('bvgo:tvdrive:at') || 0; } catch (e) {}

  const err = (message, code) => Object.assign(new Error(message), { code });
  const signedIn = () => !!(token && token.exp - Date.now() > 60000);

  // ---------- the opened key, kept so the password is typed once (it can be used here but never read out) ----------
  function idb(mode, fn) {
    return new Promise((res, rej) => {
      let r;
      try { r = indexedDB.open(DB, 1); } catch (e) { rej(e); return; }
      r.onupgradeneeded = () => { if (!r.result.objectStoreNames.contains('k')) r.result.createObjectStore('k'); };
      r.onerror = () => rej(r.error);
      r.onsuccess = () => { const db = r.result; try { const t = db.transaction('k', mode), q = fn(t.objectStore('k')); t.oncomplete = () => { db.close(); res(q ? q.result : undefined); }; t.onerror = t.onabort = () => { db.close(); rej(t.error); }; } catch (e) { db.close(); rej(e); } };
    });
  }
  const ready = (async () => { try { const k = await idb('readonly', s => s.get('keys')); if (k && k.aes && k.mac && typeof k.id === 'string') keys = k; } catch (e) {} })();

  function build() {
    if (window.BV_TV_BUILD) return Promise.resolve(window.BV_TV_BUILD);
    return buildP || (buildP = new Promise((res, rej) => {
      const s = document.createElement('script');
      s.src = 'tv-build.js?v=1';
      s.onload = () => (window.BV_TV_BUILD ? res(window.BV_TV_BUILD) : rej(err('That part of Blokvane did not load.', 'load')));
      s.onerror = () => { buildP = null; rej(err('That part of Blokvane did not load. Check the internet connection.', 'load')); };
      document.head.appendChild(s);
    }));
  }
  async function driveOf() {
    const B = await build();
    // (a permission that stopped working is not asked for again here: the person signs in again from the app)
    return { B, store: B.stores.drive({ token: async fresh => { if (fresh || !signedIn()) { token = null; throw err('Sign in to Google Drive again.', 'auth'); } return token.t; } }) };
  }
  const fail = e => { const code = (e && e.code) || 'error'; if (code === 'auth') token = null; return err(String((e && e.message) || e).slice(0, 200), code); };

  // the permission from the sign-in (drive.html hands it to the app, the app to this page)
  function setToken(t, seconds) {
    if (typeof t !== 'string' || !/^[A-Za-z0-9._~+\/=-]{20,4096}$/.test(t)) return false;
    token = { t, exp: Date.now() + Math.max(60, Math.min(3600, +seconds || 3600)) * 1000 };
    return true;
  }

  // ---------- opening the sync with its password ----------
  async function headOf(store) {
    const raw = await store.get('blokvane-sync.json');
    if (!raw) throw err('There is no Blokvane sync in this Google Drive yet. Turn on Sync in Blokvane on the computer first.', 'nosync');
    try { return JSON.parse(td.decode(raw)); } catch (e) { throw err('This is not a Blokvane sync Blokvane can open.', 'head'); }
  }
  async function open(password) {
    await ready;
    try {
      const { B, store } = await driveOf();
      const head = await headOf(store);
      const k = await B.core.openHead(head, String(password || ''));
      keys = { id: String(head.id || ''), aes: k.aes, mac: k.mac };
      try { await idb('readwrite', s => s.put(keys, 'keys')); } catch (e) {}
      return state();
    } catch (e) { throw fail(e); }
  }
  async function forget() {
    keys = null; token = null; job = null; lastAt = 0;
    try { await idb('readwrite', s => s.delete('keys')); } catch (e) {}
    try { localStorage.removeItem('bvgo:tvdrive:at'); } catch (e) {}
    return state();
  }

  // ---------- reading the slideshows and making the copy fresh ----------
  const readJson = async (cache, path) => { try { const r = await cache.match(ROOT + path); return r ? await r.json() : null; } catch (e) { return null; } };
  async function pull() {
    await ready;
    if (job && (job.state === 'reading' || job.state === 'files')) return state();
    const mine = job = { state: 'reading', done: 0, total: 0, error: '', code: '' };
    (async () => {
      try {
        if (typeof BVTVPACK === 'undefined' || !BVTVPACK.has()) throw err('Save a copy from your computer on this phone first.', 'nocopy');
        if (!keys) throw err('Type your sync password first.', 'password');
        const { B, store } = await driveOf();
        const C = B.core, S = B.sign;
        const head = await headOf(store);
        // (another sync in this Drive than the one this phone opened: the password is asked again)
        if (String(head.id || '') !== keys.id) { keys = null; try { await idb('readwrite', s => s.delete('keys')); } catch (e) {} throw err('Type your sync password again.', 'password'); }
        const sealed = await store.get('shared.bin');
        if (!sealed) throw err('Your sync has no slideshows yet. Open Sync on the computer and press "Sync now".', 'nosync');
        const entries = (await C.openDoc(keys, sealed, 'shared.bin')).entries || {};
        const signage = entries['l/bvSignage'] && entries['l/bvSignage'].v;
        if (!signage || typeof signage !== 'object') throw err('Your sync has no slideshows yet. Open Sync on the computer and press "Sync now".', 'nosync');
        // (the computer handed this phone a copy after it last synced: the phone's copy is the newer one, and stays)
        const old0 = BVTVPACK.list();
        if (old0.from !== 'drive' && +entries['l/bvSignage'].t > 0 && +entries['l/bvSignage'].t < +old0.at) { mine.same = true; lastAt = Date.now(); try { localStorage.setItem('bvgo:tvdrive:at', String(lastAt)); } catch (e) {} mine.state = 'done'; return; }
        // the pictures and videos the sync knows: which file each one is
        const refs = new Map(), metas = [];
        for (const [id, e] of Object.entries(entries)) {
          if (!id.startsWith('i/bvSignage/media/') || !e || !e.v || typeof e.v !== 'object') continue;
          const rec = e.v, b = rec.blob;
          if (typeof rec.id !== 'string' || !b || b.$bv !== 'blob' || typeof b.h !== 'string') continue;
          refs.set(rec.id, b);
          metas.push({ id: rec.id, name: String(rec.name || ''), type: String(rec.type || b.type || ''), size: +rec.size || +b.size || 0 });
        }
        // what the computer's own pieces say and the sync does not carry (it belongs to that computer)
        const cache = await caches.open(STORE);
        const old = BVTVPACK.list();
        let pro = false, live = null;
        const noFrame = new Set(), kept = {};
        for (const sh of old.shows) {
          const w = await readJson(cache, 'w/' + sh.id + '.json');
          if (!w) continue;
          pro = pro || !!w.pro;
          for (const x of w.noFrame || []) noFrame.add(x);
          if (w.live) live = Object.assign({}, w.live, live || {});
          for (const [k, v] of Object.entries(w.store || {})) if (k !== 'bvSignage' && kept[k] === undefined) kept[k] = v;
        }
        B.store = Object.assign({}, kept, { bvSignage: signage }, live ? { bvLive: { id: live.o, qs: live.q || '', tv: { s: live.s, b: live.b, w: live.w } } } : {});
        S.media = { list: async () => metas, get: async () => null };
        const pieces = await S.screens.showPieces({ player: old.player.hash, pro, noFrame: [...noFrame] });
        // only the pictures and videos this phone does not have yet are fetched (each in parts, unlocked here)
        const need = [];
        for (const [name, m] of Object.entries(pieces.media)) {
          const have = old.media[name];
          if (!(have && +have[0] === m.size && await cache.match(ROOT + 'm/' + name))) need.push([name, m]);
        }
        mine.state = 'files'; mine.total = need.length;
        for (const [name, m] of need) {
          const ref = refs.get(m.id), parts = [];
          for (let i = 0; i < Math.max(1, +ref.n || 1); i++) {
            const part = C.partName(ref.h, i);
            const b = await store.get(part);
            if (!b) throw err('A picture or video is missing from your sync. Open Sync on the computer that has it and press "Sync now".', 'missing');
            parts.push(await C.open(keys, b, part));
          }
          await cache.put(ROOT + 'm/' + name, new Response(new Blob(parts, { type: m.type }), { headers: { 'Content-Type': m.type || 'application/octet-stream' } }));
          mine.done++;
        }
        for (const sh of pieces.shows) await cache.put(ROOT + 'w/' + sh.id + '.json', new Response(sh.body, { headers: { 'Content-Type': 'application/json' } }));
        // the new list: the player, the screens, their links and passes stay as the computer sent them
        const files = {};
        for (const [p, x] of Object.entries(old.files)) if (p.startsWith('p/')) files[p] = x;
        for (const [name, m] of Object.entries(pieces.media)) files['m/' + name] = [name + ':' + m.size, m.size];
        for (const sh of pieces.shows) files['w/' + sh.id + '.json'] = [sh.etag, sh.body.length];
        const next = Object.assign({}, old, { at: Date.now(), from: 'drive', files,
          shows: pieces.shows.map(sh => ({ id: sh.id, name: sh.name, slides: sh.slides, scheduled: sh.scheduled, etag: sh.etag, media: sh.media })),
          media: Object.fromEntries(Object.entries(pieces.media).map(([n, m]) => [n, [m.size, m.type]])) });
        if (!(await BVTVPACK.adopt(next))) throw err('The newer slideshows could not be put in this phone\'s copy.', 'error');
        lastAt = Date.now();
        try { localStorage.setItem('bvgo:tvdrive:at', String(lastAt)); } catch (e) {}
        mine.state = 'done';
      } catch (e) { const f = fail(e); mine.state = 'failed'; mine.error = f.message; mine.code = f.code; }
    })();
    return state();
  }

  // ---------- KeyVane: the vault as the sync holds it, for the app's own KeyVane page ----------
  // Only what is still locked with the master password leaves this page: the vault's header and its locked items.
  // The app opens them itself, with the master password typed there; this page never sees that password or an item.
  async function kv() {
    await ready;
    try {
      if (!keys) throw err('Type your sync password first.', 'password');
      const { B, store } = await driveOf();
      const head = await headOf(store);
      if (String(head.id || '') !== keys.id) { keys = null; try { await idb('readwrite', s => s.delete('keys')); } catch (e) {} throw err('Type your sync password again.', 'password'); }
      const sealed = await store.get('shared.bin');
      const entries = sealed ? (await B.core.openDoc(keys, sealed, 'shared.bin')).entries || {} : {};
      const val = k => (entries['l/' + k] && entries['l/' + k].v && typeof entries['l/' + k].v === 'object' ? entries['l/' + k].v : null);
      const vault = val('kvVault'), items = val('kvItems') || {};
      lastAt = Date.now();
      try { localStorage.setItem('bvgo:tvdrive:at', String(lastAt)); } catch (e) {}
      if (!vault) return { vault: null, items: {}, meta: null, at: lastAt };
      const out = { vault, items, meta: val('kvMeta'), at: lastAt };
      // (a vault too big to hand to the app in one piece is said plainly)
      if (JSON.stringify(out).length > 1400000) throw err('This vault is too big for the phone for now.', 'big');
      return out;
    } catch (e) { throw fail(e); }
  }

  const state = () => ({ signedIn: signedIn(), hasKey: !!keys, busy: !!(job && (job.state === 'reading' || job.state === 'files')), step: job ? job.state : '', done: job ? job.done : 0, total: job ? job.total : 0,
    same: !!(job && job.same), error: job && job.state === 'failed' ? job.error : '', code: job && job.state === 'failed' ? job.code : '', at: lastAt });
  return { ready, setToken, open, pull, forget, state, kv };
})();
