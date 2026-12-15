// Blokvane Monitor (monitor.html): a pet or baby monitor made from any two devices. One is the camera and stays in
// the room; the other watches and listens, from the next room or from anywhere. It is the same page in a browser, as
// an icon on the home screen, and inside the Blokvane app (which shows it as its own Monitor screen).
//
// What is after the # in the address says what to do (browsers never send that part to any website):
//   (nothing)      the first page: use this device as the camera, watch a camera, the cameras this device knows
//   c.<secret>     this device is the camera of that monitor ("c" alone: of its own monitor)
//   w.<secret>     watch that monitor
// The secret is the whole key: whoever has the code may watch, and nobody else can. "Make a new code" on the camera
// shuts everyone out again.
//
// How it connects: the two devices meet in a room made from the secret (live-kit.js: sealed and signed on the
// devices, through free public relays), then the picture and the sound go straight from one device to the other,
// encrypted by the browser (WebRTC). Nothing is recorded, nothing passes through Blokvane's server, and there is no
// account. What the watching device asks of the camera (turn the light on, flip the camera, play a lullaby) goes on
// that same straight line.
//
// Kept on this device only: its camera's code and name, the cameras it watches, a few choices, the language.
// Its words in six more languages are in lang/mon-<code>.js (checked by tools/test-monitor.js).
(() => {
  'use strict';
  const V = '1';
  const L = BVLIVE, C = BVWT_CORE;
  const ua = navigator.userAgent || '';
  // Inside the Blokvane app (it adds its name to what the browser says it is): the app scans codes with the phone's own
  // camera, keeps the screen on and dims it, buzzes, and puts icons on the home screen (from its mark 0.4 on).
  const NATIVE = /\bBlokvaneApp\//.test(ua);
  const APPV = parseFloat((/\bBlokvaneApp\/(\d+(?:\.\d+)?)/.exec(ua) || [])[1] || '0') || 0;
  const APP_NEW = NATIVE && APPV >= 0.4;
  const IPAD = /iPad/.test(ua) || (/Macintosh/.test(ua) && navigator.maxTouchPoints > 1);
  const plat = () => (/iPhone|iPod/.test(ua) || IPAD ? 'ios' : /Android/.test(ua) ? 'android' : 'desktop');
  // (words say "this phone" on a phone and "this device" on a tablet or a computer)
  const PHONE = plat() !== 'desktop' && !IPAD && !/Android(?!.*Mobile)/.test(ua);
  const DV = (phone, device) => (PHONE ? phone : device);
  const HERE = location.origin + location.pathname.replace(/[^/]*$/, '');
  const PAGE = HERE + 'monitor.html';
  const root = document.getElementById('app');
  const native = m => { try { if (NATIVE && window.BvNative) { BvNative.postMessage(typeof m === 'string' ? m : JSON.stringify(m)); return true; } } catch (e) {} return false; };
  const standalone = () => { try { return matchMedia('(display-mode: standalone)').matches || matchMedia('(display-mode: fullscreen)').matches || navigator.standalone === true; } catch (e) { return false; } };

  // ---------------------------------------------------------------- what is kept on this device
  const own = {
    get(k, d) { try { const v = localStorage.getItem('bvmon:' + k); return v == null ? d : JSON.parse(v); } catch (e) { return d; } },
    set(k, v) { try { localStorage.setItem('bvmon:' + k, JSON.stringify(v)); } catch (e) {} },
    del(k) { try { localStorage.removeItem('bvmon:' + k); } catch (e) {} }
  };
  const okSecret = s => typeof s === 'string' && /^[A-Za-z0-9_-]{16,64}$/.test(s);
  const clean = (v, max) => L.clean(v, max || 40);
  function deviceName() {
    return IPAD ? 'iPad' : /iPhone/.test(ua) ? 'iPhone' : /Android/.test(ua) ? ((/;\s*([^;)]+?)\s+Build/.exec(ua) || [])[1] || 'Android').slice(0, 30) : /Mac/.test(ua) ? 'Mac' : /Windows/.test(ua) ? 'Windows' : 'Camera';
  }
  // this device's own camera: its code and its name, the same every time, so a phone that watched it once finds it again
  function myCam() {
    let c = own.get('cam', null);
    if (!c || !okSecret(c.s)) { c = { s: L.newSecret(), name: '', made: Date.now() }; own.set('cam', c); }
    return c;
  }
  const camSet = patch => { const c = Object.assign(myCam(), patch); own.set('cam', c); return c; };
  // the cameras this device watches: [{ s, name, seen }]
  const saved = () => { const l = own.get('saved', []); return Array.isArray(l) ? l.filter(x => x && okSecret(x.s)).slice(0, 12) : []; };
  function savedPut(s, patch) {
    const l = saved(), i = l.findIndex(x => x.s === s);
    const it = Object.assign(i >= 0 ? l[i] : { s, name: '', seen: 0 }, patch || {});
    if (i >= 0) l.splice(i, 1);
    l.unshift(it);
    own.set('saved', l.slice(0, 12));
    return it;
  }
  const savedDrop = s => own.set('saved', saved().filter(x => x.s !== s));
  async function member(key) {
    const jwk = own.get('me:' + key, null);
    let me;
    try { me = await C.newMember(jwk || undefined); } catch (e) { me = await C.newMember(); }
    if (!jwk) own.set('me:' + key, me.jwk);
    return me;
  }

  // ---------------------------------------------------------------- words (English here; six more in lang/mon-<code>.js)
  const LANGS = [['en', 'English'], ['es', 'Español'], ['fr', 'Français'], ['ar', 'العربية'], ['hi', 'हिन्दी'], ['bn', 'বাংলা'], ['zh', '中文']];
  const WORDS = {};
  let lang = 'en';
  window.BVMON = { add(code, words) { if (typeof code === 'string' && words && typeof words === 'object') WORDS[code] = words; } };
  function pickLang() {
    const sv = own.get('lang', '');
    if (LANGS.some(l => l[0] === sv)) return sv;
    for (const l of (navigator.languages || [navigator.language || 'en'])) { const c = String(l).slice(0, 2).toLowerCase(); if (LANGS.some(x => x[0] === c)) return c; }
    return 'en';
  }
  function loadLang(code) {
    return new Promise(res => {
      if (code === 'en' || WORDS[code]) return res(true);
      const s = document.createElement('script');
      s.src = 'lang/mon-' + code + '.js?v=' + V; s.async = true;
      s.onload = () => res(!!WORDS[code]); s.onerror = () => res(false);
      document.head.appendChild(s);
    });
  }
  async function setLang(code) {
    const ok = await loadLang(code);
    lang = ok ? code : 'en';
    document.documentElement.lang = lang;
    document.documentElement.dir = lang === 'ar' ? 'rtl' : 'ltr';
  }
  function T(s, v) {
    let t = (lang !== 'en' && WORDS[lang] && WORDS[lang][s]) || s;
    if (v) t = t.replace(/\{(\w+)\}/g, (m, k) => (k in v ? v[k] : m));
    return t;
  }
  const loc = () => (lang === 'ar' ? 'ar-u-nu-latn' : lang);
  const clock = d => { try { return (d || new Date()).toLocaleTimeString(loc(), { hour: 'numeric', minute: '2-digit' }); } catch (e) { const x = d || new Date(); return x.getHours() + ':' + String(x.getMinutes()).padStart(2, '0'); } };
  function ago(ms) {
    const m = Math.round((Date.now() - ms) / 60000);
    return m < 2 ? T('just now') : m < 90 ? T('{n} minutes ago', { n: m }) : m < 2880 ? T('{n} hours ago', { n: Math.round(m / 60) }) : T('{n} days ago', { n: Math.round(m / 1440) });
  }

  // ---------------------------------------------------------------- small helpers for the page
  function el(tag, cls, parent, text) {
    const e = document.createElement(tag);
    if (cls) e.className = cls;
    if (text != null) e.textContent = text;
    if (parent) parent.appendChild(e);
    return e;
  }
  const ICON = {
    back: 'M15 5l-7 7 7 7', x: 'M6 6l12 12M18 6L6 18', check: 'M5 12.5l4.5 4.5L19 7.5', chev: 'M9 5l7 7-7 7', plus: 'M12 5v14M5 12h14',
    camera: 'M4 8h3l1.8-2.5h6.4L17 8h3v11H4zM12 10.5a3.5 3.5 0 1 0 0 7 3.5 3.5 0 0 0 0-7z',
    eye: 'M2.5 12C4.5 7.5 8 5.5 12 5.5s7.5 2 9.5 6.5c-2 4.5-5.5 6.5-9.5 6.5S4.5 16.5 2.5 12zM12 9.5a2.5 2.5 0 1 0 0 5 2.5 2.5 0 0 0 0-5z',
    share: 'M12 15V3M7.5 7.5L12 3l4.5 4.5M6 11H4.5v10h15V11H18', copy: 'M8 8h11v12H8zM5 16V4h11', dots: 'M12 5h.01M12 12h.01M12 19h.01', more: 'M5 12h.01M12 12h.01M19 12h.01',
    bell: 'M6 16V11a6 6 0 0 1 12 0v5l1.5 2h-15zM10 20.5a2 2 0 0 0 4 0',
    mic: 'M12 3a3 3 0 0 1 3 3v6a3 3 0 0 1-6 0V6a3 3 0 0 1 3-3zM5.5 11a6.5 6.5 0 0 0 13 0M12 17.5V21',
    micoff: 'M12 3a3 3 0 0 1 3 3v6a3 3 0 0 1-6 0V6a3 3 0 0 1 3-3zM5.5 11a6.5 6.5 0 0 0 13 0M12 17.5V21M4 4l16 16',
    vol: 'M4 9.5h3.5L12 6v12l-4.5-3.5H4zM15.5 9a4 4 0 0 1 0 6M18 6.5a7.5 7.5 0 0 1 0 11', mute: 'M4 9.5h3.5L12 6v12l-4.5-3.5H4zM16 9.5l5 5M21 9.5l-5 5',
    flip: 'M20 11a8 8 0 1 0-2.3 5.7M20 5v6h-6', bulb: 'M9 18h6M10 21h4M12 3a6 6 0 0 0-3.5 10.9c.6.5 1 1.2 1 2V16h5v-.1c0-.8.4-1.5 1-2A6 6 0 0 0 12 3z',
    moon: 'M19 14.5A7.5 7.5 0 0 1 9.5 5 7.5 7.5 0 1 0 19 14.5z', phone: 'M8 2.5h8v19H8zM11 18.5h2', addbox: 'M5 4h14v16H5zM12 8.5v7M8.5 12h7',
    globe: 'M12 3a9 9 0 1 0 0 18 9 9 0 0 0 0-18zM3 12h18M12 3c2.5 2.5 3.5 5.5 3.5 9s-1 6.5-3.5 9c-2.5-2.5-3.5-5.5-3.5-9S9.5 5.5 12 3z',
    trash: 'M5 7h14M9 7V4.5h6V7M7 7l1 13h8l1-13', edit: 'M4 20l4-1 11-11-3-3L5 16zM14 6l3 3', lock: 'M6 11h12v9.5H6zM8.5 11V8a3.5 3.5 0 0 1 7 0v3',
    music: 'M9 18V5l11-2v13M9 18a3 3 0 1 1-6 0 3 3 0 0 1 6 0zM20 16a3 3 0 1 1-6 0 3 3 0 0 1 6 0z', photo: 'M4 5h16v14H4zM4 16l5-5 4 4 2.5-2.5L20 17M15.5 9.5h.01',
    people: 'M9 11a3.5 3.5 0 1 0 0-7 3.5 3.5 0 0 0 0 7zM2.5 20c.5-4 3-6 6.5-6s6 2 6.5 6M16 4.5a3.5 3.5 0 0 1 0 6.5M18 14.5c2 .8 3.2 2.6 3.5 5.5',
    qr: 'M4 4h6v6H4zM14 4h6v6h-6zM4 14h6v6H4zM14 14h2v2h-2zM18 14h2v2h-2zM14 18h2v2h-2zM18 18h2v2h-2z',
    help: 'M12 21a9 9 0 1 0 0-18 9 9 0 0 0 0 18zM9.5 9.5a2.5 2.5 0 1 1 3.5 2.3c-.6.3-1 .9-1 1.6V14M12 17.5h.01',
    sun: 'M12 8a4 4 0 1 0 0 8 4 4 0 0 0 0-8zM12 2.5v2M12 19.5v2M2.5 12h2M19.5 12h2M5.3 5.3l1.4 1.4M17.3 17.3l1.4 1.4M18.7 5.3l-1.4 1.4M6.7 17.3l-1.4 1.4',
    ear: 'M7 10a5 5 0 0 1 10 0c0 3-2.5 3.5-2.5 6a3 3 0 0 1-6 0M10 10a2 2 0 0 1 4 0', data: 'M5 20V11M10 20V5M15 20v-6M20 20V9',
    power: 'M12 4v8M7 7a7 7 0 1 0 10 0', battery: 'M3 8h15v8H3zM18 10.5h2.5v3H18', home: 'M4 11l8-7 8 7v9h-5.5v-6h-5v6H4z',
    wave: 'M4 10v4M8 7v10M12 4v16M16 7v10M20 10v4', paw: 'M12 20c-3 0-5-1.6-5-3.6 0-1.8 2-3.900 5-3.900s5 2.100 5 3.900c0 2-2 3.600-5 3.600zM6.500 11.500a1.600 2 0 1 0 0-4 1.600 2 0 0 0 0 4zM17.500 11.500a1.600 2 0 1 0 0-4 1.600 2 0 0 0 0 4zM9.700 8a1.600 2 0 1 0 0-4 1.600 2 0 0 0 0 4zM14.300 8a1.600 2 0 1 0 0-4 1.600 2 0 0 0 0 4z'
  };
  function icon(name, cls) {
    const s = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
    s.setAttribute('viewBox', '0 0 24 24'); s.setAttribute('class', 'ic' + (cls ? ' ' + cls : '')); s.setAttribute('aria-hidden', 'true');
    const p = document.createElementNS('http://www.w3.org/2000/svg', 'path');
    p.setAttribute('d', ICON[name] || ICON.help);
    s.appendChild(p);
    return s;
  }
  // Boo, Blokvane's ghost (the very one on Blokvane's icon). Asleep on the first page: it is night, after all.
  const BOO = face => '<svg viewBox="10 4 40 48" xmlns="http://www.w3.org/2000/svg" aria-hidden="true"><path d="M14 25.74A16 16 0 0 1 46 25.74V44.67A5.333 5.333 0 0 1 35.333 44.67A5.333 5.333 0 0 1 24.667 44.67A5.333 5.333 0 0 1 14 44.67Z" fill="#fff"/>' +
    (face === 'asleep' ? '<path d="M21.5 24.5q2.700 1.900 5.400 0M33.100 24.500q2.700 1.900 5.400 0" stroke="#2d1b40" stroke-width="1.500" fill="none" stroke-linecap="round"/>'
      : '<ellipse cx="24.21" cy="24.37" rx="2.34" ry="3.12" fill="#2d1b40"/><ellipse cx="35.66" cy="24.37" rx="2.34" ry="3.12" fill="#2d1b40"/><circle cx="24.99" cy="23.01" r=".72" fill="#fff"/><circle cx="36.44" cy="23.01" r=".72" fill="#fff"/>') +
    '<ellipse cx="19.500" cy="29.500" rx="2.300" ry="1.300" fill="#ff8aa0" opacity=".75"/><ellipse cx="40.500" cy="29.500" rx="2.300" ry="1.300" fill="#ff8aa0" opacity=".75"/></svg>';
  function boo(parent, face) { const b = el('div', 'boo', parent); b.innerHTML = BOO(face); return b; }
  // a button: kind 'go' (the big one), 'mint', 'ghost', or plain
  function btn(text, o, parent, fn) {
    o = o || {};
    const b = el(o.href ? 'a' : 'button', 'btn' + (o.kind ? ' ' + o.kind : '') + (o.full ? ' full' : '') + (o.huge ? ' huge' : ''), parent);
    if (o.href) { b.href = o.href; if (o.blank) { b.target = '_blank'; b.rel = 'noopener'; } } else b.type = 'button';
    if (o.icon) b.appendChild(icon(o.icon));
    el('span', '', b, text);
    if (fn) b.addEventListener('click', async e => {
      if (b.getAttribute('aria-busy') === 'true') return;
      b.setAttribute('aria-busy', 'true');
      try { await fn(e); } catch (er) { toast(T('That didn\'t work. Try again.'), 'bad'); } finally { b.removeAttribute('aria-busy'); }
    });
    return b;
  }
  let toastT = 0;
  function toast(text, tone) {
    let t = document.getElementById('toast');
    if (!t) { t = el('div', 'toast', document.body); t.id = 'toast'; t.setAttribute('role', 'status'); t.setAttribute('aria-live', 'polite'); }
    t.textContent = text;
    t.className = 'toast ' + (tone || '');
    void t.offsetWidth;
    t.classList.add('show');
    clearTimeout(toastT);
    toastT = setTimeout(() => t.classList.remove('show'), tone === 'bad' ? 5200 : 2800);
  }
  const sheets = [];
  function sheet(title, build, o) {
    o = o || {};
    const bg = el('div', 'sheet-bg', document.body);
    const sh = el('div', 'sheet', bg);
    sh.setAttribute('role', 'dialog'); sh.setAttribute('aria-modal', 'true');
    el('div', 'grab', sh);
    if (title) el('h2', '', sh, title);
    let done = false;
    const close = v => { if (done) return; done = true; const i = sheets.indexOf(close); if (i >= 0) sheets.splice(i, 1); bg.remove(); if (o.onClose) o.onClose(v); };
    sheets.push(close);
    bg.addEventListener('click', e => { if (e.target === bg) close(); });
    build(sh, close);
    return close;
  }
  const closeSheets = () => { for (const c of sheets.slice()) c(); };
  // a yes or no question, as a sheet
  const askYes = (title, text, yes, no) => new Promise(res => {
    sheet(title, (sh, close) => {
      if (text) el('p', 'lead', sh, text);
      const b = el('div', 'btns', sh);
      btn(yes, { kind: 'go', full: true }, b, () => { close(true); });
      btn(no || T('Cancel'), { kind: 'ghost', full: true }, b, () => { close(false); });
    }, { onClose: v => res(v === true) });
  });
  function seg(options, value, onPick, parent) {
    const s = el('div', 'seg', parent);
    const set = v => { for (const b of s.children) b.setAttribute('aria-pressed', String(b.dataset.v === String(v))); };
    for (const [v, t] of options) { const b = el('button', '', s, t); b.type = 'button'; b.dataset.v = String(v); b.onclick = () => { set(v); onPick(v); }; }
    set(value);
    return { node: s, set };
  }
  function qr(text, parent) { const q = el('div', 'qr', parent); try { q.appendChild(BVQR.svgOf(text, { border: 1 })); } catch (e) { q.textContent = text; } return q; }
  async function copy(text) {
    try { await navigator.clipboard.writeText(text); toast(T('Copied.'), 'ok'); }
    catch (e) { toast(T('Press and hold the link to copy it.')); }
  }
  async function share(text, url) {
    try { if (navigator.share) { await navigator.share({ title: 'Blokvane Monitor', text, url }); return; } } catch (e) { if (e && e.name === 'AbortError') return; }
    copy(url);
  }
  // a buzz the hand feels: the phone's own where a page may (Android), and the app's inside the app
  function buzz(kind) {
    const pat = kind === 'alert' ? [350, 140, 350, 140, 350] : kind === 'ok' ? [22] : [14];
    try { if (navigator.vibrate) { navigator.vibrate(pat); return; } } catch (e) {}
    if (APP_NEW) native({ k: 'buzz', kind: kind || 'tap' });
  }
  // sounds are made here, never downloaded: the bell of an alert, and the lullabies of the camera
  let AC = null;
  function audio() {
    try { if (!AC) { const A = window.AudioContext || window.webkitAudioContext; if (A) AC = new A(); } if (AC && AC.state === 'suspended') AC.resume().catch(() => {}); } catch (e) {}
    return AC;
  }
  addEventListener('pointerdown', audio, { passive: true });
  function chime(kind) {
    const a = audio();
    if (!a) return;
    const notes = kind === 'move' ? [660, 880] : kind === 'soft' ? [784] : [988, 784, 988, 784];
    notes.forEach((f, i) => {
      const o = a.createOscillator(), g = a.createGain(), t0 = a.currentTime + i * .28;
      o.type = 'sine'; o.frequency.value = f;
      g.gain.setValueAtTime(0.0001, t0); g.gain.exponentialRampToValueAtTime(.32, t0 + .02); g.gain.exponentialRampToValueAtTime(0.0001, t0 + .5);
      o.connect(g); g.connect(a.destination); o.start(t0); o.stop(t0 + .55);
    });
  }
  // the screen stays on while a camera runs or is watched (inside the app, the app keeps it on)
  let wakeLock = null, wakeWant = false;
  async function wake(on) {
    wakeWant = on;
    try {
      if (on && !wakeLock && navigator.wakeLock) { wakeLock = await navigator.wakeLock.request('screen'); if (wakeLock && wakeLock.addEventListener) wakeLock.addEventListener('release', () => { wakeLock = null; }); }
      else if (!on && wakeLock) { const w = wakeLock; wakeLock = null; await w.release(); }
    } catch (e) { wakeLock = null; }
  }
  document.addEventListener('visibilitychange', () => { if (!document.hidden && wakeWant && !wakeLock) wake(true); });
  // (the app can turn the screen's own light down while the camera's screen saver shows, all the way up for the night
  // light, and back to what the phone had: 'low' | 'high' | 'auto')
  const bright = v => { if (APP_NEW) native({ k: 'bright', v }); };

  // ---------------------------------------------------------------- where the app is: one page at a time
  let leave = null;          // what the page on screen does when it is left (stop the camera, leave the room)
  let guard = null;          // a page that asks before it is left (a camera that is running): returns true to stay
  let depth = 0;             // steps taken inside the app, so "back" knows whether there is a page to go back to
  let shown = '';
  // (a page that waits for something, the camera, say, checks that it is still the page on screen when that comes)
  let epoch = 0;
  const here = () => { const e = ++epoch; return () => e === epoch; };
  const rerender = () => { if (!guard) route(); };
  const hashNow = () => (location.hash || '').replace(/^#/, '');
  function go(hash) { depth++; location.hash = hash ? '#' + hash : ''; if (hashNow() === shown) route(); }
  function back() { if (depth > 0) { depth--; history.back(); } else { try { history.replaceState(history.state, '', location.pathname + location.search); } catch (e) { location.hash = ''; } route(); } }
  async function route() {
    const h = hashNow();
    if (guard && h !== shown) {
      const stay = guard;
      // (back on the page it was on, then the question)
      try { history.pushState(history.state, '', '#' + shown); } catch (e) {}
      stay(h);
      return;
    }
    closeSheets();
    if (leave) { try { leave(); } catch (e) {} leave = null; }
    guard = null;
    epoch++;
    shown = h;
    const [kind, a, b] = h.split('.');
    document.documentElement.classList.toggle('mon-live', kind === 'c' || kind === 'w' || kind === 'mon' || kind === 'monv');
    root.textContent = '';
    try { scrollTo(0, 0); } catch (e) {}
    const oops = e => { if (shown !== h) return; root.textContent = ''; const d = el('div', 'hub', root), st = el('div', 'state', d); boo(st, 'asleep'); el('h2', '', st, T('That didn\'t work. Try again.')); btn(T('Try again'), { kind: 'go' }, st, () => location.reload()); };
    if (kind === 'c' || kind === 'mon') { const st = wantStart; wantStart = false; return cameraPage(okSecret(a) ? a : '', st).catch(oops); }
    if ((kind === 'w' || kind === 'monv') && okSecret(a)) return watchPage(a, L.okId(b) ? b : '').catch(oops);
    if (kind === 'watch') { const l = saved(); if (l.length === 1) { try { history.replaceState(history.state, '', '#w.' + l[0].s); } catch (e) {} return route(); } }
    return hub(kind === 'watch');
  }
  addEventListener('hashchange', route);

  // ---------------------------------------------------------------- a monitor's code, out of a link or a QR code
  // (monitor.html#c.<secret> or #w.<secret>, the older index.html#mon.<secret> and #monv.<secret>, the app's own
  // blokvane://monitor?c=..., or just the part after the #)
  function codeIn(text) {
    const t = String(text || '').trim();
    const m = /(?:#|[?&]c=)(c|w|mon|monv)\.([A-Za-z0-9_-]{16,64})(?:\.([0-9a-f]{16}))?(?![A-Za-z0-9_-])/.exec(t) || /^(c|w|mon|monv)\.([A-Za-z0-9_-]{16,64})(?:\.([0-9a-f]{16}))?$/.exec(t);
    if (!m) return null;
    return { kind: m[1] === 'mon' ? 'c' : m[1] === 'monv' ? 'w' : m[1], s: m[2], cam: m[3] || '' };
  }
  const linkOf = (kind, s) => PAGE + '#' + kind + '.' + s;
  // what the camera noticed, in words
  const KIND = () => ({
    sound: T('Sound'), cry: T('Baby crying'), bark: T('Dog barking'), meow: T('Cat meowing'), cough: T('Coughing'), glass: T('Glass breaking'),
    move: T('Movement'), bigmove: T('A lot of movement'), wake: T('Moving after a long quiet spell'),
    'in.person': T('Someone came into view'), 'out.person': T('Someone left the view'), 'in.dog': T('A dog came into view'), 'out.dog': T('A dog left the view'),
    'in.cat': T('A cat came into view'), 'out.cat': T('A cat left the view')
  });
  const kindText = k => KIND()[k] || T('Something');
  const kindIcon = k => (k === 'bark' || k === 'meow' || /\.(dog|cat)$/.test(k) ? 'paw' : /person$/.test(k) ? 'people' : k === 'move' || k === 'bigmove' || k === 'wake' ? 'wave' : 'ear');
  // a camera of the phone, in words: f is what kind it is, n its number when there are several of a kind
  function lensText(l) {
    const base = l.f === 'front' ? T('Front camera') : l.f === 'ultra' ? T('Ultra wide camera') : l.f === 'wide' ? T('Wide camera') : l.f === 'tele' ? T('Zoom camera') : l.f === 'back' ? T('Back camera') : T('Camera');
    return l.n > 1 ? base + ' ' + l.n : base;
  }
  const PRESET = {
    baby: { snd: 2, cry: true, bark: false, meow: false, cough: false, glass: false, mov: 2, wake: true },
    pet: { snd: 2, cry: false, bark: true, meow: true, cough: false, glass: false, mov: 2, wake: false },
    room: { snd: 2, cry: false, bark: false, meow: false, cough: false, glass: true, mov: 2, wake: false }
  };
  const SET0 = { snd: 2, cry: false, bark: false, meow: false, cough: false, glass: false, mov: 0, wake: false, who: false, rec: false, recSnd: true, recMov: true, autodim: true };
  const loadSet = () => Object.assign({}, SET0, own.get('set', null) || {});
  const presetName = t => (t === 'baby' ? T('Baby\'s room') : t === 'pet' ? T('Pet camera') : T('Camera'));

  // ---------------------------------------------------------------- the first page
  let wantStart = false, installEvt = null, installed = !!own.get('added', 0);
  addEventListener('beforeinstallprompt', e => { e.preventDefault(); installEvt = e; if (!standalone()) { installed = false; own.set('added', 0); } });
  addEventListener('appinstalled', () => { installEvt = null; installed = true; own.set('added', 1); });
  function hub(pickWatch) {
    const h = el('div', 'hub', root);
    const top = el('div', 'hub-top', h);
    const mk = el('img', 'mark', top); mk.src = 'mon-192.png'; mk.alt = '';
    el('b', '', top, T('Monitor'));
    const tb = (ic, label, fn) => { const b = el('button', 'tb', top); b.type = 'button'; b.setAttribute('aria-label', label); b.appendChild(icon(ic)); b.onclick = fn; return b; };
    tb('help', T('How it works'), howSheet);
    tb('globe', T('Language'), langSheet);
    const sky = el('div', 'sky', h), row = el('div', 'sky-row', sky);
    const port = el('div', 'port', row); port.innerHTML = BOO('asleep');
    const tx = el('div', '', row);
    el('h1', '', tx, T('A baby or pet monitor from two phones'));
    el('p', '', tx, T('One stays in the room. You watch and listen from the other.'));
    landingBar(h);
    const pick = el('div', 'pick', h);
    const choice = (ic, title, sub, fn, cls) => {
      const b = el('button', 'choice' + (cls ? ' ' + cls : ''), pick); b.type = 'button';
      const t = el('span', 'tile', b); t.appendChild(icon(ic));
      const d = el('span', '', b); el('b', '', d, title); el('small', '', d, sub);
      b.appendChild(icon('chev', 'chev'));
      b.onclick = fn;
      return b;
    };
    choice('camera', DV(T('Use this phone as the camera'), T('Use this device as the camera')), T('It stays in the room and keeps watch.'), () => { wantStart = true; go('c'); });
    choice('eye', T('Watch a camera'), DV(T('See and hear it from this phone.'), T('See and hear it from this device.')), () => watchSheet(), 'watch');
    const l = saved();
    if (l.length) {
      el('div', 'sec', h, T('Your cameras'));
      const cams = el('div', 'cams', h);
      for (const c of l) {
        const r = el('div', 'cam', cams);
        const g = el('button', 'go', r); g.type = 'button';
        const dot = el('span', 'dot', g); dot.appendChild(icon('eye'));
        const d = el('span', '', g); el('b', '', d, c.name || T('Camera')); el('small', '', d, c.seen ? T('Watched {when}', { when: ago(c.seen) }) : T('Not watched yet'));
        g.onclick = () => go('w.' + c.s);
        const m = el('button', 'more', r); m.type = 'button'; m.setAttribute('aria-label', T('More')); m.appendChild(icon('dots'));
        m.onclick = () => camMenu(c);
      }
    }
    el('div', 'sec', h, T('More'));
    const rows = el('div', 'rows', h);
    const line = (ic, title, sub, fn) => { const b = el('button', 'row', rows); b.type = 'button'; b.appendChild(icon(ic)); const s = el('span', '', b); s.appendChild(document.createTextNode(title)); if (sub) el('small', '', s, sub); b.appendChild(icon('chev', 'chev')); b.onclick = fn; return b; };
    if (!standalone() && !installed) line('addbox', T('Put Monitor on the home screen'), T('It opens like an app, in one tap.'), () => addHome());
    line('help', T('How it works'), '', howSheet);
    line('globe', T('Language'), (LANGS.find(x => x[0] === lang) || LANGS[0])[1], langSheet);
    el('p', 'note', h, T('Private by design: picture and sound go straight from one device to the other. No account, and nothing is kept on a server.'));
    if (pickWatch) watchSheet();
  }
  function camMenu(c) {
    sheet(c.name || T('Camera'), (sh, close) => {
      const b = el('div', 'btns', sh);
      btn(T('Watch'), { kind: 'go', full: true, icon: 'eye' }, b, () => { close(); go('w.' + c.s); });
      btn(T('Put it on the home screen'), { full: true, icon: 'addbox' }, b, () => { close(); addHome(c); });
      btn(T('Rename'), { full: true, icon: 'edit' }, b, () => { close(); nameSheet(c.name || '', n => { savedPut(c.s, { name: n, own: 1 }); route(); }); });
      btn(T('Forget this camera'), { kind: 'ghost', full: true, icon: 'trash' }, b, async () => {
        close();
        if (await askYes(T('Forget this camera?'), T('It is taken off this list. To watch it again, scan its code again.'), T('Forget it'))) { savedDrop(c.s); route(); }
      });
    });
  }
  function nameSheet(value, done) {
    sheet(T('Name'), (sh, close) => {
      const f = el('input', 'field', sh); f.type = 'text'; f.maxLength = 30; f.value = value; f.setAttribute('aria-label', T('Name')); f.autocomplete = 'off';
      const b = el('div', 'btns', sh);
      const ok = btn(T('Save'), { kind: 'go', full: true }, b, () => { const n = clean(f.value, 30); close(); done(n); });
      f.addEventListener('keydown', e => { if (e.key === 'Enter') ok.click(); });
      setTimeout(() => { try { f.focus(); f.select(); } catch (e) {} }, 80);
    });
  }
  function langSheet() {
    sheet(T('Language'), (sh, close) => {
      const g = el('div', 'lang', sh);
      for (const [code, name] of LANGS) {
        const b = el('button', '', g, name); b.type = 'button'; b.setAttribute('aria-pressed', String(code === lang)); b.lang = code;
        b.onclick = async () => { own.set('lang', code); await setLang(code); close(); rerender(); };
      }
    });
  }
  function howSheet() {
    sheet(T('How it works'), sh => {
      const ol = el('ol', 'steps', sh);
      const step = (n, t, s) => { const li = el('li', '', ol); el('span', 'n', li, String(n)); const d = el('div', '', li); el('b', '', d, t); el('small', '', d, s); };
      step(1, T('Start the camera on one device'), T('An old phone or a tablet is perfect. Put it where it sees the room, and plug it in.'));
      step(2, T('Scan its code with your own phone'), T('The camera shows a QR code. Scan it once, and your phone remembers the camera.'));
      step(3, T('Watch, listen and talk'), T('From the next room or from far away. You can talk back, play a lullaby, and switch on a night light.'));
      step(4, T('Let it keep watch'), T('The camera can alert you to sound, movement, a crying baby or a barking dog, and record a short clip of each.'));
      el('p', 'note', sh, T('Good to know: the camera device keeps its screen on (it can go dark by itself). Alerts reach your phone while Monitor is open on it. In a dark room the camera hears but cannot see: use the night light or a small lamp.'));
      el('p', 'note', sh, T('Both devices need the internet. On some mobile networks two devices cannot reach each other directly: use the same Wi-Fi then.'));
    });
  }
  // "Watch a camera": scan the camera's code, or paste its link
  function watchSheet() {
    sheet(T('Watch a camera'), (sh, close) => {
      el('p', 'lead', sh, T('On the camera device, open Monitor and start the camera. It shows a code.'));
      const b = el('div', 'btns', sh);
      btn(T('Scan the camera\'s code'), { kind: 'go', full: true, huge: true, icon: 'qr' }, b, () => { close(); scan(); });
      const o = el('div', 'opt', sh);
      el('b', '', o, T('Or paste the camera\'s link'));
      const f = el('input', 'field', o); f.type = 'text'; f.autocomplete = 'off'; f.autocapitalize = 'off'; f.spellcheck = false; f.placeholder = PAGE + '#w…'; f.setAttribute('aria-label', T('The camera\'s link'));
      const er = el('p', 'note err', o, ''); er.hidden = true;
      const use = () => { const c = codeIn(f.value); if (!c) { er.textContent = T('That is not a camera\'s link. Copy it again on the camera device.'); er.hidden = false; return; } close(); go('w.' + c.s); };
      f.addEventListener('keydown', e => { if (e.key === 'Enter') use(); });
      btn(T('Watch'), { full: true }, el('div', 'btns', o), use);
    });
  }

  // ---------------------------------------------------------------- the app, the home screen, the stores
  // In a browser the page works at once. One bar on the first page offers what makes it better: the Blokvane app when
  // it is on this phone (Android opens it; a phone without it comes back here with ?noapp=1), the stores once the
  // app is in them (stores.js), and an icon on the home screen.
  const STORES = () => (window.BVSTORES && typeof window.BVSTORES === 'object' ? window.BVSTORES : {});
  const storeLink = () => { const s = STORES()[plat()]; return typeof s === 'string' && /^https:\/\//.test(s) ? s : ''; };
  const NOAPP = /[?&]noapp=1\b/.test(location.search);
  const appLink = hash => 'intent://monitor?c=' + encodeURIComponent(hash || 'home') + '#Intent;scheme=blokvane;package=com.blokvane.app;S.browser_fallback_url=' + encodeURIComponent(PAGE + '?noapp=1' + (hash ? '#' + hash : '')) + ';end';
  function landingBar(parent) {
    if (NATIVE || standalone() || plat() === 'desktop') return;
    if (Date.now() - (own.get('barOff', 0) || 0) < 14 * 86400000 && !NOAPP) return;
    const bar = el('div', 'bar', parent);
    const im = el('img', '', bar); im.src = 'icon-192.png'; im.alt = '';
    const tx = el('div', 'tx', bar);
    const store = storeLink(), android = plat() === 'android';
    if (NOAPP) { el('b', '', tx, T('The Blokvane app is not on this phone')); el('small', '', tx, store ? T('Get it, or keep going right here in the browser.') : T('No problem: Monitor works right here in the browser.')); }
    else if (android) { el('b', '', tx, T('Have the Blokvane app?')); el('small', '', tx, T('Monitor is inside it, with a real app icon and a brighter night light.')); }
    else { el('b', '', tx, T('Make it an app')); el('small', '', tx, T('Put Monitor on your home screen and open it in one tap.')); }
    const acts = el('div', 'acts', tx);
    if (android && !NOAPP) btn(T('Open in the app'), { kind: 'go', href: appLink(hashNow()) }, acts);
    if (store) btn(T('Get the app'), { kind: android && !NOAPP ? '' : 'go', href: store, blank: true }, acts);
    if (!installed) btn(T('Add to Home screen'), { kind: !android && !store ? 'go' : '' }, acts, () => addHome());
    const x = el('button', 'x', bar); x.type = 'button'; x.setAttribute('aria-label', T('Close')); x.appendChild(icon('x'));
    x.onclick = () => { own.set('barOff', Date.now()); bar.remove(); };
  }
  // an icon on the home screen: for Monitor itself, or for one camera (c). Inside the app for Android it is a real
  // shortcut; in a browser the browser's own "Install", or the steps to do it by hand.
  async function addHome(c) {
    if (APP_NEW && plat() === 'android') { native({ k: 'pin', title: c ? (c.name || T('Camera')) : 'Monitor', hash: c ? 'w.' + c.s : '' }); return; }
    if (NATIVE) {
      sheet(T('Put Monitor on the home screen'), (sh, close) => {
        el('p', 'lead', sh, T('The Blokvane app is on your home screen already, and Monitor is inside it. To get an icon for Monitor alone, open this page in the browser and add it from there.'));
        btn(T('Got it'), { kind: 'go', full: true }, el('div', 'btns', sh), () => close());
      });
      return;
    }
    if (installEvt) {
      const e = installEvt; installEvt = null;
      try { const p = e.prompt(); if (p && p.catch) p.catch(() => {}); const r = await e.userChoice; if (r && r.outcome === 'accepted') { installed = true; own.set('added', 1); toast(T('Monitor is on your home screen now.'), 'ok'); } return; } catch (er) {}
    }
    const ios = plat() === 'ios', otherIos = /CriOS|FxiOS|EdgiOS/.test(ua), samsung = /SamsungBrowser/.test(ua);
    const steps = ios
      ? [['share', T('Tap the Share button'), otherIos ? T('The square with an arrow, next to the address at the top.') : T('The square with an arrow, at the bottom of Safari.')], ['addbox', T('Tap "Add to Home Screen"'), T('Scroll down the list a little if you don\'t see it.')], ['check', T('Tap "Add"'), T('Monitor is now on your home screen.')]]
      : plat() === 'android'
        ? [['dots', T('Open the browser menu'), samsung ? T('The three lines at the bottom right.') : T('The three dots at the top right.')], ['addbox', T('Tap "Install app" or "Add to Home screen"'), ''], ['check', T('Tap "Install" or "Add"'), T('Monitor is now on your home screen.')]]
        : [['addbox', T('In Chrome or Edge: the install icon in the address bar'), T('Or the browser menu, then "Install".')], ['check', T('Click "Install"'), T('Monitor gets its own window and icon.')]];
    sheet(T('Put Monitor on the home screen'), (sh, close) => {
      el('p', 'lead', sh, T('It opens like an app, with its own icon. Nothing to download from a store.'));
      const ol = el('ol', 'steps', sh);
      steps.forEach(([ic, t, s]) => { const li = el('li', '', ol); const n = el('span', 'n', li); n.appendChild(icon(ic)); const d = el('div', '', li); el('b', '', d, t); if (s) el('small', '', d, s); });
      if (c) el('p', 'note', sh, T('The icon opens Monitor, and your cameras are one tap away on its first page.'));
      btn(T('Got it'), { kind: 'go', full: true }, el('div', 'btns', sh), () => close());
    });
  }

  // ---------------------------------------------------------------- reading a camera's code with this device's camera
  // (inside the Blokvane app the phone's own scanner does it, and hands the code back through bvApp.scanned)
  async function scan() {
    if (NATIVE && native('scan')) return;
    let stream = null, stopped = false;
    const stop = () => { stopped = true; if (stream) stream.getTracks().forEach(t => t.stop()); stream = null; };
    const bg = el('div', 'live', document.body); bg.style.zIndex = '50';
    const video = el('video', 'feed', bg); video.playsInline = true; video.muted = true; video.autoplay = true; video.setAttribute('playsinline', ''); video.setAttribute('muted', '');
    el('div', 'shade', bg);
    const top = el('div', 'l-top', bg);
    const x = el('button', 'tb', top); x.type = 'button'; x.setAttribute('aria-label', T('Close')); x.appendChild(icon('x'));
    const nm = el('div', 'name', top); el('b', '', nm, T('Scan the camera\'s code'));
    const mid = el('div', 'l-mid', bg);
    const st = el('div', 'state', mid);
    const msg = el('p', '', st, T('Point this at the QR code on the camera device.'));
    const done = () => { stop(); bg.remove(); const i = sheets.indexOf(done); if (i >= 0) sheets.splice(i, 1); };
    sheets.push(done);
    x.onclick = done;
    const fail = text => { msg.textContent = text; btn(T('Paste the link instead'), { kind: 'go' }, st, () => { done(); watchSheet(); }); };
    if (!(navigator.mediaDevices && navigator.mediaDevices.getUserMedia)) { fail(T('This browser can\'t use the camera here.')); return; }
    let read = null, looks = 0;
    const cv = document.createElement('canvas'), g = cv.getContext('2d', { willReadFrequently: true });
    const frame = zf => {
      const w0 = video.videoWidth, h0 = video.videoHeight;
      if (!w0 || !h0) return null;
      const sw = w0 / zf, sh = h0 / zf, k = Math.min(1, 960 / Math.max(sw, sh)), w = Math.max(1, Math.round(sw * k)), h = Math.max(1, Math.round(sh * k));
      cv.width = w; cv.height = h;
      g.drawImage(video, (w0 - sw) / 2, (h0 - sh) / 2, sw, sh, 0, 0, w, h);
      return { w, h };
    };
    if ('BarcodeDetector' in window) {
      try { const det = new BarcodeDetector({ formats: ['qr_code'] }); read = async () => { const zf = (looks++ >> 1) % 2 ? 2 : 1; if (zf === 1) return (await det.detect(video)).map(c => c.rawValue); return frame(zf) ? (await det.detect(cv)).map(c => c.rawValue) : []; }; } catch (e) {}
    }
    if (!read) {
      await new Promise(res => { if (typeof window.jsQR === 'function') return res(); const s = document.createElement('script'); s.src = 'vendor/jsQR.min.js?v=1'; s.onload = res; s.onerror = res; document.head.appendChild(s); });
      if (stopped) return;
      if (typeof window.jsQR !== 'function') { fail(T('This browser can\'t read QR codes.')); return; }
      read = async () => { const n = looks++, f = frame((n >> 1) % 2 ? 2 : 1); if (!f) return []; const r = window.jsQR(g.getImageData(0, 0, f.w, f.h).data, f.w, f.h, { inversionAttempts: n % 2 ? 'onlyInvert' : 'dontInvert' }); return r && r.data ? [r.data] : []; };
    }
    try { stream = await navigator.mediaDevices.getUserMedia({ video: { facingMode: { ideal: 'environment' }, width: { ideal: 1920 }, height: { ideal: 1080 } }, audio: false }); }
    catch (e) { if (!stopped) fail(e && e.name === 'NotAllowedError' ? T('The camera is blocked for this page. Allow it in the browser\'s settings, or paste the link.') : T('The camera did not start.')); return; }
    if (stopped) { stop(); return; }
    video.srcObject = stream; video.play().catch(() => {});
    const tick = async () => {
      if (stopped) return;
      try {
        for (const text of await read()) {
          const c = codeIn(text);
          if (c) { done(); buzz('ok'); go((c.kind === 'c' ? 'c.' : 'w.') + c.s); return; }
          msg.textContent = T('That is not a Monitor code. Point at the one on the camera device.');
        }
      } catch (e) {}
      setTimeout(tick, 220);
    };
    tick();
  }

  // ---------------------------------------------------------------- parts the camera and the watching page share
  const clamp01 = v => Math.max(0, Math.min(1, +v || 0));
  function tbtn(parent, ic, label, fn) { const b = el('button', 'tb', parent); b.type = 'button'; b.setAttribute('aria-label', label); b.appendChild(icon(ic)); b.onclick = fn; return b; }
  // sound, as a row of lights like a real monitor's
  function meterRow(parent, n) {
    const m = el('div', 'meter', parent), cells = [];
    n = n || 14;
    for (let i = 0; i < n; i++) cells.push(el('i', '', m));
    let last = -1;
    return { node: m, set(v) { const k = Math.round(clamp01(v / 100) * n); if (k === last) return; last = k; cells.forEach((c, i) => { c.className = i < k ? 'on' + (i >= n - 3 ? ' h' : i >= n - 6 ? ' w' : '') : ''; c.style.height = i < k ? (10 + Math.round(i * 22 / n)) + 'px' : ''; }); } };
  }
  function dk(parent, ic, label, fn, cls) {
    const b = el('button', 'dk' + (cls ? ' ' + cls : ''), parent); b.type = 'button';
    b.appendChild(icon(ic)); el('span', '', b, label);
    if (fn) b.onclick = fn;
    b.setIcon = name => { b.replaceChild(icon(name), b.firstChild); };
    b.setText = t => { b.lastChild.textContent = t; };
    return b;
  }
  // a line with a switch: { set(v), sub(text) }
  function toggle(parent, title, sub, value, onChange) {
    const r = el('button', 'sw', parent); r.type = 'button'; r.setAttribute('role', 'switch');
    const t = el('span', 'tx', r); el('b', '', t, title); const sm = el('small', '', t, sub || ''); sm.hidden = !sub;
    el('i', 'knob', r);
    let v = !!value;
    const paint = () => r.setAttribute('aria-checked', String(v));
    paint();
    r.onclick = () => { v = !v; paint(); onChange(v); };
    return { node: r, set(x) { v = !!x; paint(); }, sub(text) { sm.textContent = text || ''; sm.hidden = !text; } };
  }
  const whenText = at => { const d = new Date(at), t = new Date(); return d.toDateString() === t.toDateString() ? clock(d) : d.toLocaleDateString(loc(), { month: 'short', day: 'numeric' }) + ', ' + clock(d); };
  const secsText = ms => { const s = Math.max(1, Math.round(ms / 1000)); return s < 60 ? T('{n} sec', { n: s }) : T('{n} min', { n: Math.round(s / 6) / 10 }); };
  const helperText = (st, mb) => (st === 'loading' ? T('Getting its helper ready (once, about {n} MB)…', { n: mb }) : st === 'ready' ? T('Ready.') : st === 'failed' ? T('The helper did not load. It tries again by itself.') : st === 'old' ? T('The camera device is too old for this.') : '');

  // Lullabies are made by the camera device itself, note by note: nothing is downloaded and nothing is recorded.
  const LULLS = () => [['noise', T('Soft noise')], ['waves', T('Waves')], ['heart', T('Heartbeat')], ['box', T('Music box')]];
  const NOTE = { C: 261.63, D: 293.66, E: 329.63, F: 349.23, G: 392, A: 440, B: 493.88, c: 523.25 };
  // (Brahms's lullaby, 1868: the tune every music box plays)
  const TUNE = [['E', .5], ['E', .5], ['G', 1.5], ['E', .5], ['E', 1], ['G', 2], ['E', .5], ['G', .5], ['c', 1], ['B', 1.5], ['A', .5], ['A', 1], ['G', 1], ['D', .5], ['E', .5], ['F', 1], ['D', 1], ['D', .5], ['E', .5], ['F', 2], ['D', .5], ['F', .5], ['B', .5], ['A', .5], ['G', 1], ['B', 1], ['c', 2], ['C', .5], ['C', .5], ['c', 2], ['A', .5], ['F', .5], ['G', 2], ['E', .5], ['C', .5], ['F', 1], ['G', 1], ['A', 1], ['G', 2], ['C', .5], ['C', .5], ['c', 2], ['A', .5], ['F', .5], ['G', 2], ['E', .5], ['C', .5], ['F', 1], ['E', 1], ['D', 1], ['C', 2], ['', 2]];
  function lullaby(onChange) {
    let live = [], loopT = 0, endT = 0, st = null, out = null;
    const quiet = () => { clearTimeout(loopT); loopT = 0; for (const n of live) { try { n.stop(); } catch (e) {} try { n.disconnect(); } catch (e) {} } live = []; };
    const noise = a => {
      const n = a.sampleRate * 4, b = a.createBuffer(1, n, a.sampleRate), d = b.getChannelData(0);
      let b0 = 0, b1 = 0, b2 = 0;
      for (let i = 0; i < n; i++) { const w = Math.random() * 2 - 1; b0 = 0.997 * b0 + 0.029591 * w; b1 = 0.985 * b1 + 0.032534 * w; b2 = 0.95 * b2 + 0.048056 * w; d[i] = (b0 + b1 + b2 + w * 0.05) * 1.4; }
      // (the end fades into the start, so the loop has no click)
      const f = Math.floor(a.sampleRate * 0.08);
      for (let i = 0; i < f; i++) { const k = i / f; d[n - f + i] = d[n - f + i] * (1 - k) + d[i] * k; }
      return b;
    };
    function start(a, kind) {
      if (kind === 'noise' || kind === 'waves') {
        const src = a.createBufferSource(); src.buffer = noise(a); src.loop = true;
        const lp = a.createBiquadFilter(); lp.type = 'lowpass'; lp.frequency.value = kind === 'waves' ? 700 : 1100;
        const g = a.createGain(); g.gain.value = kind === 'waves' ? 0.55 : 0.7;
        src.connect(lp); lp.connect(g); g.connect(out);
        if (kind === 'waves') { const lfo = a.createOscillator(), lg = a.createGain(); lfo.frequency.value = 0.11; lg.gain.value = 0.42; lfo.connect(lg); lg.connect(g.gain); lfo.start(); live.push(lfo); }
        src.start(); live.push(src);
        return;
      }
      const thump = (t, f, vol) => { const o = a.createOscillator(), g = a.createGain(); o.type = 'sine'; o.frequency.setValueAtTime(f, t); o.frequency.exponentialRampToValueAtTime(f * 0.6, t + 0.14); g.gain.setValueAtTime(0.0001, t); g.gain.exponentialRampToValueAtTime(vol, t + 0.012); g.gain.exponentialRampToValueAtTime(0.0001, t + 0.22); o.connect(g); g.connect(out); o.start(t); o.stop(t + 0.26); };
      const ping = (t, f, len) => { for (const [mul, vol, dec] of [[2, 0.5, 1.5], [4, 0.14, 0.7], [6, 0.05, 0.4]]) { const o = a.createOscillator(), g = a.createGain(); o.type = 'sine'; o.frequency.value = f * mul; g.gain.setValueAtTime(0.0001, t); g.gain.exponentialRampToValueAtTime(vol, t + 0.006); g.gain.exponentialRampToValueAtTime(0.0001, t + Math.max(dec, len * 0.9)); o.connect(g); g.connect(out); o.start(t); o.stop(t + Math.max(dec, len) + 0.1); } };
      const round = () => {
        if (!st) return;
        let t = a.currentTime + 0.12, total = 0;
        if (kind === 'heart') { for (let i = 0; i < 8; i++) { thump(t + i, 62, 0.95); thump(t + i + 0.3, 52, 0.6); } total = 8; }
        else { const beat = 0.74; for (const [n, b] of TUNE) { if (n) ping(t + total, NOTE[n], b * beat); total += b * beat; } }
        loopT = setTimeout(round, Math.max(200, total * 1000 - 60));
      };
      round();
    }
    const Lb = {
      state: () => st,
      play(kind, vol, minutes) {
        const a = audio();
        if (!a || !LULLS().some(x => x[0] === kind)) return false;
        Lb.stop(true);
        out = a.createGain(); out.gain.value = 0.0001; out.connect(a.destination);
        st = { kind, vol: clamp01(vol == null ? 0.5 : vol), until: minutes > 0 ? Date.now() + minutes * 60000 : 0 };
        out.gain.linearRampToValueAtTime(st.vol * 0.9, a.currentTime + 1.2);
        start(a, kind);
        if (st.until) endT = setTimeout(() => Lb.stop(), minutes * 60000);
        if (onChange) onChange();
        return true;
      },
      vol(v) { if (!st || !out) return; st.vol = clamp01(v); try { out.gain.cancelScheduledValues(0); out.gain.linearRampToValueAtTime(st.vol * 0.9, audio().currentTime + 0.15); } catch (e) {} if (onChange) onChange(); },
      stop(silent) {
        clearTimeout(endT); endT = 0;
        const o = out; out = null; st = null;
        if (o) { try { const a = audio(); o.gain.cancelScheduledValues(0); o.gain.setValueAtTime(o.gain.value, a.currentTime); o.gain.linearRampToValueAtTime(0.0001, a.currentTime + 0.6); } catch (e) {} const l = live; live = []; clearTimeout(loopT); setTimeout(() => { for (const n of l) { try { n.stop(); } catch (e) {} try { n.disconnect(); } catch (e) {} } try { o.disconnect(); } catch (e) {} }, 700); }
        else quiet();
        if (!silent && onChange) onChange();
      }
    };
    return Lb;
  }

  // The sheets below work the same on the camera and on a watching device. api says how: on the camera it changes
  // things right here; on a watching device it asks the camera, over their own straight line.
  //   api.st() the camera's state; api.on(fn) calls fn when it changes and gives back how to stop that;
  //   api.set(patch), api.lens(i), api.zoom(v), api.light(v), api.lull(o), api.events(), api.thumb(id),
  //   api.clip(id, progress), api.del(id), api.clear(); api.remote is true on a watching device.
  function live(sh, api, draw) { const off = api.on(draw); draw(); return off; }
  function lensSheet(api) {
    let off = null;
    sheet(T('Camera'), (sh, close) => {
      const list = el('div', 'btns', sh), zo = el('div', 'opt', sh);
      el('b', '', zo, T('Zoom'));
      const zr = el('input', 'slide', zo); zr.type = 'range'; zr.setAttribute('aria-label', T('Zoom'));
      zr.oninput = () => api.zoom(+zr.value);
      const none = el('p', 'note', sh, DV(T('This phone lets a page use one camera only.'), T('This device lets a page use one camera only.'))); none.hidden = true;
      let sig = '';
      off = live(sh, api, () => {
        const st = api.st(), ls = (st && st.lenses) || [];
        const s2 = JSON.stringify(ls);
        if (s2 !== sig) {
          sig = s2; list.textContent = '';
          for (const l of ls) { const b = btn(lensText(l), { full: true, icon: l.cur ? 'check' : 'camera', kind: l.cur ? 'mint' : '' }, list, () => { if (!l.cur) { api.lens(l.i); toast(T('Switching the camera…')); } }); if (l.lb) b.title = l.lb; }
          none.hidden = ls.length !== 1;
        }
        const z = st && st.zoom;
        zo.hidden = !z;
        if (z && document.activeElement !== zr) { zr.min = String(z.min); zr.max = String(z.max); zr.step = String(z.step || 0.1); zr.value = String(z.v); }
      });
    }, { onClose: () => { if (off) off(); } });
  }
  function lightSheet(api) {
    let off = null;
    sheet(T('Light'), (sh, close) => {
      el('p', 'lead', sh, T('A soft light for the room, from the camera device.'));
      const box = el('div', '', sh);
      let sig = '';
      off = live(sh, api, () => {
        const st = api.st() || {}, s2 = st.light + '|' + st.torch;
        if (s2 === sig) return;
        sig = s2; box.textContent = '';
        const o = [['off', T('Off')], ['glow', T('Night light')]];
        if (st.torch) o.push(['torch', T('Flashlight')]);
        seg(o, st.light || 'off', v => api.light(v), box);
        el('p', 'note', box, T('The night light turns the camera device\'s screen into a warm lamp. The flashlight is the bright one on its back.'));
      });
    }, { onClose: () => { if (off) off(); } });
  }
  function lullSheet(api) {
    let off = null;
    sheet(T('Lullaby'), (sh, close) => {
      el('p', 'lead', sh, T('Played by the camera device, in the room.'));
      const st0 = api.st() || {}, cur = st0.lull || null;
      let kind = cur ? cur.kind : 'box', vol = cur ? cur.vol : 0.5, mins = 30;
      const g = el('div', 'lang', sh), bs = {};
      for (const [k, name] of LULLS()) { const b = el('button', '', g, name); b.type = 'button'; bs[k] = b; b.onclick = () => { kind = k; mark(); api.lull({ on: true, kind, vol, min: mins }); }; }
      const mark = () => { const on = (api.st() || {}).lull; for (const k in bs) bs[k].setAttribute('aria-pressed', String(!!on && on.kind === k)); };
      const o1 = el('div', 'opt', sh); el('b', '', o1, T('Volume'));
      const vr = el('input', 'slide', o1); vr.type = 'range'; vr.min = '0.05'; vr.max = '1'; vr.step = '0.05'; vr.value = String(vol); vr.setAttribute('aria-label', T('Volume'));
      vr.oninput = () => { vol = +vr.value; if ((api.st() || {}).lull) api.lull({ vol }); };
      const o2 = el('div', 'opt', sh); el('b', '', o2, T('Stops by itself after'));
      seg([[15, T('{n} min', { n: 15 })], [30, T('{n} min', { n: 30 })], [60, T('{n} min', { n: 60 })], [0, T('Never')]], mins, v => { mins = +v; const on = (api.st() || {}).lull; if (on) api.lull({ on: true, kind: on.kind, vol, min: mins }); }, o2);
      const stop = btn(T('Stop the lullaby'), { full: true, icon: 'x' }, el('div', 'btns', sh), () => api.lull({ on: false }));
      off = live(sh, api, () => { mark(); stop.hidden = !(api.st() || {}).lull; });
    }, { onClose: () => { if (off) off(); } });
  }
  // what to be alerted to, and what to record. mine: the choices of this watching device (chime, buzz), or null.
  function alertsSheet(api, mine) {
    let off = null;
    sheet(T('Alerts'), (sh, close) => {
      const S0 = () => ((api.st() || {}).set || SET0);
      const o1 = el('div', 'opt', sh); el('b', '', o1, T('Sound')); el('small', '', o1, T('When it gets louder than the room usually is.'));
      const sSnd = seg([[0, T('Off')], [1, T('Only loud')], [2, T('Normal')], [3, T('Quiet too')]], S0().snd, v => api.set({ snd: +v }), o1);
      const o2 = el('div', 'opt', sh); el('b', '', o2, T('Kinds of sound')); el('small', '', o2, T('The camera device tells these apart by itself. Nothing is sent anywhere.'));
      const kinds = {};
      for (const [k, name] of [['cry', T('Baby crying')], ['bark', T('Dog barking')], ['meow', T('Cat meowing')], ['cough', T('Coughing')], ['glass', T('Glass breaking')]]) kinds[k] = toggle(o2, name, '', S0()[k], v => api.set({ [k]: v }));
      const smartNote = el('p', 'note', o2, '');
      const o3 = el('div', 'opt', sh); el('b', '', o3, T('Movement')); el('small', '', o3, T('When something in the picture moves. A lamp switched on does not count.'));
      const sMov = seg([[0, T('Off')], [1, T('Only big')], [2, T('Normal')], [3, T('Small too')]], S0().mov, v => api.set({ mov: +v }), o3);
      const tWake = toggle(o3, T('Only after a long quiet spell'), T('For a sleeper: alerts when there is movement again after ten quiet minutes. It may be waking up.'), S0().wake, v => api.set({ wake: v }));
      const darkNote = el('p', 'note', o3, T('It is too dark at the camera to see movement right now.'));
      const o4 = el('div', 'opt', sh); el('b', '', o4, T('People and pets'));
      const tWho = toggle(o4, T('Coming into view and leaving'), T('People, dogs and cats. It needs some light in the room.'), S0().who, v => api.set({ who: v }));
      const whoNote = el('p', 'note', o4, '');
      const o5 = el('div', 'opt', sh); el('b', '', o5, T('Recording'));
      const tRec = toggle(o5, T('Record a clip of each event'), T('Clips stay on the camera device. The newest are kept, and the oldest make room by themselves.'), S0().rec, v => api.set({ rec: v }));
      const tRs = toggle(o5, T('Events with sound'), '', S0().recSnd, v => api.set({ recSnd: v }));
      const tRm = toggle(o5, T('Events with movement'), '', S0().recMov, v => api.set({ recMov: v }));
      const recNote = el('p', 'note', o5, T('The camera device\'s browser cannot record.'));
      if (mine) {
        const o6 = el('div', 'opt', sh); el('b', '', o6, DV(T('On this phone'), T('On this device')));
        toggle(o6, T('Chime'), '', mine.get().chime, v => mine.set({ chime: v }));
        toggle(o6, T('Buzz'), '', mine.get().buzz, v => mine.set({ buzz: v }));
        if (!NATIVE && 'Notification' in window && Notification.permission !== 'granted') {
          const nb = btn(T('Show a notification too'), { full: true, icon: 'bell' }, el('div', 'btns', o6), async () => { let p = 'denied'; try { p = await Notification.requestPermission(); } catch (e) {} if (p === 'granted') { nb.hidden = true; toast(T('Notifications are on.'), 'ok'); } else toast(T('Notifications are blocked for this page in the browser\'s settings.')); });
        }
        el('p', 'note', o6, T('Alerts arrive while Monitor is open here. The screen may dim, but keep Monitor open.'));
      }
      off = live(sh, api, () => {
        const st = api.st() || {}, S = st.set || SET0;
        sSnd.set(S.snd); sMov.set(S.mov);
        for (const k in kinds) kinds[k].set(S[k]);
        const anyKind = Object.keys(kinds).some(k => S[k]);
        smartNote.textContent = anyKind ? helperText(st.smart, 10) : '';
        smartNote.hidden = !smartNote.textContent;
        tWake.set(S.wake); tWake.node.hidden = !S.mov;
        darkNote.hidden = !(st.dark && (S.mov || S.who));
        tWho.set(S.who);
        whoNote.textContent = S.who ? helperText(st.who, 14) : '';
        whoNote.hidden = !whoNote.textContent;
        const can = !st.can || st.can.rec;
        tRec.set(S.rec); tRec.node.hidden = !can; recNote.hidden = can;
        tRs.set(S.recSnd); tRm.set(S.recMov); tRs.node.hidden = tRm.node.hidden = !(S.rec && can);
      });
    }, { onClose: () => { if (off) off(); } });
  }
  // what the camera noticed, newest first, and the clips
  function eventsSheet(api, mine) {
    sheet(T('What the camera noticed'), (sh, close) => {
      const list = el('div', 'evs', sh);
      const empty = () => { list.textContent = ''; const d = el('div', 'none', list); boo(d, 'asleep'); el('p', '', d, T('Nothing yet. All quiet.')); };
      const load = async () => {
        list.textContent = ''; el('p', 'note center', list, T('Asking the camera…'));
        let evs = [];
        try { evs = await api.events(); } catch (e) { list.textContent = ''; el('p', 'note center err', list, T('The camera did not answer. Try again in a moment.')); return; }
        if (!evs.length) { empty(); return; }
        list.textContent = '';
        for (const e of evs) {
          const r = el('button', 'ev', list); r.type = 'button';
          const pic = el('span', 'pic', r); pic.appendChild(icon(kindIcon(e.top)));
          const d = el('span', 'tx', r); el('b', '', d, kindText(e.top));
          el('small', '', d, whenText(e.at) + (e.clip && e.ms ? ' · ' + secsText(e.ms) : ''));
          if (e.clip) { const pl = el('span', 'play', r); pl.appendChild(icon('chev')); }
          else r.classList.add('flat');
          r.onclick = () => { if (e.clip) playClip(api, e, load); };
          api.thumb(e.id).then(u => { if (u && /^data:image\/jpeg;base64,/.test(u)) { const im = new Image(); im.alt = ''; im.src = u; pic.textContent = ''; pic.appendChild(im); } }).catch(() => {});
        }
        const b = el('div', 'btns', list);
        btn(T('Delete everything'), { kind: 'ghost', full: true, icon: 'trash' }, b, async () => { if (await askYes(T('Delete everything the camera noticed?'), T('The list and all clips are removed from the camera device. This cannot be undone.'), T('Delete everything'))) { await api.clear(); eventsSheet(api, mine); } });
      };
      const b0 = el('div', 'btns', sh);
      btn(T('Alert settings'), { full: true, icon: 'bell' }, b0, () => { close(); alertsSheet(api, mine); });
      sh.insertBefore(b0, list);
      load();
    });
  }
  function playClip(api, e, after) {
    let url = '', gone = false;
    sheet(kindText(e.top), (sh, close) => {
      el('p', 'lead', sh, whenText(e.at));
      const box = el('div', 'player', sh);
      const wait = el('p', 'note center', box, api.remote ? T('Getting the clip from the camera…') : T('Opening the clip…'));
      const bs = el('div', 'btns', sh);
      api.clip(e.id, (got, size) => { if (!gone) wait.textContent = T('Getting the clip from the camera… {n}%', { n: Math.round(100 * got / Math.max(1, size)) }); }).then(blob => {
        if (gone) return;
        if (!blob) { wait.textContent = T('This clip is not on the camera any more.'); return; }
        url = URL.createObjectURL(blob);
        box.textContent = '';
        const v = el('video', '', box); v.controls = true; v.playsInline = true; v.setAttribute('playsinline', ''); v.src = url;
        v.onerror = () => { el('p', 'note err', box, DV(T('This phone cannot play this kind of clip. Save it and open it on a computer.'), T('This device cannot play this kind of clip. Save it and open it on a computer.'))); };
        v.play().catch(() => {});
        const a = btn(T('Save'), { full: true, icon: 'share', href: url }, bs); a.download = 'monitor-' + new Date(e.at).toISOString().slice(0, 19).replace(/[T:]/g, '-') + (/mp4/.test(blob.type) ? '.mp4' : '.webm');
        bs.insertBefore(a, bs.firstChild);
      }).catch(() => { if (!gone) wait.textContent = T('The clip did not arrive. Try again.'); });
      btn(T('Delete this clip'), { kind: 'ghost', full: true, icon: 'trash' }, bs, async () => { await api.del(e.id); close(); if (after) after(); });
    }, { onClose: () => { gone = true; if (url) setTimeout(() => URL.revokeObjectURL(url), 500); } });
  }

  // ---------------------------------------------------------------- this device is the camera
  async function cameraPage(secret, autostart) {
    const ok = here();
    let cam = myCam();
    if (secret && secret !== cam.s) {
      // (a code from somewhere else, a computer's set-up, say: this device becomes the camera of that monitor. One
      // that already is a camera is asked first, because the phones that watch it would have to scan again.)
      const take = !cam.used || await askYes(T('Use the new code?'), DV(T('This phone already is a camera with a code of its own. With the new code, the phones that watched it before have to scan it again.'), T('This device already is a camera with a code of its own. With the new code, the phones that watched it before have to scan it again.')), T('Use the new code'), T('Keep my code'));
      if (!ok()) return;
      if (take) cam = camSet({ s: secret, made: Date.now() });
    }
    if (hashNow() !== 'c') { try { history.replaceState(history.state, '', '#c'); } catch (e) {} shown = 'c'; }
    const S = loadSet();
    let stream = null, R = null, on = false, stopped = false, lensList = [], torchOk = false, zoomCap = null, light = 'off', bat = null, lowAt = 0;
    let earsOff = null, motT = 0, lvT = 0, engT = 0, idleT = 0, clockT = 0, clip = null, switching = false, lastLoudMsg = 0, lastLv = '', lvAt = 0, lookUntil = 0;
    const viewers = new Map(), recs = new Map(), subs = new Set();
    let kindChosen = cam.t || 'baby', startedAt = 0;
    const camName = () => cam.name || presetName(cam.t || kindChosen);

    // ---- the page
    const page = el('div', 'live', root);
    const video = el('video', 'feed', page); video.muted = true; video.playsInline = true; video.autoplay = true; video.setAttribute('playsinline', ''); video.setAttribute('muted', '');
    el('div', 'shade', page);
    const top = el('div', 'l-top', page);
    tbtn(top, 'x', T('Close'), () => back());
    const nm = el('div', 'name', top), nb = el('b', '', nm, camName()), ns = el('small', '', nm), pulse = el('i', 'pulse', ns), nt = el('span', '', ns, T('Not started'));
    const chips = el('div', 'chips', top);
    const cRec = el('span', 'chip rec', chips, T('REC')); cRec.hidden = true;
    const cBat = el('span', 'chip', chips); cBat.hidden = true;
    const mid = el('div', 'l-mid', page);
    const noticed = el('div', 'noticed', page); noticed.hidden = true;
    const invite = el('div', 'invite', page); invite.hidden = true;
    const meter = meterRow(page); meter.node.hidden = true;
    const dock = el('div', 'dock', page); dock.hidden = true;
    const dLens = dk(dock, 'flip', T('Camera'), () => lensSheet(api));
    const dLight = dk(dock, 'bulb', T('Light'), () => lightSheet(api), 'gold');
    const dLull = dk(dock, 'music', T('Lullaby'), () => lullSheet(api));
    const dAlert = dk(dock, 'bell', T('Alerts'), () => eventsSheet(api, null));
    dk(dock, 'moon', T('Dim'), () => dim(true));
    dk(dock, 'more', T('More'), () => moreSheet());
    // the screen saver (black, with the time) and the night light (the screen as a warm lamp)
    const ov = el('div', 'dim', page); ov.hidden = true;
    const ovIn = el('div', 'in', ov), ovClock = el('div', 'clock', ovIn, clock()), ovText = el('small', '', ovIn, '');
    const ovMeter = meterRow(ovIn, 10);
    const ovOff = btn(T('Turn the night light off'), { kind: 'ghost' }, ovIn, () => setLight('off')); ovOff.hidden = true;
    ov.addEventListener('click', e => { if (light !== 'glow' && e.target !== ovOff) dim(false); });

    function setup(err) {
      mid.textContent = '';
      const st = el('div', 'state', mid);
      boo(st);
      el('h2', '', st, err ? err.title : T('Set up the camera'));
      el('p', '', st, err ? err.text : DV(T('Put this phone where it sees the room, and plug it in.'), T('Put this device where it sees the room, and plug it in.')));
      if (!err) {
        el('p', 'q', st, T('What will it watch?'));
        seg([['baby', T('A baby')], ['pet', T('A pet')], ['room', T('A room')]], kindChosen, v => { kindChosen = v; nb.textContent = camName(); }, st);
      }
      btn(err ? T('Try again') : T('Start the camera'), { kind: 'go', huge: true, icon: 'camera' }, st, start);
      el('p', 'tiny', st, T('It asks for the camera and the microphone. Picture and sound go only to the devices you let watch.'));
    }
    const errOf = e => {
      const n = e && e.name;
      if (n === 'NotAllowedError' || n === 'SecurityError') return { title: T('The camera is blocked'), text: NATIVE ? T('Allow the camera and the microphone for Blokvane in the phone\'s settings, then try again.') : T('Allow the camera and the microphone for this page in the browser\'s settings, then try again.') };
      if (n === 'NotFoundError' || n === 'OverconstrainedError') return { title: T('No camera found'), text: T('This device has no camera a page can use.') };
      if (n === 'NotReadableError' || n === 'AbortError') return { title: T('The camera is busy'), text: T('Another app is using it. Close that app, then try again.') };
      return { title: T('The camera did not start'), text: T('Try again. If it keeps happening, restart the browser.') };
    };
    const VID = () => ({ width: { ideal: 1280 }, height: { ideal: 720 }, frameRate: { ideal: 20, max: 30 } });
    // (the browser's "noise suppression" is off on purpose: it is made for speech, and it takes so much out of a baby's
    // cry that the camera no longer knows it for one; measured with real recordings. Without it the watching device
    // also hears the room as it is, breathing and small sounds included.)
    const MIC = { echoCancellation: true, noiseSuppression: false, autoGainControl: true };
    async function openCam(lensId) {
      if (!(navigator.mediaDevices && navigator.mediaDevices.getUserMedia)) { const e = new Error('none'); e.name = 'NotFoundError'; throw e; }
      const v = VID();
      if (lensId) v.deviceId = { exact: lensId }; else v.facingMode = { ideal: 'environment' };
      try { return await navigator.mediaDevices.getUserMedia({ video: v, audio: MIC }); }
      catch (e) {
        if (e && (e.name === 'NotAllowedError' || e.name === 'SecurityError')) throw e;
        // (the camera it used last is gone, or there is no microphone: the camera alone is still a monitor)
        if (lensId) { try { return await navigator.mediaDevices.getUserMedia({ video: Object.assign(VID(), { facingMode: { ideal: 'environment' } }), audio: MIC }); } catch (e2) {} }
        try { return await navigator.mediaDevices.getUserMedia({ video: Object.assign(VID(), { facingMode: { ideal: 'environment' } }) }); } catch (e3) {}
        throw e;
      }
    }
    async function readLenses() {
      let devs = [];
      try { devs = (await navigator.mediaDevices.enumerateDevices()).filter(d => d.kind === 'videoinput' && d.deviceId); } catch (e) {}
      const tr = stream && stream.getVideoTracks()[0];
      let cur = '';
      try { cur = (tr && tr.getSettings().deviceId) || ''; } catch (e) {}
      const count = {};
      lensList = devs.map((d, i) => {
        const lb = d.label || '';
        const f = /front|user|selfie|facetime/i.test(lb) ? 'front' : /ultra.?wide/i.test(lb) ? 'ultra' : /tele|zoom/i.test(lb) ? 'tele' : /wide/i.test(lb) && !/dual|triple/i.test(lb) ? 'wide' : /back|rear|environment/i.test(lb) ? 'back' : '';
        count[f] = (count[f] || 0) + 1;
        return { i, id: d.deviceId, f, n: count[f], cur: d.deviceId === cur, lb: clean(lb, 40) };
      });
      if (lensList.length && !lensList.some(l => l.cur)) lensList[0].cur = true;
    }
    function readCaps() {
      const tr = stream && stream.getVideoTracks()[0];
      let c = {}, s = {};
      try { c = (tr && tr.getCapabilities && tr.getCapabilities()) || {}; s = (tr && tr.getSettings && tr.getSettings()) || {}; } catch (e) {}
      torchOk = !!c.torch;
      zoomCap = c.zoom && c.zoom.max > c.zoom.min ? { min: c.zoom.min, max: Math.min(c.zoom.max, c.zoom.min * 10), step: c.zoom.step || 0.1, v: s.zoom || c.zoom.min } : null;
    }
    async function setLens(i) {
      const l = lensList.find(x => x.i === i);
      if (!l || l.cur || switching || !stream) return;
      switching = true;
      try {
        // (a clip being recorded ends with the camera it was recorded from; and most phones open one camera at a time)
        await endClip();
        if (light === 'torch') light = 'off';
        const old = stream.getVideoTracks()[0], oldId = (lensList.find(x => x.cur) || {}).id;
        if (old) old.stop();
        let ns = null;
        const one = id => navigator.mediaDevices.getUserMedia({ video: Object.assign(VID(), id ? { deviceId: { exact: id } } : { facingMode: { ideal: 'environment' } }) });
        try { ns = await one(l.id); } catch (e) { try { ns = await one(oldId); toast(T('That camera did not start. Back to the one before.'), 'bad'); } catch (e2) { try { ns = await one(''); } catch (e3) {} } }
        if (!ns) { toast(T('The camera stopped. Start it again.'), 'bad'); stopCamera(); route(); return; }
        const nt2 = ns.getVideoTracks()[0];
        if (old) stream.removeTrack(old);
        stream.addTrack(nt2);
        watchTrack(nt2);
        for (const v of viewers.values()) { try { const sd = v.P.pc.getSenders().find(s => s.track && s.track.kind === 'video') || v.P.pc.getSenders().find(s => !s.track); if (sd) sd.replaceTrack(nt2).catch(() => {}); } catch (e) {} }
        video.srcObject = stream; video.play().catch(() => {});
        try { cam = camSet({ lens: nt2.getSettings().deviceId || l.id }); } catch (e) {}
        await readLenses(); readCaps(); mot.reset(); whoS.reset();
      } finally { switching = false; tell(); }
    }
    function setZoom(v) {
      const tr = stream && stream.getVideoTracks()[0];
      if (!tr || !zoomCap) return;
      zoomCap.v = Math.max(zoomCap.min, Math.min(zoomCap.max, +v || zoomCap.min));
      try { tr.applyConstraints({ advanced: [{ zoom: zoomCap.v }] }).catch(() => {}); } catch (e) {}
      tell();
    }
    function setLight(v) {
      v = v === 'torch' && torchOk ? 'torch' : v === 'glow' ? 'glow' : 'off';
      const tr = stream && stream.getVideoTracks()[0];
      if (torchOk && tr && (v === 'torch' || light === 'torch')) { try { tr.applyConstraints({ advanced: [{ torch: v === 'torch' }] }).catch(() => {}); } catch (e) {} }
      light = v;
      paintOver();
      tell();
    }
    // the screen: the picture with its buttons, the screen saver, or the night light
    let dimmed = false;
    function dim(v) { dimmed = !!v; paintOver(); idle(); }
    function paintOver() {
      const glow = light === 'glow';
      ov.hidden = !(glow || dimmed);
      ov.classList.toggle('glow', glow);
      ovOff.hidden = !glow;
      ovText.textContent = glow ? T('Night light') : T('The camera is on. Tap to see it.');
      bright(glow ? 'high' : dimmed ? 'low' : 'auto');
    }
    // (left alone, the screen goes dark by itself after a while: less light in the room, less battery)
    function idle() { clearTimeout(idleT); if (on && S.autodim && !dimmed && light !== 'glow') idleT = setTimeout(() => { if (on && !sheets.length) dim(true); else idle(); }, 60000); }
    page.addEventListener('pointerdown', idle, { passive: true });

    // ---- what it notices (mon-sense.js)
    const eng = BVSENSE.engine({ onEvent: (ev, what) => { onEvent(ev, what).catch(() => {}); } });
    const snd = BVSENSE.sound({ onLoud: () => { if (S.snd) eng.fire('sound'); } });
    const smart = BVSENSE.smart({ onKind: k => { if (S[k]) eng.fire(k); }, onState: () => tell() });
    const stirS = BVSENSE.stir({ onWake: () => eng.fire('wake') });
    const mot = BVSENSE.motion({ onMove: part => { if (!S.mov) return; if (S.wake) stirS.tick(true); else eng.fire(part >= 0.22 ? 'bigmove' : 'move'); } });
    const whoS = BVSENSE.who({ onCome: w => eng.fire('in.' + w), onGo: w => eng.fire('out.' + w), onState: () => tell() });
    const lull = lullaby(() => { snd.extra(lull.state() ? 8 : 0); tell(); });
    function wire() {
      snd.set(S.snd);
      smart.set({ cry: S.cry, bark: S.bark, meow: S.meow, cough: S.cough, glass: S.glass });
      mot.set(S.mov);
      whoS.set(S.who ? { person: true, dog: true, cat: true } : {});
    }
    const BOOLS = ['cry', 'bark', 'meow', 'cough', 'glass', 'wake', 'who', 'rec', 'recSnd', 'recMov', 'autodim'];
    function applySet(p) {
      if (!p || typeof p !== 'object') return;
      for (const k of ['snd', 'mov']) if (k in p) S[k] = Math.max(0, Math.min(3, p[k] | 0));
      for (const k of BOOLS) if (k in p) S[k] = p[k] === true;
      own.set('set', S);
      wire(); idle(); tell();
    }
    const pub = e => ({ id: e.id, at: e.at, end: e.end || 0, kinds: (e.kinds || []).slice(0, 8), top: e.top, clip: e.clip ? 1 : 0, ms: e.ms || 0, size: e.size || 0 });
    const toAll = m => { for (const v of viewers.values()) v.P.send(m); };
    const recKind = k => (BVSENSE.isSound(k) ? S.recSnd : S.recMov);
    function startClip(ev) {
      if (!S.rec || clip || !stream || switching || !BVCLIPS.canRecord() || !ev.kinds.some(recKind)) return;
      const r = BVCLIPS.record(stream);
      if (!r) return;
      // (a clip is a minute at most; the event may go on)
      clip = { id: ev.id, rec: r, t: setTimeout(() => { endClip().catch(() => {}); }, 60000) };
      const rec0 = recs.get(ev.id); if (rec0) rec0.clipped = true;
      tell();
    }
    async function endClip() {
      if (!clip) return;
      const c = clip; clip = null;
      clearTimeout(c.t);
      tell();
      let out = null;
      try { out = await c.rec.stop(); } catch (e) {}
      if (!out) return;
      try {
        const size = await BVCLIPS.putClip(c.id, out.blob);
        const e = recs.get(c.id) || await BVCLIPS.getEvent(c.id);
        if (e) { e.clip = 1; e.ms = out.ms; e.size = size; e.type = out.blob.type; await BVCLIPS.putEvent(e); toAll({ k: 'ev', what: 'clip', e: pub(e) }); }
        BVCLIPS.trim();
      } catch (e) {}
    }
    async function onEvent(ev, what) {
      if (what === 'start') {
        const r = { id: ev.id, at: ev.at, end: 0, kinds: ev.kinds.slice(), top: ev.top, clip: 0, ms: 0, size: 0, type: '', thumb: BVCLIPS.thumb(video) };
        recs.set(ev.id, r);
        BVCLIPS.putEvent(r);
        startClip(ev);
        toAll({ k: 'ev', what, e: pub(r) });
        // (a watching page from before this one only knows "it is loud")
        if (R && BVSENSE.isSound(ev.top) && Date.now() - lastLoudMsg > 60000) { lastLoudMsg = Date.now(); R.send({ k: 'loud', level: snd.level, at: Date.now() }).catch(() => {}); }
        showNoticed(ev);
        return;
      }
      const r = recs.get(ev.id);
      if (!r) return;
      r.kinds = ev.kinds.slice(); r.top = ev.top;
      if (what === 'more' || what === 'kind') { if (!r.clipped) startClip(ev); BVCLIPS.putEvent(r); if (what === 'more') { toAll({ k: 'ev', what, e: pub(r) }); showNoticed(ev); } return; }
      if (what === 'still') { toAll({ k: 'ev', what, e: pub(r) }); return; }
      if (what === 'end') {
        r.end = ev.end;
        if (clip && clip.id === ev.id) await endClip();
        await BVCLIPS.putEvent(r);
        toAll({ k: 'ev', what, e: pub(r) });
        recs.delete(ev.id);
      }
    }
    let noticedT = 0;
    function showNoticed(ev) {
      noticed.textContent = '';
      const c = el('span', 'chip', noticed); c.appendChild(icon(kindIcon(ev.top))); c.appendChild(document.createTextNode(kindText(ev.top) + ' · ' + clock(new Date(ev.at))));
      noticed.hidden = false;
      clearTimeout(noticedT);
      noticedT = setTimeout(() => { noticed.hidden = true; }, 9000);
    }

    // ---- the devices that watch
    const status = () => ({ k: 'st', v: 2, name: camName(), t: cam.t || kindChosen, calm: eng.current() ? -1 : Math.max(0, Date.now() - (eng.lastEnd() || startedAt)), set: S, smart: smart.state(), who: whoS.state(), dark: mot.luma < 14, lenses: lensList.map(l => ({ i: l.i, f: l.f, n: l.n, cur: l.cur, lb: l.lb })), zoom: zoomCap, torch: torchOk, light, lull: lull.state(), bat, rec: !!clip, can: { rec: BVCLIPS.canRecord(), smart: BVSENSE.canSmart() }, n: viewers.size, talk: [...viewers.values()].some(v => v.talk) });
    function tell() { if (stopped) return; const s = status(); toAll(s); paint(s); for (const fn of subs) { try { fn(); } catch (e) {} } }
    function paint(s) {
      nb.textContent = s.name;
      if (on) { nt.textContent = s.talk ? T('Someone is talking through this camera') : viewers.size === 1 ? T('On. 1 device is watching.') : viewers.size ? T('On. {n} devices are watching.', { n: viewers.size }) : T('On. Nobody is watching.'); pulse.className = 'pulse on'; }
      cRec.hidden = !s.rec;
      cBat.hidden = !(bat && !bat.c && bat.l <= 30);
      if (!cBat.hidden) { cBat.textContent = ''; cBat.appendChild(icon('battery')); cBat.appendChild(document.createTextNode(bat.l + '%')); cBat.classList.toggle('low', bat.l <= 15); }
      dLight.setAttribute('aria-pressed', String(light !== 'off'));
      dLull.setAttribute('aria-pressed', String(!!s.lull));
      dLens.hidden = lensList.length < 2 && !zoomCap;
    }
    function talk(v, state) {
      v.talk = state;
      const any = [...viewers.values()].some(x => x.talk);
      // (a voice from the camera's own speaker is not something the camera noticed)
      if (any) { snd.hold(15 * 60000); smart.hold(15 * 60000); } else { snd.unhold(1500); smart.unhold(1500); }
      tell();
    }
    function quality(v, q) {
      try {
        const sd = v.P.pc.getSenders().find(s => s.track && s.track.kind === 'video');
        if (!sd) return;
        const p = sd.getParameters();
        if (!p.encodings || !p.encodings.length) p.encodings = [{}];
        p.encodings[0].active = q !== 'audio';
        p.encodings[0].maxBitrate = q === 'low' ? 260000 : 1600000;
        p.encodings[0].scaleResolutionDownBy = q === 'low' ? 2 : 1;
        sd.setParameters(p).catch(() => {});
      } catch (e) {}
    }
    async function sendClip(v, m) {
      const no = why => v.P.send({ k: 'no', r: m.r, why });
      if (v.busy) return no('busy');
      v.busy = true;
      try {
        const b = await BVCLIPS.getClip(String(m.id));
        if (!b) return no('gone');
        await v.P.file(b, { name: 'clip', type: b.type, clip: String(m.id), r: m.r });
      } catch (e) { no('lost'); } finally { v.busy = false; }
    }
    function fromViewer(v, m) {
      const re = x => v.P.send(Object.assign({ r: m.r }, x));
      switch (m.k) {
        case 'hi': v.name = clean(m.name, 30); return;
        case 'ping': re({ k: 'pong' }); return;
        case 'set': applySet(m.p); return;
        case 'lens': setLens(m.i | 0); return;
        case 'zoom': setZoom(+m.v); return;
        case 'light': setLight(m.v); return;
        case 'lull': if (m.on === false) lull.stop(); else if (m.kind) lull.play(String(m.kind), m.vol, +m.min || 0); else if (m.vol != null) lull.vol(+m.vol); return;
        case 'name': rename(m.v); return;
        case 'talk': talk(v, m.on === true); return;
        case 'q': quality(v, m.v); return;
        case 'evs': BVCLIPS.events(80).then(l => re({ k: 'evs', list: l.map(pub) })); return;
        case 'thumb': BVCLIPS.getEvent(String(m.id)).then(e => re({ k: 'thumb', id: m.id, d: (e && e.thumb) || '' })); return;
        case 'clip': sendClip(v, m); return;
        case 'del': BVCLIPS.drop(String(m.id)).then(() => re({ k: 'ok' })); return;
        case 'clear': BVCLIPS.dropAll().then(() => re({ k: 'ok' })); return;
      }
    }
    function viewerIn(P) {
      if (stopped) { P.close(); return; }
      if (viewers.size >= 4 && !viewers.has(P.id)) { P.send({ k: 'full' }); setTimeout(() => P.close(), 800); return; }
      const v = { P, au: null, talk: false, busy: false, name: '' };
      viewers.set(P.id, v);
      // (what a watching device says into its microphone comes out of this device's speaker)
      const hear = st => { if (!st || !st.getAudioTracks().length) return; if (!v.au) { v.au = el('audio', '', page); v.au.autoplay = true; } v.au.srcObject = st; v.au.play().catch(() => {}); };
      P.onStream = hear;
      if (P.stream) hear(P.stream);
      P.onMsg = m => { try { fromViewer(v, m); } catch (e) {} };
      P.onClose = () => { if (viewers.get(P.id) === v) viewers.delete(P.id); if (v.au) { v.au.srcObject = null; v.au.remove(); } if (v.talk) talk(v, false); else tell(); };
      P.send(status());
      const ev = eng.current();
      if (ev) { const r = recs.get(ev.id); if (r) P.send({ k: 'ev', what: 'start', e: pub(r) }); }
      invite.hidden = true;
      tell();
    }
    function rename(v) { cam = camSet({ name: clean(v, 30) }); if (R) R.setName(camName()); tell(); }
    async function join() {
      if (R) { R.close(); R = null; }
      for (const v of [...viewers.values()]) v.P.close();
      R = await L.room({ secret: cam.s, label: 'bvmon', me: await member('cam'), name: camName(), role: 'camera', info: { v: 2, t: cam.t || kindChosen }, open: true, onPipe: viewerIn, onPeers: () => {} });
      R.mediaFor = async () => stream;
    }
    function showInvite() {
      invite.textContent = '';
      qr(linkOf('w', cam.s), invite);
      const d = el('div', '', invite);
      el('b', '', d, T('Scan to watch'));
      el('small', '', d, T('With the phone you will watch from. Its own camera app reads the code.'));
      const acts = el('div', 'acts', d);
      btn(T('Share the link'), { icon: 'share' }, acts, () => share(T('Watch my Blokvane camera:'), linkOf('w', cam.s)));
      btn(T('Hide'), { kind: 'ghost' }, acts, () => { invite.hidden = true; });
      invite.hidden = false;
    }
    function moreSheet() {
      sheet(camName(), (sh, close) => {
        const b = el('div', 'btns', sh);
        btn(T('Add a phone to watch'), { kind: 'go', full: true, icon: 'qr' }, b, () => { close(); showInvite(); });
        btn(T('What the camera noticed'), { full: true, icon: 'bell' }, b, () => { close(); eventsSheet(api, null); });
        btn(T('Alert settings'), { full: true, icon: 'ear' }, b, () => { close(); alertsSheet(api, null); });
        btn(T('Rename'), { full: true, icon: 'edit' }, b, () => { close(); nameSheet(cam.name || camName(), n => rename(n)); });
        const o = el('div', 'opt', sh);
        toggle(o, T('Darken the screen by itself'), T('After a minute. The camera keeps working.'), S.autodim, v => applySet({ autodim: v }));
        const w = el('div', 'opt', sh); el('b', '', w, T('Watching now'));
        const ul = el('ul', 'who', w);
        if (!viewers.size) el('li', '', ul, T('Nobody.'));
        for (const v of viewers.values()) { const li = el('li', '', ul); li.appendChild(icon('phone')); el('span', '', li, v.name || (R && R.peer(v.P.id) && R.peer(v.P.id).name) || T('A device')); }
        const b2 = el('div', 'btns', sh);
        btn(T('Make a new code'), { kind: 'ghost', full: true, icon: 'lock' }, b2, async () => {
          close();
          if (!(await askYes(T('Make a new code?'), T('Everyone who watches this camera is shut out until they scan the new code.'), T('Make a new code')))) return;
          cam = camSet({ s: L.newSecret(), made: Date.now() });
          await join(); showInvite(); tell();
          toast(T('New code. Scan it with the phones that may watch.'), 'ok');
        });
        btn(T('Stop the camera'), { kind: 'ghost', full: true, icon: 'power' }, b2, () => { close(); stopCamera(); back(); });
      });
    }
    // (on the camera itself the sheets change things right here)
    const api = {
      remote: false, st: status, on: fn => { subs.add(fn); return () => subs.delete(fn); },
      set: applySet, lens: setLens, zoom: setZoom, light: setLight,
      lull: o => { if (o.on === false) lull.stop(); else if (o.kind) lull.play(o.kind, o.vol, o.min || 0); else if (o.vol != null) lull.vol(o.vol); },
      events: async () => (await BVCLIPS.events(80)).map(pub), thumb: async id => { const e = await BVCLIPS.getEvent(id); return (e && e.thumb) || ''; },
      clip: id => BVCLIPS.getClip(id), del: id => BVCLIPS.drop(id), clear: () => BVCLIPS.dropAll()
    };

    // ---- start, and stop
    function watchTrack(tr) { tr.addEventListener('ended', () => { if (on && !switching && !stopped) { toast(T('The camera stopped. Start it again.'), 'bad'); stopCamera(); route(); } }); }
    async function start() {
      if (on || stopped) return;
      mid.textContent = '';
      const st = el('div', 'state', mid);
      const d = el('div', 'dots', st); el('i', '', d); el('i', '', d); el('i', '', d);
      el('p', '', st, T('Starting the camera…'));
      audio();
      try { stream = await openCam(cam.lens || ''); }
      catch (e) { if (ok()) setup(errOf(e)); return; }
      if (!ok() || stopped) { stream.getTracks().forEach(t => t.stop()); return; }
      // (what it watches was just chosen: its ready-made choices of what to notice)
      if (!cam.t || cam.t !== kindChosen || !own.get('set', null)) { cam = camSet({ t: kindChosen }); Object.assign(S, PRESET[kindChosen]); own.set('set', S); }
      cam = camSet({ used: 1 });
      video.srcObject = stream; video.play().catch(() => {});
      for (const t of stream.getVideoTracks()) watchTrack(t);
      on = true; startedAt = Date.now();
      wake(true);
      await readLenses(); readCaps();
      wire();
      if (stream.getAudioTracks().length) { try { earsOff = await BVSENSE.ears(stream, b => { snd.push(b); smart.push(b, snd.db, snd.floor()); }); } catch (e) {} }
      if (!ok() || stopped) return;
      motT = setInterval(() => {
        if (!on || switching) return;
        mot.tick(video);
        // (who is in the picture: looked at while something moves and for some seconds after, while someone seems to be
        // leaving, and now and then anyway)
        if (mot.part > 0.004) lookUntil = Date.now() + 9000;
        if (S.who && whoS.state() === 'ready' && (((Date.now() < lookUntil || whoS.pending()) && whoS.due(1500)) || whoS.due(12000))) setTimeout(() => { if (on && !switching) whoS.look(video); }, 0);
      }, 500);
      engT = setInterval(() => eng.tick(), 1000);
      lvT = setInterval(() => {
        const s = snd.level, m = mot.level;
        meter.set(s); if (!ov.hidden) ovMeter.set(s);
        const sig = s + '|' + m;
        if (viewers.size && (sig !== lastLv || Date.now() - lvAt > 2500)) { lastLv = sig; lvAt = Date.now(); toAll({ k: 'lv', s, m }); }
      }, 300);
      own.set('camOn', Date.now());
      clockT = setInterval(() => { own.set('camOn', Date.now()); ovClock.textContent = clock(); ovIn.style.transform = 'translate(' + Math.round((Math.random() - 0.5) * 40) + 'px,' + Math.round((Math.random() - 0.5) * 80) + 'px)'; }, 30000);
      try {
        if (navigator.getBattery) {
          const b = await navigator.getBattery();
          const up = () => { bat = { l: Math.round(b.level * 100), c: !!b.charging }; if (!b.charging && b.level <= 0.15 && Date.now() - lowAt > 20 * 60000) { lowAt = Date.now(); toAll({ k: 'note', what: 'battery', l: bat.l }); } tell(); };
          b.addEventListener('levelchange', up); b.addEventListener('chargingchange', up); up();
        }
      } catch (e) {}
      try { await join(); } catch (e) {}
      if (!ok() || stopped) return;
      mid.textContent = '';
      meter.node.hidden = false; dock.hidden = false;
      showInvite();
      tell(); idle();
      guard = to => {
        askYes(T('Stop the camera?'), T('The devices that watch it lose the picture until you start it again.'), T('Stop the camera'), T('Keep it on')).then(yes => { if (yes) { guard = null; stopCamera(); if (to === hashNow()) route(); else { try { history.replaceState(history.state, '', to ? '#' + to : location.pathname + location.search); } catch (e) {} route(); } } });
      };
    }
    function stopCamera(e) {
      if (stopped) return;
      stopped = true; on = false; guard = null;
      // (stopped by the person: it stays off. A page that just goes away, a reload, comes back as a camera.)
      if (!(e && e.type === 'pagehide')) own.del('camOn');
      clearInterval(motT); clearInterval(lvT); clearInterval(engT); clearInterval(clockT); clearTimeout(idleT); clearTimeout(noticedT);
      try { eng.stop(); } catch (e) {}
      if (clip) { const c = clip; clip = null; clearTimeout(c.t); c.rec.stop().then(out => { if (out) return BVCLIPS.putClip(c.id, out.blob).then(size => BVCLIPS.getEvent(c.id).then(e => { if (e) { e.clip = 1; e.ms = out.ms; e.size = size; e.type = out.blob.type; return BVCLIPS.putEvent(e); } })); }).catch(() => {}); }
      lull.stop(true);
      if (earsOff) { try { earsOff.stop(); } catch (e) {} earsOff = null; }
      smart.stop(); whoS.stop();
      toAll({ k: 'bye' });
      if (R) { const r = R; R = null; setTimeout(() => r.close(), 150); }
      if (stream) { const s2 = stream; setTimeout(() => s2.getTracks().forEach(t => t.stop()), 200); }
      wake(false); bright('auto');
    }
    leave = stopCamera;
    addEventListener('pagehide', stopCamera, { once: true });
    setup();
    // (straight on from the first page, once this device has been a camera before; the first time it asks what it
    // watches. And a camera that was running a moment ago, before a reload, say, starts again by itself.)
    if (cam.t && (autostart || Date.now() - (own.get('camOn', 0) || 0) < 10 * 60000)) start();
    // (for the checks on this computer: tools/test-monitor.js and the two-phone run)
    if (window.BV_TEST && /^(127\.0\.0\.1|localhost)$/.test(location.hostname)) window.__cam = { status, eng, snd, mot, smart, who: whoS, viewers, api, start, setLens, S, fire: k => eng.fire(k), lull, link: () => linkOf('w', cam.s), video };
  }

  // ---------------------------------------------------------------- watching a camera
  async function watchPage(secret, camId) {
    const ok = here();
    let sv = savedPut(secret, { seen: Date.now() });
    const prefs = { get: () => Object.assign({ chime: true, buzz: true }, own.get('mine', null) || {}), set: p => own.set('mine', Object.assign(prefs.get(), p)) };
    let R = null, P = null, st = null, phase = '', fails = 0, retryT = 0, lookT = 0, stopped = false, connecting = false, t0 = Date.now(), byeAt = 0;
    let muted = !(NATIVE || (navigator.userActivation && navigator.userActivation.hasBeenActive));
    let talking = false, latched = false, mic = null, micOffT = 0, silent = null, boost = false, fit = false, saveData = !!own.get('lowdata', 0), listen = false, unseen = 0, askN = 0, alertT = 0, clockT = 0;
    const subs = new Set(), asks = new Map(), files = new Map();

    // ---- the page
    const page = el('div', 'live', root);
    const video = el('video', 'feed', page); video.playsInline = true; video.autoplay = true; video.muted = true; video.setAttribute('playsinline', '');
    el('div', 'shade', page);
    const top = el('div', 'l-top', page);
    tbtn(top, 'back', T('Back'), () => back()).firstChild.classList.add('flipx');
    const nm = el('div', 'name', top), nb = el('b', '', nm, sv.name || T('Camera')), ns = el('small', '', nm), pulse = el('i', 'pulse', ns), nt = el('span', '', ns, '');
    const chips = el('div', 'chips', top);
    const cRec = el('span', 'chip rec', chips, T('REC')); cRec.hidden = true;
    const cBat = el('span', 'chip', chips); cBat.hidden = true;
    const mid = el('div', 'l-mid', page);
    const talkChip = el('div', 'talking chip', page); talkChip.hidden = true;
    const alertBox = el('div', 'alerts', page);
    const pill = btn(T('Tap for sound'), { kind: 'mint', icon: 'vol' }, page, () => setMuted(false)); pill.classList.add('tap-sound'); pill.hidden = true;
    const meter = meterRow(page);
    const dock = el('div', 'dock', page);
    const dSound = dk(dock, 'mute', T('Sound'), () => setMuted(!muted));
    const dTalk = dk(dock, 'mic', T('Talk'), null, 'talk');
    const dLight = dk(dock, 'bulb', T('Light'), () => lightSheet(api), 'gold');
    const dLull = dk(dock, 'music', T('Lullaby'), () => lullSheet(api));
    const dBell = dk(dock, 'bell', T('Alerts'), () => { unseen = 0; paint(); eventsSheet(api, prefs); });
    const badge = el('i', 'badge', dBell); badge.hidden = true;
    dk(dock, 'more', T('More'), () => moreSheet());
    // "listen only": a dark screen, the sound, and the row of lights
    const ov = el('div', 'dim', page); ov.hidden = true;
    const ovIn = el('div', 'in', ov), ovClock = el('div', 'clock', ovIn, clock());
    el('small', '', ovIn, T('Listening. Tap to see the picture.'));
    const ovMeter = meterRow(ovIn, 10);
    ov.addEventListener('click', () => setListen(false));

    function show(ph) {
      if (stopped) return;
      phase = ph;
      pulse.className = 'pulse' + (ph === 'live' ? ' on' : ph === 'off' || ph === 'fail' || ph === 'full' ? ' bad' : ' warn');
      nt.textContent = ph === 'live' ? T('Live') : ph === 'look' ? T('Looking for the camera…') : ph === 'conn' ? T('Connecting…') : ph === 'off' ? T('The camera is off') : ph === 'full' ? T('The camera is full') : T('Can\'t connect');
      mid.textContent = '';
      pill.hidden = !(ph === 'live' && muted);
      paint();
      if (ph === 'live') return;
      const s = el('div', 'state', mid);
      if (ph === 'look' || ph === 'conn') { const d = el('div', 'dots', s); el('i', '', d); el('i', '', d); el('i', '', d); el('h2', '', s, nt.textContent); return; }
      boo(s, 'asleep');
      if (ph === 'off') { el('h2', '', s, T('The camera is off')); el('p', '', s, T('Open Monitor on the camera device and start the camera. This page connects by itself as soon as it is on.')); }
      else if (ph === 'full') { el('h2', '', s, T('The camera is full')); el('p', '', s, T('Four devices are watching it already. One of them has to stop first.')); }
      else {
        el('h2', '', s, T('These two devices can\'t reach each other'));
        el('p', '', s, T('Some mobile networks do not let two devices connect directly. Put both on the same Wi-Fi, or switch this one between Wi-Fi and mobile data. It keeps trying by itself.'));
        btn(T('Try again now'), { kind: 'go' }, s, () => { fails = 0; connect(); });
      }
    }
    function paint() {
      nb.textContent = (sv.own && sv.name) || (st && st.name) || sv.name || T('Camera');
      if (phase === 'live') { const q = st && st.calmAt ? Math.floor((Date.now() - st.calmAt) / 60000) : 0; nt.textContent = q >= 1 ? T('Live') + ' · ' + (q < 60 ? T('quiet for {n} min', { n: q }) : T('quiet for {n} h', { n: Math.floor(q / 60) })) : T('Live'); }
      cRec.hidden = !(st && st.rec && phase === 'live');
      const b = st && st.bat;
      cBat.hidden = !(b && !b.c && b.l <= 30 && phase === 'live');
      if (!cBat.hidden) { cBat.textContent = ''; cBat.appendChild(icon('battery')); cBat.appendChild(document.createTextNode(b.l + '%')); cBat.classList.toggle('low', b.l <= 15); }
      const liveNow = phase === 'live', full = liveNow && !!st;
      dSound.setIcon(muted ? 'mute' : 'vol'); dSound.setAttribute('aria-pressed', String(!muted)); dSound.disabled = !liveNow;
      dTalk.disabled = !liveNow;
      dLight.disabled = dLull.disabled = dBell.disabled = !full;
      dLight.setAttribute('aria-pressed', String(!!(st && st.light && st.light !== 'off')));
      dLull.setAttribute('aria-pressed', String(!!(st && st.lull)));
      badge.hidden = !unseen; badge.textContent = unseen > 9 ? '9+' : String(unseen || '');
      dTalk.classList.toggle('held', talking);
      dTalk.setText(talking ? T('Talking') : T('Talk'));
      talkChip.hidden = !talking;
      talkChip.textContent = latched ? T('You are talking to the camera. Tap the microphone to stop.') : T('You are talking to the camera.');
      page.classList.toggle('boost', boost); page.classList.toggle('fill', fit);
    }

    // ---- picture and sound
    function playNow() {
      video.muted = muted;
      const p = video.play();
      // (a browser that will not start sound without a tap: the picture starts silent, with "Tap for sound")
      if (p && p.catch) p.catch(() => { if (!video.muted) { muted = true; video.muted = true; video.play().catch(() => {}); pill.hidden = phase !== 'live'; paint(); } });
    }
    function setMuted(v) {
      muted = !!v; video.muted = muted;
      if (!muted) { audio(); video.play().catch(() => {}); }
      pill.hidden = !(muted && phase === 'live');
      paint();
    }
    function gotStream(s) { if (video.srcObject !== s) video.srcObject = s; playNow(); show('live'); }
    function setListen(v) {
      listen = !!v;
      ov.hidden = !listen;
      bright(listen ? 'low' : 'auto');
      if (listen && muted) setMuted(false);
      send({ k: 'q', v: listen ? 'audio' : saveData ? 'low' : 'high' });
    }
    function photo() {
      if (!video.videoWidth) { toast(T('There is no picture yet.')); return; }
      const cv = document.createElement('canvas'); cv.width = video.videoWidth; cv.height = video.videoHeight;
      cv.getContext('2d').drawImage(video, 0, 0);
      cv.toBlob(b => {
        if (!b) return;
        const url = URL.createObjectURL(b), a = document.createElement('a');
        a.href = url; a.download = 'monitor-' + new Date().toISOString().slice(0, 19).replace(/[T:]/g, '-') + '.jpg';
        document.body.appendChild(a); a.click(); a.remove();
        setTimeout(() => URL.revokeObjectURL(url), 5000);
        toast(T('Photo saved.'), 'ok');
      }, 'image/jpeg', 0.92);
    }

    // ---- talking back: the line carries this device's sound from the start (silence), so the microphone only has
    // to take the place of the silence, and nothing reconnects
    const silence = () => {
      if (silent) return silent;
      try { const a = audio(); if (!a) return null; const d = a.createMediaStreamDestination(), o = a.createOscillator(), g = a.createGain(); g.gain.value = 0; o.connect(g); g.connect(d); o.start(); silent = d.stream; } catch (e) { silent = null; }
      return silent;
    };
    const voice = () => { try { return P ? P.pc.getSenders().find(s => s.track && s.track.kind === 'audio') : null; } catch (e) { return null; } };
    async function talkOn() {
      if (talking || !P || !P.open()) return false;
      const sd = voice();
      if (!sd) { toast(T('This camera cannot play your voice.')); return false; }
      if (!mic || mic.readyState !== 'live') {
        try { mic = (await navigator.mediaDevices.getUserMedia({ audio: { echoCancellation: true, noiseSuppression: true, autoGainControl: true } })).getAudioTracks()[0]; }
        catch (e) { toast(NATIVE ? T('Allow the microphone for Blokvane in the phone\'s settings to talk.') : T('Allow the microphone for this page to talk.'), 'bad'); return false; }
      }
      clearTimeout(micOffT);
      try { await sd.replaceTrack(mic); } catch (e) { return false; }
      talking = true;
      send({ k: 'talk', on: true });
      try { video.volume = 0.2; } catch (e) {}
      buzz('tap'); paint();
      return true;
    }
    function talkOff() {
      if (!talking) return;
      talking = false; latched = false;
      const sd = voice();
      if (sd && silent) sd.replaceTrack(silent.getAudioTracks()[0]).catch(() => {});
      send({ k: 'talk', on: false });
      try { video.volume = 1; } catch (e) {}
      // (the microphone is let go a little later, so the phone's "microphone in use" sign goes out)
      clearTimeout(micOffT);
      micOffT = setTimeout(() => { if (mic && !talking) { mic.stop(); mic = null; } }, 20000);
      paint();
    }
    // hold the button to talk, or tap it once to keep talking until the next tap
    let downAt = 0;
    dTalk.addEventListener('pointerdown', async e => {
      e.preventDefault();
      if (talking) { talkOff(); return; }
      downAt = Date.now();
      const started = await talkOn();
      if (started && !downAt) { latched = true; paint(); }
    });
    const up = () => { if (!downAt) return; const held = Date.now() - downAt; downAt = 0; if (!talking) return; if (held < 350) { latched = true; paint(); } else talkOff(); };
    dTalk.addEventListener('pointerup', up); dTalk.addEventListener('pointercancel', up); dTalk.addEventListener('pointerleave', up);
    dTalk.addEventListener('contextmenu', e => e.preventDefault());

    // ---- what the camera says
    const send = m => !!(P && P.send(m));
    const ask = (m, ms) => new Promise((res, rej) => {
      if (!P || !P.open()) { rej(new Error('off')); return; }
      m.r = String(++askN);
      asks.set(m.r, { res, rej, t: setTimeout(() => { asks.delete(m.r); rej(new Error('timeout')); }, ms || 9000) });
      P.send(m);
    });
    function dropAsks() { for (const a of asks.values()) { clearTimeout(a.t); a.rej(new Error('lost')); } asks.clear(); for (const f of files.values()) f.rej(new Error('lost')); files.clear(); }
    function fromCam(m) {
      if (m.r && asks.has(m.r)) { const a = asks.get(m.r); asks.delete(m.r); clearTimeout(a.t); if (m.k === 'no') a.rej(new Error(m.why || 'no')); else a.res(m); return; }
      if (m.k === 'no' && m.r && files.has(m.r)) { const f = files.get(m.r); files.delete(m.r); f.res(null); return; }
      if (m.k === 'st') {
        st = m;
        // ("quiet for": counted on this device's own clock, from how long the camera said it has been quiet)
        st.calmAt = typeof m.calm === 'number' && m.calm >= 0 ? Date.now() - m.calm : 0;
        if (m.name && !sv.own && m.name !== sv.name) sv = savedPut(secret, { name: clean(m.name, 30) });
        paint();
        for (const fn of subs) { try { fn(); } catch (e) {} }
      } else if (m.k === 'lv') { meter.set(m.s | 0); if (listen) ovMeter.set(m.s | 0); }
      else if (m.k === 'ev' && m.e && typeof m.e.id === 'string') gotEvent(m.e, m.what);
      else if (m.k === 'note' && m.what === 'battery') { alertLine('battery', T('The camera\'s battery is low ({n}%)', { n: m.l | 0 }), T('Plug it in so it keeps watching.'), null); ring('soft'); }
      else if (m.k === 'bye') byeAt = Date.now();
      else if (m.k === 'full') { byeAt = Date.now(); show('full'); }
    }
    function ring(kind) {
      const m = prefs.get();
      if (m.buzz) buzz(kind === 'soft' ? 'ok' : 'alert');
      if (m.chime) chime(kind);
    }
    function notify(title, body) {
      try {
        if (NATIVE || !document.hidden || !('Notification' in window) || Notification.permission !== 'granted') return;
        const o = { body, tag: 'bvmon', renotify: true, icon: 'mon-192.png' };
        if (navigator.serviceWorker && navigator.serviceWorker.ready) navigator.serviceWorker.ready.then(r => r.showNotification(title, o)).catch(() => { try { new Notification(title, o); } catch (e) {} });
        else new Notification(title, o);
      } catch (e) {}
    }
    // one line over the picture for the newest thing the camera noticed
    function alertLine(ic, title, sub, ev) {
      alertBox.textContent = '';
      const a = el('div', 'alert' + (ev && !BVSENSE.isSound(ev.top) ? ' move' : ''), alertBox);
      a.setAttribute('role', 'alert'); a.dataset.id = ev ? ev.id : '';
      a.appendChild(icon(ic));
      const b = el('b', '', a, title); el('small', '', b, sub);
      if (ev && ev.clip) { const pl = el('button', '', a, T('Play')); pl.type = 'button'; pl.onclick = () => playClip(api, ev, null); }
      const x = el('button', '', a); x.type = 'button'; x.setAttribute('aria-label', T('Close')); x.appendChild(icon('x')); x.onclick = () => { alertBox.textContent = ''; };
      clearTimeout(alertT);
      alertT = setTimeout(() => { if (a.isConnected) a.remove(); }, ev && ev.clip ? 90000 : 30000);
    }
    function gotEvent(e, what) {
      if (what === 'start' || what === 'more') {
        if (what === 'start') unseen++;
        alertLine(kindIcon(e.top), kindText(e.top), T('At the camera, {when}', { when: clock(new Date(e.at)) }), e);
        ring(BVSENSE.isSound(e.top) ? 'loud' : 'move');
        notify(kindText(e.top), (st && st.name) || sv.name || 'Blokvane Monitor');
        paint();
      } else if (what === 'still') ring('soft');
      else if ((what === 'clip' || what === 'end') && e.clip) {
        const a = alertBox.firstChild;
        if (a && a.dataset.id === e.id) alertLine(kindIcon(e.top), kindText(e.top), T('At the camera, {when}', { when: clock(new Date(e.at)) }), e);
      }
    }
    function gotFile(f) { const r = f.meta && f.meta.r, w = r && files.get(r); if (w) { files.delete(r); w.res(f.blob); } }
    function gotPart(got, size, meta) { const w = meta && meta.r && files.get(meta.r); if (w && w.progress) { try { w.progress(got, size); } catch (e) {} } }
    const api = {
      remote: true, st: () => st, on: fn => { subs.add(fn); return () => subs.delete(fn); },
      set: p => send({ k: 'set', p }), lens: i => send({ k: 'lens', i }), zoom: v => send({ k: 'zoom', v }), light: v => send({ k: 'light', v }),
      lull: o => send(Object.assign({ k: 'lull' }, o)),
      events: async () => (await ask({ k: 'evs' })).list || [], thumb: async id => (await ask({ k: 'thumb', id })).d || '',
      clip: (id, progress) => new Promise((res, rej) => { if (!P || !P.open()) { rej(new Error('off')); return; } const r = String(++askN); files.set(r, { res, rej, progress }); P.send({ k: 'clip', id, r }); }),
      del: id => ask({ k: 'del', id }), clear: () => ask({ k: 'clear' })
    };

    // ---- finding the camera, and staying connected
    const findCam = () => { const l = R ? R.list().filter(p => p.role === 'camera') : []; return (camId && l.find(p => p.id === camId)) || l.sort((a, b) => b.at - a.at)[0] || null; };
    async function connect() {
      clearTimeout(retryT);
      if (stopped || connecting || !R || (P && P.open())) return;
      const c = findCam();
      if (!c) { if (phase !== 'full') show(Date.now() - t0 > 12000 || Date.now() - byeAt < 60000 ? 'off' : 'look'); return; }
      connecting = true;
      if (phase !== 'fail') show('conn');
      try {
        const sil = silence();
        const p = await R.pipe(c.id, sil ? { stream: sil, recv: 'video' } : { recv: 'both' });
        if (stopped) { p.close(); return; }
        P = p; fails = 0; st = null;
        p.onStream = gotStream;
        p.onMsg = m => { try { fromCam(m); } catch (e) {} };
        p.onFile = gotFile; p.onProgress = gotPart;
        p.onClose = () => { if (P !== p) return; P = null; dropAsks(); if (talking) { talking = false; latched = false; } if (!stopped) { video.srcObject = null; t0 = Date.now(); show(Date.now() - byeAt < 5000 ? 'off' : 'conn'); retryT = setTimeout(connect, 1500); } };
        if (p.stream) gotStream(p.stream);
        p.send({ k: 'hi', v: 2, name: deviceName() });
        if (saveData || listen) p.send({ k: 'q', v: listen ? 'audio' : 'low' });
      } catch (e) {
        fails++;
        if (!stopped) { show(fails >= 3 && findCam() ? 'fail' : 'conn'); retryT = setTimeout(connect, Math.min(15000, 2500 * fails)); }
      } finally { connecting = false; }
    }
    function moreSheet() {
      sheet(nb.textContent, (sh, close) => {
        const b = el('div', 'btns', sh);
        if (st && ((st.lenses || []).length > 1 || st.zoom)) btn(T('Switch camera, zoom'), { full: true, icon: 'flip' }, b, () => { close(); lensSheet(api); });
        btn(T('Take a photo'), { full: true, icon: 'photo' }, b, () => { close(); photo(); });
        const o = el('div', 'opt', sh);
        toggle(o, T('Brighten the picture'), DV(T('For a dark room. It only changes how this phone shows it.'), T('For a dark room. It only changes how this device shows it.')), boost, v => { boost = v; paint(); });
        toggle(o, T('Fill the screen'), T('The picture covers the whole screen. Its edges are cut off.'), fit, v => { fit = v; paint(); });
        toggle(o, T('Use less data'), T('A smaller picture, for a slow connection or mobile data.'), saveData, v => { saveData = v; own.set('lowdata', v ? 1 : 0); send({ k: 'q', v: listen ? 'audio' : v ? 'low' : 'high' }); });
        toggle(o, T('Listen only'), T('The screen goes dark and only the sound comes through. It uses the least data and battery.'), listen, v => { close(); setListen(v); });
        const b2 = el('div', 'btns', sh);
        btn(T('Put this camera on the home screen'), { full: true, icon: 'addbox' }, b2, () => { close(); addHome({ s: secret, name: nb.textContent }); });
        btn(T('Add another phone'), { full: true, icon: 'qr' }, b2, () => {
          close();
          sheet(T('Add another phone'), sh2 => { el('p', 'lead', sh2, T('Scan this with the other phone, or send it the link. Whoever has the code can watch.')); qr(linkOf('w', secret), sh2); btn(T('Share the link'), { full: true, icon: 'share' }, el('div', 'btns', sh2), () => share(T('Watch our Blokvane camera:'), linkOf('w', secret))); });
        });
        btn(T('Rename'), { full: true, icon: 'edit' }, b2, () => { close(); nameSheet(nb.textContent, n => { if (st) send({ k: 'name', v: n }); sv = savedPut(secret, { name: n, own: st ? 0 : 1 }); paint(); }); });
        btn(T('Forget this camera'), { kind: 'ghost', full: true, icon: 'trash' }, b2, async () => { close(); if (await askYes(T('Forget this camera?'), T('It is taken off this list. To watch it again, scan its code again.'), T('Forget it'))) { savedDrop(secret); back(); } });
      });
    }

    leave = () => {
      if (stopped) return;
      stopped = true;
      clearInterval(lookT); clearTimeout(retryT); clearTimeout(alertT); clearTimeout(micOffT); clearInterval(clockT);
      if (talking) { try { send({ k: 'talk', on: false }); } catch (e) {} }
      if (mic) { try { mic.stop(); } catch (e) {} mic = null; }
      dropAsks();
      try { video.srcObject = null; } catch (e) {}
      if (R) { const r = R; R = null; r.close(); }
      wake(false); bright('auto');
    };
    addEventListener('pagehide', () => { if (leave && !stopped) leave(); }, { once: true });
    show('look');
    wake(true);
    clockT = setInterval(() => { paint(); ovClock.textContent = clock(); if (listen) ovIn.style.transform = 'translate(' + Math.round((Math.random() - 0.5) * 40) + 'px,' + Math.round((Math.random() - 0.5) * 80) + 'px)'; }, 30000);
    R = await L.room({ secret, label: 'bvmon', me: await member('w:' + secret.slice(0, 10)), name: deviceName(), role: 'viewer', open: true,
      // (a camera page from before this one only says "it is loud", to everyone in the room)
      onMsg: m => { if (m.k === 'loud' && !st) { alertLine('ear', T('Sound'), T('At the camera, {when}', { when: clock() }), null); ring('loud'); notify(T('Sound'), sv.name || 'Blokvane Monitor'); } },
      onPeers: () => { const c = findCam(); if (c && c.name && !st && !sv.own && !sv.name) nb.textContent = c.name; if (!P && !connecting) connect(); } });
    if (!ok() || stopped) { if (R) { R.close(); R = null; } return; }
    lookT = setInterval(() => { if (!P && !connecting) connect(); }, 4000);
    connect();
    if (window.BV_TEST && /^(127\.0\.0\.1|localhost)$/.test(location.hostname)) window.__watch = { api, st: () => st, phase: () => phase, pipe: () => P, video, talkOn, talkOff, setMuted, ask };
  }

  // ---------------------------------------------------------------- the Blokvane app talks to the page through this
  window.bvApp = {
    look(k) { try { if (window.BVTHEME && BVTHEME.get && BVTHEME.get() !== k) BVTHEME.set(k); } catch (e) {} },
    // (the app's language, unless the person picked one here)
    lang(code) { if (own.get('lang', '') || code === lang || !LANGS.some(l => l[0] === code)) return; setLang(code).then(rerender); },
    // a code the app scanned or was opened with: true when it is a monitor's
    scanned(text) { const c = codeIn(text); if (!c) return false; closeSheets(); go((c.kind === 'c' ? 'c.' : 'w.') + c.s); return true; },
    // the phone's Back button: true when the page took care of it
    back() { if (sheets.length) { closeSheets(); return true; } if (hashNow()) { back(); return true; } return false; },
    pinned(ok2) { toast(ok2 ? T('Look at your home screen: the icon is there.') : DV(T('This phone did not add the icon.'), T('This device did not add the icon.')), ok2 ? 'ok' : 'bad'); }
  };

  (async () => {
    await setLang(pickLang());
    try { if ('serviceWorker' in navigator && location.protocol === 'https:') navigator.serviceWorker.register('sw.js').catch(() => {}); } catch (e) {}
    route();
  })();
})();
