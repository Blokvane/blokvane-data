// Blokvane on the phone: reading a person's sync and making the pieces of their slideshows (go/tvdrive.js uses it).
// MADE BY A TOOL (blokvane-app: tools/make-tv-build.js) from the extension's own files. Do not change it here.
// BV_TV_BUILD.store: what the code finds where it would read Blokvane's storage on a computer (set before it is used).
// BV_TV_BUILD.core and .stores: Blokvane Sync. BV_TV_BUILD.sign: the slideshow code.
var BV_TV_BUILD = (function () {
  var box = { store: {} };
  var pick = function (keys) {
    var o = {};
    if (keys == null) return Object.assign(o, box.store);
    (Array.isArray(keys) ? keys : typeof keys === 'string' ? [keys] : Object.keys(keys)).forEach(function (k) { if (box.store[k] !== undefined) o[k] = box.store[k]; });
    return o;
  };
  var chrome = {
    storage: { local: { get: function (keys) { return Promise.resolve(pick(keys)); }, set: function () { return Promise.resolve(); }, remove: function () { return Promise.resolve(); } },
      session: { get: function () { return Promise.resolve({}); }, set: function () { return Promise.resolve(); } }, onChanged: { addListener: function () {} } },
    runtime: { getURL: function (p) { return p; }, sendMessage: function () { return Promise.resolve({}); }, lastError: null, id: '' }
  };
  var module;
/* ==== blokvane/lib/cloud-core.js, unchanged ==== */
// Blokvane Sync, the core: what is synced, how two computers' changes are combined, and how everything is locked
// before it leaves this computer. Nothing here talks to a service or reads Blokvane's storage: bg-cloud.js does that,
// and lib/cloud-stores.js knows Google Drive, OneDrive and a folder. So this file can be tested on its own.
//
// What the person's own storage holds (every name below is a file in the app's private folder there):
//   blokvane-sync.json   the head. Not secret: which sync this is, and the sync key, locked with the sync password.
//   shared.bin           everything every computer shares (settings, KeyVane, notes, slideshows ...), locked.
//   dev-<computer>.bin   one per computer: what belongs to that computer alone (its phones, friends, TV screens, its
//                        dashboard numbers). It is only read again when a new computer replaces that one.
//   f-<name>-<n>         the pictures, videos and sounds, in parts of 4 MB, locked.
// Locked means AES-256-GCM with the sync key (32 random bytes). The sync key is itself locked with a key made from
// the sync password (PBKDF2, SHA-256, 600 000 rounds). Blokvane's own servers are never part of this.
var BVCloudCore = (() => {
  'use strict';
  const te = new TextEncoder(), td = new TextDecoder();
  const ROUNDS = 600000, PART = 4 * 1024 * 1024;
  const HEAD = 'blokvane-sync.json', SHARED = 'shared.bin';
  const b64 = u8 => { let s = ''; for (let i = 0; i < u8.length; i += 0x8000) s += String.fromCharCode.apply(null, u8.subarray(i, i + 0x8000)); return btoa(s); };
  const unb64 = s => Uint8Array.from(atob(String(s || '')), c => c.charCodeAt(0));
  const hex = buf => [...new Uint8Array(buf)].map(b => b.toString(16).padStart(2, '0')).join('');
  const rand = n => crypto.getRandomValues(new Uint8Array(n));
  const tag = () => hex(rand(6));

  // ---------------------------------------------------------------- what is synced
  // Shared by every computer, with how deep two computers' changes are combined (0: the newest one wins as a whole;
  // 1: its entries are combined; 2: the entries inside those too). Only what was checked to combine safely is here.
  const SHARED_KEYS = {
    settings: 2, custom: 2, paused: 1, aiImagesUser: 1, bvScamTrust: 1,
    kvVault: 0, kvItems: 1, kvMeta: 0, kvInfo: 0, kvSettings: 1,
    bvNotesIdx: 1, bvNotesPrefs: 1,
    bvSignage: 2, bvBooMine: 0,
    bvWatchMe: 0, bvWatchPrefs: 1, bvPlayerPrefs: 1, bvSpeedPrefs: 1, bvShelfSettings: 1
  };
  const SHARED_PREFIX = { 'bvNotes:': 1 };
  // Shared databases (every record is one entry; a record is never combined inside).
  const SHARED_DBS = new Set(['bvSignage', 'bvSignTemplates']);
  // Never leaves this computer: who is signed in and this computer's own id (each computer signs in itself), what
  // can be downloaded again, and what is only for the moment.
  const NEVER_KEYS = new Set(['bvDeviceId', 'bvLic', 'bvEnt', 'bvSyncState', 'kvFails', 'labRestore',
    'bvFixes', 'lastUpdate', 'lastUpdateError', 'securityUpdated', 'securityCount', 'securityVersion', 'updatedCosmetic',
    'breaches', 'breachesUpdated', 'aiHostsList', 'bvRelayList', 'bvRelayHealth', 'bvPrices', 'bvScamHints', 'bvNotice',
    'listRuleCount', 'bvWatchRelays', 'bvMvDiag', 'bvSignPasses', 'bvSignAnySeen', 'testerHosts', 'bvCheckMail',
    // (Scam guard, bg-guard.js: the private timeline of Scam Story Pause, the person's "call first" number and the
    // fact that Second Wave Shield is on stay on the computer they were made on, always; so does what the Check page
    // and the download check can download again)
    'bvStory', 'bvStoryStats', 'bvGuardPerson', 'bvSecondWave', 'bvStoryRules', 'bvOfficial', 'bvWorld', 'bvPages']);
  const NEVER_PREFIX = ['bvCloud', 'bvTab:'];
  // BV-DEV-START store:
  NEVER_KEYS.add('bvDev');   // (the switch for Blokvane's own tests never leaves a computer either)
  // BV-DEV-END
  const NEVER_DBS = new Set(['bvCloud', 'bvBooCache']);
  // Parts of a shared item that stay on each computer (the PIN: a computer is never locked by a PIN set elsewhere).
  const LOCAL_ONLY = { settings: ['pinHash'] };
  // 'shared', 'never', or 'device' (everything else, also what a later version adds: it belongs to this computer
  // and comes back when a new computer replaces it, so nothing new is ever left out or mixed up).
  function classOf(key) {
    if (Object.prototype.hasOwnProperty.call(SHARED_KEYS, key)) return 'shared';
    for (const p of Object.keys(SHARED_PREFIX)) if (key.startsWith(p)) return 'shared';
    if (NEVER_KEYS.has(key) || NEVER_PREFIX.some(p => key.startsWith(p))) return 'never';
    return 'device';
  }
  const dbClassOf = name => SHARED_DBS.has(name) ? 'shared' : NEVER_DBS.has(name) ? 'never' : 'device';
  // entry ids: "l/<key>" (chrome.storage.local) and "i/<database>/<store>/<the record's key, as JSON>"
  function depthOf(id) {
    if (!id.startsWith('l/')) return 0;
    const key = id.slice(2);
    if (Object.prototype.hasOwnProperty.call(SHARED_KEYS, key)) return SHARED_KEYS[key];
    for (const p of Object.keys(SHARED_PREFIX)) if (key.startsWith(p)) return SHARED_PREFIX[p];
    return 0;
  }

  // ---------------------------------------------------------------- the same content always reads the same
  function canon(v) {
    if (v === undefined) return '';
    if (v === null || typeof v !== 'object') return JSON.stringify(v) || 'null';
    if (Array.isArray(v)) return '[' + v.map(x => canon(x === undefined ? null : x)).join(',') + ']';
    return '{' + Object.keys(v).filter(k => v[k] !== undefined).sort().map(k => JSON.stringify(k) + ':' + canon(v[k])).join(',') + '}';
  }

  // ---------------------------------------------------------------- combining two computers' changes
  const isObj = v => !!v && typeof v === 'object' && !Array.isArray(v);
  const isPrim = v => v === null || typeof v !== 'object';
  const pk = v => typeof v + ':' + String(v);
  const hasId = x => isObj(x) && (typeof x.id === 'string' || typeof x.id === 'number');
  const idList = a => Array.isArray(a) && a.every(hasId) && new Set(a.map(x => pk(x.id))).size === a.length;
  // What both computers end up with. base: what they both had the last time they agreed (undefined: nothing, or
  // never). mineWins: whose change counts where both changed the same thing and it can't be combined.
  // Removing something never beats changing it: what one computer removed and the other changed is kept.
  function merge(base, mine, theirs, mineWins, depth) {
    const cm = canon(mine), ct = canon(theirs);
    if (cm === ct) return mine;
    const cb = canon(base);
    if (cm === cb) return theirs;
    if (ct === cb) return mine;
    if (mine === undefined) return theirs;
    if (theirs === undefined) return mine;
    if (depth > 0) {
      if (isObj(mine) && isObj(theirs) && !('$bv' in mine) && !('$bv' in theirs)) {
        const b = isObj(base) ? base : {};
        const [w, o] = mineWins ? [mine, theirs] : [theirs, mine];
        const out = {};
        for (const k of [...Object.keys(w), ...Object.keys(o).filter(k => !(k in w))]) {
          const v = merge(b[k], mine[k], theirs[k], mineWins, depth - 1);
          if (v !== undefined) out[k] = v;
        }
        return out;
      }
      if (Array.isArray(mine) && Array.isArray(theirs)) {
        const b = Array.isArray(base) ? base : [];
        const [w, o] = mineWins ? [mine, theirs] : [theirs, mine];
        if (mine.every(isPrim) && theirs.every(isPrim) && b.every(isPrim)) {
          // a list of plain values: what either added is in, what either removed is out
          const inB = new Set(b.map(pk)), inW = new Set(w.map(pk)), inO = new Set(o.map(pk));
          const seen = new Set(), out = [];
          for (const x of w) { const k = pk(x); if (seen.has(k) || (inB.has(k) && !inO.has(k))) continue; seen.add(k); out.push(x); }
          for (const x of o) { const k = pk(x); if (seen.has(k) || inW.has(k) || inB.has(k)) continue; seen.add(k); out.push(x); }
          return out;
        }
        if (idList(mine) && idList(theirs) && (b.length === 0 || idList(b))) {
          // a list of things with an id (slideshows, notes): each one is combined on its own
          const by = a => new Map(a.map(x => [pk(x.id), x]));
          const bm = by(b), mm = by(mine), tm = by(theirs);
          const out = [];
          for (const k of [...w.map(x => pk(x.id)), ...o.map(x => pk(x.id)).filter(k => !(mineWins ? mm : tm).has(k))]) {
            const v = merge(bm.get(k), mm.get(k), tm.get(k), mineWins, depth - 1);
            if (v !== undefined) out.push(v);
          }
          return out;
        }
      }
    }
    return mineWins ? mine : theirs;
  }

  // KeyVane: a vault's items only open with that vault's key, so two different vaults are never mixed.
  const KV = ['l/kvVault', 'l/kvItems', 'l/kvMeta', 'l/kvInfo'];
  const vaultOf = v => (isObj(v) && +v.created) || 0;

  // All of it. base and remote: { id: { t (when it changed), d (which computer), v } }; local: { id: value };
  // localT(id): when this computer changed it (0: not known); o.prefer: 'remote' or 'local' wins every tie (the
  // first time a computer joins: there is no base then); o.kv: 'remote' or 'local' when the two vaults differ.
  // Gives { entries (what both have now), pull: [ids to change here], push (the service needs the new state),
  // needKv (two different vaults and nobody said which) }.
  function mergeStates(base, local, remote, o = {}) {
    base = base || {}; remote = remote || {};
    const me = o.me || '', now = o.now || Date.now();
    const lt = id => (o.localT && +o.localT(id)) || now;
    const val = (m, id) => (m[id] ? m[id].v : undefined);
    const wins = id => o.prefer ? o.prefer === 'local' : lt(id) >= ((remote[id] && +remote[id].t) || 0);
    const out = {};
    const ids = new Set([...Object.keys(base), ...Object.keys(local), ...Object.keys(remote)]);
    // the vault first
    let kvSide = '';
    const lv = vaultOf(local[KV[0]]), rv = vaultOf(val(remote, KV[0])), bv = vaultOf(val(base, KV[0]));
    if (lv && rv && lv !== rv) {
      if (o.kv === 'local' || o.kv === 'remote') kvSide = o.kv;
      else if (!bv) return { needKv: true };
      else if (lv === bv) kvSide = 'remote';
      else if (rv === bv) kvSide = 'local';
      else kvSide = wins(KV[0]) ? 'local' : 'remote';
    }
    for (const id of ids) {
      let v;
      if (kvSide && KV.includes(id)) v = kvSide === 'local' ? local[id] : val(remote, id);
      else v = merge(val(base, id), local[id], val(remote, id), wins(id), depthOf(id));
      if (v === undefined) continue;
      const r = remote[id];
      out[id] = r && canon(r.v) === canon(v) ? { t: r.t, d: r.d, v: r.v } : { t: canon(local[id]) === canon(v) ? lt(id) : now, d: me, v };
    }
    // the count of notes per website follows the notes themselves
    const idx = {};
    for (const id of Object.keys(out)) if (id.startsWith('l/bvNotes:') && Array.isArray(out[id].v) && out[id].v.length) idx[id.slice(10)] = out[id].v.length;
    const old = out['l/bvNotesIdx'];
    if (Object.keys(idx).length || old) {
      if (!old || canon(old.v) !== canon(idx)) out['l/bvNotesIdx'] = { t: now, d: me, v: idx };
    }
    const pull = [...new Set([...Object.keys(out), ...Object.keys(local)])].filter(id => canon(local[id]) !== canon(out[id] ? out[id].v : undefined));
    const all = new Set([...Object.keys(out), ...Object.keys(remote)]);
    let push = false;
    for (const id of all) if (canon(val(out, id)) !== canon(val(remote, id))) { push = true; break; }
    return { entries: out, pull, push, kvSide };
  }

  // every file a state's values point at: { name of the file: how many parts }
  function filesIn(v, out = {}) {
    if (!v || typeof v !== 'object') return out;
    if (v.$bv === 'blob') { if (v.h) out[v.h] = Math.max(1, +v.n || 1); return out; }
    for (const x of Array.isArray(v) ? v : Object.values(v)) filesIn(x, out);
    return out;
  }
  const partName = (h, i) => 'f-' + h + '-' + i;

  // ---------------------------------------------------------------- the lock
  async function kekOf(password, salt, rounds) {
    const base = await crypto.subtle.importKey('raw', te.encode(String(password)), 'PBKDF2', false, ['deriveKey']);
    return crypto.subtle.deriveKey({ name: 'PBKDF2', hash: 'SHA-256', salt, iterations: rounds }, base, { name: 'AES-GCM', length: 256 }, false, ['encrypt', 'decrypt']);
  }
  async function keysOf(raw) {
    const aes = await crypto.subtle.importKey('raw', raw, 'AES-GCM', false, ['encrypt', 'decrypt']);
    const nm = await crypto.subtle.digest('SHA-256', new Uint8Array([...te.encode('blokvane-sync-names-v1:'), ...raw]));
    const mac = await crypto.subtle.importKey('raw', nm, { name: 'HMAC', hash: 'SHA-256' }, false, ['sign']);
    return { aes, mac };
  }
  async function wrapKey(raw, password, rounds = ROUNDS) {
    const salt = rand(16), iv = rand(12);
    const kek = await kekOf(password, salt, rounds);
    const ct = new Uint8Array(await crypto.subtle.encrypt({ name: 'AES-GCM', iv, additionalData: te.encode('blokvane-sync-key-v1') }, kek, raw));
    return { kdf: { alg: 'PBKDF2-SHA256', rounds, salt: b64(salt) }, key: { iv: b64(iv), ct: b64(ct) } };
  }
  // A new sync: its head (to store) and its keys (to keep on this computer).
  async function makeHead(password, rounds) {
    const raw = rand(32);
    try { return { head: { app: 'Blokvane Sync', v: 1, id: hex(rand(8)), made: new Date().toISOString(), ...(await wrapKey(raw, password, rounds)) }, keys: await keysOf(raw) }; }
    finally { raw.fill(0); }
  }
  function goodHead(h) {
    return !!(h && h.app === 'Blokvane Sync' && h.v === 1 && typeof h.id === 'string' && h.kdf && h.kdf.alg === 'PBKDF2-SHA256' &&
      +h.kdf.rounds >= 100000 && +h.kdf.rounds <= 5000000 && h.key && typeof h.key.iv === 'string' && typeof h.key.ct === 'string');
  }
  async function rawOf(head, password) {
    if (!goodHead(head)) throw Object.assign(new Error('This is not a Blokvane sync Blokvane can open.'), { code: 'head' });
    const kek = await kekOf(password, unb64(head.kdf.salt), +head.kdf.rounds);
    try { return new Uint8Array(await crypto.subtle.decrypt({ name: 'AES-GCM', iv: unb64(head.key.iv), additionalData: te.encode('blokvane-sync-key-v1') }, kek, unb64(head.key.ct))); }
    catch (e) { throw Object.assign(new Error('That sync password is not right.'), { code: 'password' }); }
  }
  // The keys of a sync that is already there, opened with its password.
  async function openHead(head, password) { const raw = await rawOf(head, password); try { return await keysOf(raw); } finally { raw.fill(0); } }
  // A new sync password: the same sync key, locked again (nothing else changes, other computers stay connected).
  async function rewrapHead(head, current, next, rounds) {
    const raw = await rawOf(head, current);
    try { return { ...head, ...(await wrapKey(raw, next, rounds || +head.kdf.rounds)), changed: new Date().toISOString() }; } finally { raw.fill(0); }
  }
  // Bytes locked for one named place (a file locked as one thing can't be put back as another).
  async function seal(keys, bytes, what) {
    const iv = rand(12);
    const ct = new Uint8Array(await crypto.subtle.encrypt({ name: 'AES-GCM', iv, additionalData: te.encode(what) }, keys.aes, bytes));
    const out = new Uint8Array(4 + 12 + ct.length);
    out.set(te.encode('BVS1'), 0); out.set(iv, 4); out.set(ct, 16);
    return out;
  }
  async function open(keys, bytes, what) {
    const u = bytes instanceof Uint8Array ? bytes : new Uint8Array(bytes);
    if (u.length < 32 || td.decode(u.subarray(0, 4)) !== 'BVS1') throw Object.assign(new Error('A synced file is damaged.'), { code: 'damaged' });
    try { return new Uint8Array(await crypto.subtle.decrypt({ name: 'AES-GCM', iv: u.subarray(4, 16), additionalData: te.encode(what) }, keys.aes, u.subarray(16))); }
    catch (e) { throw Object.assign(new Error('A synced file could not be opened with this sync key.'), { code: 'damaged' }); }
  }
  async function pipe(bytes, stream) {
    const r = new Response(new Blob([bytes]).stream().pipeThrough(stream));
    return new Uint8Array(await r.arrayBuffer());
  }
  // a document (JSON), made smaller and locked; and back
  async function sealDoc(keys, obj, what) { return seal(keys, await pipe(te.encode(JSON.stringify(obj)), new CompressionStream('gzip')), what); }
  async function openDoc(keys, bytes, what) { return JSON.parse(td.decode(await pipe(await open(keys, bytes, what), new DecompressionStream('gzip')))); }
  // The name a file is stored under: made from its content with the sync key, so the same picture is stored once,
  // and nobody without the key can tell what it is. digests: the SHA-256 of each 4 MB part.
  async function fileName(keys, digests) {
    const all = new Uint8Array(digests.length * 32);
    digests.forEach((d, i) => all.set(new Uint8Array(d), i * 32));
    return hex(await crypto.subtle.sign('HMAC', keys.mac, all)).slice(0, 40);
  }

  const api = { ROUNDS, PART, HEAD, SHARED, SHARED_KEYS, SHARED_DBS, LOCAL_ONLY, KV, classOf, dbClassOf, depthOf, canon, merge, mergeStates, vaultOf,
    filesIn, partName, makeHead, goodHead, openHead, rewrapHead, seal, open, sealDoc, openDoc, fileName, b64, unb64, hex, tag };
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  return api;
})();

/* ==== end ==== */
/* ==== blokvane/lib/cloud-stores.js, unchanged ==== */
// Blokvane Sync, the places a sync can live: the person's own Google Drive, their own OneDrive, or a folder they
// chose. Each one is the same small set of actions on named files, so the rest of Sync never cares which it is:
//   list()             -> Map(name -> { name, size, rev })   (rev changes whenever the file's content changes)
//   stat(name)         -> { name, size, rev } or null
//   get(name)          -> Uint8Array or null
//   put(name, bytes)   -> { name, size, rev }
//   del(name)
// Google Drive: only the app's own hidden folder ("appDataFolder"), with the permission that reaches nothing else.
// OneDrive: only the app's own folder (Apps > Blokvane), with the permission that reaches nothing else.
// Every file is already locked (lib/cloud-core.js) before it gets here.
var BVCloudStores = (() => {
  'use strict';
  const wait = ms => new Promise(r => setTimeout(r, ms));
  const err = (message, code, extra) => Object.assign(new Error(message), { code }, extra || {});

  // One request to a service, signed with the person's token. A token that stopped working is asked for again once;
  // "slow down" and "try later" are tried again a few times. o.token(fresh) gives the token.
  async function call(o, url, init = {}, tries = 4) {
    let fresh = false;
    for (let i = 0; ; i++) {
      const token = await o.token(fresh);
      let r;
      try { r = await o.fetch(url, { ...init, headers: { ...(init.headers || {}), Authorization: 'Bearer ' + token }, cache: 'no-store', credentials: 'omit' }); }
      catch (e) { if (i + 1 >= tries) throw err('The service could not be reached. Check the internet connection.', 'offline'); await wait(o.pause * (i + 1)); continue; }
      if (r.status === 401 && !fresh) { fresh = true; continue; }
      if (r.status === 401) throw err('The sign-in to the service is not valid any more.', 'auth');
      if ((r.status === 429 || r.status >= 500 || (r.status === 403 && /rateLimit|userRateLimit/i.test(await r.clone().text().catch(() => '')))) && i + 1 < tries) {
        const ra = +r.headers.get('Retry-After');
        await wait(Math.min(60000, ra > 0 ? ra * 1000 : o.pause * 2 ** i));
        continue;
      }
      return r;
    }
  }
  async function fail(r, what) {
    let t = '';
    try { t = (await r.text()).slice(0, 300); } catch (e) {}
    if (r.status === 403 && /storageQuota|quota/i.test(t)) return err('Your storage is full. Free some space there and try again.', 'full');
    if (r.status === 507) return err('Your storage is full. Free some space there and try again.', 'full');
    return err(`${what} did not work (the service answered ${r.status}).`, 'service', { status: r.status, detail: t });
  }

  // ------------------------------------------------------------------ Google Drive
  function drive(o) {
    o = { fetch: (...a) => fetch(...a), pause: 800, api: 'https://www.googleapis.com', ...o };
    const F = 'id,name,size,version,modifiedTime';
    const meta = f => ({ name: f.name, size: +f.size || 0, rev: String(f.version || '') + ':' + String(f.modifiedTime || ''), id: f.id });
    let ids = new Map();
    async function page(q) {
      const out = [];
      let tok = '';
      do {
        const u = `${o.api}/drive/v3/files?spaces=appDataFolder&pageSize=1000&fields=${encodeURIComponent('nextPageToken,files(' + F + ')')}${q ? '&q=' + encodeURIComponent(q) : ''}${tok ? '&pageToken=' + encodeURIComponent(tok) : ''}`;
        const r = await call(o, u);
        if (!r.ok) throw await fail(r, 'Reading your Google Drive');
        const j = await r.json();
        out.push(...(j.files || []));
        tok = j.nextPageToken || '';
      } while (tok);
      return out;
    }
    // (Drive allows two files with one name: the newest counts, the others are removed)
    async function tidy(files) {
      const by = new Map(), extra = [];
      for (const f of files) {
        const old = by.get(f.name);
        if (!old) by.set(f.name, f);
        else if (String(f.modifiedTime) > String(old.modifiedTime)) { extra.push(old); by.set(f.name, f); }
        else extra.push(f);
      }
      for (const f of extra) { try { await call(o, `${o.api}/drive/v3/files/${f.id}`, { method: 'DELETE' }); } catch (e) {} }
      return by;
    }
    async function list() {
      const by = await tidy(await page(''));
      ids = new Map([...by].map(([n, f]) => [n, f.id]));
      return new Map([...by].map(([n, f]) => [n, meta(f)]));
    }
    async function stat(name) {
      const by = await tidy(await page(`name = '${name.replace(/[\\']/g, '\\$&')}'`));
      const f = by.get(name);
      if (f) ids.set(name, f.id); else ids.delete(name);
      return f ? meta(f) : null;
    }
    async function idOf(name) { if (!ids.has(name)) await stat(name); return ids.get(name) || ''; }
    async function get(name) {
      const id = await idOf(name);
      if (!id) return null;
      const r = await call(o, `${o.api}/drive/v3/files/${id}?alt=media`);
      if (r.status === 404) { ids.delete(name); return null; }
      if (!r.ok) throw await fail(r, 'Reading from your Google Drive');
      return new Uint8Array(await r.arrayBuffer());
    }
    async function put(name, bytes) {
      const id = await idOf(name);
      const q = 'fields=' + encodeURIComponent(F);
      // the first request says what the file is; the service answers where to send it; then the file itself
      const r1 = await call(o, `${o.api}/upload/drive/v3/files${id ? '/' + id : ''}?uploadType=resumable&${q}`, {
        method: id ? 'PATCH' : 'POST',
        headers: { 'Content-Type': 'application/json; charset=UTF-8', 'X-Upload-Content-Type': 'application/octet-stream', 'X-Upload-Content-Length': String(bytes.length) },
        body: JSON.stringify(id ? {} : { name, parents: ['appDataFolder'] })
      });
      if (r1.status === 404 && id) { ids.delete(name); return put(name, bytes); }
      if (!r1.ok) throw await fail(r1, 'Saving to your Google Drive');
      const where = r1.headers.get('Location');
      if (!where) throw err('Saving to your Google Drive did not work (no place to send the file to).', 'service');
      const r2 = await call(o, where, { method: 'PUT', headers: { 'Content-Type': 'application/octet-stream' }, body: bytes });
      if (!r2.ok) throw await fail(r2, 'Saving to your Google Drive');
      const f = await r2.json();
      ids.set(name, f.id);
      return meta({ name, ...f });
    }
    async function del(name) {
      const id = await idOf(name);
      if (!id) return;
      const r = await call(o, `${o.api}/drive/v3/files/${id}`, { method: 'DELETE' });
      ids.delete(name);
      if (!r.ok && r.status !== 404) throw await fail(r, 'Removing from your Google Drive');
    }
    async function who() {
      const r = await call(o, `${o.api}/drive/v3/about?fields=${encodeURIComponent('user(emailAddress,displayName)')}`);
      if (!r.ok) throw await fail(r, 'Asking Google Drive who is signed in');
      const u = (await r.json()).user || {};
      return String(u.emailAddress || u.displayName || '').slice(0, 120);
    }
    return { kind: 'drive', list, stat, get, put, del, who };
  }

  // ------------------------------------------------------------------ OneDrive
  function onedrive(o) {
    o = { fetch: (...a) => fetch(...a), pause: 800, api: 'https://graph.microsoft.com/v1.0', ...o };
    const meta = f => ({ name: f.name, size: +f.size || 0, rev: String(f.cTag || f.eTag || '') });
    const SEL = '$select=id,name,size,eTag,cTag,file';
    let root = '';
    // the app's own folder (OneDrive makes it the first time it is asked for)
    async function rootId() {
      if (root) return root;
      const r = await call(o, `${o.api}/me/drive/special/approot?$select=id`);
      if (!r.ok) throw await fail(r, 'Opening your OneDrive');
      root = (await r.json()).id || '';
      if (!root) throw err('Your OneDrive did not say where the Blokvane folder is.', 'service');
      return root;
    }
    const item = async name => `${o.api}/me/drive/items/${await rootId()}:/${encodeURIComponent(name)}`;
    async function list() {
      const out = new Map();
      let u = `${o.api}/me/drive/items/${await rootId()}/children?${SEL}&$top=200`;
      while (u) {
        const r = await call(o, u);
        if (!r.ok) throw await fail(r, 'Reading your OneDrive');
        const j = await r.json();
        for (const f of j.value || []) if (f.file) out.set(f.name, meta(f));
        u = j['@odata.nextLink'] || '';
      }
      return out;
    }
    async function stat(name) {
      const r = await call(o, `${await item(name)}?${SEL}`);
      if (r.status === 404) return null;
      if (!r.ok) throw await fail(r, 'Reading your OneDrive');
      return meta(await r.json());
    }
    async function get(name) {
      const r = await call(o, `${await item(name)}:/content`);
      if (r.status === 404) return null;
      if (!r.ok) throw await fail(r, 'Reading from your OneDrive');
      return new Uint8Array(await r.arrayBuffer());
    }
    async function put(name, bytes) {
      const r = await call(o, `${await item(name)}:/content?${SEL}`, { method: 'PUT', headers: { 'Content-Type': 'application/octet-stream' }, body: bytes });
      if (!r.ok) throw await fail(r, 'Saving to your OneDrive');
      return meta({ name, ...(await r.json()) });
    }
    async function del(name) {
      const r = await call(o, await item(name), { method: 'DELETE' });
      if (!r.ok && r.status !== 404) throw await fail(r, 'Removing from your OneDrive');
    }
    return { kind: 'onedrive', list, stat, get, put, del, who: async () => (o.who ? o.who() : '') };
  }

  // ------------------------------------------------------------------ a folder the person chose
  // dir: the folder's handle (the browser's own "this website may use this folder", given by the person).
  function folder(dir) {
    const meta = (name, f) => ({ name, size: f.size, rev: f.lastModified + ':' + f.size });
    const gone = e => e && (e.name === 'NotFoundError' || e.name === 'TypeMismatchError');
    const denied = e => e && (e.name === 'NotAllowedError' || e.name === 'SecurityError');
    const wrap = e => denied(e) ? err('Blokvane needs your OK to use the sync folder again.', 'click') : gone(e) ? err('The sync folder is not there any more.', 'gone') : e;
    async function list() {
      const out = new Map();
      try { for await (const [name, h] of dir.entries()) { if (h.kind !== 'file') continue; out.set(name, meta(name, await h.getFile())); } }
      catch (e) { throw wrap(e); }
      return out;
    }
    async function stat(name) {
      try { return meta(name, await (await dir.getFileHandle(name)).getFile()); } catch (e) { if (gone(e)) return null; throw wrap(e); }
    }
    async function get(name) {
      try { return new Uint8Array(await (await (await dir.getFileHandle(name)).getFile()).arrayBuffer()); } catch (e) { if (gone(e)) return null; throw wrap(e); }
    }
    async function put(name, bytes) {
      try {
        const h = await dir.getFileHandle(name, { create: true });
        const w = await h.createWritable();
        try { await w.write(bytes); await w.close(); } catch (e) { try { await w.abort(); } catch (e2) {} throw e; }
        return meta(name, await h.getFile());
      } catch (e) {
        if (e && e.name === 'QuotaExceededError') throw err('The sync folder is full. Free some space there and try again.', 'full');
        throw wrap(e);
      }
    }
    async function del(name) { try { await dir.removeEntry(name); } catch (e) { if (!gone(e)) throw wrap(e); } }
    return { kind: 'folder', list, stat, get, put, del, who: async () => dir.name || '' };
  }

  // ------------------------------------------------------------------ in memory (the tests' stand-in for a service)
  function memory(files = new Map()) {
    let n = 0;
    const meta = name => { const f = files.get(name); return f ? { name, size: f.bytes.length, rev: f.rev } : null; };
    return {
      kind: 'memory', files,
      async list() { return new Map([...files.keys()].map(k => [k, meta(k)])); },
      async stat(name) { return meta(name); },
      async get(name) { const f = files.get(name); return f ? f.bytes.slice() : null; },
      async put(name, bytes) { files.set(name, { bytes: Uint8Array.from(bytes), rev: 'r' + (++n) + ':' + Date.now() }); return meta(name); },
      async del(name) { files.delete(name); },
      async who() { return 'memory'; }
    };
  }

  const api = { drive, onedrive, folder, memory, call };
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  return api;
})();

/* ==== end ==== */
/* ==== blokvane/lib/signage-core.js, unchanged ==== */
// Blokvane Signage: the shared parts of the Studio (signage.html) and the Player (signage-play.html).
// Everything is stored on this computer: slideshows in chrome.storage.local, pictures and videos in
// IndexedDB. New content types, widgets and transitions plug in through the registries at the bottom,
// so they can be added later without touching the Studio or the Player.
var BVSign = (() => {
  const KEY = 'bvSignage';
  const VERSION = 1;
  // slides are designed on a 1920 wide canvas (1080 wide for portrait and square screens, so a 1080 x 1920 screen
  // shows text at the size it was made); everything is stored in percent, so any screen works
  const DESIGN_W = 1920;
  const uid = () => Math.random().toString(36).slice(2, 9) + Date.now().toString(36).slice(-3);
  const clamp = (n, a, b) => Math.min(b, Math.max(a, n));
  // (only a number or text is read as a number: a list is not one, and a list deep inside lists could even stop
  // everything while it was turned into text)
  const toNum = v => typeof v === 'number' ? v : typeof v === 'string' ? Number(v) : NaN;
  const num = (v, d, a, b) => { const n = toNum(v); return Number.isFinite(n) ? clamp(n, a, b) : d; };
  const str = (v, d = '', max = 2000) => typeof v === 'string' ? v.slice(0, max) : d;
  const bool = (v, d) => typeof v === 'boolean' ? v : d;
  const color = (v, d = '') => typeof v === 'string' && /^(#[0-9a-f]{3,8}|rgba?\([\d\s.,%]+\)|transparent)$/i.test(v.trim()) ? v.trim() : d;
  const webUrl = v => { try { const u = new URL(String(v || '').trim()); return /^https?:$/.test(u.protocol) && !u.username && !u.password ? u.href : ''; } catch (e) { return ''; } };
  // ---------- a website that is a video ----------
  // A YouTube or Vimeo address plays in that site's own player (made to fill a box, and allowed on TV screens too);
  // a video file plays in a video box of its own. Any other page with a video: Blokvane's helper inside the page shows
  // only its video (on the computer with Blokvane).
  function videoOf(url) {
    let u;
    try { u = new URL(String(url || '')); } catch (e) { return null; }
    const host = u.hostname.toLowerCase().replace(/^(www|m|music)\./, ''), p = u.pathname;
    let id = '';
    if (host === 'youtube.com' || host === 'youtube-nocookie.com') {
      if (p === '/watch') id = u.searchParams.get('v') || '';
      else { const m = /^\/(?:shorts|live|embed|v)\/([\w-]{6,20})/.exec(p); if (m) id = m[1]; }
    } else if (host === 'youtu.be') id = p.slice(1).split('/')[0];
    if (id && /^[\w-]{6,20}$/.test(id)) {
      // (where it starts: 90, 90s or 1m30s)
      const t = String(u.searchParams.get('t') || u.searchParams.get('start') || '');
      const hms = /^(?:(\d+)h)?(?:(\d+)m)?(?:(\d+)s?)?$/.exec(t);
      const start = hms ? (+hms[1] || 0) * 3600 + (+hms[2] || 0) * 60 + (+hms[3] || 0) : 0;
      return { kind: 'youtube', id, start: Math.min(86400, start) };
    }
    if (host === 'vimeo.com' || host === 'player.vimeo.com') { const m = /^\/(?:video\/)?(\d{5,12})(?:\/|$)/.exec(p); if (m) return { kind: 'vimeo', id: m[1] }; }
    if (/\.(mp4|webm|ogv|ogg|mov|m4v)$/i.test(p)) return { kind: 'file' };
    return null;
  }
  // an address that looks like the page of one video ("It's a video" is on by itself for it)
  const VIDEO_SITES = /(^|\.)(dailymotion\.com|dai\.ly|twitch\.tv|tiktok\.com|rumble\.com|streamable\.com|fb\.watch|bitchute\.com|odysee\.com|wistia\.com|loom\.com)$/i;
  function looksVideo(url) {
    if (videoOf(url)) return true;
    try { const u = new URL(String(url || '')); return VIDEO_SITES.test(u.hostname) || /\/(videos?|watch|reels?|clips?|embed|player)(\/|$)/i.test(u.pathname); } catch (e) { return false; }
  }
  // a website item that shows only its video: on by itself for a video's address, unless it was switched off
  const webVideoOn = w => !!w && (w.video === true || (w.video !== false && looksVideo(w.url)));
  // the address a website item's frame opens: a video's own player when it shows only its video (o.still: a still
  // picture, like a slide's thumbnail, where nothing plays)
  function webSrc(w, url, o = {}) {
    const v = webVideoOn(w) ? videoOf(url) : null;
    if (!v || v.kind === 'file') return url;
    const loop = w.loop !== false, sound = !!w.sound, play = o.still ? '0' : '1';
    if (v.kind === 'youtube') {
      const q = new URLSearchParams({ autoplay: play, mute: sound ? '0' : '1', playsinline: '1', controls: '0', rel: '0', iv_load_policy: '3', disablekb: '1', fs: '0' });
      if (loop) { q.set('loop', '1'); q.set('playlist', v.id); }
      if (v.start) q.set('start', String(v.start));
      return `https://www.youtube-nocookie.com/embed/${v.id}?${q}`;
    }
    const q = new URLSearchParams({ autoplay: play, muted: sound ? '0' : '1', loop: loop ? '1' : '0', autopause: '0', dnt: '1', playsinline: '1' });
    return `https://player.vimeo.com/video/${v.id}?${q}`;
  }
  // (only text is kept: a list like ["08:00"] reads as "08:00" to a pattern, but it is not a time)
  const time = (v, d) => typeof v === 'string' && /^([01]\d|2[0-3]):[0-5]\d$/.test(v) ? v : d;
  const date = v => typeof v === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(v) ? v : '';
  // one of a fixed list of names (never a list, and never a name every object has, like "constructor")
  const oneOf = (map, v) => typeof v === 'string' && Object.prototype.hasOwnProperty.call(map, v);

  // ---------- what a slideshow looks like ----------
  const ASPECTS = { '16:9': 16 / 9, '9:16': 9 / 16, '4:3': 4 / 3, '3:4': 3 / 4, '21:9': 21 / 9, '32:9': 32 / 9, '1:1': 1, '4:5': 4 / 5 };
  // the screen shapes, in the order and words the Studio offers them
  const ASPECT_NAMES = [['16:9', 'Wide (TV, monitor)'], ['9:16', 'Standing up (portrait)'], ['4:3', 'Classic 4:3'], ['3:4', 'Classic standing up (3:4)'],
    ['21:9', 'Ultra wide'], ['32:9', 'Super wide (32:9)'], ['1:1', 'Square'], ['4:5', 'Social post (4:5)']];
  const designW = aspect => (oneOf(ASPECTS, aspect) ? ASPECTS[aspect] : 16 / 9) <= 1 ? 1080 : DESIGN_W;
  // the most Blokvane keeps. The Studio says so before anything more is added, and a save that would lose
  // something is refused (nothing is ever dropped without a word)
  const LIMITS = { shows: 100, templates: 200, slides: 200, items: 60, slideRules: 12, rules: 20 };
  const SHOW_DEFAULTS = { transition: 'fade', transitionMs: 700, duration: 15, loop: true, shuffle: false, background: '#000000', aspect: '16:9', fit: 'contain',
    timeBar: false, controls: true, keepLoaded: true, music: '', musicVolume: 0.6 };
  const STYLE_DEFAULTS = { bg: '', radius: 0, border: 0, borderColor: '#ffffff', shadow: false, opacity: 1, pad: 0 };
  // severe weather and emergency feeds a slideshow watches by itself (US weather service, or any CAP alert feed)
  const ALERT_DEFAULTS = { on: false, source: 'nws', lat: 0, lon: 0, label: '', area: '', url: '', min: 'severe', style: 'banner' };

  function newSlide(name) {
    return { id: uid(), name: name || '', duration: 0, enabled: true, transition: '', background: '', items: [], when: { on: false, rules: [] } };
  }
  function newShow(name) {
    return { id: uid(), name: name || 'New slideshow', created: Date.now(), updated: Date.now(), settings: { ...SHOW_DEFAULTS, alerts: { ...ALERT_DEFAULTS } },
      schedule: { enabled: false, rules: [{ kind: 'week', days: [1, 2, 3, 4, 5], start: '08:00', end: '18:00', from: '', until: '' }] }, slides: [newSlide()] };
  }
  function newItem(type, extra = {}) {
    const t = types.get(type);
    const base = { id: uid(), type, x: 20, y: 20, w: 60, h: 60, locked: false, name: '', style: { ...STYLE_DEFAULTS } };
    return { ...base, ...(t && t.defaults ? JSON.parse(JSON.stringify(t.defaults)) : {}), ...extra };
  }

  // ---------- the Studio's tools: frames, filters, drawings and animations (lib/signage-fx.js draws them) ----------
  // Each is only kept when it does something, so a slideshow made before these tools saves exactly as before.
  const pick = (list, v) => typeof v === 'string' && list.includes(v) ? v : '';
  // a picture's frame: a shape it is cut to, a decoration around it, and where the picture sits inside (zoom, pan)
  const FRAME_SHAPES = ['circle', 'rounded', 'arch', 'blob', 'star', 'heart', 'hexagon', 'diamond', 'stamp', 'torn'];
  const FRAME_DECOS = ['polaroid', 'film', 'phone', 'laptop', 'tv', 'gallery', 'tape'];
  function cleanFrame(f) {
    if (!f || typeof f !== 'object' || Array.isArray(f)) return null;
    const out = { shape: pick(FRAME_SHAPES, f.shape), deco: pick(FRAME_DECOS, f.deco), zoom: num(f.zoom, 1, 1, 4), px: num(f.px, 50, 0, 100), py: num(f.py, 50, 0, 100),
      caption: str(f.caption, '', 80), color: color(f.color, '') };
    return out.shape || out.deco || out.zoom !== 1 || out.px !== 50 || out.py !== 50 ? out : null;
  }
  // a picture's or video's filter: a named look and the sliders it set (sepia and fade only come from looks)
  const FILTER_PRESETS = ['vivid', 'warm', 'cool', 'bw', 'sepia', 'fade', 'dramatic', 'vintage', 'noir', 'pop', 'soft', 'bright'];
  const FILTER_DEFAULTS = { bright: 100, contrast: 100, sat: 100, warm: 0, blur: 0, vignette: 0, sepia: 0, fade: 0 };
  function cleanFilter(f) {
    if (!f || typeof f !== 'object' || Array.isArray(f)) return null;
    const out = { preset: pick(FILTER_PRESETS, f.preset), bright: num(f.bright, 100, 0, 200), contrast: num(f.contrast, 100, 0, 200), sat: num(f.sat, 100, 0, 300),
      warm: num(f.warm, 0, -100, 100), blur: num(f.blur, 0, 0, 20), vignette: num(f.vignette, 0, 0, 100), sepia: num(f.sepia, 0, 0, 100), fade: num(f.fade, 0, 0, 100) };
    return out.preset || Object.keys(FILTER_DEFAULTS).some(k => out[k] !== FILTER_DEFAULTS[k]) ? out : null;
  }
  // how an item comes in, goes out before its slide ends, and moves while it is on (times in milliseconds)
  const ANIM = {
    in: ['fade', 'rise', 'drop', 'slide-left', 'slide-right', 'slide-up', 'slide-down', 'pop', 'zoom', 'wipe', 'blur', 'type', 'spin', 'flip', 'bounce'],
    out: ['fade', 'sink', 'lift', 'slide-left', 'slide-right', 'shrink', 'zoom', 'wipe', 'blur'],
    loop: ['bounce', 'pulse', 'float', 'wiggle', 'glow', 'spin', 'breathe']
  };
  function cleanAnim(a) {
    if (!a || typeof a !== 'object' || Array.isArray(a)) return null;
    const out = {};
    const i = pick(ANIM.in, a.in), o = pick(ANIM.out, a.out), l = pick(ANIM.loop, a.loop);
    if (i) Object.assign(out, { in: i, inMs: Math.round(num(a.inMs, 700, 100, 5000)), inDelay: Math.round(num(a.inDelay, 0, 0, 30000)) });
    if (o) Object.assign(out, { out: o, outMs: Math.round(num(a.outMs, 600, 100, 5000)), outEarly: Math.round(num(a.outEarly, 0, 0, 30000)) });
    if (l) Object.assign(out, { loop: l, loopMs: Math.round(num(a.loopMs, 1800, 300, 20000)) });
    return i || o || l ? out : null;
  }
  // a freehand drawing: lines in the item's own box, 0 to 10000 across and down (so it grows with the box)
  const DRAW_TOOLS = ['pen', 'marker', 'highlighter'];
  const DRAW_MAX = { strokes: 300, points: 4000, total: 40000 };
  function cleanDraw(d) {
    const strokes = [];
    let total = 0;
    for (const s of (d && typeof d === 'object' && Array.isArray(d.strokes) ? d.strokes : []).slice(0, DRAW_MAX.strokes)) {
      if (!s || typeof s !== 'object' || !Array.isArray(s.pts)) continue;
      const pts = [];
      for (const v of s.pts.slice(0, DRAW_MAX.points)) {
        if (total + pts.length >= DRAW_MAX.total) break;
        const n = typeof v === 'number' ? v : NaN;
        if (!Number.isFinite(n)) { pts.length = 0; break; }
        pts.push(Math.round(clamp(n, 0, 10000)));
      }
      if (pts.length % 2) pts.pop();
      if (pts.length < 2) continue;
      total += pts.length;
      strokes.push({ tool: pick(DRAW_TOOLS, s.tool) || 'pen', color: color(s.color, '#111827'), size: num(s.size, 6, 1, 120), pts });
    }
    return { strokes };
  }
  // Everything read from storage goes through here, so a damaged or hand-edited save can't break a screen
  function cleanItem(it) {
    if (!it || typeof it !== 'object' || !types.has(it.type)) return null;
    const out = {
      id: str(it.id, uid(), 40) || uid(), type: it.type, name: str(it.name, '', 80), locked: bool(it.locked, false),
      x: num(it.x, 0, -50, 150), y: num(it.y, 0, -50, 150), w: num(it.w, 50, 1, 200), h: num(it.h, 50, 1, 200),
      style: {
        bg: color(it.style && it.style.bg), radius: num(it.style && it.style.radius, 0, 0, 50), border: num(it.style && it.style.border, 0, 0, 40),
        borderColor: color(it.style && it.style.borderColor, '#ffffff'), shadow: bool(it.style && it.style.shadow, false),
        opacity: num(it.style && it.style.opacity, 1, 0, 1), pad: num(it.style && it.style.pad, 0, 0, 30)
      }
    };
    // (hidden in the Layers list, part of a group, and animations: only there when they are used)
    if (it.hidden === true) out.hidden = true;
    if (typeof it.group === 'string' && /^[a-z0-9]{1,24}$/i.test(it.group)) out.group = it.group;
    const anim = cleanAnim(it.anim);
    if (anim) out.anim = anim;
    const t = types.get(it.type);
    if (t.clean) Object.assign(out, t.clean(it));
    return out;
  }
  function cleanWhen(w) {
    return { on: bool(w && w.on, false), rules: (Array.isArray(w && w.rules) ? w.rules : []).slice(0, LIMITS.slideRules).map(cleanRule) };
  }
  function cleanSlide(s) {
    if (!s || typeof s !== 'object') return null;
    const items = (Array.isArray(s.items) ? s.items : []).slice(0, LIMITS.items).map(cleanItem).filter(Boolean);
    // a group is two or more things on the same slide (a group name left on one thing alone is dropped)
    const inGroup = new Map();
    for (const it of items) if (it.group) inGroup.set(it.group, (inGroup.get(it.group) || 0) + 1);
    for (const it of items) if (it.group && inGroup.get(it.group) < 2) delete it.group;
    const out = {
      id: str(s.id, uid(), 40) || uid(), name: str(s.name, '', 80), duration: num(s.duration, 0, -1, 86400), enabled: bool(s.enabled, true),
      transition: transitions.has(s.transition) ? s.transition : '', background: cleanBackground(s.background),
      items,
      when: cleanWhen(s.when)
    };
    // game day: only before kickoff, during the game, at halftime, after it, or when there is no game
    const gm = cleanGame(s.game);
    if (gm.on) out.game = gm;
    // (a slide made for one live app: the slide goes when the app ends)
    if (typeof s.appOf === 'string' && /^[\w-]{1,40}$/.test(s.appOf) && items.some(it => it.id === s.appOf)) out.appOf = s.appOf;
    return out;
  }
  const GAME_PHASES = ['pre', 'live', 'half', 'post', 'none'];
  function cleanGame(g) {
    const states = (Array.isArray(g && g.states) ? g.states : []).filter(x => GAME_PHASES.includes(x));
    return { on: bool(g && g.on, false) && states.length > 0, states: [...new Set(states)] };
  }
  // a background is a color, a gradient made of two colors, or a picture/video from the library
  function cleanBackground(b) {
    if (typeof b === 'string') return color(b);
    if (!b || typeof b !== 'object') return '';
    if (b.type === 'gradient') return { type: 'gradient', a: color(b.a, '#0b1220'), b: color(b.b, '#1e293b'), angle: num(b.angle, 135, 0, 360) };
    if (b.type === 'media' && typeof b.id === 'string') {
      const out = { type: 'media', id: str(b.id, '', 40), fit: b.fit === 'contain' ? 'contain' : 'cover', dim: num(b.dim, 0, 0, 0.9) };
      const f = cleanFilter(b.filter);
      if (f) out.filter = f;
      return out;
    }
    return '';
  }
  const RULE_KINDS = ['week', 'year', 'month', 'nth', 'dates', 'easter', 'hijri', 'chinese', 'hebrew'];
  function cleanRule(r) {
    r = r && typeof r === 'object' ? r : {};
    const kind = RULE_KINDS.includes(r.kind) ? r.kind : 'week';
    const days = (Array.isArray(r.days) ? r.days : []).map(toNum).filter(d => Number.isInteger(d) && d >= 0 && d <= 6);
    const out = { kind, days: [...new Set(days)].sort(), start: time(r.start, '08:00'), end: time(r.end, '18:00'), from: date(r.from), until: date(r.until) };
    // the other kinds keep only what they use (a name like "Sam's birthday" for all of them)
    const label = str(r.label, '', 60);
    if (label) out.label = label;
    if (kind === 'year') Object.assign(out, { month: num(r.month, 1, 1, 12) | 0, day: num(r.day, 1, 1, 31) | 0, span: num(r.span, 1, 1, 60) | 0 });
    else if (kind === 'month') Object.assign(out, { mday: num(r.mday, 1, -1, 31) | 0 || 1, span: num(r.span, 1, 1, 28) | 0 });
    else if (kind === 'nth') Object.assign(out, { month: num(r.month, 1, 0, 12) | 0, nth: [1, 2, 3, 4, 5, -1].includes(+r.nth) ? +r.nth : 1, weekday: num(r.weekday, 0, 0, 6) | 0, offset: num(r.offset, 0, -30, 30) | 0, span: num(r.span, 1, 1, 30) | 0 });
    else if (kind === 'easter') Object.assign(out, { offset: num(r.offset, 0, -60, 60) | 0, span: num(r.span, 1, 1, 30) | 0 });
    else if (kind === 'hijri') Object.assign(out, { hmonth: num(r.hmonth, 1, 1, 12) | 0, hday: num(r.hday, 1, 0, 30) | 0, span: num(r.span, 1, 1, 30) | 0 });
    else if (kind === 'chinese') Object.assign(out, { cmonth: num(r.cmonth, 1, 1, 12) | 0, cday: num(r.cday, 1, 1, 30) | 0, span: num(r.span, 1, 1, 30) | 0 });
    else if (kind === 'hebrew') Object.assign(out, { hname: str(r.hname, 'Nisan', 20), hday: num(r.hday, 1, 1, 30) | 0, span: num(r.span, 1, 1, 30) | 0 });
    return out;
  }
  function cleanAlerts(a) {
    a = a && typeof a === 'object' ? a : {};
    return { on: bool(a.on, false), source: a.source === 'cap' ? 'cap' : 'nws', lat: num(a.lat, 0, -90, 90), lon: num(a.lon, 0, -180, 180), label: str(a.label, '', 120),
      area: typeof a.area === 'string' && /^[A-Z]{2}$/.test(a.area) ? a.area : '', url: webUrl(a.url), min: ['minor', 'moderate', 'severe', 'extreme'].includes(a.min) ? a.min : 'severe',
      style: a.style === 'takeover' ? 'takeover' : 'banner' };
  }
  function cleanShow(sh) {
    if (!sh || typeof sh !== 'object') return null;
    const st = sh.settings || {};
    const settings = {
      transition: transitions.has(st.transition) ? st.transition : SHOW_DEFAULTS.transition, transitionMs: num(st.transitionMs, 700, 0, 5000),
      duration: num(st.duration, 15, 2, 86400), loop: bool(st.loop, true), shuffle: bool(st.shuffle, false), background: color(st.background, '#000000'),
      // (the thin bar under the slides that shows the time left: off unless turned on. It used to be called "progress"
      // and was on by itself, so that setting is not read any more)
      aspect: oneOf(ASPECTS, st.aspect) ? st.aspect : '16:9', fit: st.fit === 'fill' ? 'fill' : 'contain', timeBar: bool(st.timeBar, false), controls: bool(st.controls, true),
      keepLoaded: bool(st.keepLoaded, true), music: str(st.music, '', 40), musicVolume: num(st.musicVolume, 0.6, 0, 1),
      alerts: cleanAlerts(st.alerts), idleBack: num(st.idleBack, 0, 0, 3600)
    };
    const slides = (Array.isArray(sh.slides) ? sh.slides : []).slice(0, LIMITS.slides).map(cleanSlide).filter(Boolean);
    return {
      id: str(sh.id, uid(), 40) || uid(), name: str(sh.name, 'Slideshow', 80) || 'Slideshow', created: num(sh.created, Date.now(), 0, 9e15), updated: num(sh.updated, Date.now(), 0, 9e15),
      settings, schedule: { enabled: bool(sh.schedule && sh.schedule.enabled, false), rules: (Array.isArray(sh.schedule && sh.schedule.rules) ? sh.schedule.rules : []).slice(0, LIMITS.rules).map(cleanRule) },
      slides: slides.length ? slides : [newSlide()]
    };
  }
  function cleanData(d) {
    d = d && typeof d === 'object' ? d : {};
    return {
      version: VERSION,
      shows: (Array.isArray(d.shows) ? d.shows : []).slice(0, LIMITS.shows).map(cleanShow).filter(Boolean),
      templates: (Array.isArray(d.templates) ? d.templates : []).slice(0, LIMITS.templates).map(t => t && typeof t === 'object' ? { id: str(t.id, uid(), 40) || uid(), name: str(t.name, 'My layout', 60), slide: cleanSlide(t.slide) } : null).filter(t => t && t.slide)
    };
  }
  // what a save would lose to the limits above, in plain words ('' when it all fits)
  function overLimit(d) {
    if (!d || typeof d !== 'object') return '';
    const arr = v => Array.isArray(v) ? v : [];
    const shows = arr(d.shows);
    if (shows.length > LIMITS.shows) return `Blokvane keeps up to ${LIMITS.shows} slideshows. Delete one, then try again.`;
    if (arr(d.templates).length > LIMITS.templates) return `Blokvane keeps up to ${LIMITS.templates} templates of your own. Delete one, then try again.`;
    const slideOver = (sl, where) => {
      if (!sl || typeof sl !== 'object') return '';
      if (arr(sl.items).length > LIMITS.items) return `A slide ${where} has more than ${LIMITS.items} things on it. Remove some, then try again.`;
      if (sl.when && arr(sl.when.rules).length > LIMITS.slideRules) return `A slide ${where} has more than ${LIMITS.slideRules} times. Remove some, then try again.`;
      return '';
    };
    for (const sh of shows) {
      if (!sh || typeof sh !== 'object') continue;
      const name = `"${str(sh.name, 'Slideshow', 80) || 'Slideshow'}"`;
      if (arr(sh.slides).length > LIMITS.slides) return `${name} has more than ${LIMITS.slides} slides. Delete some, then try again.`;
      if (sh.schedule && arr(sh.schedule.rules).length > LIMITS.rules) return `The schedule of ${name} has more than ${LIMITS.rules} times. Remove some, then try again.`;
      for (const sl of arr(sh.slides)) { const o = slideOver(sl, 'in ' + name); if (o) return o; }
    }
    for (const t of arr(d.templates)) { const o = t && slideOver(t.slide, `in the template "${str(t.name, 'My layout', 60)}"`); if (o) return o; }
    return '';
  }
  async function load() { return cleanData((await chrome.storage.local.get(KEY))[KEY]); }
  async function save(data) {
    const over = overLimit(data);
    if (over) throw new Error(over);
    await chrome.storage.local.set({ [KEY]: cleanData(data) });
  }
  function onChange(fn) { chrome.storage.onChanged.addListener((c, area) => { if (area === 'local' && c[KEY]) fn(cleanData(c[KEY].newValue)); }); }
  const copy = o => JSON.parse(JSON.stringify(o));
  // a copy with new ids for the slideshow, its slides and their items (duplicating slides, shows and templates).
  // Only those: a picture or video background keeps the id of its file in the library.
  function fresh(o) {
    const c = copy(o);
    const slide = sl => {
      if (!sl || typeof sl !== 'object') return;
      sl.id = uid();
      for (const it of Array.isArray(sl.items) ? sl.items : []) if (it && typeof it === 'object') it.id = uid();
    };
    if (!c || typeof c !== 'object') return c;
    if (Array.isArray(c.slides)) { c.id = uid(); c.slides.forEach(slide); }   // a slideshow
    else if (Array.isArray(c.items)) slide(c);                                // a slide
    else if (c.slide && typeof c.slide === 'object') { c.id = uid(); slide(c.slide); }   // a saved layout
    else if (typeof c.type === 'string') c.id = uid();                        // one item
    return c;
  }

  // ---------- schedules ----------
  // A rule says which days it is on (every week, every year on a date like a birthday, every month, a holiday
  // that moves, or a few dates) and the hours (an end before the start runs past midnight; the same start and end
  // is all day), with optional first and last dates.
  const DAY_NAMES = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];
  const MONTHS = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'];
  const toMin = t => { const [h, m] = (t || '0:0').split(':').map(Number); return h * 60 + m; };
  const ymd = d => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
  const dayAt = (y, m, d) => new Date(y, m, d, 12);
  const addDays = (d, n) => new Date(d.getFullYear(), d.getMonth(), d.getDate() + n, 12);
  const sameDay = (a, b) => a.getFullYear() === b.getFullYear() && a.getMonth() === b.getMonth() && a.getDate() === b.getDate();
  const lastDay = (y, m) => new Date(y, m + 1, 0).getDate();
  function easter(y) {
    const a = y % 19, b = Math.floor(y / 100), c = y % 100, d = Math.floor(b / 4), e = b % 4, f = Math.floor((b + 8) / 25), g = Math.floor((b - f + 1) / 3);
    const h = (19 * a + b - d - g + 15) % 30, i = Math.floor(c / 4), k = c % 4, l = (32 + 2 * e + 2 * i - h - k) % 7, m = Math.floor((a + 11 * h + 22 * l) / 451);
    const month = Math.floor((h + l - 7 * m + 114) / 31), day = ((h + l - 7 * m + 114) % 31) + 1;
    return dayAt(y, month - 1, day);
  }
  // the nth weekday of a month (nth -1 = the last one)
  function nthDay(y, m, nth, wd) {
    if (nth > 0) { const first = new Date(y, m, 1).getDay(); const d = 1 + ((wd - first + 7) % 7) + (nth - 1) * 7; return d <= lastDay(y, m) ? dayAt(y, m, d) : null; }
    const L = lastDay(y, m), lastWd = new Date(y, m, L).getDay();
    return dayAt(y, m, L - ((lastWd - wd + 7) % 7));
  }
  // The first day of the Lunar New Year (the 1st day of the 1st month), 2020 to 2060, from the Hong Kong
  // Observatory's Gregorian-Lunar calendar conversion tables (https://www.hko.gov.hk/en/gts/time/conversion1_text.htm,
  // one file per year, like https://www.hko.gov.hk/en/gts/time/calendar/text/files/T2027e.txt). The browser's own
  // Chinese calendar puts some of them a day off (Feb 7, 2027 instead of Feb 6, and Feb 2, 2030 instead of Feb 3),
  // so these years use the table and only other years ask the browser.
  const LUNAR_NEW_YEAR = new Map(('2020-01-25 2021-02-12 2022-02-01 2023-01-22 2024-02-10 2025-01-29 2026-02-17 2027-02-06 2028-01-26 ' +
    '2029-02-13 2030-02-03 2031-01-23 2032-02-11 2033-01-31 2034-02-19 2035-02-08 2036-01-28 2037-02-15 2038-02-04 2039-01-24 2040-02-12 ' +
    '2041-02-01 2042-01-22 2043-02-10 2044-01-30 2045-02-17 2046-02-06 2047-01-26 2048-02-14 2049-02-02 2050-01-23 2051-02-11 2052-02-01 ' +
    '2053-02-19 2054-02-08 2055-01-28 2056-02-15 2057-02-04 2058-01-24 2059-02-12 2060-02-02').split(' ').map(s => [+s.slice(0, 4), [+s.slice(5, 7) - 1, +s.slice(8, 10)]]));
  // other calendars (Islamic, Chinese and Hebrew holidays) through the browser's own calendars
  const calFmt = new Map();
  function calParts(cal, d) {
    let f = calFmt.get(cal);
    if (!f) { try { f = new Intl.DateTimeFormat('en-u-ca-' + cal, { day: 'numeric', month: cal === 'hebrew' ? 'long' : 'numeric', timeZone: undefined }); } catch (e) { f = null; } calFmt.set(cal, f); }
    if (!f) return null;
    const p = f.formatToParts(d), get = t => (p.find(x => x.type === t) || {}).value || '';
    return { month: get('month'), day: parseInt(get('day'), 10) || 0 };
  }
  // the first day of the time this rule is about, if that is `d`'s own day or some days before it (span)
  function firstDayFor(r, d) {
    const span = r.span || 1;
    for (let back = 0; back < span; back++) {
      const x = addDays(d, -back);
      if (startsOn(r, x)) return x;
    }
    return null;
  }
  // does the rule's day (its first day, for rules that last several days) fall on x?
  function startsOn(r, x) {
    const y = x.getFullYear(), m = x.getMonth(), dd = x.getDate();
    switch (r.kind) {
      case 'year': {
        // the 29th of February is the 28th in other years
        const want = r.month === 2 && r.day === 29 && lastDay(y, 1) === 28 ? 28 : Math.min(r.day, lastDay(y, r.month - 1));
        return m === r.month - 1 && dd === want;
      }
      case 'month': {
        const L = lastDay(y, m);
        return dd === (r.mday === -1 ? L : Math.min(r.mday, L));
      }
      case 'nth': {
        // month 0 = every month; offset moves it (Black Friday is the day after Thanksgiving)
        const base = addDays(x, -(r.offset || 0));
        if (r.month && base.getMonth() !== r.month - 1) return false;
        const n = nthDay(base.getFullYear(), base.getMonth(), r.nth, r.weekday);
        return !!n && sameDay(n, base);
      }
      case 'easter': return sameDay(addDays(easter(y), r.offset || 0), x) || sameDay(addDays(easter(y + 1), r.offset || 0), x) || sameDay(addDays(easter(y - 1), r.offset || 0), x);
      case 'hijri': {
        const p = calParts('islamic-umalqura', x);
        if (!p) return false;
        // day 0: the whole month (Ramadan)
        if (!r.hday) { const prev = calParts('islamic-umalqura', addDays(x, -1)); return +p.month === r.hmonth && (!prev || +prev.month !== r.hmonth); }
        return +p.month === r.hmonth && p.day === r.hday;
      }
      case 'chinese': {
        // the first month from the table (every 1st month has at least 29 days)
        const ny = LUNAR_NEW_YEAR.get(y);
        if (ny && r.cmonth === 1 && r.cday <= 29) return sameDay(addDays(dayAt(y, ny[0], ny[1]), r.cday - 1), x);
        const p = calParts('chinese', x);
        return !!p && parseInt(p.month, 10) === r.cmonth && !/bis/i.test(p.month) && p.day === r.cday;
      }
      case 'hebrew': { const p = calParts('hebrew', x); return !!p && p.month === r.hname && p.day === r.hday; }
      default: return false;
    }
  }
  // is the rule on for the calendar day x (time of day aside)?
  function dayOn(r, x) {
    const s = ymd(x);
    if (r.from && s < r.from) return false;
    if (r.until && s > r.until) return false;
    if (r.kind === 'week') return r.days.includes(x.getDay());
    if (r.kind === 'dates') return !!(r.from || r.until);
    if (r.kind === 'hijri' && !r.hday) { const p = calParts('islamic-umalqura', x); return !!p && +p.month === r.hmonth; }
    return !!firstDayFor(r, x);
  }
  function inRule(rule, d = new Date()) {
    const r = cleanRule(rule);
    const mins = d.getHours() * 60 + d.getMinutes();
    const s = toMin(r.start), e = toMin(r.end);
    if (s === e) return dayOn(r, d);
    if (s < e) return dayOn(r, d) && mins >= s && mins < e;
    // the day before by the calendar (not 24 hours back, which is wrong on the days the clocks change)
    const prev = new Date(d.getFullYear(), d.getMonth(), d.getDate() - 1, 12);
    return (dayOn(r, d) && mins >= s) || (dayOn(r, prev) && mins < e);
  }
  const scheduledNow = (show, d = new Date()) => !!(show && show.schedule && show.schedule.enabled && show.schedule.rules.some(r => inRule(r, d)));
  // the live apps (a poll, Now serving, a phone's camera, a shared tab, a whiteboard): they can run for a set time
  const LIVE_APPS = ['livepoll', 'queue', 'phonecam', 'livetab', 'whiteboard'];
  const isLiveApp = it => !!(it && it.type === 'widget' && it.widget && LIVE_APPS.includes(it.widget.kind));
  // (its "How long it runs": the moment it ends is its setting "ends"; 0 or none: it runs until it's removed)
  const endsOf = it => (isLiveApp(it) && it.widget.cfg && +it.widget.cfg.ends > 0 ? +it.widget.cfg.ends : 0);
  const ended = (it, d = new Date()) => { const e = endsOf(it); return !!e && +d >= e; };
  // a slide made for a live app ends with it
  const slideEnded = (slide, d = new Date()) => !!(slide && slide.appOf && (slide.items || []).some(it => it.id === slide.appOf && ended(it, d)));
  // a slide with its own days only plays on them (a birthday slide on the birthday), and not after its live app ended
  const slideOn = (slide, d = new Date()) => !slideEnded(slide, d) && (!(slide && slide.when && slide.when.on && slide.when.rules.length) || slide.when.rules.some(r => inRule(r, d)));
  // when the time slot that is on now started (the latest start of the rules that are on now)
  function slotStart(rules, d = new Date()) {
    const at = (day, m) => new Date(day.getFullYear(), day.getMonth(), day.getDate(), Math.floor(m / 60), m % 60).getTime();
    let start = 0;
    for (const raw of rules || []) {
      if (!inRule(raw, d)) continue;
      const r = cleanRule(raw), s = toMin(r.start), e = toMin(r.end), mins = d.getHours() * 60 + d.getMinutes();
      const t = s === e ? at(d, 0) : s < e || mins >= s ? at(d, s) : at(new Date(d.getFullYear(), d.getMonth(), d.getDate() - 1, 12), s);
      start = Math.max(start, t);
    }
    return start;
  }
  // the next day a rule is on (for "next: Tuesday, March 3, 2027"), looking up to two years ahead.
  // Today counts while its hours are still to come (a 9 to 10 rule is not "next: today" at 11).
  // A day every year is worked out at once; other rules are looked for day by day. Each answer is kept for the day it
  // was asked on (the Templates window asks for hundreds of them each time it opens).
  const nextKept = new Map();
  function nextDay(rule, from = new Date()) {
    const r = cleanRule(rule);
    let x = dayAt(from.getFullYear(), from.getMonth(), from.getDate());
    const s = toMin(r.start), e = toMin(r.end);
    if (s < e && from.getHours() * 60 + from.getMinutes() >= e) x = addDays(x, 1);
    // (the name of a rule never changes its days)
    const key = ymd(x) + JSON.stringify({ ...r, label: '' });
    if (nextKept.has(key)) { const t = nextKept.get(key); return t ? new Date(t) : null; }
    let found = null;
    if (r.kind === 'year' && !r.from && !r.until) {
      // the first time it is on that ends today or later: last year's (a long span can last into this year), this
      // year's or next year's
      const span = Math.max(1, r.span || 1);
      for (let y = x.getFullYear() - 1; y <= x.getFullYear() + 2 && !found; y++) {
        const want = r.month === 2 && r.day === 29 && lastDay(y, 1) === 28 ? 28 : Math.min(r.day, lastDay(y, r.month - 1));
        const st = dayAt(y, r.month - 1, want);
        if (addDays(st, span - 1) >= x) found = st > x ? st : x;
      }
    } else for (let i = 0; i < 800; i++, x = addDays(x, 1)) if (dayOn(r, x)) { found = x; break; }
    if (nextKept.size > 5000) nextKept.clear();
    nextKept.set(key, found ? found.getTime() : 0);
    return found ? new Date(found.getTime()) : null;
  }
  function fmtTime(t) {
    const [h, m] = t.split(':').map(Number);
    return new Date(2000, 0, 1, h, m).toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' });
  }
  const ORD = ['', 'first', 'second', 'third', 'fourth', 'fifth'];
  const WEEKDAYS = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'];
  function describeDays(r) {
    const span = r.span > 1 ? ` (${r.span} days)` : '';
    switch (r.kind) {
      case 'year': return `Every year on ${MONTHS[r.month - 1]} ${r.day}${span}`;
      case 'month': return `Every month on the ${r.mday === -1 ? 'last day' : ordinal(r.mday)}${span}`;
      case 'nth': {
        // "Every year on the day after the fourth Thursday of November", "Every month on the first Monday"
        const which = `the ${r.nth === -1 ? 'last' : ORD[r.nth]} ${WEEKDAYS[r.weekday]}${r.month ? ' of ' + MONTHS[r.month - 1] : ''}`;
        return `${r.month ? 'Every year' : 'Every month'} ${moved(r.offset, which, 'on ')}${span}`;
      }
      case 'easter': return (r.offset ? moved(r.offset, 'Easter', '').replace(/^./, c => c.toUpperCase()) : 'Easter Sunday') + span;
      case 'hijri': return (r.hday ? `Every year on ${r.hday} ${HIJRI[r.hmonth - 1]}` : `All of ${HIJRI[r.hmonth - 1]}`) + ' (Islamic calendar)' + span;
      case 'chinese': return `Every year on day ${r.cday} of month ${r.cmonth} (Chinese calendar)${span}`;
      case 'hebrew': return `Every year on ${r.hday} ${r.hname} (Hebrew calendar)${span}`;
      case 'dates': return r.from && r.until ? (r.from === r.until ? `On ${r.from}` : `From ${r.from} to ${r.until}`) : r.from ? `From ${r.from}` : r.until ? `Until ${r.until}` : 'Pick the dates';
      default: {
        const d = r.days;
        return d.length === 7 ? 'Every day' : d.join() === '1,2,3,4,5' ? 'Mon to Fri' : d.join() === '0,6' ? 'Weekends' : d.length ? d.map(i => DAY_NAMES[i]).join(', ') : 'No days picked';
      }
    }
  }
  function ordinal(n) { const s = ['th', 'st', 'nd', 'rd'], v = n % 100; return n + (s[(v - 20) % 10] || s[v] || s[0]); }
  // a day moved from another one: "on the day after X", "7 days before X" (on: what goes in front of X itself)
  function moved(offset, what, on) {
    const n = Math.abs(offset || 0), dir = offset > 0 ? 'after' : 'before';
    if (!n) return on + what;
    if (n === 1) return `${on}the day ${dir} ${what}`;
    return `${n} days ${dir} ${what}`;
  }
  const HIJRI = ['Muharram', 'Safar', "Rabi' al-Awwal", "Rabi' al-Thani", 'Jumada al-Awwal', 'Jumada al-Thani', 'Rajab', "Sha'ban", 'Ramadan', 'Shawwal', "Dhu al-Qi'dah", 'Dhu al-Hijjah'];
  function describeRule(rule) {
    const r = cleanRule(rule);
    const hours = r.start === r.end ? 'all day' : `${fmtTime(r.start)} to ${fmtTime(r.end)}`;
    const bounds = r.kind !== 'dates' && (r.from || r.until) ? ` (${r.from ? 'from ' + r.from : ''}${r.from && r.until ? ' ' : ''}${r.until ? 'until ' + r.until : ''})` : '';
    return `${r.label ? r.label + ': ' : ''}${describeDays(r)}, ${hours}${bounds}`;
  }
  // holidays to pick from (the ones that move are worked out each year)
  const HOLIDAYS = [
    ['newyear', "New Year's Day", { kind: 'year', month: 1, day: 1 }],
    ['mlk', 'Martin Luther King Jr. Day', { kind: 'nth', month: 1, nth: 3, weekday: 1 }],
    ['lunar', 'Lunar New Year (3 days)', { kind: 'chinese', cmonth: 1, cday: 1, span: 3 }],
    ['valentine', "Valentine's Day", { kind: 'year', month: 2, day: 14 }],
    ['presidents', "Presidents' Day", { kind: 'nth', month: 2, nth: 3, weekday: 1 }],
    ['stpatrick', "St. Patrick's Day", { kind: 'year', month: 3, day: 17 }],
    ['ramadan', 'Ramadan (the whole month)', { kind: 'hijri', hmonth: 9, hday: 0 }],
    ['eidfitr', 'Eid al-Fitr (3 days)', { kind: 'hijri', hmonth: 10, hday: 1, span: 3 }],
    ['eidadha', 'Eid al-Adha (4 days)', { kind: 'hijri', hmonth: 12, hday: 10, span: 4 }],
    ['hijrinew', 'Islamic New Year', { kind: 'hijri', hmonth: 1, hday: 1 }],
    ['goodfriday', 'Good Friday', { kind: 'easter', offset: -2 }],
    ['easter', 'Easter Sunday', { kind: 'easter', offset: 0 }],
    ['earthday', 'Earth Day', { kind: 'year', month: 4, day: 22 }],
    ['mothers', "Mother's Day (US)", { kind: 'nth', month: 5, nth: 2, weekday: 0 }],
    ['memorial', 'Memorial Day', { kind: 'nth', month: 5, nth: -1, weekday: 1 }],
    ['fathers', "Father's Day (US)", { kind: 'nth', month: 6, nth: 3, weekday: 0 }],
    ['juneteenth', 'Juneteenth', { kind: 'year', month: 6, day: 19 }],
    ['july4', 'Independence Day (US)', { kind: 'year', month: 7, day: 4 }],
    ['labor', 'Labor Day (US)', { kind: 'nth', month: 9, nth: 1, weekday: 1 }],
    ['yomkippur', 'Yom Kippur', { kind: 'hebrew', hname: 'Tishri', hday: 10 }],
    ['halloween', 'Halloween', { kind: 'year', month: 10, day: 31 }],
    ['dayofdead', 'Day of the Dead (2 days)', { kind: 'year', month: 11, day: 1, span: 2 }],
    ['veterans', 'Veterans Day', { kind: 'year', month: 11, day: 11 }],
    ['thanksgiving', 'Thanksgiving (US)', { kind: 'nth', month: 11, nth: 4, weekday: 4 }],
    ['blackfriday', 'Black Friday', { kind: 'nth', month: 11, nth: 4, weekday: 4, offset: 1 }],
    ['cybermonday', 'Cyber Monday', { kind: 'nth', month: 11, nth: 4, weekday: 4, offset: 4 }],
    ['christmasseason', 'Christmas season (December 1 to 26)', { kind: 'year', month: 12, day: 1, span: 26 }],
    ['christmaseve', 'Christmas Eve', { kind: 'year', month: 12, day: 24 }],
    ['christmas', 'Christmas Day', { kind: 'year', month: 12, day: 25 }],
    ['kwanzaa', 'Kwanzaa (7 days)', { kind: 'year', month: 12, day: 26, span: 7 }],
    ['nye', "New Year's Eve", { kind: 'year', month: 12, day: 31 }]
  ].map(([id, name, rule]) => ({ id, name, rule: { ...rule, start: '00:00', end: '00:00' } }));

  // ---------- pictures, videos and music (IndexedDB) ----------
  const media = (() => {
    let dbP = null;
    const open = () => dbP || (dbP = new Promise((res, rej) => {
      const r = indexedDB.open('bvSignage', 1);
      r.onupgradeneeded = () => { if (!r.result.objectStoreNames.contains('media')) r.result.createObjectStore('media', { keyPath: 'id' }); };
      r.onsuccess = () => res(r.result);
      r.onerror = () => { dbP = null; rej(r.error); };
    }));
    async function run(mode, fn) {
      const db = await open();
      return new Promise((res, rej) => {
        const t = db.transaction('media', mode);
        const req = fn(t.objectStore('media'));
        t.oncomplete = () => res(req ? req.result : undefined);
        t.onerror = () => rej(t.error);
        t.onabort = () => rej(t.error || new Error('Saving was stopped.'));
      });
    }
    const urls = new Map();
    // (an animated emoji from Boo Box is an "anim": only Boo Box stickers show it, after checking it)
    const kindOf = type => /^image\//.test(type) ? 'image' : /^video\//.test(type) ? 'video' : /^audio\//.test(type) ? 'audio' : type === 'application/vnd.blokvane.lottie+json' ? 'anim' : '';
    const meta = r => ({ id: r.id, name: r.name, type: r.type, kind: kindOf(r.type), size: r.size, added: r.added, credit: r.credit || null });
    return {
      kindOf,
      // credit: where a free picture came from (its maker, license and page), shown in the library
      async add(file, credit) {
        if (!kindOf(file.type)) throw new Error(`${file.name || 'That file'} is not a picture, video or sound file.`);
        const c = credit && typeof credit === 'object' ? { by: str(credit.by, '', 120), license: str(credit.license, '', 60), link: webUrl(credit.link), source: str(credit.source, '', 60) } : null;
        const rec = { id: uid(), name: String(file.name || 'file').slice(0, 120), type: file.type, size: file.size, added: Date.now(), blob: file, credit: c };
        await run('readwrite', st => st.put(rec));
        return meta(rec);
      },
      async list() { return ((await run('readonly', st => st.getAll())) || []).map(meta).sort((a, b) => b.added - a.added); },
      async get(id) { return run('readonly', st => st.get(String(id || ''))); },
      async remove(id) { const u = urls.get(id); if (u) { URL.revokeObjectURL(u); urls.delete(id); } return run('readwrite', st => st.delete(String(id || ''))); },
      // an address the page can show; made once per file
      async url(id) {
        if (!id) return '';
        if (urls.has(id)) return urls.get(id);
        const r = await this.get(id).catch(() => null);
        if (!r || !r.blob) return '';
        const u = URL.createObjectURL(r.blob);
        urls.set(id, u);
        return u;
      },
      async usage() { try { const e = await navigator.storage.estimate(); return e.usage || 0; } catch (e) { return 0; } }
    };
  })();

  // ---------- built-in layouts (areas in percent, filled in the Studio) ----------
  // shape: which screens they are made for (wide, standing up, or any). An area can be a title bar or a ticker
  // (a hint for the Studio: it suggests text for a title and a scrolling line or the news for a ticker).
  const LAYOUTS = [
    { id: 'full', name: 'Full screen', shape: 'any', areas: [[0, 0, 100, 100]] },
    { id: 'split', name: 'Two halves', shape: 'wide', areas: [[0, 0, 50, 100], [50, 0, 50, 100]] },
    { id: 'split-wide', name: 'Big and small', shape: 'wide', areas: [[0, 0, 66.6, 100], [66.6, 0, 33.4, 100]] },
    { id: 'sidebar-left', name: 'Side panel and main', shape: 'wide', areas: [[28, 0, 72, 100], [0, 0, 28, 100]] },
    { id: 'stack', name: 'Top and bottom', shape: 'any', areas: [[0, 0, 100, 50], [0, 50, 100, 50]] },
    { id: 'ticker', name: 'Main and a ticker', shape: 'wide', areas: [[0, 0, 100, 88], [0, 88, 100, 12, 'ticker']] },
    { id: 'split-ticker', name: 'Two halves and a ticker', shape: 'wide', areas: [[0, 0, 50, 88], [50, 0, 50, 88], [0, 88, 100, 12, 'ticker']] },
    { id: 'ticker-top-split', name: 'Ticker on top and two halves', shape: 'wide', areas: [[0, 12, 50, 88], [50, 12, 50, 88], [0, 0, 100, 12, 'ticker']] },
    { id: 'lbar', name: 'Main, side boxes and a ticker', shape: 'wide', areas: [[0, 0, 74, 88], [74, 0, 26, 44], [74, 44, 26, 44], [0, 88, 100, 12, 'ticker']] },
    { id: 'title-main-ticker', name: 'Title, main and a ticker', shape: 'wide', areas: [[0, 14, 100, 74], [0, 0, 100, 14, 'title'], [0, 88, 100, 12, 'ticker']] },
    { id: 'grid4', name: 'Four boxes', shape: 'any', areas: [[0, 0, 50, 50], [50, 0, 50, 50], [0, 50, 50, 50], [50, 50, 50, 50]] },
    { id: 'grid4-ticker', name: 'Four boxes and a ticker', shape: 'wide', areas: [[0, 0, 50, 44], [50, 0, 50, 44], [0, 44, 50, 44], [50, 44, 50, 44], [0, 88, 100, 12, 'ticker']] },
    { id: 'cols3', name: 'Three columns', shape: 'wide', areas: [[0, 0, 33.33, 100], [33.33, 0, 33.34, 100], [66.67, 0, 33.33, 100]] },
    { id: 'cols3-ticker', name: 'Three columns and a ticker', shape: 'wide', areas: [[0, 0, 33.33, 88], [33.33, 0, 33.34, 88], [66.67, 0, 33.33, 88], [0, 88, 100, 12, 'ticker']] },
    { id: 'menu3', name: 'Menu board: title and three columns', shape: 'wide', areas: [[0, 16, 33.33, 84], [33.33, 16, 33.34, 84], [66.67, 16, 33.33, 84], [0, 0, 100, 16, 'title']] },
    { id: 'main-side', name: 'Main and side panel', shape: 'wide', areas: [[0, 0, 72, 100], [72, 0, 28, 50], [72, 50, 28, 50]] },
    { id: 'main-three', name: 'Big left and three on the right', shape: 'wide', areas: [[0, 0, 66.6, 100], [66.6, 0, 33.4, 33.33], [66.6, 33.33, 33.4, 33.34], [66.6, 66.67, 33.4, 33.33]] },
    { id: 'top-three', name: 'Big top and three below', shape: 'wide', areas: [[0, 0, 100, 62], [0, 62, 33.33, 38], [33.33, 62, 33.34, 38], [66.67, 62, 33.33, 38]] },
    { id: 'header', name: 'Title bar and two boxes', shape: 'wide', areas: [[0, 14, 50, 86], [50, 14, 50, 86], [0, 0, 100, 14, 'title']] },
    { id: 'grid6', name: 'Six boxes', shape: 'wide', areas: [[0, 0, 33.33, 50], [33.33, 0, 33.34, 50], [66.67, 0, 33.33, 50], [0, 50, 33.33, 50], [33.33, 50, 33.34, 50], [66.67, 50, 33.33, 50]] },
    { id: 'grid9', name: 'Nine boxes', shape: 'any', areas: [0, 1, 2].flatMap(r => [0, 1, 2].map(c => [[0, 33.33, 66.67][c], [0, 33.33, 66.67][r], [33.33, 33.34, 33.33][c], [33.33, 33.34, 33.33][r]])) },
    { id: 't-ticker', name: 'Main and a ticker', shape: 'tall', areas: [[0, 0, 100, 92], [0, 92, 100, 8, 'ticker']] },
    { id: 't-ticker-top', name: 'Ticker on top and main', shape: 'tall', areas: [[0, 8, 100, 92], [0, 0, 100, 8, 'ticker']] },
    { id: 't-two-ticker', name: 'Two stacked and a ticker', shape: 'tall', areas: [[0, 0, 100, 46], [0, 46, 100, 46], [0, 92, 100, 8, 'ticker']] },
    { id: 't-three', name: 'Three stacked', shape: 'tall', areas: [[0, 0, 100, 33.33], [0, 33.33, 100, 33.34], [0, 66.67, 100, 33.33]] },
    { id: 't-big-top', name: 'Big top and small bottom', shape: 'tall', areas: [[0, 0, 100, 66.6], [0, 66.6, 100, 33.4]] },
    { id: 't-top-two', name: 'Big top and two below', shape: 'tall', areas: [[0, 0, 100, 60], [0, 60, 50, 40], [50, 60, 50, 40]] },
    { id: 't-title-main', name: 'Title and main', shape: 'tall', areas: [[0, 10, 100, 90], [0, 0, 100, 10, 'title']] },
    { id: 't-header-footer', name: 'Title, main and bottom panel', shape: 'tall', areas: [[0, 10, 100, 65], [0, 75, 100, 25], [0, 0, 100, 10, 'title']] },
    { id: 't-grid4-ticker', name: 'Four boxes and a ticker', shape: 'tall', areas: [[0, 0, 50, 46], [50, 0, 50, 46], [0, 46, 50, 46], [50, 46, 50, 46], [0, 92, 100, 8, 'ticker']] }
  ];
  // a layout of your own: a grid of rows and columns, with a title bar, a ticker and a side panel if you like.
  // The areas always cover the whole slide exactly.
  function customLayout(o = {}) {
    const cols = clamp(Math.round(+o.cols || 2), 1, 6), rows = clamp(Math.round(+o.rows || 1), 1, 6);
    const titleH = o.title ? clamp(+o.titleH || 14, 5, 30) : 0;
    const tickH = o.ticker === 'top' || o.ticker === 'bottom' ? clamp(+o.tickerH || 12, 5, 25) : 0;
    const sideW = o.side === 'left' || o.side === 'right' ? clamp(+o.sideW || 26, 10, 50) : 0;
    const r2 = n => Math.round(n * 100) / 100;
    let top = titleH + (o.ticker === 'top' ? tickH : 0);
    const bottom = 100 - (o.ticker === 'bottom' ? tickH : 0);
    const left = o.side === 'left' ? sideW : 0, right = 100 - (o.side === 'right' ? sideW : 0);
    const cut = (a, b, n) => Array.from({ length: n + 1 }, (_, i) => r2(a + (b - a) * i / n));
    const xs = cut(left, right, cols), ys = cut(top, bottom, rows);
    const areas = [];
    const big = !!o.big && cols >= 2 && rows >= 2;
    for (let r = 0; r < rows; r++) for (let c = 0; c < cols; c++) {
      if (big && r < 2 && c < 2) { if (r === 0 && c === 0) areas.push([xs[0], ys[0], r2(xs[2] - xs[0]), r2(ys[2] - ys[0])]); continue; }
      areas.push([xs[c], ys[r], r2(xs[c + 1] - xs[c]), r2(ys[r + 1] - ys[r])]);
    }
    if (sideW) areas.push([o.side === 'left' ? 0 : right, top, sideW, r2(bottom - top)]);
    if (titleH) areas.push([0, 0, 100, titleH, 'title']);
    if (tickH) areas.push([0, o.ticker === 'top' ? titleH : bottom, 100, tickH, 'ticker']);
    return areas;
  }
  // empty areas are "zones": the Studio asks what goes in each one
  function slideFromAreas(areas, gap = 0) {
    const s = newSlide();
    s.items = areas.map(([x, y, w, h, hint]) => newItem('zone', { x: x + gap / 2, y: y + gap / 2, w: Math.max(1, w - gap), h: Math.max(1, h - gap), zone: { hint: hint || '' } }));
    return s;
  }
  function slideFromLayout(id, gap = 0) {
    const l = LAYOUTS.find(x => x.id === id) || LAYOUTS[0];
    return slideFromAreas(l.areas, gap);
  }

  // ---------- registries ----------
  // content types: { type, name, defaults, clean(item) -> type fields, render(box, item, ctx) -> controller }
  // a controller can have show(), hide(), update(item), destroy() and duration() (seconds, for "until the video ends").
  // The built-in types know how to check their own settings here; signage-items.js adds how they look.
  // A widget's settings: words, numbers, switches and lists of words, and groups of those two levels deep
  // (like the look for each kind of weather), with a limit on how much there can be in all (entries, and
  // 256 KB of words, so a hand-made file can't fill the computer).
  // Settings that are colors keep only real colors (nothing that could load a file from the internet).
  const COLOR_KEYS = new Set(['cText', 'cText2', 'cPanel', 'cTile', 'cAccent', 'bgColor', 'bgColor2', 'stripBg', 'qrDark', 'qrLight',
    'fill', 'fill2', 'lineColor', 'color', 'accent', 'c1', 'c2', 'c3', 'paperColor', 'holdColor', 'ink']);
  const CFG_CHARS = 256 * 1024;
  function cleanCfg(c, depth = 0, budget = { n: 0, chars: 0 }) {
    const out = {};
    if (!c || typeof c !== 'object' || Array.isArray(c)) return out;
    budget.chars = budget.chars || 0;
    const words = (s, max) => { const t = s.slice(0, Math.max(0, Math.min(max, CFG_CHARS - budget.chars))); budget.chars += t.length; return t; };
    for (const [k, v] of Object.entries(c).slice(0, 80)) {
      if (++budget.n > 1200 || budget.chars >= CFG_CHARS) break;
      if (!/^[a-zA-Z][\w]{0,30}$/.test(k)) continue;
      if (COLOR_KEYS.has(k)) { if (v === '') out[k] = ''; else if (color(v)) out[k] = color(v); continue; }
      if (typeof v === 'string') out[k] = words(v, 12000);
      else if (typeof v === 'number' && Number.isFinite(v)) out[k] = v;
      else if (typeof v === 'boolean') out[k] = v;
      else if (Array.isArray(v)) {
        const list = [];
        for (const x of v) { if (list.length >= 200 || budget.chars >= CFG_CHARS) break; if (typeof x === 'string') list.push(words(x, 600)); }
        out[k] = list;
      }
      else if (v && typeof v === 'object' && depth < 2) out[k] = cleanCfg(v, depth + 1, budget);
    }
    return out;
  }
  const HINTS = ['ticker', 'title'];
  const types = new Map(Object.entries({
    zone: { type: 'zone', name: 'Empty area', defaults: { zone: { hint: '' } }, clean: it => ({ zone: { hint: HINTS.includes(it.zone && it.zone.hint) ? it.zone.hint : '' } }) },
    web: { type: 'web', name: 'Website', defaults: { web: { url: '', zoom: 1, refreshMin: 0, interact: false, scroll: 0, scrollPause: 4, hide: '', steps: '', urls: '', rotateSec: 30, dark: false } },
      clean: it => {
        const w = it.web || {};
        const out = { url: webUrl(w.url), zoom: num(w.zoom, 1, 0.25, 4), refreshMin: num(w.refreshMin, 0, 0, 1440), interact: bool(w.interact, false),
          scroll: num(w.scroll, 0, 0, 10), scrollPause: num(w.scrollPause, 4, 0, 120), hide: str(w.hide, '', 2000), steps: str(w.steps, '', 4000),
          urls: str(w.urls, '', 4000), rotateSec: num(w.rotateSec, 30, 5, 86400), dark: bool(w.dark, false) };
        // a video: shows only its video (left out: on by itself for a video's address), plays again and again (left
        // out: yes), fills the box or shows all of it (left out: fills it), with its sound (left out: without)
        if (typeof w.video === 'boolean') out.video = w.video;
        if (w.loop === false) out.loop = false;
        if (w.fit === 'contain') out.fit = 'contain';
        if (w.sound === true) out.sound = true;
        return { web: out };
      } },
    snip: { type: 'snip', name: 'Part of a website', defaults: { snip: { url: '', mode: 'element', selector: '', rect: { x: 0, y: 0, w: 800, h: 600 }, vw: 1280, vh: 800, refreshMin: 0, fit: 'contain', title: '' } },
      clean: it => {
        const w = it.snip || {}, r = w.rect || {};
        const out = { url: webUrl(w.url), mode: w.mode === 'region' ? 'region' : 'element', selector: str(w.selector, '', 1500), title: str(w.title, '', 120),
          rect: { x: num(r.x, 0, 0, 100000), y: num(r.y, 0, 0, 1000000), w: num(r.w, 800, 20, 20000), h: num(r.h, 600, 20, 20000) },
          vw: num(w.vw, 1280, 320, 7680), vh: num(w.vh, 800, 240, 4320), refreshMin: num(w.refreshMin, 0, 0, 1440), fit: w.fit === 'cover' ? 'cover' : 'contain' };
        // (where the page was scrolled when the part was picked: only kept when it is known)
        const sc = w.scroll;
        if (sc && typeof sc === 'object' && !Array.isArray(sc)) out.scroll = { x: num(sc.x, 0, 0, 100000), y: num(sc.y, 0, 0, 1000000) };
        return { snip: out };
      } },
    media: { type: 'media', name: 'Picture or video', defaults: { media: { id: '', fit: 'cover', loop: true, muted: true, volume: 1, restart: true } },
      clean: it => {
        const m = it.media || {};
        const out = { id: str(m.id, '', 40), fit: ['cover', 'contain', 'fill'].includes(m.fit) ? m.fit : 'cover', loop: bool(m.loop, true), muted: bool(m.muted, true), volume: num(m.volume, 1, 0, 1), restart: bool(m.restart, true) };
        const frame = cleanFrame(m.frame), filter = cleanFilter(m.filter);
        if (frame) out.frame = frame;
        if (filter) out.filter = filter;
        return { media: out };
      } },
    // a freehand drawing (the Draw tool)
    draw: { type: 'draw', name: 'Drawing', defaults: { draw: { strokes: [] } }, clean: it => ({ draw: cleanDraw(it.draw) }) },
    widget: { type: 'widget', name: 'Widget', defaults: { widget: { kind: 'clock', cfg: {} } },
      clean: it => { const w = it.widget || {}; return { widget: { kind: str(w.kind, 'clock', 40), cfg: cleanCfg(w.cfg) } }; } }
  }));
  // widgets: { kind, name, icon, defaults, fields: [...], render(el, cfg, ctx) -> controller }
  const widgets = new Map();
  // transitions: name -> label (the Player has the matching animations)
  const transitions = new Map([['none', 'None'], ['fade', 'Fade'], ['slide-left', 'Slide left'], ['slide-up', 'Slide up'], ['zoom', 'Zoom'],
    ['blur', 'Blur'], ['flip', 'Flip'], ['wipe', 'Wipe'], ['cube', 'Turn']]);
  const FONTS = { system: 'system-ui, -apple-system, "Segoe UI", sans-serif', serif: 'Georgia, "Iowan Old Style", "Palatino Linotype", serif',
    mono: 'ui-monospace, "Cascadia Mono", Consolas, monospace', rounded: '"Segoe UI Variable Display", "SF Pro Rounded", system-ui, sans-serif',
    condensed: 'Bahnschrift, "Arial Narrow", "Roboto Condensed", sans-serif', slab: 'Rockwell, "Roboto Slab", Georgia, serif',
    display: '"Segoe UI Variable Display", "SF Pro Display", "Segoe UI", system-ui, sans-serif', elegant: '"Palatino Linotype", "Book Antiqua", Palatino, Georgia, serif',
    hand: '"Segoe Print", "Bradley Hand", "Comic Sans MS", cursive', poster: 'Impact, "Arial Black", "Haettenschweiler", sans-serif' };

  return {
    KEY, VERSION, DESIGN_W, designW, ASPECTS, ASPECT_NAMES, LIMITS, overLimit, SHOW_DEFAULTS, STYLE_DEFAULTS, ALERT_DEFAULTS, LAYOUTS, FONTS, DAY_NAMES, MONTHS, WEEKDAYS, HIJRI, HOLIDAYS, RULE_KINDS, GAME_PHASES, cleanGame,
    FRAME_SHAPES, FRAME_DECOS, FILTER_PRESETS, FILTER_DEFAULTS, ANIM, DRAW_TOOLS, DRAW_MAX, cleanFrame, cleanFilter, cleanAnim, cleanDraw,
    uid, clamp, num, str, bool, color, webUrl, videoOf, looksVideo, webVideoOn, webSrc, copy, fresh, cleanCfg,
    newShow, newSlide, newItem, slideFromLayout, slideFromAreas, customLayout, cleanShow, cleanSlide, cleanItem, cleanData, cleanBackground, cleanRule, cleanWhen, cleanAlerts,
    load, save, onChange, inRule, scheduledNow, slideOn, slotStart, nextDay, describeRule, fmtTime, easter, media, LIVE_APPS, isLiveApp, ended, endsOf, slideEnded,
    types, widgets, transitions,
    // a new content type, or how a built-in one looks (its own checks above stay unless the new one brings its own)
    registerType: def => types.set(def.type, { ...(types.get(def.type) || {}), ...def }),
    registerWidget: def => widgets.set(def.kind, def)
  };
})();
if (typeof module !== 'undefined') module.exports = BVSign;

/* ==== end ==== */
/* ==== blokvane/lib/signage-screens.js, unchanged ==== */
// Blokvane Signage: TV screens on your network. Blokvane Screens, a small Windows program (screens/blokvane-screens.cmd.txt),
// runs on this computer. Blokvane sends it the slideshows, their pictures and videos, and the player page; each TV opens
// a short address like http://192.168.1.20/lobby and plays from there, and hears about changes within a moment.
// Nothing goes to the internet or to Blokvane: only to that program, on this same computer.
// Used by the Studio (the TV screens page, and sending changes) and by the Player (a "Now serving" step).
// TV screens anywhere: a screen can also have a private link that plays on any TV or web browser, anywhere, with no
// program and no Blokvane server. For those, this keeps copies of what each one plays in Blokvane's own storage (the
// "bv-anywhere" box) and Blokvane's hidden page sends them on (bg-screens.js, screens-host.js, and the TV page in the
// blokvane-data repo, tv/).
(() => {
  const B = BVSign;
  const KEY = 'bvSignScreens';
  const FRAME_KEY = 'bvSignFrameCheck';
  const PORTS = [80, 8787, 8788, 8789, 8790, 8791];
  // names a screen can't have: they are folders and pages of Blokvane Screens itself
  // (and "here": game day's name for this computer)
  const RESERVED = new Set(['api', 'proxy', 'lib', 'fonts', 'icons', 'm', 'd', 'screens', 'screen', 'index', 'player', 'art', 'static', 'assets', 'favicon', 'here']);
  const ROTATIONS = [0, 90, 180, 270];
  const SHARED_KEYS = ['bvSignAlert', 'bvSignQueue', 'bvSignHere', 'bvSignGameDay'];
  const MIME_EXT = { 'image/jpeg': 'jpg', 'image/png': 'png', 'image/gif': 'gif', 'image/webp': 'webp', 'image/avif': 'avif', 'image/svg+xml': 'svg', 'image/bmp': 'bmp',
    'video/mp4': 'mp4', 'video/webm': 'webm', 'video/quicktime': 'mov', 'video/ogg': 'ogv', 'video/x-m4v': 'm4v', 'audio/mpeg': 'mp3', 'audio/mp3': 'mp3', 'audio/mp4': 'm4a',
    'audio/x-m4a': 'm4a', 'audio/aac': 'aac', 'audio/ogg': 'ogg', 'audio/wav': 'wav', 'audio/x-wav': 'wav', 'audio/wave': 'wav', 'audio/flac': 'flac', 'audio/webm': 'webm',
    'application/vnd.blokvane.lottie+json': 'json' };

  // ---------- the screens (kept on this computer)
  const validCode = c => typeof c === 'string' && /^[a-z0-9][a-z0-9-]{0,31}$/.test(c) && !RESERVED.has(c);
  function cleanScreen(s) {
    if (!s || typeof s !== 'object') return null;
    const code = String(s.code || '').toLowerCase().trim();
    // (a TV named "here" before that name was kept for this computer keeps its address)
    if (!validCode(code) && code !== 'here') return null;
    return {
      id: B.str(s.id, '', 40) || B.uid(),
      code,
      name: (B.str(s.name, '', 60) || '').trim() || code,
      mode: s.mode === 'schedule' ? 'schedule' : 'show',
      show: B.str(s.show, '', 40),
      fallback: B.str(s.fallback, '', 40),
      rotate: ROTATIONS.includes(+s.rotate) ? +s.rotate : 0,
      sound: B.bool(s.sound, false),
      cursor: B.bool(s.cursor, false),
      identify: B.num(s.identify, 0, 0, 9e15),
      reload: B.num(s.reload, 0, 0, 9e15),
      // "Sync screens": when every TV playing the same slideshow starts it again together (the computer's time)
      sync: B.num(s.sync, 0, 0, 9e15),
      added: B.num(s.added, Date.now(), 0, 9e15)
    };
  }
  function cleanList(d) {
    d = d && typeof d === 'object' ? d : {};
    const seen = new Set();
    const screens = [];
    for (const raw of (Array.isArray(d.screens) ? d.screens : []).slice(0, 60)) {
      const s = cleanScreen(raw);
      if (s && !seen.has(s.code)) { seen.add(s.code); screens.push(s); }
    }
    return {
      screens,
      port: PORTS.includes(+d.port) ? +d.port : 0,
      ip: typeof d.ip === 'string' && /^\d{1,3}(\.\d{1,3}){3}$/.test(d.ip) ? d.ip : '',
      // this computer's address changed (after a router restart): the TVs need the new one (until "Got it")
      ipFrom: typeof d.ipFrom === 'string' && /^\d{1,3}(\.\d{1,3}){3}$/.test(d.ipFrom) ? d.ipFrom : '',
      sentAt: B.num(d.sentAt, 0, 0, 9e15)
    };
  }
  async function load() { return cleanList((await chrome.storage.local.get(KEY))[KEY]); }
  async function save(d) { const c = cleanList(d); await chrome.storage.local.set({ [KEY]: c }); return c; }
  // a short, easy-to-type name for the address: "Lobby TV" becomes "lobby"
  function codeFrom(name, taken) {
    const used = new Set(taken || []);
    let base = String(name || '').toLowerCase().normalize('NFKD').replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '');
    base = base.replace(/-(tv|screen|display|monitor|sign|signage)$/, '') || base;
    base = base.slice(0, 20).replace(/-+$/, '');
    if (!validCode(base)) base = 'tv';
    if (!used.has(base) && base !== 'tv') return base;
    for (let i = base === 'tv' ? 1 : 2; i < 1000; i++) { const c = base + i; if (!used.has(c) && validCode(c)) return c; }
    return 'tv' + Date.now().toString(36).slice(-4);
  }

  // ---------- talking to Blokvane Screens (only on this computer, 127.0.0.1)
  // This copy of Blokvane's key: Blokvane Screens links to the first key it gets and refuses others (another Chrome
  // profile, or another extension), until its setup file runs again.
  const KEY_KEY = 'bvSignScreensKey';
  let keyP = null;
  const key = () => keyP || (keyP = chrome.storage.local.get(KEY_KEY).then(async r => {
    if (/^[a-f0-9]{64}$/.test(r[KEY_KEY] || '')) return r[KEY_KEY];
    const k = [...crypto.getRandomValues(new Uint8Array(32))].map(b => b.toString(16).padStart(2, '0')).join('');
    await chrome.storage.local.set({ [KEY_KEY]: k });
    return k;
  }).catch(e => { keyP = null; throw e; }));
  let port = 0;
  async function call(path, o = {}) {
    const p = o.port || port;
    if (!p) throw new Error('Blokvane Screens is not running');
    const ac = new AbortController();
    const t = setTimeout(() => ac.abort(), o.timeout || 20000);
    try {
      const headers = { 'X-Blokvane': '1', 'X-Blokvane-Key': await key() };
      if (o.type) headers['Content-Type'] = o.type;
      return await fetch(`http://127.0.0.1:${p}${path}`, { method: o.method || 'GET', headers, body: o.body, signal: ac.signal, cache: 'no-store', credentials: 'omit' });
    } finally { clearTimeout(t); }
  }
  // is it running? Its status (address, port, screens seen) or null. linked: false when it is linked to another
  // copy of Blokvane (another Chrome profile): running the setup file again links this one.
  async function status() {
    const saved = await load();
    const order = [...new Set([port, saved.port, ...PORTS].filter(Boolean))];
    const one = p => call('/api/status', { port: p, timeout: 2500 }).then(async r => {
      const j = await r.json().catch(() => ({}));
      if (r.status === 403 && j.error === 'linked-elsewhere') return { port: p, running: true, linked: false };
      if (!r.ok || j.app !== 'blokvane-screens') throw new Error('not it');
      return { ...j, port: p, running: true, linked: true };
    });
    let st = null;
    try { st = await Promise.any(order.map(one)); } catch (e) { st = null; }
    if (!st) { port = 0; return null; }
    port = st.port;
    const ip = (st.ips || [])[0] || '';
    if (st.linked && (saved.port !== st.port || (ip && saved.ip !== ip))) {
      const moved = ip && saved.ip && saved.ip !== ip && saved.screens.length;
      await save({ ...saved, port: st.port, ip: ip || saved.ip, ipFrom: moved ? saved.ip : saved.ipFrom });
    }
    return st;
  }
  const baseUrl = st => st && (st.ips || [])[0] ? `http://${st.ips[0]}${st.port === 80 ? '' : ':' + st.port}` : '';
  const urlFor = (st, screen) => { const b = baseUrl(st); return b ? `${b}/${screen.code}` : ''; };
  // the setup file people download (a readable script: it builds the small program with Windows' own C# compiler)
  async function helperFile() {
    const r = await fetch(chrome.runtime.getURL('screens/blokvane-screens.cmd.txt'));
    if (!r.ok) throw new Error('The Blokvane Screens file is missing from this copy of Blokvane.');
    // Windows wants its own line endings in a .cmd file
    return new Blob([(await r.text()).replace(/\r?\n/g, '\r\n')], { type: 'application/octet-stream' });
  }
  async function startup(on) { const r = await call('/api/startup?on=' + (on ? 1 : 0), { method: 'POST' }); return r.ok; }
  async function quit() { try { await call('/api/quit', { method: 'POST', timeout: 4000 }); } catch (e) {} port = 0; }

  // ---------- what goes to the screens
  const own = path => fetch(chrome.runtime.getURL(path)).then(r => { if (!r.ok) throw new Error('missing ' + path); return r; });
  const TYPES = { css: 'text/css', js: 'text/javascript', html: 'text/html', json: 'application/json', png: 'image/png', svg: 'image/svg+xml', woff2: 'font/woff2', woff: 'font/woff', ttf: 'font/ttf', otf: 'font/otf', mp4: 'video/mp4', jpg: 'image/jpeg', webp: 'image/webp' };
  const typeOf = p => TYPES[(p.split('.').pop() || '').toLowerCase()] || 'application/octet-stream';
  const relTo = (from, ref) => { const parts = from.split('/').slice(0, -1); for (const seg of ref.split('/')) { if (seg === '..') parts.pop(); else if (seg && seg !== '.') parts.push(seg); } return parts.join('/'); };
  const okPath = p => /^[A-Za-z0-9_][A-Za-z0-9_.-]{0,95}(\/[A-Za-z0-9_][A-Za-z0-9_.-]{0,95}){0,5}$/.test(p) && !p.includes('..');
  // the player page for TVs: the same style sheets and scripts as the Player on this computer (read from its page),
  // plus the stand-ins in lib/screen-shim.js. Returns [path, Blob] pairs and a fingerprint of all of them.
  // the style sheets and scripts of the Player's page, in the page's order. A page reads them with the browser's own
  // reader; the background has none (a phone changed what a screen plays while every Blokvane page is closed), so it
  // reads the tags as text. Both give the same list (a test checks it).
  function playerTagsText(html) {
    html = String(html || '').replace(/<!--[\s\S]*?-->/g, '');
    const attr = (tag, name) => { const m = new RegExp('\\s' + name + '\\s*=\\s*(?:"([^"]*)"|\'([^\']*)\')', 'i').exec(tag); return m ? (m[1] != null ? m[1] : m[2]) : null; };
    const styles = [], scripts = [];
    for (const m of html.matchAll(/<link\b[^>]*>/gi)) { if ((attr(m[0], 'rel') || '').toLowerCase() === 'stylesheet' && attr(m[0], 'href') != null) styles.push(attr(m[0], 'href')); }
    for (const m of html.matchAll(/<script\b[^>]*>/gi)) { const src = attr(m[0], 'src'); if (src != null) scripts.push(src); }
    return { styles, scripts };
  }
  function playerTags(html) {
    if (typeof DOMParser === 'undefined') return playerTagsText(html);
    const play = new DOMParser().parseFromString(html, 'text/html');
    return { styles: [...play.querySelectorAll('link[rel="stylesheet"][href]')].map(l => l.getAttribute('href')), scripts: [...play.querySelectorAll('script[src]')].map(s => s.getAttribute('src')) };
  }
  let playerCache = null;
  function playerFiles() { return playerCache || (playerCache = readPlayer().catch(e => { playerCache = null; throw e; })); }
  async function readPlayer() {
    const tags = playerTags(await (await own('signage-play.html')).text());
    const styles = tags.styles.filter(okPath);
    const skip = new Set(['settings.js', 'signage-play.js', 'lib/signage-screens.js']);
    const scripts = ['lib/screen-shim.js', ...tags.scripts.filter(s => okPath(s) && !skip.has(s)), 'screen.js'];
    const files = new Map();
    for (const css of [...styles, 'screen.css']) {
      const text = await (await own(css)).text();
      files.set(css, new Blob([text], { type: typeOf(css) }));
      // fonts and pictures a style sheet points to
      for (const m of text.matchAll(/url\(\s*['"]?([^'")]+)['"]?\s*\)/g)) {
        const ref = m[1].trim();
        if (/^(data:|https?:|#|\/\/)/i.test(ref)) continue;
        const p = relTo(css, ref.split(/[?#]/)[0]);
        if (okPath(p) && !files.has(p)) { try { files.set(p, await (await own(p)).blob()); } catch (e) {} }
      }
    }
    for (const js of scripts) files.set(js, await (await own(js)).blob());
    for (const extra of ['icons/32.png', 'icons/128.png', 'screens/awake.mp4']) files.set(extra, await (await own(extra)).blob());
    // the phone remote for game day (Blokvane Screens 1.1 or newer passes on what is pressed)
    for (const extra of ['remote.html', 'remote.css', 'lib/remote.js']) files.set(extra, new Blob([await (await own(extra)).text()], { type: typeOf(extra) }));
    const tpl = await (await own('screen.html')).text();
    const html = tpl.replace('<!--BV:STYLES-->', styles.map(h => `<link rel="stylesheet" href="/${h}">`).join('\n'))
      .replace('<!--BV:SCRIPTS-->', scripts.map(s => `<script src="/${s}"></script>`).join('\n'));
    files.set('screen.html', new Blob([html], { type: 'text/html' }));
    // a fingerprint, so the files are only sent again when Blokvane changed
    const parts = [];
    for (const [p, blob] of [...files].sort((a, b) => a[0] < b[0] ? -1 : 1)) parts.push(new TextEncoder().encode(p + '\n'), new Uint8Array(await blob.arrayBuffer()));
    const all = new Uint8Array(parts.reduce((n, x) => n + x.length, 0));
    let at = 0;
    for (const x of parts) { all.set(x, at); at += x.length; }
    const hash = [...new Uint8Array(await crypto.subtle.digest('SHA-256', all))].map(b => b.toString(16).padStart(2, '0')).join('').slice(0, 24);
    return { files, hash };
  }
  // the slideshows the screens need: each screen's own, or every slideshow with a schedule (and the fallback)
  function showsFor(screens, shows) {
    const want = new Set();
    for (const s of screens) {
      if (s.mode === 'schedule') { for (const sh of shows) if (sh.schedule && sh.schedule.enabled) want.add(sh.id); if (s.fallback) want.add(s.fallback); }
      else if (s.show) want.add(s.show);
    }
    // (the order stays: when two schedules meet, the first slideshow in the list plays, like on this computer)
    return shows.filter(sh => want.has(sh.id));
  }
  // What the TVs get of the slideshows: things hidden in the Studio's Layers list are left out (and so are their
  // pictures), and the names given to things ("only you see it") are blank. Blokvane Screens hands its files to
  // anything on the network that asks, with no key.
  // (none of the names only you see either: the slides' names and the day rules' names, like "Sam's birthday"; and
  // nothing on a slide that is skipped)
  function forTVs(shows) {
    const rules = rs => (Array.isArray(rs) ? rs : []).map(r => { const { label, ...rest } = r; return rest; });
    const when = w => w ? { ...w, rules: rules(w.rules) } : w;
    return shows.map(sh => ({ ...sh, schedule: when(sh.schedule),
      slides: sh.slides.map(sl => sl.enabled === false ? { ...sl, name: '', when: when(sl.when), background: '#000000', items: [] }
        : { ...sl, name: '', when: when(sl.when), items: sl.items.filter(it => !it.hidden).map(it => ({ ...it, name: '' })) }) }));
  }
  // every picture, video and sound file a slideshow uses (any value that is the id of a file in the library)
  function mediaIn(value, ids) {
    const found = new Set();
    const walk = v => {
      if (typeof v === 'string') { if (ids.has(v)) found.add(v); }
      else if (Array.isArray(v)) v.forEach(walk);
      else if (v && typeof v === 'object') Object.values(v).forEach(walk);
    };
    walk(value);
    return found;
  }
  // the websites on those slideshows (they open in frames on the slides)
  function sitesIn(shows) {
    const out = new Set();
    const add = u => { const w = B.webUrl(u); if (w) out.add(w); };
    for (const sh of shows) for (const sl of sh.slides) for (const it of sl.items) {
      if (it.type === 'web' && it.web) {
        // (a video plays in its own player on the TVs: that is the address they open; a video file needs no page)
        const w = it.web, vid = !!B.webVideoOn && B.webVideoOn(w);
        const one = u => { const x = B.webUrl(u); if (!x) return; if (vid && (B.videoOf(x) || {}).kind === 'file') return; add(vid ? B.webSrc(w, x) : x); };
        one(w.url);
        String(w.urls || '').split(/\s+/).forEach(one);
      }
      else if (it.type === 'widget' && it.widget) {
        const c = it.widget.cfg || {};
        if (it.widget.kind === 'app' && B.appResolve) { try { const r = B.appResolve(c); add(r.url); (r.urls || []).forEach(add); } catch (e) {} }
        else if (it.widget.kind === 'embed') add(c.url);
      }
    }
    return [...out];
  }
  // websites that refuse to be shown inside another page: only the computer with Blokvane can show them, so the TVs
  // show a calm card instead of an empty box (checked once a day per address)
  async function refusesFrames(urls) {
    const cache = (await chrome.storage.local.get(FRAME_KEY).catch(() => ({})))[FRAME_KEY] || {};
    const now = Date.now(), out = [];
    const todo = urls.filter(u => !(cache[u] && now - cache[u].at < 86400000));
    await Promise.all(todo.slice(0, 24).map(async u => {
      let no = false;
      const ac = new AbortController();
      const t = setTimeout(() => ac.abort(), 8000);
      try {
        const r = await fetch(u, { credentials: 'omit', cache: 'no-store', redirect: 'follow', signal: ac.signal });
        const xfo = (r.headers.get('x-frame-options') || '').toLowerCase();
        const fa = /frame-ancestors([^;]*)/.exec((r.headers.get('content-security-policy') || '').toLowerCase());
        no = /deny|sameorigin/.test(xfo) || !!(fa && !/(^|\s)\*(\s|$)/.test(fa[1]) && !/(^|\s)https?:(\s|$)/.test(fa[1]));
        try { if (r.body) r.body.cancel(); } catch (e) {}
      } catch (e) { no = false; }
      clearTimeout(t);
      cache[u] = { at: now, no };
    }));
    for (const u of urls) if (cache[u] && cache[u].no) out.push(u);
    const keep = Object.entries(cache).sort((a, b) => b[1].at - a[1].at).slice(0, 300);
    await chrome.storage.local.set({ [FRAME_KEY]: Object.fromEntries(keep) }).catch(() => {});
    return out;
  }

  // what the TVs get of a shared value. Anything on your network can read what the TVs read, so this computer's place
  // (for the weather) goes there as a town-sized area, about 10 km across, never the spot itself
  function forScreens(k, v) {
    // (game day: only the settings it knows; the smart lights' key is kept elsewhere and never sent)
    if (k === 'bvSignGameDay') return B.gameday ? B.gameday.cleanSettings(v) : undefined;
    if (k !== 'bvSignHere') return v;
    if (!v || typeof v !== 'object') return undefined;
    const lat = Number(v.lat), lon = Number(v.lon);
    if (!Number.isFinite(lat) || !Number.isFinite(lon)) return undefined;
    const round = x => Math.round(x * 10) / 10;
    return { lat: round(lat), lon: round(lon), label: B.str(v.label, '', 120), at: B.num(v.at, 0, 0, 9e15) };
  }
  // widgets set to "This computer's location" keep that place in their own settings too: the copy for the TVs gets
  // it town-sized as well (wherever it is in a slideshow; the slideshows on this computer keep theirs)
  function hereForScreens(value) {
    const round = x => Math.round(x * 10) / 10;
    const walk = v => {
      if (Array.isArray(v)) return v.map(walk);
      if (!v || typeof v !== 'object') return v;
      const o = {};
      for (const [k, x] of Object.entries(v)) if (k !== '__proto__') o[k] = walk(x);
      if (o.here === true) {
        for (const k of ['lat', 'lon']) {
          if (typeof o[k] === 'number' && Number.isFinite(o[k])) o[k] = round(o[k]);
          else if (typeof o[k] === 'string' && o[k].trim() && Number.isFinite(+o[k])) o[k] = String(round(+o[k]));
        }
      }
      return o;
    };
    return walk(value);
  }

  // ---------- sending everything to Blokvane Screens
  let busy = null, again = false;
  // o.progress(text): what it is doing now (for the TV screens page). Returns { ok, reason, sent, problems }.
  // Each screen's place on the plan, from Blokvane's background (bg-screens.js): { screen id: { pass } or { locked, message } }
  async function screenPlaces() {
    // (in the background itself: a message never reaches its own sender)
    try { if (typeof self !== 'undefined' && typeof self.bvScreenPasses === 'function') { const r = await self.bvScreenPasses(); if (r && typeof r === 'object' && !r.error) return r; } } catch (e) {}
    try {
      const r = await chrome.runtime.sendMessage({ type: 'bv-screen-passes' });
      if (r && typeof r === 'object' && !r.error) return r;
    } catch (e) {}
    try { return (await chrome.storage.local.get('bvSignPasses')).bvSignPasses || {}; } catch (e) { return {}; }
  }
  function publish(o = {}) {
    if (busy) { again = true; return busy; }
    busy = (async () => {
      let res;
      // (one page at a time: the Studio and a Player may both want to send)
      const locked = fn => navigator.locks && navigator.locks.request ? navigator.locks.request('bv-screens-publish', fn) : fn();
      try { res = await locked(() => publishNow(o)); }
      catch (e) { res = { ok: false, reason: 'error', error: String(e && e.message || e) }; }
      busy = null;
      if (again) { again = false; return publish(o); }
      return res;
    })();
    return busy;
  }
  async function publishNow(o) {
    const say = t => { try { if (o.progress) o.progress(t); } catch (e) {} };
    const all = await load();
    if (!all.screens.length && !o.force) return { ok: true, reason: 'no-screens', sent: 0 };
    // only the screens with a place on the plan play (Pro includes 1 TV screen; extra ones are bought on the account page)
    const places = await screenPlaces();
    const list = { ...all, screens: all.screens.filter(sc => places[sc.id] && !places[sc.id].locked) };
    // (a screen with no place is told why, so its TV says that and not "there's no screen called ...")
    const noPlace = {};
    for (const sc of all.screens) { const p = places[sc.id]; if (!p || p.locked) noPlace[sc.code] = String((p && p.message) || 'This screen has no place on your plan.').slice(0, 300); }
    // where it goes: Blokvane Screens on this computer (screens on your network), screens with a link (anywhere), or both
    const linked = await anyLinked(list);
    const st = await status();
    const lan = !!(st && st.linked);
    if (!lan && !linked.length) return !st ? { ok: false, reason: 'off' } : { ok: false, reason: 'linked-elsewhere' };
    const pf = await playerFiles();
    const s = typeof bvGetSettings === 'function' ? await bvGetSettings() : { __pro: true, signage: true };
    const data = await B.load();
    let libOk = true;
    const lib = await B.media.list().catch(() => { libOk = false; return []; });
    const byId = new Map(lib.map(m => [m.id, m]));
    const shared = await chrome.storage.local.get(SHARED_KEYS).catch(() => ({}));
    const job = { say, list, st, pf, s, data, libOk, byId, shared, linked, noPlace };
    let res = { ok: true, sent: Date.now(), media: 0, noFrame: [], status: st };
    if (lan) res = await publishLan(job);
    if (linked.length) {
      try { await publishAnywhere(job); res.anywhere = linked.length; }
      catch (e) { if (!lan) throw e; res.anyError = String(e && e.message || e); }
    }
    res.lan = lan;
    await save({ ...(await load()), sentAt: Date.now() });
    return res;
  }
  // Blokvane Connect (bg-live2.js): the room with all your screens, and this computer's id (the screens only believe
  // it there), so a phone can move the slides and show fun on them; plus the "Now serving" link for phones
  // (the family board's room and the live widgets' secret only go to screens whose own slideshows have them)
  async function liveCfg(shows) {
    try {
      const x = (await chrome.storage.local.get('bvLive')).bvLive;
      if (!(x && x.tv && typeof x.tv.s === 'string' && x.id)) return null;
      const out = { s: x.tv.s, o: x.id, q: typeof x.qs === 'string' ? x.qs : '' };
      const txt = JSON.stringify(shows || []);
      if (typeof x.tv.b === 'string' && /"kind":"familyboard"/.test(txt)) out.b = x.tv.b;
      if (typeof x.tv.w === 'string' && /"kind":"(livepoll|phonecam|whiteboard|livetab)"/.test(txt)) out.w = x.tv.w;
      return out;
    } catch (e) { return null; }
  }
  // to Blokvane Screens on this computer (the screens on your network)
  async function publishLan({ say, list, st, pf, s, data, libOk, byId, shared, noPlace }) {
    const put = async (path, blob) => {
      const r = await call('/api/file/' + path, { method: 'PUT', body: blob, type: blob.type || typeOf(path), timeout: 30 * 60000 });
      if (!r.ok) { const j = await r.json().catch(() => ({})); throw new Error(j.error || `Blokvane Screens did not take ${path} (${r.status})`); }
    };
    // 1. the player page, when Blokvane changed since the last time
    let had = '';
    try {
      const top = await call('/api/list?dir=').then(r => r.json());
      if (top.files && top.files['player.json']) { const r = await fetch(`http://127.0.0.1:${port}/player.json`, { cache: 'no-store', credentials: 'omit' }); if (r.ok) had = (await r.json()).hash || ''; }
    } catch (e) {}
    if (had !== pf.hash) {
      say('Sending the player to Blokvane Screens');
      for (const [p, blob] of pf.files) await put(p, blob);
      await put('player.json', new Blob([JSON.stringify({ hash: pf.hash, at: Date.now() })], { type: 'application/json' }));
    }
    // 2. the slideshows those screens need, and their pictures and videos
    const shows = forTVs(showsFor(list.screens, data.shows));
    const used = mediaIn(shows, new Set(byId.keys()));
    const there = await call('/api/list?dir=m').then(r => r.json()).then(j => j.files || {}).catch(() => ({}));
    const media = {};
    let n = 0;
    const wanted = new Set();
    for (const id of used) {
      const meta = byId.get(id);
      if (!meta) continue;
      const ext = MIME_EXT[String(meta.type || '').toLowerCase()] || 'bin';
      const name = `${id}.${ext}`;
      if (!okPath('m/' + name)) continue;
      wanted.add(name);
      media[id] = { type: meta.type, ext, name: meta.name, size: meta.size };
      if (there[name] === meta.size) continue;
      const rec = await B.media.get(id).catch(() => null);
      if (!rec || !rec.blob) { delete media[id]; continue; }
      n++;
      say(`Sending pictures and videos (${n})`);
      await put('m/' + name, rec.blob);
    }
    // files no slideshow uses any more are removed from that computer's folder
    if (libOk) for (const name of Object.keys(there)) if (!wanted.has(name)) { try { await call('/api/file/m/' + name, { method: 'DELETE' }); } catch (e) {} }
    // 3. the rest: the screens, the emergency message, "Now serving", this computer's place for the weather
    say('Sending your slideshows');
    const store = { [B.KEY]: { version: data.version, shows: hereForScreens(shows), templates: [] } };
    for (const k of SHARED_KEYS) if (shared[k] !== undefined) store[k] = forScreens(k, shared[k]);
    const noFrame = await refusesFrames(sitesIn(shows)).catch(() => []);
    const state = { format: 1, at: Date.now(), pro: !!(s.signage && (typeof bvCan !== 'function' || bvCan('tvScreens', s))), player: pf.hash, screens: list.screens, media, store, noFrame, live: await liveCfg(shows),
      locked: noPlace || {} };
    await put('d/state.json', new Blob([JSON.stringify(state)], { type: 'application/json' }));
    await call('/api/bump', { method: 'POST' });
    return { ok: true, sent: Date.now(), media: Object.keys(media).length, noFrame, status: st };
  }

  // ---------- TV screens anywhere ----------
  // Each such screen has its own private link: https://app.blokvane.com/tv/#s1.<secret>.<this computer's id>.
  // The secret (16 random bytes) makes the link's own channel on the relays and seals everything on it; the id is made
  // from this computer's own signing key (kept here, never sent), so a screen only believes this computer. Anyone with
  // a link can watch that screen's slideshows (never change them, never see other screens'): a new link cuts the old
  // one off.
  const ANY_KEY = 'bvSignAnywhere', ANY_SEEN = 'bvSignAnySeen';
  const ANY_BASE = 'https://app.blokvane.com/tv/';
  const ANY_STORE = 'bv-anywhere', ANY_ROOT = 'https://bv.invalid/';
  const b64url = u => { let x = ''; for (const b of u) x += String.fromCharCode(b); return btoa(x).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, ''); };
  const unb64url = t => { t = String(t || '').replace(/-/g, '+').replace(/_/g, '/'); const b = atob(t + '='.repeat((4 - t.length % 4) % 4)); return Uint8Array.from(b, c => c.charCodeAt(0)); };
  const hexOf = buf => [...new Uint8Array(buf)].map(b => b.toString(16).padStart(2, '0')).join('');
  const sha = async text => hexOf(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(text)));
  async function anyLoad() {
    let a = null;
    try { a = (await chrome.storage.local.get(ANY_KEY))[ANY_KEY]; } catch (e) {}
    a = a && typeof a === 'object' ? a : {};
    const owner = a.owner && a.owner.kty === 'EC' && typeof a.owner.d === 'string' ? a.owner : null;
    const links = {};
    if (a.links && typeof a.links === 'object') for (const [id, l] of Object.entries(a.links)) if (l && typeof l.s === 'string' && /^[A-Za-z0-9_-]{22,64}$/.test(l.s)) links[id] = { s: l.s, at: +l.at || 0 };
    return { owner, links };
  }
  // this computer's id in the links: made from its signing key the same way Watch together makes ids
  async function ownerId(jwk) {
    const raw = new Uint8Array(65);
    raw[0] = 4; raw.set(unb64url(jwk.x), 1); raw.set(unb64url(jwk.y), 33);
    return hexOf(await crypto.subtle.digest('SHA-256', raw)).slice(0, 16);
  }
  const linkOf = async (a, id) => (a.owner && a.links[id] ? ANY_BASE + '#s1.' + a.links[id].s + '.' + await ownerId(a.owner) : '');
  const newOwner = async () => {
    const kp = await crypto.subtle.generateKey({ name: 'ECDSA', namedCurve: 'P-256' }, true, ['sign', 'verify']);
    const j = await crypto.subtle.exportKey('jwk', kp.privateKey);
    return { kty: 'EC', crv: 'P-256', x: j.x, y: j.y, d: j.d };
  };
  // this computer's key for its links (made now if there is none yet), and its id in them
  async function anyOwner() {
    const a = await anyLoad();
    if (!a.owner) { a.owner = await newOwner(); await chrome.storage.local.set({ [ANY_KEY]: a }); }
    return { owner: a.owner, id: await ownerId(a.owner) };
  }
  // a screen set up on a paired phone while this computer was off takes the link the phone gave its TV (s), so that
  // TV carries on here without being set up again
  async function anyAdopt(id, s) {
    if (typeof id !== 'string' || !/^[A-Za-z0-9_-]{1,40}$/.test(id) || typeof s !== 'string' || !/^[A-Za-z0-9_-]{22,64}$/.test(s)) throw new Error('not a screen');
    const a = await anyLoad();
    if (!a.owner) a.owner = await newOwner();
    a.links[id] = { s, at: Date.now() };
    await chrome.storage.local.set({ [ANY_KEY]: a });
    return linkOf(a, id);
  }
  // the link of a screen (made now if it has none; o.renew: a new one, and the old one stops working)
  async function anyLink(id, o = {}) {
    if (typeof id !== 'string' || !/^[A-Za-z0-9_-]{1,40}$/.test(id)) throw new Error('not a screen');
    const a = await anyLoad();
    if (!a.owner) a.owner = await newOwner();
    if (!a.links[id] || o.renew) a.links[id] = { s: b64url(crypto.getRandomValues(new Uint8Array(16))), at: Date.now() };
    await chrome.storage.local.set({ [ANY_KEY]: a });
    return linkOf(a, id);
  }
  async function anyDrop(id) {
    const a = await anyLoad();
    if (!a.links[id]) return;
    delete a.links[id];
    await chrome.storage.local.set({ [ANY_KEY]: a });
  }
  // { screen id: link } for the screens that have one
  async function anyLinks() {
    const a = await anyLoad();
    const out = {};
    for (const id of Object.keys(a.links)) out[id] = await linkOf(a, id);
    return out;
  }
  // which screens with a link are on: { screen id: { at, p, d, ua, direct } } (what they last reported)
  async function anySeen() { try { return (await chrome.storage.session.get(ANY_SEEN))[ANY_SEEN] || {}; } catch (e) { return {}; } }
  async function anyLinked(list) {
    const a = await anyLoad();
    if (!a.owner) return [];
    return list.screens.filter(sc => a.links[sc.id]);
  }
  // tells Blokvane's hidden page that something changed (straight from the background; from a page through it)
  function anyBump() {
    try { if (typeof self !== 'undefined' && typeof self.bvAnywhereBump === 'function') { self.bvAnywhereBump(); return; } } catch (e) {}
    try { const p = chrome.runtime.sendMessage({ type: 'bv-anywhere-bump' }); if (p && p.catch) p.catch(() => {}); } catch (e) {}
  }
  // (one writer at a time: the Studio, a Player and the background can all write)
  const anyLocked = fn => (typeof navigator !== 'undefined' && navigator.locks && navigator.locks.request ? navigator.locks.request('bv-anywhere', fn) : fn());
  // the player in the box of copies (written again only when Blokvane changed). True when it was written.
  async function playerInBox(cache, ix, pf, say) {
    if (ix.player && ix.player.hash === pf.hash && await cache.match(ANY_ROOT + 'p/screen.html')) return false;
    if (say) say('Getting the player ready for your screens');
    const files = {};
    for (const [p, blob] of pf.files) { await cache.put(ANY_ROOT + 'p/' + p, new Response(blob, { headers: { 'Content-Type': blob.type || typeOf(p) } })); files[p] = [blob.size]; }
    if (ix.player && ix.player.files) for (const p of Object.keys(ix.player.files)) if (!files[p]) await cache.delete(ANY_ROOT + 'p/' + p);
    ix.player = { hash: pf.hash, files };
    return true;
  }
  // What a paired phone keeps so it can stand in for this computer while it is off (bg-live2.js sends it): the player,
  // every slideshow as the piece a screen's file is made of (so the phone can give any screen any slideshow), the
  // pictures and videos in them, and the screens. Nothing is written here but the player in the box of copies.
  // Each slideshow's piece is made exactly like a screen's file below, only with no screen in it yet.
  async function phonePack() {
    const all = await load();
    const pf = await playerFiles();
    const s = typeof bvGetSettings === 'function' ? await bvGetSettings() : { __pro: true, signage: true };
    await anyLocked(async () => {
      const cache = await caches.open(ANY_STORE);
      let ix = null;
      try { const r = await cache.match(ANY_ROOT + 'index.json'); if (r) ix = await r.json(); } catch (e) {}
      ix = ix && typeof ix === 'object' ? ix : {};
      if (await playerInBox(cache, ix, pf)) await cache.put(ANY_ROOT + 'index.json', new Response(JSON.stringify(ix), { headers: { 'Content-Type': 'application/json' } }));
    });
    const pieces = await showPieces({ player: pf.hash, pro: !!(s.signage && (typeof bvCan !== 'function' || bvCan('tvScreens', s))) });
    return { player: { hash: pf.hash, files: Object.fromEntries([...pf.files].map(([p, blob]) => [p, blob.size])) }, shows: pieces.shows, media: pieces.media, screens: all.screens };
  }
  // Every slideshow as the piece a screen's file is made of, and the pictures and videos in them. o.player: the
  // player's fingerprint; o.pro; o.noFrame: the sites known to refuse being shown inside a page (looked up here when
  // not given). The phone makes its pieces with this same code from what it reads in the person's own storage
  // (blokvane-data: go/tvdrive.js), so a piece is the same wherever it is made.
  async function showPieces(o = {}) {
    const data = await B.load();
    const lib = await B.media.list().catch(() => []);
    const byId = new Map(lib.map(m => [m.id, m]));
    const shared = await chrome.storage.local.get(SHARED_KEYS).catch(() => ({}));
    const ids = new Set(byId.keys());
    const media = {}, shows = [];
    for (const sh of data.shows.slice(0, 200)) {
      const one = forTVs([sh]);
      const mediaMeta = {}, names = [];
      for (const id of mediaIn(one, ids)) {
        const meta = byId.get(id);
        if (!meta) continue;
        const ext = MIME_EXT[String(meta.type || '').toLowerCase()] || 'bin';
        const name = `${id}.${ext}`;
        if (!okPath('m/' + name)) continue;
        media[name] = { id, size: +meta.size || 0, type: String(meta.type || '') };
        mediaMeta[id] = { type: meta.type, ext, name: meta.name, size: meta.size };
        names.push(name);
      }
      const store = { [B.KEY]: { version: data.version, shows: hereForScreens(one), templates: [] } };
      for (const k of SHARED_KEYS) if (shared[k] !== undefined) store[k] = forScreens(k, shared[k]);
      const noFrame = Array.isArray(o.noFrame) ? o.noFrame : await refusesFrames(sitesIn(one)).catch(() => []);
      const body = JSON.stringify({ format: 1, pro: !!o.pro, player: String(o.player || ''), screens: [], media: mediaMeta, store, noFrame, live: await liveCfg(one) });
      shows.push({ id: sh.id, name: String(sh.name || '').slice(0, 60), slides: sh.slides.length, scheduled: !!(sh.schedule && sh.schedule.enabled), body, etag: (await sha(body)).slice(0, 16), media: names });
    }
    return { shows, media };
  }
  // the copies each screen with a link gets: the player, its own slideshows (only its own), their pictures and videos
  function publishAnywhere({ say, linked, pf, s, data, libOk, byId, shared }) {
    return anyLocked(async () => {
      const cache = await caches.open(ANY_STORE);
      const put = (p, body, type) => cache.put(ANY_ROOT + p, new Response(body, { headers: { 'Content-Type': type || 'application/octet-stream' } }));
      let ix = null;
      try { const r = await cache.match(ANY_ROOT + 'index.json'); if (r) ix = await r.json(); } catch (e) {}
      ix = ix && typeof ix === 'object' ? ix : {};
      const before = JSON.stringify([ix.player ? ix.player.hash : '', ix.screens || null, ix.media || null]);
      // 1. the player (again only when Blokvane changed)
      await playerInBox(cache, ix, pf, say);
      // 2. each screen's own slideshows, and the pictures and videos in them
      const media = ix.media && typeof ix.media === 'object' ? { ...ix.media } : {};
      const ids = new Set(byId.keys());
      const screens = {}, usedAll = new Set();
      let n = 0;
      for (const sc of linked) {
        const shows = forTVs(showsFor([sc], data.shows));
        const mediaMeta = {}, names = [];
        for (const id of mediaIn(shows, ids)) {
          const meta = byId.get(id);
          if (!meta) continue;
          const ext = MIME_EXT[String(meta.type || '').toLowerCase()] || 'bin';
          const name = `${id}.${ext}`;
          if (!okPath('m/' + name)) continue;
          if (!(media[name] && media[name][0] === meta.size && await cache.match(ANY_ROOT + 'm/' + name))) {
            const rec = await B.media.get(id).catch(() => null);
            if (!rec || !rec.blob) continue;
            n++;
            say(`Getting pictures and videos ready (${n})`);
            await put('m/' + name, rec.blob, meta.type || rec.blob.type);
            media[name] = [rec.blob.size, meta.type || rec.blob.type || ''];
          }
          mediaMeta[id] = { type: meta.type, ext, name: meta.name, size: meta.size };
          names.push(name);
          usedAll.add(name);
        }
        const store = { [B.KEY]: { version: data.version, shows: hereForScreens(shows), templates: [] } };
        for (const k of SHARED_KEYS) if (shared[k] !== undefined) store[k] = forScreens(k, shared[k]);
        const noFrame = await refusesFrames(sitesIn(shows)).catch(() => []);
        const body = JSON.stringify({ format: 1, pro: !!(s.signage && (typeof bvCan !== 'function' || bvCan('tvScreens', s))), player: pf.hash, screens: [sc], media: mediaMeta, store, noFrame, live: await liveCfg(shows) });
        const etag = (await sha(body)).slice(0, 16);
        const old = ix.screens && ix.screens[sc.id];
        if (!(old && old.etag === etag && await cache.match(ANY_ROOT + 's/' + sc.id + '.json'))) await put('s/' + sc.id + '.json', body, 'application/json');
        screens[sc.id] = { code: sc.code, size: new Blob([body]).size, etag, media: names };
      }
      // copies no screen with a link uses any more
      if (libOk) for (const name of Object.keys(media)) if (!usedAll.has(name)) { delete media[name]; await cache.delete(ANY_ROOT + 'm/' + name); }
      for (const id of Object.keys(ix.screens || {})) if (!screens[id]) await cache.delete(ANY_ROOT + 's/' + id + '.json');
      ix.screens = screens;
      ix.media = media;
      // (nothing changed: the screens aren't bothered)
      if (before === JSON.stringify([ix.player.hash, screens, media]) && ix.v) return;
      ix.v = Date.now();
      await put('index.json', JSON.stringify(ix), 'application/json');
      anyBump();
    });
  }
  // game day: the picture of the game, for the screens with a link too
  function anyGame(state) {
    return anyLocked(async () => {
      const cache = await caches.open(ANY_STORE);
      const r = await cache.match(ANY_ROOT + 'index.json');
      if (!r) return;
      const ix = await r.json().catch(() => null);
      if (!ix || !ix.player) return;
      const body = JSON.stringify(state);
      await cache.put(ANY_ROOT + 'g/game.json', new Response(body, { headers: { 'Content-Type': 'application/json' } }));
      ix.game = [new Blob([body]).size, (await sha(body)).slice(0, 16)];
      ix.v = Date.now();
      await cache.put(ANY_ROOT + 'index.json', new Response(JSON.stringify(ix), { headers: { 'Content-Type': 'application/json' } }));
      anyBump();
    });
  }
  // sends changes by itself while a Blokvane page is open: slideshows, screens, the emergency message, "Now serving".
  // o.only: ['queue'] for the Player (it only changes "Now serving"); o.onResult(res) after each try.
  function watch(o = {}) {
    const keys = o.only && o.only.includes('queue') ? ['bvSignQueue'] : [B.KEY, KEY, ANY_KEY, ...SHARED_KEYS, 'bvLiveTvAt'];
    let t = 0;
    const run = () => { clearTimeout(t); t = setTimeout(async () => { if (!(await load()).screens.length) return; const res = await publish({}); if (o.onResult) o.onResult(res); }, o.only ? 300 : 1200); };
    chrome.storage.onChanged.addListener((ch, area) => {
      if (area !== 'local') return;
      // (the "sent at" time saved after sending is not a change worth sending again)
      if (keys.some(k => k in ch && !(k === KEY && onlySentAt(ch[KEY])))) run();
    });
    return { now: run };
  }
  // (only a change to the screens themselves is worth sending; the time, port and address are bookkeeping)
  function onlySentAt(c) {
    try { return JSON.stringify((c.oldValue || {}).screens || []) === JSON.stringify((c.newValue || {}).screens || []); }
    catch (e) { return false; }
  }

  // ---------- game day (lib/signage-gameday.js): the picture of the game goes in a small file of its own each time it
  // changes (at most about once a second, a big play right away), so the TVs celebrate a moment after this computer.
  // The slideshows file is not sent again for it (the TVs ask for it only when it changed).
  let gameT = 0, gameBusy = false, gameNext = null, gameAt = 0, gameOk = null, gameOkAt = 0, gameWatch = false, gameNow = false, gameAny = false;
  function pushGame(state, o = {}) {
    gameNext = state;
    // (a celebration goes right away, even when it comes while the picture before it is still on its way)
    if (o.now) gameNow = true;
    if (!gameWatch) { gameWatch = true; try { chrome.storage.onChanged.addListener((ch, area) => { if (area === 'local' && (ch[KEY] || ch[ANY_KEY])) gameOk = null; }); } catch (e) {} }
    if (gameBusy) return Promise.resolve();
    clearTimeout(gameT);
    const now = gameNow;
    gameNow = false;
    gameT = setTimeout(sendGame, now ? 0 : Math.max(0, 1200 - (Date.now() - gameAt)));
    return Promise.resolve();
  }
  async function sendGame() {
    if (gameBusy || !gameNext) return;
    gameBusy = true;
    const st = gameNext;
    gameNext = null;
    try {
      // (is there anything to send it to? checked every half a minute when there is, every few seconds when there
      // isn't yet, and again as soon as the screens change)
      if (gameOk === null || Date.now() - gameOkAt > (gameOk ? 30000 : 5000)) {
        gameOkAt = Date.now();
        const l = await load();
        const s0 = l.screens.length ? await status().catch(() => null) : null;
        gameOk = !!(s0 && s0.linked);
        gameAny = (await anyLinked(l).catch(() => [])).length > 0;
      }
      if (!gameOk && !gameAny) return;
      if (gameOk) {
        const r = await call('/api/file/d/game.json', { method: 'PUT', body: new Blob([JSON.stringify(st)], { type: 'application/json' }), type: 'application/json', timeout: 8000 });
        if (r.ok) await call('/api/bump', { method: 'POST', timeout: 5000 });
      }
      if (gameAny) await anyGame(st).catch(() => {});
      gameAt = Date.now();
    } catch (e) { gameOk = null; }
    finally { gameBusy = false; if (gameNext) pushGame(gameNext); }
  }

  // ---------- the phone remote (Blokvane Screens 1.1 or newer): a page on your network, /remote.html, that passes on
  // what is pressed on a phone. Its key is only in the address the Studio shows as a QR code (after the #, so it is
  // never sent in a request's address); Blokvane Screens takes a press only with that key.
  const REMOTE_VERSION = '1.1.0';
  const newer = (a, b) => { const x = String(a || '0').split('.').map(n => +n || 0), y = String(b || '0').split('.').map(n => +n || 0); for (let i = 0; i < 3; i++) if ((x[i] || 0) !== (y[i] || 0)) return (x[i] || 0) > (y[i] || 0); return false; };
  const remote = {
    VERSION: REMOTE_VERSION,
    // { key, url } when it can; { old: true } when Blokvane Screens needs its update first; null when it isn't running
    async key(o = {}) {
      const st = await status();
      if (!st || !st.linked) return null;
      if (newer(REMOTE_VERSION, st.version)) return { old: true, version: st.version || '' };
      const r = await call('/api/remote/key' + (o.renew ? '?new=1' : ''), { method: o.renew ? 'POST' : 'GET', timeout: 5000 });
      if (r.status === 404) return { old: true, version: st.version || '' };
      if (!r.ok) return null;
      const j = await r.json().catch(() => ({}));
      if (!/^[a-f0-9]{32,64}$/.test(j.key || '')) return null;
      const base = baseUrl(st);
      return { key: j.key, url: base ? `${base}/remote.html#k=${j.key}` : '', base };
    },
    // what was pressed after press number n: { n, cmds: [{ n, cmd, v, at }] }. It waits up to 25 seconds for a press.
    // null: Blokvane Screens isn't running here; { old: true }: it is older than 1.1 (asked again later).
    async wait(since, o = {}) {
      if (!port) { const st = await status().catch(() => null); if (!st || !st.linked) return null; }
      const r = await call('/api/remote/wait?since=' + Math.max(0, Math.floor(+since || 0)), { timeout: o.timeout || 32000 });
      if (r.status === 404) return { old: true, n: 0, cmds: [] };
      if (!r.ok) throw new Error('remote ' + r.status);
      const j = await r.json();
      return j && typeof j === 'object' ? { n: Math.max(0, +j.n || 0), cmds: Array.isArray(j.cmds) ? j.cmds.slice(0, 40) : [], reset: !!j.reset } : null;
    }
  };

  B.screens = { phonePack, showPieces, playerTags, playerTagsText, KEY, PORTS, RESERVED, validCode, cleanScreen, cleanList, load, save, codeFrom, status, baseUrl, urlFor, helperFile, startup, quit,
    publish, watch, showsFor, forTVs, mediaIn, sitesIn, playerFiles, forScreens, hereForScreens, MIME_EXT, pushGame, remote, newer, call: (p, o) => call(p, o), okPath, typeOf,
    anywhere: { BASE: ANY_BASE, owner: anyOwner, adopt: anyAdopt, link: anyLink, drop: anyDrop, links: anyLinks, seen: anySeen, linked: anyLinked }, places: screenPlaces };
})();

/* ==== end ==== */
  box.core = typeof BVCloudCore !== 'undefined' ? BVCloudCore : null;
  box.stores = typeof BVCloudStores !== 'undefined' ? BVCloudStores : null;
  box.sign = typeof BVSign !== 'undefined' ? BVSign : null;
  return box;
})();
