// Blokvane Games: who may host a party game. Each game needs one Blokvane member as its host; everyone else in that
// game plays for free, without signing in.
//
// The host signs in on their phone with their email: Blokvane's server emails a code, the phone sends the code back,
// and from then on the phone can ask the server for a pass. A pass is made for one phone in one game (it names that
// phone's own id in the game), lasts a few hours, and carries the server's signature. The phone shows it to the TV
// with "join"; the TV checks the signature with the server's public key (written below), and that the pass names the
// phone that sent it. So nobody can make a pass of their own, and a pass copied out of a game is no use to anyone
// else. The server gives a pass to everyone signed in: 'free' (the free games: 15 questions, the same ones each time)
// or the full games ('pro', 'guest'); joining a game needs none.
//
// The host can also hand the game to another player, who then hosts it with the host's own games until they leave.
// The host's phone asks the server for a pass for that (it names both phones' own ids in the game), and the TV checks it
// the same way. Each person has one hand-over at a time: the TV asks the server every few minutes if it still stands,
// and a newer one ends it.
//
// Written the old way on purpose (no arrow functions, no async): smart TVs from 2018 read this very file.
var BVPASS = (function () {
  var te = new TextEncoder();
  // Blokvane's server, and the public half of the key it signs with (https://blokvane.com/v1/public-key). A test on
  // this computer may name a made-up server and key (window.BV_TEST), believed only on this computer's own address.
  var LOCAL = /^(127\.0\.0\.1|localhost)$/.test(location.hostname || '');
  var TEST = LOCAL && window.BV_TEST && typeof window.BV_TEST === 'object' ? window.BV_TEST : null;
  var API = TEST && typeof TEST.api === 'string' ? TEST.api.replace(/\/$/, '') : 'https://blokvane.com';
  var SPKI = TEST && typeof TEST.spki === 'string' ? TEST.spki : 'MFkwEwYHKoZIzj0CAQYIKoZIzj0DAQcDQgAEkUicMjRqK135ItvE9hQQgws5a+LFrWEFt4F6LAVo4zNIM/9mgPtZiqzogXGKtGBfiDIN35/Af0dZFutEjIpyxA==';
  var DAY = 864e5;
  var subtle = window.crypto && crypto.subtle;
  var norm = function (e) { return String(e || '').trim().toLowerCase(); };
  var unb64 = function (s) { var b = atob(s), u = new Uint8Array(b.length); for (var i = 0; i < b.length; i++) u[i] = b.charCodeAt(i); return u; };
  var unb64url = function (s) { s = String(s).replace(/-/g, '+').replace(/_/g, '/'); while (s.length % 4) s += '='; return unb64(s); };
  var keyP = null;
  function key() {
    if (!keyP) keyP = subtle.importKey('spki', unb64(SPKI), { name: 'ECDSA', namedCurve: 'P-256' }, false, ['verify']);
    return keyP;
  }
  // what a pass says, or null when it isn't one (its shape only: ok() below checks the signature)
  function read(pass) {
    try {
      if (typeof pass !== 'string' || pass.length > 1200) return null;
      var parts = pass.split('.');
      if (parts.length !== 2 || !/^[A-Za-z0-9_-]+$/.test(parts[0]) || !/^[A-Za-z0-9_-]{86}$/.test(parts[1])) return null;
      var p = JSON.parse(new TextDecoder().decode(unb64url(parts[0])));
      return p && typeof p === 'object' && !Array.isArray(p) ? p : null;
    } catch (e) { return null; }
  }
  // Is this a pass that lets the device `mid` host? Signed by Blokvane's server, made for hosting (never a browser's
  // Pro license), for that very device, and not run out. (A TV's clock can be off by a day: a pass that ended less than
  // two days ago still counts here, since it is no use to any other device anyway.)
  function ok(pass, mid) {
    try {
      var p = read(pass);
      if (!subtle || !p || p.v !== 1 || p.typ !== 'host' || typeof p.mid !== 'string' || !/^[0-9a-f]{16}$/.test(p.mid) || p.mid !== mid) return Promise.resolve(false);
      if (!(p.exp * 1000 > Date.now() - 2 * DAY) || !(p.exp * 1000 < Date.now() + 30 * DAY)) return Promise.resolve(false);
      var parts = pass.split('.');
      return key().then(function (k) {
        return subtle.verify({ name: 'ECDSA', hash: 'SHA-256' }, k, unb64url(parts[1]), te.encode(parts[0]));
      }).then(function (good) { return good === true; }, function () { return false; });
    } catch (e) { return Promise.resolve(false); }
  }
  // Is this the signed pass of a TV screen's place on a Blokvane Pro plan (sid: the screen's id, made from its link)?
  // It lasts 8 days, like Pro without the server; a TV's clock can be off by a day.
  function okScreen(pass, sid) {
    try {
      var p = read(pass);
      if (!subtle || !p || p.v !== 1 || p.typ !== 'screen' || typeof p.sid !== 'string' || !/^[0-9a-f]{24}$/.test(p.sid) || p.sid !== sid) return Promise.resolve(false);
      if (!(p.exp * 1000 > Date.now() - DAY) || !(p.exp * 1000 < Date.now() + 30 * DAY)) return Promise.resolve(false);
      var parts = pass.split('.');
      return key().then(function (k) {
        return subtle.verify({ name: 'ECDSA', hash: 'SHA-256' }, k, unb64url(parts[1]), te.encode(parts[0]));
      }).then(function (good) { return good === true; }, function () { return false; });
    } catch (e) { return Promise.resolve(false); }
  }
  // Is this a hand-over's pass from the host `mid` to the player `to`, both in this game? Signed by Blokvane's server and
  // made for a hand-over. (Its time doesn't count here: the TV asks the server about it every few minutes.)
  function okLend(pass, mid, to) {
    try {
      var p = read(pass);
      if (!subtle || !p || p.v !== 1 || p.typ !== 'lend' || typeof p.n !== 'string' || typeof p.mid !== 'string' || typeof p.to !== 'string' ||
        !/^[0-9a-f]{16}$/.test(p.mid) || p.mid !== mid || p.to !== to || p.mid === p.to) return Promise.resolve(false);
      var parts = pass.split('.');
      return key().then(function (k) {
        return subtle.verify({ name: 'ECDSA', hash: 'SHA-256' }, k, unb64url(parts[1]), te.encode(parts[0]));
      }).then(function (good) { return good === true; }, function () { return false; });
    } catch (e) { return Promise.resolve(false); }
  }
  // one request to Blokvane's server: { ok, status, data } (data.message is in plain words when it's a "no")
  function ask(path, body, session) {
    var headers = { 'Content-Type': 'application/json' };
    if (session) headers.Authorization = 'Bearer ' + session;
    var ctl = typeof AbortController === 'function' ? new AbortController() : null;
    var t = setTimeout(function () { if (ctl) ctl.abort(); }, 15000);
    return fetch(API + path, { method: 'POST', headers: headers, body: JSON.stringify(body || {}), credentials: 'omit', cache: 'no-store', signal: ctl ? ctl.signal : undefined })
      .then(function (r) { return r.json().then(function (d) { return { ok: r.ok, status: r.status, data: d && typeof d === 'object' ? d : {} }; }, function () { return { ok: false, status: r.status, data: {} }; }); })
      .then(function (x) { clearTimeout(t); return x; }, function () { clearTimeout(t); return { ok: false, status: 0, data: {} }; });
  }
  var OFFLINE = 'Can\'t reach Blokvane right now. Check the internet and try again.';
  // 1. the email: the server sends a code to it. -> { id, poll } or { error }
  function start(email) {
    var e = norm(email);
    if (!e) return Promise.resolve({ error: 'Type your email.' });
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(e)) return Promise.resolve({ error: 'That doesn\'t look like an email address.' });
    return ask('/v1/auth/start', { email: e, via: 'ext', purpose: 'login' }).then(function (r) {
      if (r.ok && typeof r.data.id === 'string' && typeof r.data.poll === 'string') return { id: r.data.id, poll: r.data.poll, email: e };
      return { error: r.status ? (r.data.message || 'That didn\'t work. Try again in a minute.') : OFFLINE, code: r.data.error || '' };
    });
  }
  // 2. the code from the email. -> { session, email } or { error }
  function finish(id, poll, code, device) {
    var c = String(code || '').replace(/[^0-9]/g, '');
    if (c.length !== 8) return Promise.resolve({ error: 'Type the 8 numbers from the email.' });
    return ask('/v1/auth/code', { id: id, poll: poll, code: c, device_id: device || undefined }).then(function (r) {
      // (pro and plan: what the server says this person has, with the sign-in itself, so nothing about free days is
      // ever shown to someone with Pro, not even for a moment)
      if (r.ok && typeof r.data.session === 'string') return { session: r.data.session, email: norm(r.data.email), pro: r.data.pro === true, plan: typeof r.data.plan === 'string' ? r.data.plan : '' };
      return { error: r.status ? (r.data.message || 'That code is not right. Check the email and try again.') : OFFLINE, code: r.data.error || '' };
    });
  }
  // 3. a pass for this device in one game. -> { pass, exp, plan }, or { error, code } ('no_plan': signed in, but
  //    this email has no Blokvane Pro and no running trial; 'signed_out': sign in again)
  function forGame(session, mid) {
    if (!session) return Promise.resolve({ error: 'Sign in first.', code: 'signed_out' });
    return ask('/v1/games/pass', { mid: mid }, session).then(function (r) {
      if (r.ok && typeof r.data.pass === 'string') return { pass: r.data.pass, exp: +r.data.exp || 0, plan: String(r.data.plan || '') };
      return { error: r.status ? (r.data.message || 'That didn\'t work. Try again in a minute.') : OFFLINE, code: r.status ? (r.data.error || 'error') : 'offline' };
    });
  }
  // 4. the host hands the game to another player (mid: this phone's own id in the game, to: that player's).
  //    -> { lend, plan }, or { error, code }
  function lend(session, mid, to) {
    if (!session) return Promise.resolve({ error: 'Sign in first.', code: 'signed_out' });
    return ask('/v1/games/lend', { mid: mid, to: to }, session).then(function (r) {
      if (r.ok && typeof r.data.lend === 'string') return { lend: r.data.lend, plan: String(r.data.plan || '') };
      return { error: r.status ? (r.data.message || 'That didn\'t work. Try again in a minute.') : OFFLINE, code: r.status ? (r.data.error || 'error') : 'offline' };
    });
  }
  // 5. the TV of a game that was handed over, every few minutes: does the hand-over still stand? -> { lend, plan } (a
  //    new pass for it), { over: true } (its host has handed over another game since, or it ended), or { error } (the
  //    server can't be reached, or is busy: ask again in a minute)
  function lendCheck(pass) {
    return ask('/v1/games/lend/check', { lend: pass }).then(function (r) {
      if (r.ok && typeof r.data.lend === 'string') return { lend: r.data.lend, plan: String(r.data.plan || '') };
      if (r.status === 410 || r.status === 400) return { over: true };
      return { error: r.status || 'offline' };
    });
  }
  // 6. ... and when it ends (the host took the game back, the player left, the game closed): the server forgets it
  function lendEnd(pass) { return ask('/v1/games/lend/end', { lend: pass }).then(function () { return true; }); }
  // 7. the way to Blokvane's own pay box for the person signed in here: a link that works once, for two minutes, and
  //    only leads to the plans page or the account page. -> { url } or { error }
  function site(session, to) {
    if (!session) return Promise.resolve({ error: 'Sign in first.', code: 'signed_out' });
    return ask('/v1/auth/site', { to: to === 'account' ? 'account' : 'pricing' }, session).then(function (r) {
      if (r.ok && typeof r.data.url === 'string' && r.data.url.indexOf(API + '/enter?') === 0) return { url: r.data.url };
      return { error: r.status || 'offline' };
    });
  }
  function signOut(session) { return session ? ask('/v1/auth/logout', {}, session).then(function () { return true; }) : Promise.resolve(true); }
  // 8. a self-destructing message from the app (KeyVane's "Send a secret"): the app locked it, and only what is locked
  //    comes through here. make (signed in): -> { id, expires_at, views }; drop: -> { ok }; look: -> { views_left, ... };
  //    or { error, code }
  function secret(kind, body, session) {
    if (['make', 'drop', 'look'].indexOf(kind) < 0) return Promise.resolve({ error: 'no', code: 'no' });
    if (kind === 'make' && !session) return Promise.resolve({ error: 'Sign in first.', code: 'signed_out' });
    var b = body && typeof body === 'object' ? body : {}, send = {};
    (kind === 'make' ? ['iv', 'ct', 'salt', 'proof', 'views', 'hours'] : kind === 'drop' ? ['id', 'proof'] : ['id']).forEach(function (k) { if (b[k] !== undefined) send[k] = b[k]; });
    return ask('/v1/secret/' + kind, send, kind === 'make' ? session : null).then(function (r) {
      if (r.ok) return r.data;
      return { error: r.status ? (r.data.message || 'That didn\'t work. Try again in a minute.') : OFFLINE, code: r.status ? (r.data.error || 'error') : 'offline' };
    });
  }
  // 9. KeyVane's emergency access from the app (a kit locked by the app; pass.js carries only that, signed in):
  //    save, checkin, state, pause, drop -> what the server says, or { error, code }
  function emergency(kind, body, session) {
    var keys = { save: ['id', 'iv', 'ct', 'proof', 'wrap', 'trusted_name', 'trusted_email', 'owner_name', 'days'], checkin: [], state: [], pause: ['id', 'paused'], drop: ['id'] };
    if (!keys[kind]) return Promise.resolve({ error: 'no', code: 'no' });
    if (!session) return Promise.resolve({ error: 'Sign in first.', code: 'signed_out' });
    var b = body && typeof body === 'object' ? body : {}, send = {};
    keys[kind].forEach(function (k) { if (b[k] !== undefined && b[k] !== null) send[k] = b[k]; });
    return ask('/v1/emergency/' + kind, send, session).then(function (r) {
      if (r.ok) return r.data;
      return { error: r.status ? (r.data.message || 'That didn\'t work. Try again in a minute.') : OFFLINE, code: r.status ? (r.data.error || 'error') : 'offline' };
    });
  }
  // 10. who is signed in, whether they have Pro, and what they set up on any device (KeyVane's vault and where it is
  //     kept, the cloud they chose, Sync, the TV screens): never a secret, and nothing from inside a vault.
  //     me(session, device, hint) -> { email, pro, plan, setup } or { error, code }; setup(session, patch) -> { setup }
  function me(session, device, hint) {
    if (!session) return Promise.resolve({ error: 'Sign in first.', code: 'signed_out' });
    var b = {};
    if (/^[0-9a-f]{32}$/.test(String(device || ''))) b.device_id = device;
    if (/^[0-9a-f]{32}$/.test(String(hint || ''))) b.hint = hint;
    return ask('/v1/me', b, session).then(function (r) {
      if (r.ok) return r.data;
      return { error: r.status ? (r.data.message || 'That didn\'t work. Try again in a minute.') : OFFLINE, code: r.status ? (r.data.error || 'error') : 'offline' };
    });
  }
  function setup(session, patch) {
    if (!session) return Promise.resolve({ error: 'Sign in first.', code: 'signed_out' });
    var p = patch && typeof patch === 'object' ? patch : {}, send = { by: 'phone' };
    ['cloud', 'kv', 'tv', 'replace'].forEach(function (k) { if (p[k] !== undefined) send[k] = p[k]; });
    return ask('/v1/setup/put', { setup: send }, session).then(function (r) {
      if (r.ok) return r.data;
      return { error: r.status ? (r.data.message || 'That didn\'t work. Try again in a minute.') : OFFLINE, code: r.status ? (r.data.error || 'error') : 'offline', kv: r.data && r.data.kv || null };
    });
  }
  // 11. deleting the account from the app (the app asks, signed in): start emails a code to the account's address
  //     -> { id, poll }; finish(id, poll, code) deletes the account and everything kept with it -> { ok }
  function account(kind, body, session) {
    if (kind !== 'start' && kind !== 'finish') return Promise.resolve({ error: 'no', code: 'no' });
    if (!session) return Promise.resolve({ error: 'Sign in first.', code: 'signed_out' });
    var b = body && typeof body === 'object' ? body : {}, send = {};
    if (kind === 'finish') { send.id = String(b.id || '').slice(0, 64); send.poll = String(b.poll || '').slice(0, 100); send.code = String(b.code || '').replace(/[^0-9]/g, '').slice(0, 8); }
    return ask('/v1/account/delete/' + kind, send, session).then(function (r) {
      if (r.ok) return r.data;
      return { error: r.status ? (r.data.message || 'That didn\'t work. Try again in a minute.') : OFFLINE, code: r.status ? (r.data.error || 'error') : 'offline' };
    });
  }
  // 12. the iPhone app's in-app purchase (signed in): token -> { token } (the account's code Apple keeps with the
  //     purchase); sync({ jws, device_id, hint }) -> { pro, plan, ends_at } once Blokvane's server checked Apple's word
  function store(kind, body, session) {
    if (kind !== 'token' && kind !== 'sync') return Promise.resolve({ error: 'no', code: 'no' });
    if (!session) return Promise.resolve({ error: 'Sign in first.', code: 'signed_out' });
    var b = body && typeof body === 'object' ? body : {}, send = {};
    if (kind === 'sync') {
      send.jws = (Array.isArray(b.jws) ? b.jws : []).filter(function (x) { return typeof x === 'string' && x.length < 20000; }).slice(0, 20);
      if (/^[0-9a-f]{32}$/.test(String(b.device_id || ''))) send.device_id = b.device_id;
      if (/^[0-9a-f]{32}$/.test(String(b.hint || ''))) send.hint = b.hint;
    }
    return ask('/v1/store/apple/' + kind, send, session).then(function (r) {
      if (r.ok) return r.data;
      return { error: r.status ? (r.data.message || 'That didn\'t work. Try again in a minute.') : OFFLINE, code: r.status ? (r.data.error || 'error') : 'offline' };
    });
  }
  return { start: start, finish: finish, forGame: forGame, lend: lend, lendCheck: lendCheck, lendEnd: lendEnd, site: site, signOut: signOut, secret: secret, emergency: emergency, me: me, setup: setup, account: account, store: store, ok: ok, okScreen: okScreen, okLend: okLend, read: read, norm: norm, api: API };
})();
