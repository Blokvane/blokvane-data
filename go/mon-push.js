// Blokvane Monitor: alerts for a phone that has Monitor closed (used by monitor.js on both devices).
//
// A phone that watches asks its browser for alerts: the browser hands back an address at the browser maker's own
// notification service, and two keys that only this browser can use. The phone gives those to the camera, over their
// own locked line. When the camera notices something it LOCKS a short message for that one browser, right here on the
// camera device (seal: the standard way, RFC 8291), and hands it to Blokvane's server, which signs it as "from
// Blokvane" and passes it on (send). The server and the notification service only ever see locked bytes: what the
// camera noticed, and the camera's name, can be read on the watching phone alone.
var BVPUSH = (() => {
  'use strict';
  const subtle = (typeof crypto !== 'undefined' && crypto.subtle) || null;
  const te = new TextEncoder();
  const b64u = bytes => { let s = ''; for (let i = 0; i < bytes.length; i++) s += String.fromCharCode(bytes[i]); return btoa(s).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, ''); };
  const unb64u = s => { const t = atob(String(s).replace(/-/g, '+').replace(/_/g, '/')); const o = new Uint8Array(t.length); for (let i = 0; i < t.length; i++) o[i] = t.charCodeAt(i); return o; };
  const concat = (...parts) => { let n = 0; for (const p of parts) n += p.length; const o = new Uint8Array(n); let at = 0; for (const p of parts) { o.set(p, at); at += p.length; } return o; };
  const EC = { name: 'ECDH', namedCurve: 'P-256' };
  const MAX = 3990;                  // the longest message one alert can carry (a notification service takes 4096 bytes, locked)
  async function hkdf(salt, ikm, info, len) {
    const k = await subtle.importKey('raw', ikm, 'HKDF', false, ['deriveBits']);
    return new Uint8Array(await subtle.deriveBits({ name: 'HKDF', hash: 'SHA-256', salt, info }, k, len * 8));
  }
  // is this what a browser hands out? { e: the address, p: its public key (65 bytes), a: its secret (16 bytes) }
  function okSub(s) {
    try {
      if (!s || typeof s.e !== 'string' || !/^https:\/\/[a-z0-9.-]+\/\S{6,}$/i.test(s.e) || s.e.length > 2048) return false;
      const p = unb64u(s.p), a = unb64u(s.a);
      return p.length === 65 && p[0] === 4 && a.length === 16;
    } catch (e) { return false; }
  }
  // locks bytes for one browser. (test: fixed keys and salt, only ever given by the checks, to compare with the standard's own example)
  async function seal(sub, plain, test) {
    if (!subtle) throw new Error('no crypto');
    if (!(plain instanceof Uint8Array)) plain = te.encode(String(plain));
    if (plain.length > MAX) throw new Error('too long');
    const theirs = unb64u(sub.p), auth = unb64u(sub.a);
    if (theirs.length !== 65 || theirs[0] !== 4 || auth.length !== 16) throw new Error('bad keys');
    const mine = test && test.keys ? test.keys : await subtle.generateKey(EC, true, ['deriveBits']);
    const minePub = new Uint8Array(await subtle.exportKey('raw', mine.publicKey));
    const shared = new Uint8Array(await subtle.deriveBits({ name: 'ECDH', public: await subtle.importKey('raw', theirs, EC, false, []) }, mine.privateKey, 256));
    const ikm = await hkdf(auth, shared, concat(te.encode('WebPush: info\0'), theirs, minePub), 32);
    const salt = test && test.salt ? test.salt : crypto.getRandomValues(new Uint8Array(16));
    const cek = await hkdf(salt, ikm, te.encode('Content-Encoding: aes128gcm\0'), 16);
    const nonce = await hkdf(salt, ikm, te.encode('Content-Encoding: nonce\0'), 12);
    const key = await subtle.importKey('raw', cek, 'AES-GCM', false, ['encrypt']);
    // (one record, and the byte 2 after the words says "this is the last one")
    const locked = new Uint8Array(await subtle.encrypt({ name: 'AES-GCM', iv: nonce }, key, concat(plain, new Uint8Array([2]))));
    const head = new Uint8Array(21);
    head.set(salt, 0); new DataView(head.buffer).setUint32(16, 4096); head[20] = 65;
    return concat(head, minePub, locked);
  }
  // sends one alert to one phone through Blokvane's server: 'ok', or why not ('gone': that phone no longer wants
  // alerts; 'key': it has to ask for them again; 'slow', 'later', 'big', 'no', 'off')
  async function send(site, sub, message, o) {
    o = o || {};
    try {
      const body = b64u(await seal(sub, te.encode(JSON.stringify(message))));
      const ctl = typeof AbortController === 'function' ? new AbortController() : null;
      const t = ctl ? setTimeout(() => ctl.abort(), 12000) : 0;
      let r;
      try {
        r = await fetch(site + '/v1/mon/push', { method: 'POST', headers: { 'content-type': 'application/json' }, cache: 'no-store', credentials: 'omit', referrerPolicy: 'no-referrer',
          signal: ctl ? ctl.signal : undefined, keepalive: o.keepalive === true, body: JSON.stringify({ to: sub.e, body, ttl: o.ttl == null ? 1800 : o.ttl, urgency: o.urgency || 'high', topic: o.topic || undefined }) });
      } finally { clearTimeout(t); }
      if (r.status === 429) return 'slow';
      if (!r.ok) return r.status >= 500 ? 'later' : 'no';
      const d = await r.json();
      return d && d.ok === true ? 'ok' : (d && typeof d.why === 'string' ? d.why : 'no');
    } catch (e) { return e && e.message === 'too long' ? 'big' : 'later'; }
  }
  // the server's public key: what a browser is given when it is asked for alerts ('' when alerts are off or the server does not answer)
  async function serverKey(site) {
    try {
      const r = await fetch(site + '/v1/mon/push', { cache: 'no-store', credentials: 'omit', referrerPolicy: 'no-referrer' });
      const d = r.ok ? await r.json() : null;
      return d && d.on === true && typeof d.key === 'string' && unb64u(d.key).length === 65 ? d.key : '';
    } catch (e) { return ''; }
  }
  return { seal, send, serverKey, okSub, b64u, unb64u, MAX };
})();
if (typeof module !== 'undefined' && module.exports) module.exports = BVPUSH;
