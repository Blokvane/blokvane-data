// Blokvane on your phone: the small helper that lets a browser offer "Install" (an app icon on the home screen) for
// this page. Every page still comes straight from the internet, and only when the phone is offline does it answer
// with a short "you're offline" page instead of the browser's error. One thing is kept on the phone: Monitor's own
// files, so the monitor opens at once (see "Monitor opens at once" below). It also shows Monitor's alerts.
const OFFLINE = '<!doctype html><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>Blokvane</title>' +
  '<body style="margin:0;min-height:100vh;display:grid;place-items:center;background:#0b0f17;color:#f3f5fa;font:18px/1.5 system-ui,sans-serif;text-align:center;padding:24px">' +
  '<div><svg viewBox="10 0 40 52" width="72" height="94" aria-hidden="true"><path d="M14 25.74A16 16 0 0 1 46 25.74V44.67A5.333 5.333 0 0 1 35.333 44.67A5.333 5.333 0 0 1 24.667 44.67A5.333 5.333 0 0 1 14 44.67Z" fill="#fff"/><ellipse cx="24.21" cy="24.37" rx="2.34" ry="3.12" fill="#2d1b40"/><ellipse cx="35.66" cy="24.37" rx="2.34" ry="3.12" fill="#2d1b40"/><circle cx="24.99" cy="23.01" r=".72" fill="#fff"/><circle cx="36.44" cy="23.01" r=".72" fill="#fff"/></svg><h1 style="font-size:24px;margin:8px 0">You\'re offline</h1><p style="color:#9ca8bb">Blokvane needs the internet to reach your computer. Connect, then try again.</p>' +
  '<button onclick="location.reload()" style="margin-top:12px;font:700 17px system-ui;padding:14px 22px;border:0;border-radius:16px;background:#ff6b5e;color:#fff">Try again</button></div></body>';
self.addEventListener('install', () => self.skipWaiting());
self.addEventListener('activate', e => e.waitUntil(self.clients.claim()));
// (the Ad Blocker app has its own look and nothing to do with a computer: its "you're offline" page says so)
const OFFLINE_AD = '<!doctype html><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>Blokvane Ad Blocker</title>' +
  '<body style="margin:0;min-height:100vh;display:grid;place-items:center;background:#f5efe3;color:#1f1b16;font:18px/1.5 system-ui,sans-serif;text-align:center;padding:24px">' +
  '<div><img src="ads-192.png" alt="" width="84" height="84" style="border-radius:20px"><h1 style="font:700 30px Georgia,serif;margin:14px 0 6px">You\'re offline</h1><p style="color:#5d554a;margin:0">This app needs the internet to look at this phone. Connect, then try again.</p>' +
  '<button onclick="location.reload()" style="margin-top:18px;font:700 17px system-ui;padding:14px 24px;border:0;border-radius:999px;background:#1f1b16;color:#fff;box-shadow:0 6px 0 #d94c42">Try again</button></div></body>';
// (Monitor has its own look too, and reaches a camera, not a computer)
const OFFLINE_MON = '<!doctype html><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>Blokvane Monitor</title>' +
  '<body style="margin:0;min-height:100vh;display:grid;place-items:center;background:#0f1326;color:#f6f1e6;font:18px/1.5 system-ui,sans-serif;text-align:center;padding:24px">' +
  '<div><img src="mon-192.png" alt="" width="84" height="84" style="border-radius:20px"><h1 style="font-size:26px;margin:14px 0 6px">You\'re offline</h1><p style="color:#a7aecb;margin:0">Monitor needs the internet to reach the camera. Connect, then try again.</p>' +
  '<button onclick="location.reload()" style="margin-top:18px;font:700 17px system-ui;padding:14px 24px;border:0;border-radius:16px;background:#ff6b5e;color:#fff">Try again</button></div></body>';
// ---------- Monitor: an alert while Monitor is closed ----------
// The camera noticed something and sent this phone a locked message (mon-push.js); the browser unlocked it and woke
// this helper with it. It shows the alert, in the phone's own language (monitor.js keeps the few words it needs in
// this browser), and a tap opens the camera. Every message is shown: a browser takes alerts away from a page that
// receives one and shows nothing.
const MON_WORDS = { kinds: { sound: 'Sound', cry: 'Baby crying', bark: 'Dog barking', meow: 'Cat meowing', cough: 'Coughing', glass: 'Glass breaking', move: 'Movement', bigmove: 'A lot of movement',
  wake: 'Moving after a long quiet spell', 'in.person': 'Someone came into view', 'out.person': 'Someone left the view', 'in.dog': 'A dog came into view', 'out.dog': 'A dog left the view',
  'in.cat': 'A cat came into view', 'out.cat': 'A cat left the view' },
  names: { voice: 'A voice', cry: 'Baby crying', music: 'Music', bells: 'A bell', cough: 'Coughing or sneezing', breath: 'Breathing or snoring', steps: 'Footsteps', clap: 'Clapping', dog: 'Dog barking',
    cat: 'Cat meowing', bird: 'A bird', knock: 'Knocking', glass: 'Glass breaking', water: 'Water', storm: 'Thunder or wind', alarm: 'An alarm or ringing', engine: 'An engine or a machine', typing: 'Typing',
    bang: 'A bang' }, some: 'Something', still: 'Still going on: {what}', bat: 'The camera\'s battery is low ({n}%)',
  unplug: 'The camera device was unplugged', off: 'The camera was stopped', away: 'The camera is no longer on its phone\'s screen', test: 'Alerts are on',
  mic: 'The microphone was switched off at the camera', pin: 'Someone is trying PINs at the camera', broke: 'The locked camera was closed',
  testSub: 'This is how an alert from this camera arrives.', cam: 'Camera', cams: {} };
