// Blokvane on your phone: the small helper that lets a browser offer "Install" (an app icon on the home screen) for
// this page. It keeps nothing and changes nothing: every page still comes straight from the internet, and only when
// the phone is offline does it answer with a short "you're offline" page instead of the browser's error.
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
  else if (ok && (d.t === 'unplug' || d.t === 'off' || d.t === 'away')) title = W(d.t);
  else if (ok && d.t === 'test') { title = W('test'); body = name + ' · ' + W('testSub'); }
  // (which camera: the alert carries a short name for it, and this browser alone knows the camera's code for that name)
  const mark = ok && typeof d.c === 'string' && /^[A-Za-z0-9_-]{8,24}$/.test(d.c) ? d.c : '';
  const code = mark && w.cams && typeof w.cams[mark] === 'string' && /^[A-Za-z0-9_-]{16,64}$/.test(w.cams[mark]) ? w.cams[mark] : '';
  const o = { body, tag: 'bvmon-' + (mark || 'x'), renotify: true, icon: 'mon-192.png', badge: 'mon-badge.png', data: { w: code, id: ok ? monText(d.id, 40) : '' },
    lang: monText(w.lang, 5) || undefined, dir: w.dir === 'rtl' ? 'rtl' : 'auto' };
  if (ok && typeof d.at === 'number' && d.at > 0) o.timestamp = d.at;
  if (ok && (d.t === 'ev' || d.t === 'still')) o.vibrate = [350, 140, 350, 140, 350];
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
self.addEventListener('fetch', e => {
  if (e.request.mode !== 'navigate') return;
  const page = /\/adblock\.html(?:$|[?#])/.test(e.request.url) ? OFFLINE_AD : /\/monitor\.html(?:$|[?#])/.test(e.request.url) ? OFFLINE_MON : OFFLINE;
  e.respondWith(fetch(e.request).catch(() => new Response(page, { headers: { 'Content-Type': 'text/html; charset=utf-8' } })));
});
