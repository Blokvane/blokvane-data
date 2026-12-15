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
self.addEventListener('fetch', e => {
  if (e.request.mode !== 'navigate') return;
  const page = /\/adblock\.html(?:$|[?#])/.test(e.request.url) ? OFFLINE_AD : /\/monitor\.html(?:$|[?#])/.test(e.request.url) ? OFFLINE_MON : OFFLINE;
  e.respondWith(fetch(e.request).catch(() => new Response(page, { headers: { 'Content-Type': 'text/html; charset=utf-8' } })));
});