async function monWords() {
  try { const c = await caches.open('bvmon'); const r = await c.match('words'); const w = r ? await r.json() : null; if (w && typeof w === 'object' && w.kinds) return w; } catch (e) {}
  return MON_WORDS;
}
const monText = (v, max) => String(v == null ? '' : v).replace(/[\u0000-\u001f\u007f\u2028\u2029]/g, ' ').trim().slice(0, max || 80);
async function monShow(d) {
  const w = await monWords(), W = k => monText(typeof w[k] === 'string' ? w[k] : MON_WORDS[k], 120);
  const ok = !!d && d.k === 'mon' && typeof d.t === 'string';
  const name = (ok ? monText(d.name, 40) : '') || W('cam');
  // what it was: the name of the sound when the camera could tell ("A voice"), else the kind of event ("Sound")
  const names = w.names && typeof w.names === 'object' ? w.names : MON_WORDS.names;
  const named = ok && d.top === 'sound' && typeof d.what === 'string' && typeof (names[d.what] || MON_WORDS.names[d.what]) === 'string' ? monText(names[d.what] || MON_WORDS.names[d.what], 80) : '';
  const kind = named || (ok && typeof d.top === 'string' ? monText((w.kinds || {})[d.top] || MON_WORDS.kinds[d.top] || w.some || MON_WORDS.some, 80) : '');
  let title = 'Blokvane Monitor', body = name;
  if (ok && d.t === 'ev') title = kind;
  else if (ok && d.t === 'still') title = W('still').replace('{what}', kind);
  else if (ok && d.t === 'bat') title = W('bat').replace('{n}', String(d.n | 0));
  else if (ok && (d.t === 'unplug' || d.t === 'off' || d.t === 'away' || d.t === 'mic' || d.t === 'pin' || d.t === 'broke')) title = W(d.t);
  else if (ok && d.t === 'test') { title = W('test'); body = name + ' · ' + W('testSub'); }
  // (which camera: the alert carries a short name for it, and this browser alone knows the camera's code for that name)
  const mark = ok && typeof d.c === 'string' && /^[A-Za-z0-9_-]{8,24}$/.test(d.c) ? d.c : '';
  const code = mark && w.cams && typeof w.cams[mark] === 'string' && /^[A-Za-z0-9_-]{16,64}$/.test(w.cams[mark]) ? w.cams[mark] : '';
  const o = { body, tag: 'bvmon-' + (mark || 'x'), renotify: true, icon: 'mon-192.png', badge: 'mon-badge.png', data: { w: code, id: ok ? monText(d.id, 40) : '' },
    lang: monText(w.lang, 5) || undefined, dir: w.dir === 'rtl' ? 'rtl' : 'auto' };
  if (ok && typeof d.at === 'number' && d.at > 0) o.timestamp = d.at;
  if (ok && (d.t === 'ev' || d.t === 'still' || d.t === 'pin' || d.t === 'broke')) o.vibrate = [350, 140, 350, 140, 350];
  // (a very small picture of the moment, when the camera sent one and it is what it says it is)
  if (ok && typeof d.pic === 'string' && d.pic.length < 3600 && /^data:image\/(jpeg|webp);base64,[A-Za-z0-9+/=]+$/.test(d.pic)) o.image = d.pic;
  return self.registration.showNotification(title || 'Blokvane Monitor', o);
}
self.addEventListener('push', e => {
  let d = null;
  try { d = e.data ? e.data.json() : null; } catch (er) { d = null; }
  e.waitUntil(monShow(d).catch(() => self.registration.showNotification('Blokvane Monitor', { tag: 'bvmon-x', icon: 'mon-192.png' })));
});
self.addEventListener('notificationclick', e => {
  const d = (e.notification && e.notification.data) || {};
  e.notification.close();
  const hash = d.w ? '#w.' + d.w : '';
  e.waitUntil((async () => {
    const all = await self.clients.matchAll({ type: 'window', includeUncontrolled: true });
    for (const c of all) {
      if (!/\/monitor\.html(?:$|[?#])/.test(c.url)) continue;
      // (Monitor is open somewhere: that window comes forward and goes to the camera)
      try { c.postMessage({ k: 'mon-open', w: d.w || '' }); if (c.focus) await c.focus(); return; } catch (er) {}
    }
    if (self.clients.openWindow) await self.clients.openWindow('monitor.html' + hash);
  })());
});
// ---------- Monitor opens at once ----------
// A baby monitor that takes seconds to open is no use at night. So Monitor's own files are kept on the phone:
//   its page (monitor.html)        answered from the phone at once, while a fresh copy is fetched for the next time;
//                                  when that copy is a new one, the open page is told and takes it by itself
//   files with "?v=" in the name   they never change (a change gets a new number): from the phone, fetched only once
//   its few pictures               from the phone at once, refreshed behind
// Nothing else is kept (the other apps' pages, and the big models a camera loads, still come from the internet), and
// nothing that is kept ever leaves the phone.
const MON_KEEP = 'bvmon-files-1';
const MON_SCOPE = (() => { try { return new URL(self.registration.scope).pathname; } catch (e) { return '/go/'; } })();
const MON_FILE = /^(?:monitor\.(?:css|js|webmanifest)|mon-[\w-]+\.(?:js|png)|lang\/mon-[a-z]{2}\.js|(?:theme|compat|wt-core|wt-net|live-kit|qrcode|stores|cast-config)\.js)$/;
const monPath = u => (u.pathname.indexOf(MON_SCOPE) === 0 ? u.pathname.slice(MON_SCOPE.length) : '');
const monGood = r => !!r && r.ok && r.status === 200 && r.type === 'basic';
async function monPage(e) {
  let c = null, hit = null;
  const key = MON_SCOPE + 'monitor.html';
  try { c = await caches.open(MON_KEEP); hit = await c.match(key); } catch (er) {}
  const fresh = fetch(e.request).then(async r => {
    if (!c || !monGood(r)) return r;
    try {
      const now = await r.clone().text(), was = hit ? await hit.clone().text() : null;
      if (now !== was) {
        await c.put(key, r.clone());
        // (a page that is open on the copy from before takes the new one when it is at rest: monitor.js)
        if (was != null) { const all = await self.clients.matchAll({ type: 'window', includeUncontrolled: true }); for (const w of all) { if (/\/monitor\.html(?:$|[?#])/.test(w.url)) w.postMessage({ k: 'mon-new' }); } }
      }
    } catch (er) {}
    return r;
  });
  if (hit) { e.waitUntil(fresh.catch(() => {})); return hit.clone(); }
  return fresh.catch(() => new Response(OFFLINE_MON, { headers: { 'Content-Type': 'text/html; charset=utf-8' } }));
}
// a file that never changes under its "?v=" name: from the phone when it is there, else fetched once and kept (and
// the copies of it under an older number are thrown away)
async function monFixed(e, u) {
  let c = null;
  try { c = await caches.open(MON_KEEP); const hit = await c.match(e.request); if (hit) return hit; } catch (er) {}
  const r = await fetch(e.request);
  if (c && monGood(r)) {
    const copy = r.clone();
    e.waitUntil((async () => {
      try {
        await c.put(e.request, copy);
        for (const k of await c.keys()) { const ku = new URL(k.url); if (ku.pathname === u.pathname && ku.search !== u.search) await c.delete(k); }
      } catch (er) {}
    })());
  }
  return r;
}
// a small picture or the like: from the phone at once when it is there, and refreshed behind
async function monSoft(e) {
  let c = null, hit = null;
  try { c = await caches.open(MON_KEEP); hit = await c.match(e.request); } catch (er) {}
  const fresh = fetch(e.request).then(r => { if (c && monGood(r)) { const copy = r.clone(); e.waitUntil(c.put(e.request, copy).catch(() => {})); } return r; });
  if (hit) { e.waitUntil(fresh.catch(() => {})); return hit; }
  return fresh;
}
self.addEventListener('fetch', e => {
  const rq = e.request;
  if (rq.method === 'GET') {
    let u = null;
    try { u = new URL(rq.url); } catch (er) { u = null; }
    if (u && u.origin === self.location.origin) {
      const p = monPath(u);
      if (rq.mode === 'navigate' && p === 'monitor.html') { e.respondWith(monPage(e)); return; }
      if (rq.mode !== 'navigate' && MON_FILE.test(p)) { e.respondWith(/^\?v=[\w.-]{1,12}$/.test(u.search) ? monFixed(e, u) : monSoft(e)); return; }
    }
  }
  if (e.request.mode !== 'navigate') return;
  const page = /\/adblock\.html(?:$|[?#])/.test(e.request.url) ? OFFLINE_AD : /\/monitor\.html(?:$|[?#])/.test(e.request.url) ? OFFLINE_MON : OFFLINE;
  e.respondWith(fetch(e.request).catch(() => new Response(page, { headers: { 'Content-Type': 'text/html; charset=utf-8' } })));
});
