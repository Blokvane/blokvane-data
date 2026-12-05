// Self-destructing messages: locking a message and opening it again. The very same file is in Blokvane's extension
// (lib/sdcrypt.js) and on the page that opens a message (app.blokvane.com/s/sdcrypt.js); the phone's app does the same
// in Dart (lib/secret_msg.dart), tested to give the same bytes.
//
// - A random link key (32 bytes) goes in the link, after the # (a browser never sends that part anywhere).
// - With a passphrase, a key is also made from it (PBKDF2, SHA-256, 310,000 rounds, a random 16-byte salt kept by the
//   server), and both keys together make the keys below. Without one, the link key alone does.
// - HKDF (SHA-256) makes two keys from that: one locks the message (AES-256-GCM), the other is the proof the server
//   asks for before it hands the locked message over (it keeps only a keyed hash of the proof).
// So the server never has what it takes to read a message, and a wrong passphrase can only be tried online, a few
// times, before the message deletes itself.
var SDCrypt = (function () {
  var te = new TextEncoder(), td = new TextDecoder();
  var V = 'blokvane-sd-v1', ROUNDS = 310000;
  var subtle = (typeof crypto !== 'undefined' && crypto.subtle) || null;
  function b64u(u8) { var s = ''; for (var i = 0; i < u8.length; i++) s += String.fromCharCode(u8[i]); return btoa(s).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, ''); }
  function unb64u(s) { s = String(s).replace(/-/g, '+').replace(/_/g, '/'); while (s.length % 4) s += '='; var b = atob(s), u = new Uint8Array(b.length); for (var i = 0; i < b.length; i++) u[i] = b.charCodeAt(i); return u; }
  function rand(n) { var u = new Uint8Array(n); crypto.getRandomValues(u); return u; }
  function hkdf(ikm, info) {
    return subtle.importKey('raw', ikm, 'HKDF', false, ['deriveBits']).then(function (k) {
      return subtle.deriveBits({ name: 'HKDF', hash: 'SHA-256', salt: te.encode(V), info: te.encode(info) }, k, 256);
    }).then(function (b) { return new Uint8Array(b); });
  }
  function passKey(pass, salt) {
    return subtle.importKey('raw', te.encode(String(pass).normalize('NFC')), 'PBKDF2', false, ['deriveBits']).then(function (k) {
      return subtle.deriveBits({ name: 'PBKDF2', hash: 'SHA-256', salt: salt, iterations: ROUNDS }, k, 256);
    }).then(function (b) { return new Uint8Array(b); });
  }
  // the key that locks, and the proof: from the link key, and the passphrase when there is one
  function keys(link, pass, salt) {
    var start = pass ? passKey(pass, salt).then(function (p) { var ikm = new Uint8Array(64); ikm.set(link); ikm.set(p, 32); return ikm; }) : Promise.resolve(link);
    return start.then(function (ikm) {
      return Promise.all([hkdf(ikm, 'enc'), hkdf(ikm, 'proof')]).then(function (two) { return { enc: two[0], proof: b64u(two[1]) }; });
    });
  }
  // Locks a message. -> { key (for the link), iv, ct, salt ('' without a passphrase), proof }
  // (fixed: for the tests only, the random bytes to use: { link, salt, iv })
  function lock(text, pass, fixed) {
    fixed = fixed || {};
    var link = fixed.link || rand(32), salt = pass ? (fixed.salt || rand(16)) : new Uint8Array(0), iv = fixed.iv || rand(12);
    return keys(link, pass, salt).then(function (k) {
      return subtle.importKey('raw', k.enc, 'AES-GCM', false, ['encrypt']).then(function (key) {
        return subtle.encrypt({ name: 'AES-GCM', iv: iv, additionalData: te.encode(V) }, key, te.encode(JSON.stringify({ v: 1, t: String(text) })));
      }).then(function (ct) { return { key: b64u(link), iv: b64u(iv), ct: b64u(new Uint8Array(ct)), salt: pass ? b64u(salt) : '', proof: k.proof }; });
    });
  }
  // The proof for a link key (and passphrase, with the salt the server gave).
  function proof(key, pass, salt) { return keys(unb64u(key), pass, salt ? unb64u(salt) : new Uint8Array(0)).then(function (k) { return k.proof; }); }
  // Opens what the server handed over. -> the message (a wrong key throws)
  function open(key, pass, salt, iv, ct) {
    return keys(unb64u(key), pass, salt ? unb64u(salt) : new Uint8Array(0)).then(function (k) {
      return subtle.importKey('raw', k.enc, 'AES-GCM', false, ['decrypt']).then(function (dk) {
        return subtle.decrypt({ name: 'AES-GCM', iv: unb64u(iv), additionalData: te.encode(V) }, dk, unb64u(ct));
      });
    }).then(function (b) { var m = JSON.parse(td.decode(b)); if (!m || m.v !== 1 || typeof m.t !== 'string') throw new Error('bad'); return m.t; });
  }
  var BASE = 'https://app.blokvane.com/s/';
  // the link to send: the message's id and the link key, after the #
  function link(id, key) { return BASE + '#' + id + '.' + key; }
  // the id and key of a link (or its part after the #), or null
  function parse(s) {
    var m = /^(?:https:\/\/app\.blokvane\.com\/s\/)?#?([A-Za-z0-9_-]{22})\.([A-Za-z0-9_-]{43})$/.exec(String(s || '').trim());
    return m ? { id: m[1], key: m[2] } : null;
  }
  return { lock: lock, proof: proof, open: open, link: link, parse: parse, b64u: b64u, unb64u: unb64u, V: V, ROUNDS: ROUNDS, BASE: BASE };
})();
if (typeof module !== 'undefined' && module.exports) module.exports = SDCrypt;
