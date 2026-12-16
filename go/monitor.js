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
  const V = '3';
  const L = BVLIVE, C = BVWT_CORE;
  const ua = navigator.userAgent || '';
  // Inside the Blokvane app (it adds its name to what the browser says it is): the app scans codes with the phone's own
  // camera, keeps the screen on and dims it, buzzes, and puts icons on the home screen (from its mark 0.4 on).
  const NATIVE = /\bBlokvaneApp\//.test(ua);
  const APPV = parseFloat((/\bBlokvaneApp\/(\d+(?:\.\d+)?)/.exec(ua) || [])[1] || '0') || 0;
  const APP_NEW = NATIVE && APPV >= 0.4;
  // (from its mark 0.5 on the app also keeps watching while the phone is locked or another app is in front, shows
  // alerts as the phone's own notifications, fills the whole screen and shows a camera on a TV)
  const APP_BG = NATIVE && APPV >= 0.5;
  // (from its mark 0.6 on the app keeps the alerts coming after it was closed: its small part that stays opens this
  // page by itself with nothing to see, "?pocket=1", see pocketPage; it also pins a locked camera to the screen)
  const APP_POCKET = NATIVE && APPV >= 0.6;
  const QS = (() => { try { return new URLSearchParams(location.search); } catch (e) { return new URLSearchParams(''); } })();
  // On a TV (a Chromecast, a second screen: "Show on a TV" opened this page there): only the picture, the camera's
  // name and what it notices. There is nothing to tap on a TV.
  const TV = QS.get('tv') === '1';
  const POCKET = APP_POCKET && QS.get('pocket') === '1';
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
  const LOCAL = /^(127\.0\.0\.1|localhost)$/.test(location.hostname || '');
  const TEST = LOCAL && window.BV_TEST && typeof window.BV_TEST === 'object' ? window.BV_TEST : null;
  // Blokvane's server: asked for one thing only, to pass a locked alert on to a phone that has Monitor closed
  const SITE = L.SITE;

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
    // (a TV, and the app's small part that stays: the language of the phone that opened this page there)
    const ql = QS.get('l');
    if ((TV || POCKET) && LANGS.some(l => l[0] === ql)) return ql;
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
    trash: 'M5 7h14M9 7V4.5h6V7M7 7l1 13h8l1-13', edit: 'M4 20l4-1 11-11-3-3L5 16zM14 6l3 3', lock: 'M6 11h12v9.5H6zM8.5 11V8a3.5 3.5 0 0 1 7 0v3', unlock: 'M6 11h12v9.5H6zM8.5 11V8a3.5 3.5 0 0 1 6.6-1.6',
    music: 'M9 18V5l11-2v13M9 18a3 3 0 1 1-6 0 3 3 0 0 1 6 0zM20 16a3 3 0 1 1-6 0 3 3 0 0 1 6 0z', photo: 'M4 5h16v14H4zM4 16l5-5 4 4 2.5-2.5L20 17M15.5 9.5h.01',
    people: 'M9 11a3.5 3.5 0 1 0 0-7 3.5 3.5 0 0 0 0 7zM2.5 20c.5-4 3-6 6.5-6s6 2 6.5 6M16 4.5a3.5 3.5 0 0 1 0 6.5M18 14.5c2 .8 3.2 2.6 3.5 5.5',
    qr: 'M4 4h6v6H4zM14 4h6v6h-6zM4 14h6v6H4zM14 14h2v2h-2zM18 14h2v2h-2zM14 18h2v2h-2zM18 18h2v2h-2z',
    help: 'M12 21a9 9 0 1 0 0-18 9 9 0 0 0 0 18zM9.5 9.5a2.5 2.5 0 1 1 3.5 2.3c-.6.3-1 .9-1 1.6V14M12 17.5h.01',
    sun: 'M12 8a4 4 0 1 0 0 8 4 4 0 0 0 0-8zM12 2.5v2M12 19.5v2M2.5 12h2M19.5 12h2M5.3 5.3l1.4 1.4M17.3 17.3l1.4 1.4M18.7 5.3l-1.4 1.4M6.7 17.3l-1.4 1.4',
    ear: 'M7 10a5 5 0 0 1 10 0c0 3-2.5 3.5-2.5 6a3 3 0 0 1-6 0M10 10a2 2 0 0 1 4 0', data: 'M5 20V11M10 20V5M15 20v-6M20 20V9',
    full: 'M4 9V4h5M20 9V4h-5M4 15v5h5M20 15v5h-5', unfull: 'M9 4v5H4M15 4v5h5M9 20v-5H4M15 20v-5h5',
    cast: 'M3 8.5V5h18v14h-7.5M3 12.5a6.5 6.5 0 0 1 6.5 6.5M3 16a3 3 0 0 1 3 3M3.5 19h.01', tv: 'M3 5h18v12H3zM8 20.5h8',
    pip: 'M3 5h18v14H3zM12 12h6.5v4.5H12z', grid: 'M4 4h7v7H4zM13 4h7v7h-7zM4 13h7v7H4zM13 13h7v7h-7z', chart: 'M4 4v16h16M8 16v-3M12 16V8M16 16v-6',
    belloff: 'M6 16V11a6 6 0 0 1 9.300-5M18 11v5l1.500 2H8M10 20.500a2 2 0 0 0 4 0M4 4l16 16', play: 'M8 5.5l10.500 6.500L8 18.500z', stop: 'M7 7h10v10H7z',
    plug: 'M9 3v5M15 3v5M7 8h10v3.500a5 5 0 0 1-10 0zM12 16.500V21', heart: 'M12 20s-7.500-4.600-7.500-10.200A4.300 4.300 0 0 1 12 7.300a4.300 4.300 0 0 1 7.500 2.500C19.500 15.400 12 20 12 20z',
    voice: 'M5 10v4M9 6v12M13 9v6M17 4v16M21 10v4', zoom: 'M10.500 4a6.500 6.500 0 1 0 0 13 6.500 6.500 0 0 0 0-13zM15.500 15.500L20 20M10.500 8v5M8 10.500h5',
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
  const CALM_UI = (() => { try { return matchMedia('(prefers-reduced-motion: reduce)').matches; } catch (e) { return false; } })();
  function sheet(title, build, o) {
    o = o || {};
    const bg = el('div', 'sheet-bg', document.body);
    const sh = el('div', 'sheet', bg);
    sh.setAttribute('role', 'dialog'); sh.setAttribute('aria-modal', 'true');
    el('div', 'grab', sh);
    if (title) el('h2', '', sh, title);
    let done = false;
    // (it leaves the way it came, in a moment; whoever asked for it hears the answer at once)
    const close = v => { if (done) return; done = true; const i = sheets.indexOf(close); if (i >= 0) sheets.splice(i, 1); bg.classList.add('out'); setTimeout(() => bg.remove(), CALM_UI ? 0 : 170); if (o.onClose) o.onClose(v); };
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
  // (everything this page plays goes quiet at once: the camera was stopped, or its page is no longer on the screen)
  const hush = () => { try { if (AC && AC.state === 'running') AC.suspend().catch(() => {}); } catch (e) {} };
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
    // (this device is a locked camera: Monitor opens on the camera, and its PIN is the only way to anything else)
    if (h === '' && (own.get('lock', null) || {}).on === true && myCam().used) { try { history.replaceState(history.state, '', '#c'); } catch (e) {} if (hashNow() === 'c') return route(); }
    closeSheets();
    if (leave) { try { leave(); } catch (e) {} leave = null; }
    guard = null;
    epoch++;
    shown = h;
    const [kind, a, b] = h.split('.');
    document.documentElement.classList.toggle('mon-live', kind === 'c' || kind === 'w' || kind === 'mon' || kind === 'monv' || kind === 'all');
    root.textContent = '';
    try { scrollTo(0, 0); } catch (e) {}
    const oops = e => { if (shown !== h) return; root.textContent = ''; const d = el('div', 'hub', root), st = el('div', 'state', d); boo(st, 'asleep'); el('h2', '', st, T('That didn\'t work. Try again.')); btn(T('Try again'), { kind: 'go' }, st, () => location.reload()); };
    // (the app's small part that stays after the app was closed: one camera's alerts, and nothing to see)
    if (POCKET) { if (kind === 'w' && okSecret(a)) return pocketPage(a).catch(() => native({ k: 'bg', on: false, pocket: true })); native({ k: 'bg', on: false, pocket: true }); return; }
    if (kind === 'c' || kind === 'mon') { const st = wantStart; wantStart = false; return cameraPage(okSecret(a) ? a : '', st).catch(oops); }
    if ((kind === 'w' || kind === 'monv') && okSecret(a)) return watchPage(a, L.okId(b) ? b : '').catch(oops);
    if (kind === 'all' && saved().length > 1) return gridPage().catch(oops);
    if (kind === 'watch') { const l = saved(); if (l.length === 1) { try { history.replaceState(history.state, '', '#w.' + l[0].s); } catch (e) {} return route(); } }
    if (stale) { freshen(); if (!stale) return; }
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
  // what a sound was, when the camera could tell (mon-sense.js names it; an event the camera calls just "sound" then
  // reads "Talking" or "Music" here)
  const NAMES = () => ({ voice: T('A voice'), cry: T('Baby crying'), music: T('Music'), bells: T('A bell'), cough: T('Coughing or sneezing'), breath: T('Breathing or snoring'), steps: T('Footsteps'),
    clap: T('Clapping'), dog: T('Dog barking'), cat: T('Cat meowing'), bird: T('A bird'), knock: T('Knocking'), glass: T('Glass breaking'), water: T('Water'), storm: T('Thunder or wind'),
    alarm: T('An alarm or ringing'), engine: T('An engine or a machine'), typing: T('Typing'), bang: T('A bang') });
  const whatOf = e => (e && e.top === 'sound' && e.what && NAMES()[e.what] ? e.what : '');
  const whatText = e => (whatOf(e) ? NAMES()[e.what] : kindText(e ? e.top : ''));
  const kindIcon = k => (k === 'bark' || k === 'meow' || /\.(dog|cat)$/.test(k) ? 'paw' : /person$/.test(k) ? 'people' : k === 'move' || k === 'bigmove' || k === 'wake' ? 'wave' : 'ear');
  // (the little sign next to an event: the kind it is, or what its sound was)
  const evIcon = e => { const w = whatOf(e); return w === 'dog' || w === 'cat' || w === 'bird' ? 'paw' : w === 'voice' || w === 'cry' ? 'people' : w === 'music' || w === 'bells' ? 'music' : kindIcon(e ? e.top : ''); };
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
  const SET0 = { snd: 2, cry: false, bark: false, meow: false, cough: false, glass: false, mov: 0, wake: false, who: false, rec: false, recSnd: true, recMov: true, autodim: true,
    // (the sound of everything it hears is kept for listening later, and it says what a sound was when it can tell)
    keepSnd: true, name: true,
    // (a sound that starts by itself when the baby cries: which one, how loud, and for how many minutes)
    soothe: false, sootheKind: 'box', sootheVol: 0.5, sootheMin: 30 };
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
      const sec = el('div', 'sec with', h); el('span', '', sec, T('Your cameras'));
      // (two or more: all of them on one screen)
      if (l.length > 1) { const all = el('button', 'lnk', sec); all.type = 'button'; all.appendChild(icon('grid')); el('span', '', all, T('See them all')); all.onclick = () => go('all'); }
      const cams = el('div', 'cams', h);
      for (const c of l) {
        const r = el('div', 'cam', cams);
        const g = el('button', 'go', r); g.type = 'button';
        const dot = el('span', 'dot', g); dot.appendChild(icon('eye'));
        // (the last picture this device saw of it, kept on this device only)
        const last = own.get('pic:' + c.s.slice(0, 12), '');
        if (typeof last === 'string' && /^data:image\/(jpeg|webp);base64,/.test(last)) { const im = el('img', '', null); im.alt = ''; im.src = last; dot.textContent = ''; dot.classList.add('pic'); dot.appendChild(im); }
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
      step(5, T('Look back at the night'), T('The report shows everything it noticed on one line of time, and the longest quiet stretch. Each sound can be played again.'));
      el('p', 'note', sh, T('Good to know: the camera device keeps its screen on (it can go dark by itself). In a dark room the camera hears but cannot see: use the night light or a small lamp.'));
      el('p', 'note', sh, T('Alerts reach your phone while Monitor is open on it. To get them with Monitor closed too, tap Alerts on the watching phone, then Alert settings.'));
      el('p', 'note', sh, T('Both devices need the internet. On some mobile networks two devices cannot reach each other directly: use the same Wi-Fi then.'));
    });
  }
  // "Watch a camera": scan the camera's code, or paste its link
  function watchSheet() {
    sheet(T('Watch a camera'), (sh, close) => {
      el('p', 'lead', sh, T('On the camera device, open Monitor and start the camera. It shows a code.'));
      const b = el('div', 'btns', sh);
      btn(T('Scan the camera\'s code'), { kind: 'go', full: true, huge: true, icon: 'qr' }, b, () => { close(); scan(); });
      // (the other way round, for a camera that is not set up yet: this device shows the code, the camera phone scans it)
      const o0 = el('div', 'opt', sh);
      el('b', '', o0, T('No camera yet?'));
      el('small', '', o0, DV(T('This phone can show a code. Scan it with the phone that will be the camera, and it starts by itself.'), T('This device can show a code. Scan it with the phone that will be the camera, and it starts by itself.')));
      btn(T('Show a code'), { full: true, icon: 'qr' }, el('div', 'btns', o0), () => { close(); pairSheet(); });
      const o = el('div', 'opt', sh);
      el('b', '', o, T('Or paste the camera\'s link'));
      const f = el('input', 'field', o); f.type = 'text'; f.autocomplete = 'off'; f.autocapitalize = 'off'; f.spellcheck = false; f.placeholder = PAGE + '#w…'; f.setAttribute('aria-label', T('The camera\'s link'));
      const er = el('p', 'note err', o, ''); er.hidden = true;
      const use = () => { const c = codeIn(f.value); if (!c) { er.textContent = T('That is not a camera\'s link. Copy it again on the camera device.'); er.hidden = false; return; } close(); go('w.' + c.s); };
      f.addEventListener('keydown', e => { if (e.key === 'Enter') use(); });
      btn(T('Watch'), { full: true }, el('div', 'btns', o), use);
    });
  }
  // "Show a code": this device shows the code of a new monitor. The phone that will be the camera reads it with its own
  // camera app and starts as that monitor's camera (monitor.html#c.<secret>, or the Blokvane app if it is on that
  // phone). This device waits in the monitor's room, and starts to watch the moment the camera is there.
  function pairSheet() {
    const s = L.newSecret();
    let R = null, over = false, found = false, closeIt = null;
    const end = () => { over = true; if (R) { const r = R; R = null; try { r.close(); } catch (e) {} } };
    closeIt = sheet(T('A code for the camera phone'), sh => {
      el('p', 'lead', sh, T('Take the phone that will be the camera. Open its own camera app and point it at this code.'));
      qr(linkOf('c', s), sh);
      const w = el('div', 'waiting', sh);
      const d = el('div', 'dots', w); el('i', '', d); el('i', '', d); el('i', '', d);
      const wt = el('span', '', w, T('Waiting for the camera phone…'));
      el('p', 'note center', sh, DV(T('When its camera is on, this phone starts watching by itself.'), T('When its camera is on, this device starts watching by itself.')));
      btn(T('Send the link instead'), { full: true, icon: 'share' }, el('div', 'btns', sh), () => share(T('Open this on the phone that will be the camera:'), linkOf('c', s)));
      const look = () => {
        if (over || found || !R || !R.list().some(p => p.role === 'camera')) return;
        found = true;
        w.classList.add('ok'); w.replaceChild(icon('check'), d); wt.textContent = T('The camera is on.');
        buzz('ok');
        savedPut(s, {});
        setTimeout(() => { if (closeIt) closeIt(); go('w.' + s); }, 900);
      };
      (async () => {
        try {
          const r = await L.room({ secret: s, label: 'bvmon', me: await member('setup'), name: deviceName(), role: 'setup', open: true, onPeers: () => look() });
          if (over) { r.close(); return; }
          R = r; look();
        } catch (e) { if (!over) wt.textContent = T('No internet right now. It keeps trying.'); }
      })();
      if (TEST) window.__pair = { secret: s, link: linkOf('c', s) };
    }, { onClose: end });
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

  // ---------------------------------------------------------------- alerts while Monitor is closed
  // In a browser, and from the icon on the home screen: the browser's own notifications. This device asks its browser
  // for them and hands what it gets to the camera, over their own locked line. The camera then reaches this device
  // through the browser maker's notification service while Monitor is closed here (mon-push.js locks every alert for
  // this device alone; sw.js shows it). Inside the Blokvane app on Android the app itself keeps watching instead.
  //   'web'   this browser can do it          'home'  an iPhone or iPad: only from the icon on the Home Screen
  //   'app'   the Blokvane app on Android     ''      not here
  const pushWay = () => {
    if (TV) return '';
    if (NATIVE) return APP_BG && plat() === 'android' ? 'app' : '';
    if (TEST && TEST.monSub) return 'web';
    try { if ('serviceWorker' in navigator && 'PushManager' in window && 'Notification' in window && location.protocol === 'https:') return 'web'; } catch (e) {}
    return plat() === 'ios' && !standalone() ? 'home' : '';
  };
  // this device, to the cameras it asks for alerts: a random name of its own, so a camera keeps one entry for it
  const myDev = () => { let d = own.get('dev', ''); if (!/^[0-9a-f]{16}$/.test(d)) { d = Array.from(C.rand(8), b => b.toString(16).padStart(2, '0')).join(''); own.set('dev', d); } return d; };
  // a camera's short name for an alert (made from its code, and saying nothing about it): the code itself never
  // travels in an alert
  const camMarks = new Map();
  async function camMark(secret) {
    if (camMarks.has(secret)) return camMarks.get(secret);
    let m = '';
    try { m = BVPUSH.b64u(new Uint8Array(await crypto.subtle.digest('SHA-256', new TextEncoder().encode('bvmon-alert|' + secret))).slice(0, 12)); } catch (e) {}
    camMarks.set(secret, m);
    return m;
  }
  // what sw.js needs while the page is closed: the few words of an alert in this language, and which camera a short
  // name stands for (kept in this browser only)
  async function pushWords() {
    try {
      const cams = {};
      for (const c of saved()) { const m = await camMark(c.s); if (m) cams[m] = c.s; }
      const w = { lang, dir: lang === 'ar' ? 'rtl' : 'ltr', kinds: KIND(), names: NAMES(), some: T('Something'), still: T('Still going on: {what}'), bat: T('The camera\'s battery is low ({n}%)'),
        unplug: T('The camera device was unplugged'), off: T('The camera was stopped'), away: T('The camera is no longer on its phone\'s screen'), test: T('Alerts are on'),
        mic: T('The microphone was switched off at the camera'), pin: T('Someone is trying PINs at the camera'), broke: T('The locked camera was closed'),
        testSub: T('This is how an alert from this camera arrives.'), cam: T('Camera'), cams };
      const c = await caches.open('bvmon');
      await c.put('words', new Response(JSON.stringify(w), { headers: { 'content-type': 'application/json' } }));
    } catch (e) {}
  }
  let pushKeyP = null;
  const pushKey = () => pushKeyP || (pushKeyP = BVPUSH.serverKey(SITE).then(k => { if (!k) pushKeyP = null; return k; }));
  // this browser's address for alerts: { e, p, a }, or null. ask: the browser may ask the person (only after a tap)
  async function pushSub(ask) {
    if (TEST && TEST.monSub) return TEST.monSub;
    try {
      const key = await pushKey();
      if (!key) return null;
      const reg = await Promise.race([navigator.serviceWorker.ready, new Promise(r => setTimeout(() => r(null), 8000))]);
      if (!reg || !reg.pushManager) return null;
      let sub = await reg.pushManager.getSubscription();
      // (made for another sender's key: the notification service would never let Blokvane's alerts through to it)
      if (sub && sub.options && sub.options.applicationServerKey && BVPUSH.b64u(new Uint8Array(sub.options.applicationServerKey)) !== key) { try { await sub.unsubscribe(); } catch (e) {} sub = null; }
      if (!sub) { if (!ask) return null; sub = await reg.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: BVPUSH.unb64u(key) }); }
      const j = sub.toJSON();
      const out = { e: sub.endpoint, p: j.keys && j.keys.p256dh, a: j.keys && j.keys.auth };
      return BVPUSH.okSub(out) ? out : null;
    } catch (e) { return null; }
  }
  // (a tap on an alert while Monitor is open somewhere: sw.js brings that window forward and says which camera)
  try { if (navigator.serviceWorker) navigator.serviceWorker.addEventListener('message', e => { const d = e.data; if (d && d.k === 'mon-open') { closeSheets(); if (okSecret(d.w) && shown !== 'w.' + d.w) go('w.' + d.w); } else if (d && d.k === 'mon-new') { stale = true; freshen(); } }); } catch (e) {}
  // Monitor opens from the phone's own storage (sw.js), so it is there at once; a newer copy of the page is fetched
  // behind it. When there is one, the page takes it by itself as soon as it is at rest: on its first page, with
  // nothing open. A camera that runs, or one that is being watched, is never interrupted for it.
  let stale = false;
  function freshen() {
    if (!stale || POCKET || sheets.length || guard || (shown !== '' && shown !== 'watch')) return;
    stale = false;
    try { location.reload(); } catch (e) {}
  }

  // ---------------------------------------------------------------- a camera on a TV
  // "Show on a TV" opens this very page on the TV (monitor.html?tv=1#w.<secret>): the TV watches the camera like any
  // other device, so the phone stays free. How the page gets there depends on what this device is:
  //   'app'      the Blokvane app on Android: the phone's own Cast (the app finds the TVs and tells Blokvane's screen there)
  //   'gcast'    Chrome on Android: Google's Cast for web pages, to Blokvane's screen on a Chromecast or Google TV
  //   'present'  Chrome or Edge on a computer: the browser's own "Cast" window (a Chromecast, or a second screen)
  //   'mirror'   an iPhone or iPad: no page can cast there; the phone's own Screen Mirroring shows it on an Apple TV
  const castWay = () => {
    if (TV) return '';
    if (TEST && TEST.monCast) return TEST.monCast;
    if (NATIVE) return APP_BG && plat() === 'android' ? 'app' : plat() === 'ios' ? 'mirror' : '';
    if (plat() === 'desktop') return L.canCast && L.canCast() ? 'present' : '';
    if (plat() === 'android') return /Chrome\//.test(ua) && !/; wv\)|Firefox|EdgA|SamsungBrowser|OPR\//.test(ua) ? 'gcast' : '';
    return 'mirror';
  };
  const tvLink = s => PAGE + '?tv=1&l=' + lang + '#w.' + s;
  const CAST_NS = 'urn:x-cast:com.blokvane.play';
  const addScript = src => new Promise(res => { const x = document.createElement('script'); x.src = src; x.onload = () => res(true); x.onerror = () => res(false); document.head.appendChild(x); });
  // Google's Cast for web pages: fetched from Google only when someone taps "Show on a TV"
  let gcastP = null;
  function gcast() {
    if (gcastP) return gcastP;
    gcastP = (async () => {
      if (typeof window.BV_CAST_APP_ID !== 'string') await addScript('cast-config.js?v=1');
      const id = typeof window.BV_CAST_APP_ID === 'string' && /^[A-Z0-9]{8}$/.test(window.BV_CAST_APP_ID) ? window.BV_CAST_APP_ID : '';
      if (!id) return null;
      const ok = await new Promise(res => {
        const t = setTimeout(() => res(false), 9000);
        window.__onGCastApiAvailable = v => { clearTimeout(t); res(!!v && !!window.cast && !!window.cast.framework); };
        addScript('https://www.gstatic.com/cv/js/sender/v1/cast_sender.js?loadCastFramework=1').then(v => { if (!v) { clearTimeout(t); res(false); } });
      });
      if (!ok) return null;
      try { const ctx = window.cast.framework.CastContext.getInstance(); ctx.setOptions({ receiverApplicationId: id, autoJoinPolicy: window.chrome.cast.AutoJoinPolicy.ORIGIN_SCOPED }); return ctx; } catch (e) { return null; }
    })();
    gcastP.then(v => { if (!v) gcastP = null; });
    return gcastP;
  }
  // (what the page on screen does when the app says something about the TV, the background, or the page being left)
  const appHooks = { cast: null, bgStop: null, away: null, full: null, unfull: null };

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
  const LULLS = () => [['box', T('Music box')], ['star', T('Little star')], ['noise', T('Soft noise')], ['fan', T('Fan')], ['rain', T('Rain')], ['waves', T('Waves')], ['heart', T('Heartbeat')], ['shush', T('Shushing')]];
  const LULL_IDS = ['box', 'star', 'noise', 'fan', 'rain', 'waves', 'heart', 'shush'];
  const NOTE = { C: 261.63, D: 293.66, E: 329.63, F: 349.23, G: 392, A: 440, B: 493.88, c: 523.25 };
  // (Brahms's lullaby, 1868: the tune every music box plays)
  const TUNE = [['E', .5], ['E', .5], ['G', 1.5], ['E', .5], ['E', 1], ['G', 2], ['E', .5], ['G', .5], ['c', 1], ['B', 1.5], ['A', .5], ['A', 1], ['G', 1], ['D', .5], ['E', .5], ['F', 1], ['D', 1], ['D', .5], ['E', .5], ['F', 2], ['D', .5], ['F', .5], ['B', .5], ['A', .5], ['G', 1], ['B', 1], ['c', 2], ['C', .5], ['C', .5], ['c', 2], ['A', .5], ['F', .5], ['G', 2], ['E', .5], ['C', .5], ['F', 1], ['G', 1], ['A', 1], ['G', 2], ['C', .5], ['C', .5], ['c', 2], ['A', .5], ['F', .5], ['G', 2], ['E', .5], ['C', .5], ['F', 1], ['E', 1], ['D', 1], ['C', 2], ['', 2]];
  // ("Twinkle, twinkle, little star": the old French tune of 1761 it is sung to)
  const TUNE2 = [['C', 1], ['C', 1], ['G', 1], ['G', 1], ['A', 1], ['A', 1], ['G', 2], ['F', 1], ['F', 1], ['E', 1], ['E', 1], ['D', 1], ['D', 1], ['C', 2], ['G', 1], ['G', 1], ['F', 1], ['F', 1], ['E', 1], ['E', 1], ['D', 2], ['G', 1], ['G', 1], ['F', 1], ['F', 1], ['E', 1], ['E', 1], ['D', 2], ['C', 1], ['C', 1], ['G', 1], ['G', 1], ['A', 1], ['A', 1], ['G', 2], ['F', 1], ['F', 1], ['E', 1], ['E', 1], ['D', 1], ['D', 1], ['C', 2], ['', 2]];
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
      if (kind === 'shush') {
        // (a slow "shh... shh...", the way a person hushes a baby)
        const src = a.createBufferSource(); src.buffer = noise(a); src.loop = true;
        const bp = a.createBiquadFilter(); bp.type = 'bandpass'; bp.frequency.value = 3200; bp.Q.value = 0.6;
        const g = a.createGain(); g.gain.value = 0.0001;
        src.connect(bp); bp.connect(g); g.connect(out); src.start(); live.push(src);
        const hush2 = () => {
          if (!st) return;
          const t0 = a.currentTime + 0.1;
          for (let i = 0; i < 6; i++) { const t = t0 + i * 1.5; g.gain.setValueAtTime(0.0001, t); g.gain.exponentialRampToValueAtTime(0.9, t + 0.22); g.gain.setValueAtTime(0.9, t + 0.75); g.gain.exponentialRampToValueAtTime(0.0001, t + 1.2); }
          loopT = setTimeout(hush2, 6 * 1500 - 80);
        };
        hush2();
        return;
      }
      if (kind === 'noise' || kind === 'waves' || kind === 'fan' || kind === 'rain') {
        const src = a.createBufferSource(); src.buffer = noise(a); src.loop = true;
        const lp = a.createBiquadFilter(); lp.type = 'lowpass'; lp.frequency.value = kind === 'waves' ? 700 : kind === 'fan' ? 320 : kind === 'rain' ? 7000 : 1100;
        const g = a.createGain(); g.gain.value = kind === 'waves' ? 0.55 : kind === 'fan' ? 1 : kind === 'rain' ? 0.34 : 0.7;
        src.connect(lp);
        // (rain is the hiss without the rumble)
        if (kind === 'rain') { const hp = a.createBiquadFilter(); hp.type = 'highpass'; hp.frequency.value = 1300; lp.connect(hp); hp.connect(g); } else lp.connect(g);
        g.connect(out);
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
        else { const beat = kind === 'star' ? 0.62 : 0.74; for (const [n, b] of (kind === 'star' ? TUNE2 : TUNE)) { if (n) ping(t + total, NOTE[n], b * beat); total += b * beat; } }
        loopT = setTimeout(round, Math.max(200, total * 1000 - 60));
      };
      round();
    }
    const Lb = {
      state: () => st,
      play(kind, vol, minutes) {
        const a = audio();
        if (!a || !LULL_IDS.includes(kind)) return false;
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
      // cut at once, with no fading out: the camera was stopped, or its page is going away
      kill() {
        clearTimeout(endT); endT = 0; clearTimeout(loopT); loopT = 0;
        const o = out, l = live, was = st;
        out = null; st = null; live = [];
        for (const n of l) { try { n.stop(); } catch (e) {} try { n.disconnect(); } catch (e) {} }
        if (o) { try { o.gain.cancelScheduledValues(0); o.gain.value = 0; } catch (e) {} try { o.disconnect(); } catch (e) {} }
        if (was && onChange) onChange();
      },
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

  // Short sounds that make a pet look at the camera, made here note by note. Gives back how long it lasts (ms).
  const FXS = () => [['squeak', T('Squeak')], ['whistle', T('Whistle')], ['kiss', T('Kisses')], ['click', T('Clicks')], ['bell', T('Bell')]];
  function playFx(id) {
    const a = audio();
    if (!a) return 0;
    const t = a.currentTime + 0.05, o0 = a.createGain();
    o0.gain.value = 0.85; o0.connect(a.destination);
    setTimeout(() => { try { o0.disconnect(); } catch (e) {} }, 2600);
    const tone = (t0, f0, f1, len, type, vol) => { const o = a.createOscillator(), g = a.createGain(); o.type = type || 'sine'; o.frequency.setValueAtTime(f0, t0); o.frequency.exponentialRampToValueAtTime(f1, t0 + len); g.gain.setValueAtTime(0.0001, t0); g.gain.exponentialRampToValueAtTime(vol || 0.6, t0 + 0.012); g.gain.exponentialRampToValueAtTime(0.0001, t0 + len); o.connect(g); g.connect(o0); o.start(t0); o.stop(t0 + len + 0.05); };
    if (id === 'squeak') { for (const d of [0, 0.62]) { tone(t + d, 950, 1900, 0.16, 'triangle'); tone(t + d + 0.22, 1900, 1000, 0.2, 'triangle'); } return 1300; }
    if (id === 'whistle') { tone(t, 1500, 2600, 0.35, 'sine', 0.5); tone(t + 0.45, 2600, 1700, 0.5, 'sine', 0.5); return 1200; }
    if (id === 'kiss') { for (let i = 0; i < 3; i++) tone(t + i * 0.28, 3200, 900, 0.09, 'sine', 0.7); return 1000; }
    if (id === 'click') { for (let i = 0; i < 4; i++) tone(t + i * 0.2, 2200, 500, 0.03, 'square', 0.5); return 1000; }
    if (id === 'bell') { for (const [m, v] of [[1, 0.6], [2.4, 0.25], [3.9, 0.12]]) tone(t, 1320 * m, 1316 * m, 1.2, 'sine', v); return 1500; }
    return 0;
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
  // Everything the camera device can play in the room, in three parts: calming sounds (which can start by
  // themselves when the baby cries), a few words in a voice the baby or the pet knows, and short fun sounds.
  function lullSheet(api, part) {
    let off = null;
    sheet(T('Play in the room'), (sh, close) => {
      const st0 = api.st() || {}, cur = st0.lull || null, S0 = st0.set || SET0;
      let kind = cur ? cur.kind : (S0.sootheKind || 'box'), vol = cur ? cur.vol : (S0.sootheVol || 0.5), mins = S0.sootheMin == null ? 30 : S0.sootheMin;
      const parts = {};
      const show = v => { for (const k in parts) parts[k].hidden = k !== v; };
      seg([['calm', T('Calming')], ['voice', T('Your voice')], ['fun', T('Fun sounds')]], part || 'calm', show, sh).node.classList.add('tabs');
      const spkNote = el('p', 'note err', sh, T('The speaker is off at the camera. Switch it on there to talk or play sounds.')); spkNote.hidden = true;
      // ---- calming sounds
      const pc = parts.calm = el('div', 'part', sh);
      const g = el('div', 'lang', pc), bs = {};
      for (const [k, name] of LULLS()) { const b = el('button', '', g, name); b.type = 'button'; bs[k] = b; b.onclick = () => { kind = k; api.lull({ on: true, kind, vol, min: mins }); keepAuto(); for (const x in bs) bs[x].setAttribute('aria-pressed', String(x === k)); }; }
      const mark = () => { const on = (api.st() || {}).lull; for (const k in bs) bs[k].setAttribute('aria-pressed', String(!!on && on.kind === k)); };
      const stop = btn(T('Stop the sound'), { full: true, icon: 'stop' }, el('div', 'btns', pc), () => api.lull({ on: false }));
      const o1 = el('div', 'opt', pc); el('b', '', o1, T('Volume'));
      const vr = el('input', 'slide', o1); vr.type = 'range'; vr.min = '0.05'; vr.max = '1'; vr.step = '0.05'; vr.value = String(vol); vr.setAttribute('aria-label', T('Volume'));
      vr.oninput = () => { vol = +vr.value; if ((api.st() || {}).lull) api.lull({ vol }); };
      vr.onchange = () => keepAuto();
      const o2 = el('div', 'opt', pc); el('b', '', o2, T('Stops by itself after'));
      seg([[15, T('{n} min', { n: 15 })], [30, T('{n} min', { n: 30 })], [60, T('{n} min', { n: 60 })], [0, T('Never')]], mins, v => { mins = +v; const on = (api.st() || {}).lull; if (on) api.lull({ on: true, kind: on.kind, vol, min: mins }); keepAuto(); }, o2);
      // the camera starts it by itself when it hears crying
      const o3 = el('div', 'opt', pc);
      const tAuto = toggle(o3, T('Start by itself when the baby cries'), T('When the camera hears crying, it plays the sound chosen above, at this volume, and stops it after the time above.'), S0.soothe,
        v => api.set(v ? { soothe: true, cry: true, sootheKind: kind, sootheVol: vol, sootheMin: mins || 15 } : { soothe: false }));
      // (what was chosen here is what it plays by itself)
      const keepAuto = () => { if (((api.st() || {}).set || {}).soothe) api.set({ sootheKind: kind, sootheVol: vol, sootheMin: mins || 15 }); };
      // ---- a few words in a voice the baby or the pet knows
      const pv = parts.voice = el('div', 'part', sh);
      el('p', 'lead', pv, DV(T('Record a few words on this phone. One tap plays them in the room, as often as you like.'), T('Record a few words on this device. One tap plays them in the room, as often as you like.')));
      const vl = el('div', 'voices', pv);
      const none = el('div', 'none', pv); boo(none, ''); el('p', '', none, T('No message yet. "Good night, sleep tight" is a good first one.'));
      const recB = btn(T('Record a message'), { kind: 'go', full: true, icon: 'mic' }, el('div', 'btns', pv), () => { close(); recordSheet(api); });
      const recFull = el('p', 'note', pv, T('Six messages is the most. Remove one to record another.')); recFull.hidden = true;
      // ---- short sounds that make a pet look up
      const pf = parts.fun = el('div', 'part', sh);
      el('p', 'lead', pf, T('Short sounds that make a pet look at the camera.'));
      const fx = el('div', 'fxs', pf);
      for (const [id, name] of FXS()) { const b = el('button', '', fx, name); b.type = 'button'; b.onclick = () => { api.fx(id); b.classList.add('hit'); setTimeout(() => b.classList.remove('hit'), 500); }; }
      show(part || 'calm');
      let sig = null;
      off = live(sh, api, () => {
        const st = api.st() || {};
        spkNote.hidden = st.spk !== false;
        mark(); stop.disabled = !st.lull;
        tAuto.set((st.set || {}).soothe);
        const vs = st.voices || [], s2 = JSON.stringify(vs) + '|' + (st.saying || '');
        recB.hidden = vs.length >= 6; recFull.hidden = vs.length < 6;
        if (s2 === sig) return;
        sig = s2; vl.textContent = ''; none.hidden = vs.length > 0;
        for (const v of vs) {
          const r = el('div', 'voice', vl);
          const pb = el('button', 'hear' + (st.saying === v.id ? ' on' : ''), r); pb.type = 'button'; pb.setAttribute('aria-label', T('Play in the room')); pb.title = T('Play in the room'); pb.appendChild(icon(st.saying === v.id ? 'stop' : 'play'));
          pb.onclick = () => api.say(st.saying === v.id ? '' : v.id);
          const d = el('span', 'tx', r); el('b', '', d, v.name || T('Message')); el('small', '', d, secsText(v.ms || 0));
          const x = el('button', 'x', r); x.type = 'button'; x.setAttribute('aria-label', T('Remove')); x.appendChild(icon('trash'));
          x.onclick = async () => { if (await askYes(T('Remove this message?'), T('It is taken off the camera device.'), T('Remove'))) api.voiceDel(v.id); };
        }
      });
    }, { onClose: () => { if (off) off(); } });
  }
  // a few words, recorded on this device and handed to the camera, which keeps them and plays them in the room
  function recordSheet(api) {
    let stream = null, ears = null, parts = [], n = 0, t0 = 0, tick = 0, blob = null, url = '', gone = false, au = null, lent = false;
    const MAXS = 20;
    // (on the camera device the microphone is open already: it is listened to as it is, and never closed from here)
    const stopMic = () => { clearInterval(tick); tick = 0; if (ears) { try { ears.stop(); } catch (e) {} ears = null; } if (stream) { if (!lent) stream.getTracks().forEach(t => t.stop()); stream = null; } };
    sheet(T('Record a message'), (sh, close) => {
      const lead = el('p', 'lead', sh, T('Up to {n} seconds. Speak the way you would in the room.', { n: MAXS }));
      const box = el('div', 'recbox', sh);
      const big = el('button', 'recbtn', box); big.type = 'button'; big.appendChild(icon('mic'));
      const tm = el('div', 'rectime', box, '0:00');
      const b = el('div', 'btns', sh);
      const field = el('input', 'field', null); field.type = 'text'; field.maxLength = 24; field.placeholder = T('A name, like "Mom" or "Good night"'); field.setAttribute('aria-label', T('Name')); field.autocomplete = 'off';
      const fin = () => {
        stopMic();
        big.classList.remove('on'); big.replaceChild(icon('mic'), big.firstChild);
        if (n < 16000 * 0.6) { lead.textContent = T('That was too short. Tap the microphone and speak.'); parts = []; n = 0; return; }
        const all = new Float32Array(n); let at = 0;
        for (const p2 of parts) { all.set(p2, at); at += p2.length; }
        // (as loud as it can be without breaking up: a phone held away from the mouth records quietly)
        let peak = 0; for (let i = 0; i < all.length; i++) { const v = Math.abs(all[i]); if (v > peak) peak = v; }
        const gain = peak > 0.001 ? Math.min(8, 0.9 / peak) : 1;
        if (gain > 1.05) for (let i = 0; i < all.length; i++) all[i] *= gain;
        blob = new Blob([BVCLIPS.wav(all, 16000)], { type: 'audio/wav' });
        url = URL.createObjectURL(blob);
        box.hidden = true;
        lead.textContent = T('Listen to it, give it a name, and save it to the camera.');
        // (listen first: this device plays it, not the room)
        const row = el('div', 'voice', null); sh.insertBefore(row, b);
        const pb = el('button', 'hear', row); pb.type = 'button'; pb.setAttribute('aria-label', T('Listen')); pb.appendChild(icon('play'));
        const d = el('span', 'tx', row); el('b', '', d, T('Listen')); el('small', '', d, secsText(n / 16));
        au = new Audio(url);
        const paint = on => { pb.classList.toggle('on', on); pb.replaceChild(icon(on ? 'stop' : 'play'), pb.firstChild); };
        au.onended = () => paint(false);
        pb.onclick = () => { if (au.paused) { au.currentTime = 0; au.play().then(() => paint(true)).catch(() => {}); } else { au.pause(); paint(false); } };
        sh.insertBefore(field, b);
        b.textContent = '';
        btn(T('Save to the camera'), { kind: 'go', full: true, icon: 'check' }, b, async () => { const ok = await api.voiceAdd(blob, clean(field.value, 24)); if (ok === false) { toast(T('The camera did not take it. Try again.'), 'bad'); return; } close(); toast(T('Saved. One tap plays it in the room.'), 'ok'); lullSheet(api, 'voice'); });
        btn(T('Record again'), { full: true, icon: 'mic' }, b, () => { close(); recordSheet(api); });
      };
      big.onclick = async () => {
        if (ears) { fin(); return; }
        const mine = api.mic ? api.mic() : null;
        if (mine && mine.getAudioTracks().length) { stream = mine; lent = true; }
        else {
          lent = false;
          try { stream = await navigator.mediaDevices.getUserMedia({ audio: { echoCancellation: true, noiseSuppression: true, autoGainControl: true } }); }
          catch (e) { toast(NATIVE ? T('Allow the microphone for Blokvane in the phone\'s settings to talk.') : T('Allow the microphone for this page to talk.'), 'bad'); return; }
        }
        if (gone) { stopMic(); return; }
        parts = []; n = 0; t0 = Date.now();
        try { ears = await BVSENSE.ears(stream, blk => { if (n < 16000 * MAXS) { parts.push(blk); n += blk.length; } }); } catch (e) { ears = null; }
        if (!ears || gone) { stopMic(); if (!gone) toast(T('The microphone did not start.'), 'bad'); return; }
        big.classList.add('on'); big.replaceChild(icon('stop'), big.firstChild);
        lead.textContent = T('Recording. Tap again when you are done.');
        tick = setInterval(() => { const sec = Math.floor((Date.now() - t0) / 1000); tm.textContent = '0:' + String(Math.min(MAXS, sec)).padStart(2, '0'); if (sec >= MAXS) fin(); }, 200);
      };
    }, { onClose: () => { gone = true; stopMic(); if (au) { try { au.pause(); } catch (e) {} } if (url) setTimeout(() => URL.revokeObjectURL(url), 500); } });
  }
  // what to be alerted to, and what to record. mine: the choices of this watching device (chime, buzz), or null.
  function alertsSheet(api, mine) {
    let off = null;
    sheet(T('Alerts'), (sh, close) => {
      const S0 = () => ((api.st() || {}).set || SET0);
      const o1 = el('div', 'opt', sh); el('b', '', o1, T('Sound')); el('small', '', o1, T('When it gets louder than the room usually is.'));
      const sSnd = seg([[0, T('Off')], [1, T('Only loud')], [2, T('Normal')], [3, T('Quiet too')]], S0().snd, v => api.set({ snd: +v }), o1);
      const tName = toggle(o1, T('Say what the sound is'), T('A voice, music, knocking, water and more, when the camera is sure. Otherwise it says "Sound".'), S0().name, v => api.set({ name: v }));
      const tKeep = toggle(o1, T('Keep the sound to listen to later'), T('About twelve seconds of each sound, from just before it began. It stays on the camera device.'), S0().keepSnd, v => api.set({ keepSnd: v }));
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
        const way = mine.away ? mine.away.way() : '';
        const note = el('p', 'note', null, '');
        const say = () => { note.textContent = way === 'app' ? (mine.away.on() ? (APP_POCKET ? T('Lock the phone or use another app: Monitor keeps the sound on and shows alerts as notifications. Leave this camera or close Blokvane, and the alerts stay on until you tap Stop watching on the notification.') : T('Lock the phone or use another app: Monitor keeps the sound on and shows alerts as notifications. Going back from this camera stops it.')) : T('Alerts arrive while Monitor is open here. The screen may dim, but keep Monitor open.'))
          : way === 'web' && mine.away.on() ? T('Alerts reach this device with Monitor closed too. The camera has to stay on: if it is switched off or loses the internet, no alert can come.')
            : T('Alerts arrive while Monitor is open here. The screen may dim, but keep Monitor open.'); };
        if (way === 'web' || way === 'app') {
          const tg = toggle(o6, way === 'app' ? T('Keep watching in the background') : T('Alerts when Monitor is closed'), way === 'app' ? '' : DV(T('A notification on this phone, also when Monitor is not open.'), T('A notification on this device, also when Monitor is not open.')), mine.away.on(),
            async v => { tg.node.disabled = true; try { await mine.away.set(v); } finally { tg.node.disabled = false; tg.set(mine.away.on()); say(); } });
          tg.node.dataset.k = 'away';
        } else if (way === 'home') {
          const hb = el('div', 'opt', o6); el('b', '', hb, T('Alerts when Monitor is closed'));
          el('small', '', hb, T('On an iPhone or iPad this works from the icon on the Home Screen. Add Monitor there, open it from that icon, and switch this on.'));
          btn(T('Put Monitor on the home screen'), { full: true, icon: 'addbox' }, el('div', 'btns', hb), () => { close(); addHome(); });
        } else if (!NATIVE && 'Notification' in window && Notification.permission !== 'granted') {
          const nb = btn(T('Show a notification too'), { full: true, icon: 'bell' }, el('div', 'btns', o6), async () => { let p = 'denied'; try { p = await Notification.requestPermission(); } catch (e) {} if (p === 'granted') { nb.hidden = true; toast(T('Notifications are on.'), 'ok'); } else toast(T('Notifications are blocked for this page in the browser\'s settings.')); });
        }
        say();
        o6.appendChild(note);
        if (mine.snooze) {
          const o7 = el('div', 'opt', sh); el('b', '', o7, T('Pause alerts'));
          const left = mine.snooze.left();
          const sm = el('small', '', o7, left ? T('Paused for {n} more min.', { n: left }) : DV(T('No chime, buzz or notification on this phone for a while. The list still fills.'), T('No chime, buzz or notification on this device for a while. The list still fills.')));
          seg([[0, T('Not paused')], [30, T('{n} min', { n: 30 })], [120, T('{n} h', { n: 2 })], [480, T('{n} h', { n: 8 })]], left ? (left > 120 ? 480 : left > 30 ? 120 : 30) : 0, v => { mine.snooze.set(+v); sm.textContent = +v ? T('Paused for {n} more min.', { n: +v }) : DV(T('No chime, buzz or notification on this phone for a while. The list still fills.'), T('No chime, buzz or notification on this device for a while. The list still fills.')); }, o7);
        }
      }
      off = live(sh, api, () => {
        const st = api.st() || {}, S = st.set || SET0;
        sSnd.set(S.snd); sMov.set(S.mov);
        tName.set(S.name); tKeep.set(S.keepSnd); tName.node.hidden = tKeep.node.hidden = !S.snd;
        for (const k in kinds) kinds[k].set(S[k]);
        const anyKind = Object.keys(kinds).some(k => S[k]) || (S.name && S.snd > 0);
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
  // the sound of something the camera heard, played right where the person tapped. One at a time; a second tap stops it.
  let soundNow = null;
  const soundPaint = (b, on) => { if (!b || !b.isConnected) return; b.classList.toggle('on', on); b.replaceChild(icon(on ? 'stop' : 'vol'), b.firstChild); b.setAttribute('aria-pressed', String(on)); };
  function stopSound() {
    const x = soundNow;
    if (!x) return;
    soundNow = null;
    try { x.au.pause(); } catch (e) {}
    if (x.url) { const u = x.url; setTimeout(() => URL.revokeObjectURL(u), 500); }
    soundPaint(x.b, false);
  }
  // (a line that is drawn again while its sound plays, because the camera said more about the event: its new button
  // takes over, and shows that it is playing)
  function soundButton(b, id) { if (soundNow && soundNow.id === id) { soundNow.b = b; if (soundNow.on) soundPaint(b, true); } }
  async function hear(api, e, b) {
    if (soundNow && soundNow.id === e.id) { stopSound(); return; }
    stopSound();
    const me = soundNow = { id: e.id, au: new Audio(), url: '', b, on: false };
    const paint = on => { me.on = on; soundPaint(me.b, on); };
    b.setAttribute('aria-busy', 'true');
    try {
      const blob = await api.sound(e.id);
      if (soundNow !== me) return;
      if (!blob) { soundNow = null; toast(T('This sound is not on the camera any more.')); return; }
      me.url = URL.createObjectURL(blob);
      me.au.src = me.url;
      me.au.onended = () => { if (soundNow === me) stopSound(); };
      me.au.onerror = () => { if (soundNow === me) { stopSound(); toast(DV(T('This phone cannot play this sound.'), T('This device cannot play this sound.')), 'bad'); } };
      paint(true);
      await me.au.play();
    } catch (er) { if (soundNow === me) { stopSound(); toast(T('The sound did not arrive. Try again.'), 'bad'); } }
    finally { b.removeAttribute('aria-busy'); }
  }
  // what the camera noticed, newest first: what it was, when, its sound to listen to, and its clip
  function eventsSheet(api, mine) {
    sheet(T('What the camera noticed'), (sh, close) => {
      const list = el('div', 'evs', sh);
      const empty = () => { list.textContent = ''; const d = el('div', 'none', list); boo(d, 'asleep'); el('p', '', d, T('Nothing yet. All quiet.')); };
      const load = async () => {
        stopSound();
        list.textContent = ''; el('p', 'note center', list, T('Asking the camera…'));
        let evs = [];
        try { evs = await api.events(); } catch (e) { list.textContent = ''; el('p', 'note center err', list, T('The camera did not answer. Try again in a moment.')); return; }
        if (!evs.length) { empty(); return; }
        list.textContent = '';
        for (const e of evs) {
          const r = el('div', 'ev', list);
          const main = el('button', 'main', r); main.type = 'button';
          const pic = el('span', 'pic', main); pic.appendChild(icon(evIcon(e)));
          const d = el('span', 'tx', main); el('b', '', d, whatText(e));
          el('small', '', d, whenText(e.at) + (e.clip && e.ms ? ' · ' + secsText(e.ms) : ''));
          let hb = null;
          if (e.snd) { hb = el('button', 'hear', r); hb.type = 'button'; hb.setAttribute('aria-label', T('Hear it')); hb.title = T('Hear it'); hb.appendChild(icon('vol')); hb.onclick = () => hear(api, e, hb); }
          if (e.clip) { const pl = el('button', 'play', r); pl.type = 'button'; pl.setAttribute('aria-label', T('Play the clip')); pl.title = T('Play the clip'); pl.appendChild(icon('play')); pl.onclick = () => { stopSound(); playClip(api, e, load); }; }
          if (!e.clip && !e.snd) main.classList.add('flat');
          main.onclick = () => { if (e.clip) { stopSound(); playClip(api, e, load); } else if (hb) hear(api, e, hb); };
          api.thumb(e.id).then(u => { if (u && /^data:image\/jpeg;base64,/.test(u)) { const im = new Image(); im.alt = ''; im.src = u; pic.textContent = ''; pic.appendChild(im); } }).catch(() => {});
        }
        const b = el('div', 'btns', list);
        btn(T('Delete everything'), { kind: 'ghost', full: true, icon: 'trash' }, b, async () => { if (await askYes(T('Delete everything the camera noticed?'), T('The list, the sounds and all clips are removed from the camera device. This cannot be undone.'), T('Delete everything'))) { await api.clear(); eventsSheet(api, mine); } });
      };
      const b0 = el('div', 'btns two', sh);
      btn(T('Report'), { full: true, icon: 'chart' }, b0, () => { close(); reportSheet(api, mine); });
      btn(T('Alert settings'), { full: true, icon: 'bell' }, b0, () => { close(); alertsSheet(api, mine); });
      sh.insertBefore(b0, list);
      load();
    }, { onClose: stopSound });
  }
  // The last hours at a glance: a line of time with a mark for everything the camera noticed, the longest stretch
  // with nothing at all, and how often each thing happened. The camera keeps the list; this only draws it.
  const durText = ms => { const m = Math.max(1, Math.round(ms / 60000)); return m < 60 ? T('{n} min', { n: m }) : T('{h} h {m} min', { h: Math.floor(m / 60), m: m % 60 }); };
  const HOT = ['glass', 'cry', 'bark', 'meow', 'cough'];
  function reportSheet(api, mine) {
    sheet(T('Report'), (sh, close) => {
      // (0: since the camera was started this time, which is the night or the day a person asks about)
      let hours = 0;
      seg([[0, T('Since it started')], [12, T('{n} hours', { n: 12 })], [24, T('{n} hours', { n: 24 })]], hours, v => { hours = +v; load(); }, sh);
      const box = el('div', 'report', sh);
      const b = el('div', 'btns', sh);
      btn(T('What the camera noticed'), { full: true, icon: 'bell' }, b, () => { close(); eventsSheet(api, mine); });
      let turn = 0;
      async function load() {
        const mine2 = ++turn;
        box.textContent = ''; el('p', 'note center', box, T('Asking the camera…'));
        let d = null;
        try { d = await api.log(hours); } catch (e) {}
        if (mine2 !== turn || !box.isConnected) return;
        box.textContent = '';
        if (!d) { el('p', 'note center err', box, T('The camera did not answer. Try again in a moment.')); return; }
        // (everything on the camera's own clock: the two devices need not agree on the time)
        const to = d.now, from = Math.min(to - 60000, d.from > 0 ? d.from : to - (hours || 12) * 3600000), span = to - from;
        const evs = (d.list || []).map(x => ({ at: x[0], end: x[1] >= 0 ? x[0] + x[1] : to, top: x[2], what: x[3] || '' })).filter(e => e.end >= from && e.at <= to).sort((a, c) => a.at - c.at);
        const runs = (d.runs || []).map(r => [Math.max(from, r[0]), Math.min(to, r[1])]).filter(r => r[1] > r[0]).sort((a, c) => a[0] - c[0]);
        // the longest stretch with the camera on and nothing noticed
        let best = null;
        for (const r of runs) {
          let at = r[0];
          for (const e of evs) { if (e.end <= r[0] || e.at >= r[1]) continue; if (e.at - at > (best ? best[1] - best[0] : 0)) best = [at, e.at]; at = Math.max(at, e.end); }
          if (r[1] - at > (best ? best[1] - best[0] : 0)) best = [at, r[1]];
        }
        // (a stretch shorter than a minute is not worth a word)
        if (best && best[1] - best[0] < 60000) best = null;
        const onMs = runs.reduce((n, r) => n + (r[1] - r[0]), 0);
        const head = el('div', 'r-head', box);
        const card = (small, big) => { const c = el('div', 'r-card', head); el('small', '', c, small); el('b', '', c, big); return c; };
        card(T('Noticed'), String(evs.length));
        card(T('Longest quiet stretch'), best ? durText(best[1] - best[0]) : T('None yet'));
        // the line of time
        const tl = el('div', 'r-line', box);
        const pct = t => Math.max(0, Math.min(100, (t - from) * 100 / span));
        // (where the camera was not on: shaded)
        let at = from;
        const offSpan = (a, c) => { if (c - a < 60000) return; const o = el('i', 'off', tl); o.style.insetInlineStart = pct(a) + '%'; o.style.width = (pct(c) - pct(a)) + '%'; };
        for (const r of runs) { offSpan(at, r[0]); at = r[1]; }
        offSpan(at, to);
        if (best) { const q = el('i', 'calm', tl); q.style.insetInlineStart = pct(best[0]) + '%'; q.style.width = (pct(best[1]) - pct(best[0])) + '%'; }
        for (const e of evs) { const m = el('i', HOT.includes(e.top) ? 'hot' : BVSENSE.isSound(e.top) ? 'snd' : 'mov', tl); m.style.insetInlineStart = 'min(calc(100% - 4px), ' + pct(e.at) + '%)'; m.style.width = 'max(4px, ' + (pct(e.end) - pct(e.at)) + '%)'; m.title = whatText(e) + ' · ' + clock(new Date(e.at)); }
        const ax = el('div', 'r-axis', box);
        for (let i = 0; i <= 4; i++) el('span', '', ax, clock(new Date(from + span * i / 4)));
        const lg = el('div', 'r-legend', box);
        const key = (cls, text) => { const k = el('span', '', lg); el('i', cls, k); k.appendChild(document.createTextNode(text)); };
        key('hot', T('Crying, barking and the like')); key('snd', T('Sound')); key('mov', T('Movement')); if (best) key('calm', T('Longest quiet stretch')); if (onMs < span - 120000) key('off', T('Camera off'));
        if (best) el('p', 'note', box, T('The longest quiet stretch was {d}, from {a} to {b}.', { d: durText(best[1] - best[0]), a: clock(new Date(best[0])), b: clock(new Date(best[1])) }));
        if (!evs.length) { el('p', 'note', box, onMs > 0 ? T('Nothing was noticed in this time. All quiet.') : T('The camera was not on in this time.')); return; }
        // how often each thing happened, the most often first
        const count = new Map();
        for (const e of evs) { const k = whatText(e); count.set(k, (count.get(k) || 0) + 1); }
        const ul = el('ul', 'r-list', box);
        for (const [k, n] of [...count.entries()].sort((a, c) => c[1] - a[1])) { const li = el('li', '', ul); el('span', '', li, k); el('b', '', li, String(n)); }
      }
      load();
    });
  }
  function playClip(api, e, after) {
    let url = '', gone = false;
    sheet(whatText(e), (sh, close) => {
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
      // (a new monitor: the phones that asked the old one for alerts are not told about this one)
      if (take) { cam = camSet({ s: secret, made: Date.now() }); own.del('subs'); }
    }
    if (hashNow() !== 'c') { try { history.replaceState(history.state, '', '#c'); } catch (e) {} shown = 'c'; }
    const S = loadSet();
    let stream = null, R = null, on = false, stopped = false, lensList = [], torchOk = false, zoomCap = null, light = 'off', bat = null, lowAt = 0;
    let earsOff = null, motT = 0, lvT = 0, engT = 0, idleT = 0, clockT = 0, clip = null, switching = false, lastLoudMsg = 0, lastLv = '', lvAt = 0, lookUntil = 0, stoppedHard = false;
    const viewers = new Map(), recs = new Map(), subs = new Set();
    let kindChosen = cam.t || 'baby', startedAt = 0;
    // (this device's own microphone and speaker are switched off right here, and only here: a phone that watches
    // can never switch them back on)
    let micOff = own.get('micOff', 0) === 1, spkOff = own.get('spkOff', 0) === 1;
    // The lock: a PIN chosen on a phone that watches (or here). Locked, this page shows the picture and nothing that
    // changes anything: its buttons are gone, and stopping the camera or leaving its page asks for the PIN first.
    // (the PIN itself is never kept: only a scrambled form of it, on this device)
    let lock = (() => { const o = own.get('lock', null); return o && typeof o === 'object' && typeof o.hash === 'string' && typeof o.salt === 'string' ? { on: o.on === true, salt: o.salt, hash: o.hash } : null; })();
    let pinWrong = 0, pinWait = 0, full = false, hideT = 0;
    const locked = () => !!(lock && lock.on);
    // when this camera was on, lately: [[from, to], ...] (so a report can tell "quiet" from "not watching")
    let runs = (() => { const l = own.get('runs', []); return Array.isArray(l) ? l.filter(r => Array.isArray(r) && r[0] > 0 && r[1] >= r[0]).slice(-30) : []; })();
    const runTick = () => { if (!on || !runs.length) return; runs[runs.length - 1][1] = Date.now(); own.set('runs', runs); };
    async function logOf(hours) {
      runTick();
      // (0 hours: since this camera was started this time, two days back at most)
      const h = Math.max(0, Math.min(48, +hours || 0)), from = h ? Date.now() - h * 3600000 : Math.max(Date.now() - 48 * 3600000, runs.length ? runs[runs.length - 1][0] : startedAt || Date.now());
      const l = (await BVCLIPS.events(300)).filter(e => (e.end || e.at) >= from);
      return { k: 'log', now: Date.now(), from, runs: runs.filter(r => r[1] >= from), list: l.map(e => [e.at, e.end ? Math.max(0, e.end - e.at) : -1, e.top, e.what || '']) };
    }
    const camName = () => cam.name || presetName(cam.t || kindChosen);

    // ---- the page
    const page = el('div', 'live', root);
    const video = el('video', 'feed', page); video.muted = true; video.playsInline = true; video.autoplay = true; video.setAttribute('playsinline', ''); video.setAttribute('muted', '');
    el('div', 'shade', page);
    const top = el('div', 'l-top', page);
    // (locked, the X is a lock: it asks for the PIN)
    const bClose = tbtn(top, 'x', T('Close'), () => { if (locked()) unlockHere(); else back(); });
    const nm = el('div', 'name', top), nb = el('b', '', nm, camName()), ns = el('small', '', nm), pulse = el('i', 'pulse', ns), nt = el('span', '', ns, T('Not started'));
    const chips = el('div', 'chips', top);
    const cRec = el('span', 'chip rec', chips, T('REC')); cRec.hidden = true;
    const cBat = el('span', 'chip', chips); cBat.hidden = true;
    const cLock = el('span', 'chip lockd', chips); cLock.appendChild(icon('lock')); cLock.appendChild(document.createTextNode(T('Locked'))); cLock.hidden = true;
    const cMic = el('span', 'chip low', chips); cMic.appendChild(icon('micoff')); cMic.appendChild(document.createTextNode(T('Mic off'))); cMic.hidden = true;
    // (the picture on the whole screen: the buttons step aside until the screen is touched)
    const bFull = tbtn(top, 'full', T('Full screen'), () => setFull(!full)); bFull.hidden = true;
    const mid = el('div', 'l-mid', page);
    const noticed = el('div', 'noticed', page); noticed.hidden = true;
    const invite = el('div', 'invite', page); invite.hidden = true;
    const meter = meterRow(page); meter.node.hidden = true;
    // A camera's own buttons are few: which camera looks, the night light, its microphone, its speaker, a dark
    // screen, and the rest under More. Sounds for the room, alerts and the report are on the phones that watch.
    const dock = el('div', 'dock two', page); dock.hidden = true;
    const dLens = dk(dock, 'flip', T('Camera'), () => lensSheet(api));
    const dLight = dk(dock, 'bulb', T('Light'), () => lightSheet(api), 'gold');
    const dMic = dk(dock, 'mic', T('Mic'), () => setMic(micOff));
    const dSpk = dk(dock, 'vol', T('Speaker'), () => setSpk(spkOff));
    dk(dock, 'moon', T('Dim'), () => dim(true));
    dk(dock, 'more', T('More'), () => moreSheet());
    // (locked: one button where the row was)
    const lockBar = btn(T('Locked. Tap to unlock.'), { icon: 'lock' }, page, () => unlockHere()); lockBar.classList.add('lockbar'); lockBar.hidden = true;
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
    const VID = () => ({ width: { ideal: 1280 }, height: { ideal: 720 }, frameRate: { ideal: 24, max: 30 } });
    // (when the connection is thin, a fluid picture matters more here than a sharp one)
    const fluid = st => { try { for (const t of st.getVideoTracks()) if ('contentHint' in t) t.contentHint = 'motion'; } catch (e) {} return st; };
    // (the browser's "noise suppression" is off on purpose: it is made for speech, and it takes so much out of a baby's
    // cry that the camera no longer knows it for one; measured with real recordings. Without it the watching device
    // also hears the room as it is, breathing and small sounds included.)
    const MIC = { echoCancellation: true, noiseSuppression: false, autoGainControl: true };
    async function openCam(lensId) {
      if (!(navigator.mediaDevices && navigator.mediaDevices.getUserMedia)) { const e = new Error('none'); e.name = 'NotFoundError'; throw e; }
      const v = VID();
      if (lensId) v.deviceId = { exact: lensId }; else v.facingMode = { ideal: 'environment' };
      try { return fluid(await navigator.mediaDevices.getUserMedia({ video: v, audio: MIC })); }
      catch (e) {
        if (e && (e.name === 'NotAllowedError' || e.name === 'SecurityError')) throw e;
        // (the camera it used last is gone, or there is no microphone: the camera alone is still a monitor)
        if (lensId) { try { return fluid(await navigator.mediaDevices.getUserMedia({ video: Object.assign(VID(), { facingMode: { ideal: 'environment' } }), audio: MIC })); } catch (e2) {} }
        try { return fluid(await navigator.mediaDevices.getUserMedia({ video: Object.assign(VID(), { facingMode: { ideal: 'environment' } }) })); } catch (e3) {}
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
        const one = async id => fluid(await navigator.mediaDevices.getUserMedia({ video: Object.assign(VID(), id ? { deviceId: { exact: id } } : { facingMode: { ideal: 'environment' } }) }));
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
    const smart = BVSENSE.smart({ onKind: k => { if (S[k]) eng.fire(k); }, onName: (n, sc) => onName(n, sc), onState: () => tell() });
    const stirS = BVSENSE.stir({ onWake: () => eng.fire('wake') });
    const mot = BVSENSE.motion({ onMove: part => { if (!S.mov) return; if (S.wake) stirS.tick(true); else eng.fire(part >= 0.22 ? 'bigmove' : 'move'); } });
    const whoS = BVSENSE.who({ onCome: w => eng.fire('in.' + w), onGo: w => eng.fire('out.' + w), onState: () => tell() });
    const lull = lullaby(() => { snd.extra(lull.state() ? 8 : 0); tell(); });
    function wire() {
      snd.set(S.snd);
      smart.set({ cry: S.cry, bark: S.bark, meow: S.meow, cough: S.cough, glass: S.glass }, { name: S.name && S.snd > 0 });
      mot.set(S.mov);
      whoS.set(S.who ? { person: true, dog: true, cat: true } : {});
    }
    const BOOLS = ['cry', 'bark', 'meow', 'cough', 'glass', 'wake', 'who', 'rec', 'recSnd', 'recMov', 'autodim', 'keepSnd', 'name', 'soothe'];
    function applySet(p) {
      if (!p || typeof p !== 'object') return;
      for (const k of ['snd', 'mov']) if (k in p) S[k] = Math.max(0, Math.min(3, p[k] | 0));
      for (const k of BOOLS) if (k in p) S[k] = p[k] === true;
      if (LULL_IDS.includes(p.sootheKind)) S.sootheKind = p.sootheKind;
      if ('sootheVol' in p) S.sootheVol = Math.max(0.05, clamp01(p.sootheVol));
      if ('sootheMin' in p) S.sootheMin = [15, 30, 60].includes(+p.sootheMin) ? +p.sootheMin : 30;
      own.set('set', S);
      wire(); idle(); tell();
    }
    const pub = e => ({ id: e.id, at: e.at, end: e.end || 0, kinds: (e.kinds || []).slice(0, 8), top: e.top, clip: e.clip ? 1 : 0, ms: e.ms || 0, size: e.size || 0, snd: e.snd ? 1 : 0, sndMs: e.sndMs || 0, what: e.what || '' });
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
    // the sound of what it heard, from two and a half seconds before the noise began (mon-clips.js keeps those seconds
    // in memory all the time): twelve seconds, kept on this device so a person can listen to what it was
    const keep = BVCLIPS.keeper(16000, 2.5, (TEST && TEST.monSndAfter) || 9.5);
    let snip = null;
    function startSnip(ev) {
      const r = recs.get(ev.id);
      if (!S.keepSnd || snip || !r || r.snipped || !earsOff || !ev.kinds.some(BVSENSE.isSound)) return;
      const h = keep.start();
      if (!h) return;
      r.snipped = true;
      snip = { id: ev.id, h };
      h.done.then(out => saveSnip(ev.id, out)).catch(() => {});
    }
    async function saveSnip(id, out) {
      if (snip && snip.id === id) snip = null;
      if (!out || stoppedHard) return;
      try {
        const size = await BVCLIPS.putClip('s:' + id, out.blob);
        const e = recs.get(id) || await BVCLIPS.getEvent(id);
        if (!e) { await BVCLIPS.drop(id); return; }
        e.snd = 1; e.sndMs = out.ms; e.sndSize = size;
        await BVCLIPS.putEvent(e);
        toAll({ k: 'ev', what: 'snd', e: pub(e) });
        BVCLIPS.trim();
      } catch (e) {}
    }
    // ---- what a sound was: the model names each second it hears (mon-sense.js), and an event takes the name most of
    // its seconds agree on. The seconds just before the event began count too: that is when the sound started.
    const heard = [], tallies = new Map();
    function onName(name, score) {
      const t = Date.now();
      heard.push({ at: t, name, score });
      while (heard.length && t - heard[0].at > 4000) heard.shift();
      const ev = eng.current(), r = ev && recs.get(ev.id), tl = ev && tallies.get(ev.id);
      if (!r || !tl) return;
      tl.add(name, score);
      const w = tl.best();
      if (w === (r.what || '')) return;
      r.what = w;
      BVCLIPS.putEvent(r);
      toAll({ k: 'ev', what: 'what', e: pub(r) });
      if (!noticed.hidden) showNoticed(ev);
    }
    // ---- a sound that starts by itself when the baby cries (the person chose which one, how loud and for how long)
    let sootheHold = 0;
    function soothe() {
      if (!S.soothe || spkOff || stopped || lull.state() || Date.now() < sootheHold || document.hidden || [...viewers.values()].some(v => v.talk)) return;
      if (!lull.play(S.sootheKind, S.sootheVol, S.sootheMin)) return;
      sootheHold = Date.now() + 60000;
      toAll({ k: 'note', what: 'soothe' });
    }
    // (a person who stops the sound means it: it does not start again by itself for ten minutes)
    function lullSet(o) {
      if (!o || typeof o !== 'object') return;
      if (o.on === false) { if (lull.state()) sootheHold = Date.now() + 10 * 60000; lull.stop(); }
      else if (o.kind) { if (spkOff) { toAll({ k: 'note', what: 'spk' }); return; } lull.play(String(o.kind), o.vol, [15, 30, 60].includes(+o.min) ? +o.min : 0); }
      else if (o.vol != null) lull.vol(+o.vol);
    }
    // ---- a few words a person recorded for the room (kept on this device, six at most), and short fun sounds
    const VOICE_MAX = 6, VOICE_BYTES = 44 + 16000 * 2 * 21;
    let voices = (() => { const l = own.get('voices', []); return Array.isArray(l) ? l.filter(v => v && typeof v.id === 'string').slice(0, VOICE_MAX) : []; })();
    let saying = null, fxAt = 0;
    const selfSound = ms => { snd.hold(ms); smart.hold(ms); };
    async function voiceAdd(blob, name) {
      try {
        if (!blob || blob.size < 2000 || blob.size > VOICE_BYTES || voices.length >= VOICE_MAX) return false;
        const head = new Uint8Array(await blob.slice(0, 12).arrayBuffer());
        // (a plain WAV sound, and nothing else)
        if (String.fromCharCode(...head.subarray(0, 4)) !== 'RIFF' || String.fromCharCode(...head.subarray(8, 12)) !== 'WAVE') return false;
        const id = Date.now().toString(16) + Math.floor(Math.random() * 4096).toString(16).padStart(3, '0');
        await BVCLIPS.putClip('v:' + id, new Blob([await blob.arrayBuffer()], { type: 'audio/wav' }));
        voices.push({ id, name: clean(name, 24), ms: Math.round((blob.size - 44) / 32), at: Date.now() });
        own.set('voices', voices);
        tell();
        return true;
      } catch (e) { return false; }
    }
    function voiceDel(id) {
      if (saying && saying.id === id) sayStop();
      voices = voices.filter(v => v.id !== id);
      own.set('voices', voices);
      BVCLIPS.dropClip('v:' + id).catch(() => {});
      tell();
    }
    function sayStop() {
      const x = saying;
      if (!x) return;
      saying = null;
      try { x.src.onended = null; x.src.stop(); } catch (e) {}
      try { x.g.disconnect(); } catch (e) {}
      if (![...viewers.values()].some(v => v.talk)) { snd.unhold(1500); smart.unhold(1500); }
      tell();
    }
    async function say(id) {
      sayStop();
      if (!id || stopped || !voices.some(v => v.id === id)) return;
      if (spkOff) { toAll({ k: 'note', what: 'spk' }); return; }
      const a = audio();
      if (!a) return;
      const me = saying = { id, src: null, g: null };
      // (its own speaker is not something the camera noticed: from now, and then for as long as the message is)
      selfSound(2500);
      tell();
      try {
        const blob = await BVCLIPS.getClip('v:' + id);
        if (saying !== me) return;
        if (!blob) { saying = null; voiceDel(id); return; }
        const buf = await a.decodeAudioData(await blob.arrayBuffer());
        if (saying !== me || stopped) return;
        const src = a.createBufferSource(), g = a.createGain();
        src.buffer = buf; src.connect(g); g.connect(a.destination);
        me.src = src; me.g = g;
        selfSound(buf.duration * 1000 + 1500);
        src.onended = () => { if (saying === me) { saying = null; try { g.disconnect(); } catch (e) {} tell(); } };
        src.start();
      } catch (e) { if (saying === me) { saying = null; tell(); } }
    }
    function fx(id) {
      if (stopped || Date.now() - fxAt < 400) return;
      if (spkOff) { toAll({ k: 'note', what: 'spk' }); return; }
      const ms = playFx(String(id));
      if (!ms) return;
      fxAt = Date.now();
      selfSound(ms + 900);
    }
    async function onEvent(ev, what) {
      if (what === 'start') {
        const r = { id: ev.id, at: ev.at, end: 0, kinds: ev.kinds.slice(), top: ev.top, clip: 0, ms: 0, size: 0, type: '', thumb: BVCLIPS.thumb(video) };
        // (what it was: from the seconds the model has named so far, the ones just before it began included)
        const tl = BVSENSE.namer();
        for (const h of heard) if (ev.at - h.at < 3000) tl.add(h.name, h.score);
        tallies.set(ev.id, tl);
        if (tallies.size > 6) tallies.delete(tallies.keys().next().value);
        r.what = tl.best();
        if (ev.kinds.includes('cry')) soothe();
        recs.set(ev.id, r);
        BVCLIPS.putEvent(r);
        startClip(ev);
        startSnip(ev);
        toAll({ k: 'ev', what, e: pub(r) });
        tell();
        // (a watching page from before this one only knows "it is loud")
        if (R && BVSENSE.isSound(ev.top) && Date.now() - lastLoudMsg > 60000) { lastLoudMsg = Date.now(); R.send({ k: 'loud', level: snd.level, at: Date.now() }).catch(() => {}); }
        showNoticed(ev);
        // (a moment later, so the alert can say what it was: a cry takes a second or two to be known for one)
        setTimeout(() => { const now = recs.get(ev.id); if (now) pushEvent(now, 'ev'); }, PUSH_WAIT);
        return;
      }
      const r = recs.get(ev.id);
      if (!r) return;
      r.kinds = ev.kinds.slice(); r.top = ev.top;
      if ((what === 'more' || what === 'kind') && ev.kinds.includes('cry')) soothe();
      if (what === 'more' || what === 'kind') {
        if (!r.clipped) startClip(ev);
        if (!r.snipped) startSnip(ev);
        BVCLIPS.putEvent(r);
        if (what === 'more') { toAll({ k: 'ev', what, e: pub(r) }); showNoticed(ev); }
        // (it turned out to be something that matters more than what the first alert said: said again)
        const ps = pushed.get(ev.id);
        if (ps && rank(r.top) < ps.rank) pushEvent(r, 'ev');
        return;
      }
      if (what === 'still') { toAll({ k: 'ev', what, e: pub(r) }); const ps = pushed.get(ev.id); if (ps && Date.now() - ps.at >= 110000) pushEvent(r, 'still'); return; }
      if (what === 'end') {
        r.end = ev.end;
        if (clip && clip.id === ev.id) await endClip();
        await BVCLIPS.putEvent(r);
        toAll({ k: 'ev', what, e: pub(r) });
        // (how long it has been quiet starts counting again, for everyone who watches)
        tell();
        // (its sound may still be coming in: the note about the event is held until that is saved)
        tallies.delete(ev.id);
        if (snip && snip.id === ev.id) snip.h.done.then(() => setTimeout(() => recs.delete(ev.id), 1500)); else recs.delete(ev.id);
      }
    }
    let noticedT = 0;
    function showNoticed(ev) {
      noticed.textContent = '';
      const c = el('span', 'chip', noticed); c.appendChild(icon(evIcon(recs.get(ev.id) || ev))); c.appendChild(document.createTextNode(whatText(recs.get(ev.id) || ev) + ' · ' + clock(new Date(ev.at))));
      noticed.hidden = false;
      clearTimeout(noticedT);
      noticedT = setTimeout(() => { noticed.hidden = true; }, 9000);
    }

    // ---- alerts for the phones that asked for them while Monitor is closed there (mon-push.js). Each alert is locked
    // on this device for that one phone; Blokvane's server passes it on and can't read it. A phone that is watching
    // right now, with Monitor on its screen, gets none: it sees the alert on its page.
    let pushSubs = (() => { const o = own.get('subs', null); return o && typeof o === 'object' && !Array.isArray(o) ? o : {}; })();
    let pushMark = '';
    const pushSave = () => own.set('subs', pushSubs);
    const pushSent = {};           // phone -> { at, n, hour }: never a stream of alerts to one phone
    const pushed = new Map();      // event -> { rank, at, n }: what was said about it already
    const PUSH_WAIT = (TEST && TEST.monPushWait) || 2500;
    const rank = k => { const i = BVSENSE.ORDER.indexOf(k); return i < 0 ? 99 : i; };
    const watchingNow = dev => [...viewers.values()].some(v => v.dev === dev && !v.hidden);
    function pushSet(v, m) {
      const dev = typeof m.dev === 'string' && /^[0-9a-f]{16}$/.test(m.dev) ? m.dev : '';
      if (!dev) return;
      v.dev = dev;
      if ('snooze' in m) { if (pushSubs[dev]) { pushSubs[dev].snooze = Math.max(0, Math.min(Date.now() + 9 * 3600000, +m.snooze || 0)); pushSave(); } return; }
      if (m.on === false) { if (pushSubs[dev]) { delete pushSubs[dev]; pushSave(); tell(); } return; }
      if (!BVPUSH.okSub(m.sub)) return;
      const have = Object.keys(pushSubs);
      // (eight phones at most: the one not heard from the longest makes room)
      if (!pushSubs[dev] && have.length >= 8) { have.sort((a, b) => (pushSubs[a].at || 0) - (pushSubs[b].at || 0)); delete pushSubs[have[0]]; }
      pushSubs[dev] = { e: m.sub.e, p: m.sub.p, a: m.sub.a, name: clean(m.name, 30), at: Date.now() };
      pushSave(); tell();
      if (m.test === true) pushOne(dev, { t: 'test' }, { force: true }).catch(() => {});
    }
    async function pushOne(dev, extra, o) {
      const sub = pushSubs[dev];
      if (!sub) return '';
      o = o || {};
      const now = Date.now(), ps = pushSent[dev] || (pushSent[dev] = { at: 0, n: 0, hour: now });
      if (now - ps.hour > 3600000) { ps.hour = now; ps.n = 0; }
      if (!o.force && (ps.n >= 30 || now - ps.at < 5000)) return '';
      ps.at = now; ps.n++;
      if (!pushMark) pushMark = await camMark(cam.s);
      const how = await BVPUSH.send(SITE, sub, Object.assign({ k: 'mon', v: 1, at: now, name: camName(), c: pushMark }, extra), { topic: pushMark, ttl: o.ttl || 1800, keepalive: o.keepalive === true });
      if (TEST) (window.__pushLog = window.__pushLog || []).push({ dev, t: extra.t, how });
      // (that phone took its address back, or has to ask again: it is forgotten here, and told if it is watching)
      if (how === 'gone' || how === 'key') {
        if (pushSubs[dev] === sub) { delete pushSubs[dev]; pushSave(); }
        for (const v of viewers.values()) if (v.dev === dev) v.P.send({ k: 'push', lost: true, why: how });
        tell();
      }
      return how;
    }
    function pushAll(extra, o) { for (const dev of Object.keys(pushSubs)) { if (!(o && o.all) && (watchingNow(dev) || (pushSubs[dev].snooze || 0) > Date.now())) continue; pushOne(dev, extra, o).catch(() => {}); } }
    function pushEvent(r, t) {
      if (stopped || !Object.keys(pushSubs).length) return;
      const ps = pushed.get(r.id) || { rank: 99, at: 0, n: 0 };
      if (ps.n >= 6) return;
      ps.rank = Math.min(ps.rank, rank(r.top)); ps.at = Date.now(); ps.n++;
      pushed.set(r.id, ps);
      if (pushed.size > 40) pushed.delete(pushed.keys().next().value);
      const extra = { t, id: r.id, at: r.at, top: r.top };
      if (r.what) extra.what = r.what;
      // (a very small picture of the moment travels inside the alert, when it fits)
      const pic = BVCLIPS.small(video, 3300);
      if (pic) extra.pic = pic;
      pushAll(extra);
    }

    // ---- the devices that watch
    // (how many see the picture: a phone that only waits for alerts is not watching)
    const seen = () => { let n = 0; for (const v of viewers.values()) if (!v.light) n++; return n; };
    const status = () => ({ k: 'st', v: 2, name: camName(), t: cam.t || kindChosen, calm: eng.current() ? -1 : Math.max(0, Date.now() - (eng.lastEnd() || startedAt)), set: S, smart: smart.state(), who: whoS.state(), dark: mot.luma < 14, lenses: lensList.map(l => ({ i: l.i, f: l.f, n: l.n, cur: l.cur, lb: l.lb })), zoom: zoomCap, torch: torchOk, light, lull: lull.state(), voices: voices.map(v => ({ id: v.id, name: v.name, ms: v.ms })), saying: saying ? saying.id : '', bat, rec: !!clip, can: { rec: BVCLIPS.canRecord(), smart: BVSENSE.canSmart(), lock: true }, n: seen(), talk: [...viewers.values()].some(v => v.talk), push: Object.keys(pushSubs).length,
      mic: !micOff, spk: !spkOff, lock: locked() });
    function tell() { if (stopped) return; const s = status(); toAll(s); paint(s); for (const fn of subs) { try { fn(); } catch (e) {} } }
    function paint(s) {
      nb.textContent = s.name;
      if (on) { nt.textContent = s.talk ? T('Someone is talking through this camera') : seen() === 1 ? T('On. 1 device is watching.') : seen() ? T('On. {n} devices are watching.', { n: seen() }) : T('On. Nobody is watching.'); pulse.className = 'pulse on'; }
      cRec.hidden = !s.rec;
      cBat.hidden = !(bat && !bat.c && bat.l <= 30);
      if (!cBat.hidden) { cBat.textContent = ''; cBat.appendChild(icon('battery')); cBat.appendChild(document.createTextNode(bat.l + '%')); cBat.classList.toggle('low', bat.l <= 15); }
      dLight.setAttribute('aria-pressed', String(light !== 'off'));
      // (off shows as a crossed-out picture in red; the word under it stays the same, so it always fits)
      dMic.setIcon(micOff ? 'micoff' : 'mic'); dMic.setAttribute('aria-pressed', String(!micOff)); dMic.classList.toggle('offd', micOff);
      dSpk.setIcon(spkOff ? 'mute' : 'vol'); dSpk.setAttribute('aria-pressed', String(!spkOff)); dSpk.classList.toggle('offd', spkOff);
      cMic.hidden = !(micOff && on);
      dLens.hidden = lensList.length < 2 && !zoomCap;
      paintLock();
    }
    // ---- its microphone and its speaker, switched right here
    const applyMic = () => { try { if (stream) for (const t of stream.getAudioTracks()) t.enabled = !micOff; } catch (e) {} };
    const applySpk = () => { for (const v of viewers.values()) if (v.au) v.au.muted = spkOff; };
    function setMic(v) {
      micOff = !v; own.set('micOff', micOff ? 1 : 0);
      applyMic();
      toast(micOff ? T('The microphone is off. The devices that watch hear nothing, and sounds give no alerts.') : T('The microphone is on.'), micOff ? 'bad' : 'ok');
      // (the people who watch are told: a silent monitor must never look like a quiet room)
      toAll({ k: 'note', what: 'mic', on: !micOff });
      if (micOff) pushAll({ t: 'mic' });
      tell();
    }
    function setSpk(v) {
      spkOff = !v; own.set('spkOff', spkOff ? 1 : 0);
      if (spkOff) { sayStop(); lull.stop(); }
      applySpk();
      toast(spkOff ? T('The speaker is off. Nobody can talk or play sounds through this device.') : T('The speaker is on.'), spkOff ? 'bad' : 'ok');
      tell();
    }
    // ---- the whole screen: the picture takes all of it, and the buttons step aside until the screen is touched
    const fsNow = () => document.fullscreenElement || document.webkitFullscreenElement || null;
    function paintFull() {
      page.classList.toggle('fs', full);
      bFull.replaceChild(icon(full ? 'unfull' : 'full'), bFull.firstChild); bFull.setAttribute('aria-label', full ? T('Leave full screen') : T('Full screen')); bFull.setAttribute('aria-pressed', String(full));
      touched();
    }
    function touched() {
      page.classList.remove('idle');
      clearTimeout(hideT);
      if (full && !stopped) hideT = setTimeout(() => { if (full && on && !sheets.length && invite.hidden) page.classList.add('idle'); else touched(); }, 3500);
    }
    async function setFull(v) {
      v = !!v;
      // (inside the app, the app hides the phone's own bars; a camera's screen is never turned on its side for it)
      if (APP_BG) { full = v; native({ k: 'full', on: v, wide: false }); paintFull(); return; }
      const de = document.documentElement;
      try {
        if (v) {
          if (de.requestFullscreen) await de.requestFullscreen({ navigationUI: 'hide' });
          else if (de.webkitRequestFullscreen) de.webkitRequestFullscreen();
          else { full = true; paintFull(); }
        } else if (fsNow()) { if (document.exitFullscreen) await document.exitFullscreen(); else if (document.webkitExitFullscreen) document.webkitExitFullscreen(); }
        else { full = false; paintFull(); }
      } catch (e) { full = v; paintFull(); }
    }
    const onFs = () => { full = !!fsNow(); paintFull(); };
    document.addEventListener('fullscreenchange', onFs); document.addEventListener('webkitfullscreenchange', onFs);
    page.addEventListener('pointerdown', touched, { passive: true });
    appHooks.full = v => { full = !!v; paintFull(); };
    // (the phone's Back button leaves the whole screen first, then the camera)
    appHooks.unfull = () => { if (!full) return false; setFull(false); return true; };

    // ---- the lock
    const PIN_OK = /^\d{4,8}$/;
    async function pinHash(salt, pin) {
      const b = new Uint8Array(await crypto.subtle.digest('SHA-256', new TextEncoder().encode('bvmon-lock|' + salt + '|' + pin)));
      return Array.from(b, x => x.toString(16).padStart(2, '0')).join('');
    }
    // a new PIN (the lock stays on or off, as it is)
    async function pinNew(pin) {
      pin = String(pin == null ? '' : pin);
      if (!PIN_OK.test(pin)) return false;
      try { const salt = L.newSecret().slice(0, 16); lock = { on: locked(), salt, hash: await pinHash(salt, pin) }; } catch (e) { return false; }
      own.set('lock', lock);
      pinWrong = 0; pinWait = 0;
      return true;
    }
    function lockTurn(v) {
      if (!lock) return false;
      lock.on = !!v; own.set('lock', lock);
      pinWrong = 0; pinWait = 0;
      if (lock.on) { closeSheets(); invite.hidden = true; }
      // (inside the app on Android, the app also pins itself to the screen while the camera is locked)
      native({ k: 'lock', on: lock.on });
      tell();
      return true;
    }
    // what a typed PIN is: 'ok', 'wrong', or 'wait' (too many wrong ones: a pause that grows, and the people who watch are told)
    async function pinTry(pin) {
      if (!lock) return 'ok';
      if (Date.now() < pinWait) return 'wait';
      pin = String(pin == null ? '' : pin);
      let right = false;
      try { right = PIN_OK.test(pin) && (await pinHash(lock.salt, pin)) === lock.hash; } catch (e) {}
      if (right) { pinWrong = 0; return 'ok'; }
      pinWrong++;
      if (pinWrong >= 5) {
        pinWait = Date.now() + Math.min(600000, 30000 * Math.pow(2, pinWrong - 5));
        toAll({ k: 'note', what: 'pin' }); pushAll({ t: 'pin' });
      }
      return 'wrong';
    }
    function pinField(parent, hint) {
      const f = el('input', 'field pin', parent); f.type = 'password'; f.inputMode = 'numeric'; f.autocomplete = 'off'; f.maxLength = 8; f.placeholder = hint; f.setAttribute('aria-label', hint);
      f.addEventListener('input', () => { const d = f.value.replace(/\D/g, '').slice(0, 8); if (d !== f.value) f.value = d; });
      return f;
    }
    // the PIN, asked on this device: true when the right one was typed
    const askPin = (title, text) => new Promise(res => {
      sheet(title, (sh, close) => {
        if (text) el('p', 'lead', sh, text);
        const f = pinField(sh, T('PIN'));
        const er = el('p', 'note err', sh, ''); er.hidden = true;
        const b = el('div', 'btns', sh);
        const tryIt = async () => {
          const r = await pinTry(f.value);
          if (r === 'ok') { close(true); return; }
          f.value = '';
          er.textContent = r === 'wait' ? T('Too many wrong tries. Wait a little, then try again.') : T('That PIN is not right.');
          er.hidden = false; buzz('alert');
        };
        f.addEventListener('keydown', e => { if (e.key === 'Enter') tryIt(); });
        btn(T('Unlock'), { kind: 'go', full: true, icon: 'unlock' }, b, tryIt);
        btn(T('Cancel'), { kind: 'ghost', full: true }, b, () => close(false));
        setTimeout(() => { try { f.focus(); } catch (e) {} }, 260);
      }, { onClose: v => res(v === true) });
    });
    async function unlockHere() {
      if (!locked()) return true;
      if (!(await askPin(T('This camera is locked'), T('Type the PIN to unlock it. It was chosen on the phone that watches this camera, or here.')))) return false;
      lockTurn(false);
      toast(T('Unlocked.'), 'ok');
      return true;
    }
    function lockHere() {
      sheet(T('Lock this camera'), (sh, close) => {
        el('p', 'lead', sh, T('Locked, this screen shows only the picture. Stopping the camera, closing it or changing anything here asks for the PIN.'));
        const f = pinField(sh, T('A PIN of 4 to 8 digits'));
        const er = el('p', 'note err', sh, ''); er.hidden = true;
        const b = el('div', 'btns', sh);
        const doIt = async () => {
          if (!(await pinNew(f.value))) { er.textContent = T('Use 4 to 8 digits.'); er.hidden = false; return; }
          close(); lockTurn(true); toast(T('The camera is locked.'), 'ok');
        };
        f.addEventListener('keydown', e => { if (e.key === 'Enter') doIt(); });
        btn(T('Lock the camera'), { kind: 'go', full: true, icon: 'lock' }, b, doIt);
        el('p', 'note', sh, T('A phone that watches this camera can also lock it, unlock it and change the PIN.'));
      });
    }
    // (a phone that watches holds this camera's code: it may lock it, unlock it and choose a new PIN)
    async function lockFrom(m) {
      if (typeof m.pin === 'string' && !(await pinNew(m.pin))) return { k: 'no', why: 'pin' };
      if (m.on === true) { if (!lock) return { k: 'no', why: 'pin' }; lockTurn(true); }
      else if (m.on === false) lockTurn(false);
      else tell();
      return { k: 'ok' };
    }
    function paintLock() {
      const lk = locked();
      page.classList.toggle('locked', lk);
      cLock.hidden = !lk;
      dock.hidden = !on || lk;
      lockBar.hidden = !(on && lk);
      bFull.hidden = !on;
      bClose.replaceChild(icon(lk ? 'lock' : 'x'), bClose.firstChild); bClose.setAttribute('aria-label', lk ? T('Unlock') : T('Close'));
    }
    // (a browser asks "Leave this page?" before a locked camera's page is closed; nothing more can be done there)
    const onUnload = e => { if (locked() && on && !stopped) { e.preventDefault(); e.returnValue = ''; } };
    if (!NATIVE) addEventListener('beforeunload', onUnload);
    function talk(v, state) {
      if (state && spkOff) v.P.send({ k: 'note', what: 'spk' });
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
        const b = await BVCLIPS.getClip((m.snd ? 's:' : '') + String(m.id));
        if (!b) return no('gone');
        await v.P.file(b, { name: m.snd ? 'sound' : 'clip', type: b.type, clip: String(m.id), r: m.r });
      } catch (e) { no('lost'); } finally { v.busy = false; }
    }
    function fromViewer(v, m) {
      const re = x => v.P.send(Object.assign({ r: m.r }, x));
      switch (m.k) {
        case 'hi': v.name = clean(m.name, 30); v.hidden = m.hidden === true; v.tv = m.tv === true; if (m.pocket === true) v.light = true; if (typeof m.dev === 'string' && /^[0-9a-f]{16}$/.test(m.dev)) v.dev = m.dev; tell(); return;
        case 'vis': v.hidden = m.hidden === true; return;
        case 'push': pushSet(v, m); return;
        case 'ping': re({ k: 'pong' }); return;
        case 'set': applySet(m.p); return;
        case 'lens': setLens(m.i | 0); return;
        case 'zoom': setZoom(+m.v); return;
        case 'light': setLight(m.v); return;
        case 'lull': lullSet(m); return;
        case 'fx': fx(m.id); return;
        case 'say': say(typeof m.id === 'string' ? m.id : ''); return;
        case 'voice': if (typeof m.del === 'string') voiceDel(m.del); return;
        case 'name': rename(m.v); return;
        case 'lock': lockFrom(m).then(r => re(r)); return;
        case 'talk': talk(v, m.on === true); return;
        case 'q': quality(v, m.v); return;
        case 'evs': BVCLIPS.events(80).then(l => re({ k: 'evs', list: l.map(pub) })); return;
        case 'log': logOf(m.h).then(d => re(d)); return;
        case 'thumb': BVCLIPS.getEvent(String(m.id)).then(e => re({ k: 'thumb', id: m.id, d: (e && e.thumb) || '' })); return;
        case 'clip': sendClip(v, m); return;
        case 'del': (m.clip ? BVCLIPS.dropClip(String(m.id)) : BVCLIPS.drop(String(m.id))).then(() => re({ k: 'ok' })); return;
        case 'clear': BVCLIPS.dropAll().then(() => re({ k: 'ok' })); return;
      }
    }
    function viewerIn(P) {
      if (stopped) { P.close(); return; }
      // (four devices can watch at once. A phone that only waits for alerts, the Blokvane app after it was closed, gets
      // no picture and no sound, so it takes none of those four seats: eight of them at most.)
      const light = !!(P.wantsMedia && !P.wantsMedia());
      const seats = [...viewers.values()].filter(x => x.P.id !== P.id && x.light === light).length;
      if (seats >= (light ? 8 : 4)) { P.send({ k: 'full' }); setTimeout(() => P.close(), 800); return; }
      const v = { P, au: null, talk: false, busy: false, name: '', dev: '', hidden: false, tv: false, light };
      viewers.set(P.id, v);
      // (what a watching device says into its microphone comes out of this device's speaker)
      const hear = st => { if (!st || !st.getAudioTracks().length) return; if (!v.au) { v.au = el('audio', '', page); v.au.autoplay = true; } v.au.muted = spkOff; v.au.srcObject = st; v.au.play().catch(() => {}); };
      P.onStream = hear;
      if (P.stream) hear(P.stream);
      P.onMsg = m => { try { fromViewer(v, m); } catch (e) {} };
      // (the one thing a watching device may hand over is a short voice message; anything else, or anything bigger,
      // and the line to that device is closed before it can fill this device's memory)
      P.onProgress = (got, size, meta) => { if (!meta || meta.name !== 'voice' || size > VOICE_BYTES) P.close(); };
      P.onFile = f => { const r = f.meta && f.meta.r; if (!f.meta || f.meta.name !== 'voice') return; voiceAdd(f.blob, f.meta.label).then(ok2 => P.send(ok2 ? { k: 'ok', r } : { k: 'no', r, why: 'voice' })); };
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
        btn(T('Lock this camera'), { full: true, icon: 'lock' }, b, () => { close(); lockHere(); });
        btn(T('Rename'), { full: true, icon: 'edit' }, b, () => { close(); nameSheet(cam.name || camName(), n => rename(n)); });
        const o = el('div', 'opt', sh);
        toggle(o, T('Darken the screen by itself'), T('After a minute. The camera keeps working.'), S.autodim, v => applySet({ autodim: v }));
        el('p', 'note', sh, T('Sounds for the room, alerts and the report are on the phones that watch this camera.'));
        const w = el('div', 'opt', sh); el('b', '', w, T('Watching now'));
        const ul = el('ul', 'who', w);
        if (!viewers.size) el('li', '', ul, T('Nobody.'));
        for (const v of viewers.values()) { const li = el('li', '', ul); li.appendChild(icon(v.light ? 'bell' : v.tv ? 'tv' : 'phone')); el('span', '', li, (v.name || (R && R.peer(v.P.id) && R.peer(v.P.id).name) || T('A device')) + (v.light ? ' · ' + T('alerts only') : '')); }
        // (the phones that are told with Monitor closed: each can be taken off here)
        const devs = Object.keys(pushSubs);
        if (devs.length) {
          const w2 = el('div', 'opt', sh); el('b', '', w2, T('Get alerts with Monitor closed'));
          const ul2 = el('ul', 'who', w2);
          for (const dev of devs) {
            const li = el('li', '', ul2); li.appendChild(icon('bell')); el('span', '', li, pushSubs[dev].name || T('A device'));
            const x = el('button', 'x', li); x.type = 'button'; x.setAttribute('aria-label', T('Remove')); x.appendChild(icon('x'));
            x.onclick = () => { delete pushSubs[dev]; pushSave(); for (const v of viewers.values()) if (v.dev === dev) v.P.send({ k: 'push', lost: true, why: 'gone' }); li.remove(); tell(); };
          }
        }
        const b2 = el('div', 'btns', sh);
        btn(T('Make a new code'), { kind: 'ghost', full: true, icon: 'lock' }, b2, async () => {
          close();
          if (!(await askYes(T('Make a new code?'), T('Everyone who watches this camera is shut out until they scan the new code.'), T('Make a new code')))) return;
          cam = camSet({ s: L.newSecret(), made: Date.now() });
          // (shut out means shut out: the phones that got alerts with Monitor closed get none any more)
          pushSubs = {}; pushSave(); pushMark = '';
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
      lull: lullSet, fx, say, voiceAdd, voiceDel, mic: () => stream,
      events: async () => (await BVCLIPS.events(80)).map(pub), log: logOf, thumb: async id => { const e = await BVCLIPS.getEvent(id); return (e && e.thumb) || ''; },
      clip: id => BVCLIPS.getClip(id), sound: id => BVCLIPS.getClip('s:' + id), del: id => BVCLIPS.drop(id), delClip: id => BVCLIPS.dropClip(id), clear: () => BVCLIPS.dropAll()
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
      applyMic();
      // (what it watches was just chosen: its ready-made choices of what to notice)
      if (!cam.t || cam.t !== kindChosen || !own.get('set', null)) { cam = camSet({ t: kindChosen }); Object.assign(S, PRESET[kindChosen]); own.set('set', S); }
      cam = camSet({ used: 1 });
      video.srcObject = stream; video.play().catch(() => {});
      for (const t of stream.getVideoTracks()) watchTrack(t);
      on = true; startedAt = Date.now();
      runs.push([startedAt, startedAt]); runs = runs.slice(-30); own.set('runs', runs);
      wake(true);
      await readLenses(); readCaps();
      wire();
      if (stream.getAudioTracks().length) { try { earsOff = await BVSENSE.ears(stream, b => { snd.push(b); smart.push(b, snd.db, snd.floor()); keep.push(b); }); } catch (e) {} }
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
      clockT = setInterval(() => { own.set('camOn', Date.now()); runTick(); ovClock.textContent = clock(); ovIn.style.transform = 'translate(' + Math.round((Math.random() - 0.5) * 40) + 'px,' + Math.round((Math.random() - 0.5) * 80) + 'px)'; }, 30000);
      try {
        if (navigator.getBattery) {
          const b = await navigator.getBattery();
          let wasCharging = !!b.charging, plugAt = 0;
          const up = () => {
            bat = { l: Math.round(b.level * 100), c: !!b.charging };
            if (!b.charging && b.level <= 0.15 && Date.now() - lowAt > 20 * 60000) { lowAt = Date.now(); toAll({ k: 'note', what: 'battery', l: bat.l }); pushAll({ t: 'bat', n: bat.l }); }
            // (pulled off its charger: said once, so it does not run flat unnoticed in the night)
            if (wasCharging && !b.charging && on && Date.now() - plugAt > 10 * 60000) { plugAt = Date.now(); toAll({ k: 'note', what: 'unplug' }); pushAll({ t: 'unplug' }); }
            wasCharging = !!b.charging;
            tell();
          };
          b.addEventListener('levelchange', up); b.addEventListener('chargingchange', up); up();
        }
      } catch (e) {}
      try { await join(); } catch (e) {}
      if (!ok() || stopped) return;
      mid.textContent = '';
      meter.node.hidden = false; paintLock();
      if (!locked()) showInvite();
      if (locked()) native({ k: 'lock', on: true });
      tell(); idle();
      guard = to => {
        // (a locked camera is left only with its PIN, and that unlocks it too)
        const asked = locked() ? askPin(T('This camera is locked'), T('Type the PIN to stop the camera.')).then(yes => { if (yes) lockTurn(false); return yes; })
          : askYes(T('Stop the camera?'), T('The devices that watch it lose the picture until you start it again.'), T('Stop the camera'), T('Keep it on'));
        asked.then(yes => { if (yes) { guard = null; stopCamera(); if (to === hashNow()) route(); else { try { history.replaceState(history.state, '', to ? '#' + to : location.pathname + location.search); } catch (e) {} route(); } } });
      };
    }
    function stopCamera(e) {
      if (stopped) return;
      const wasOn = on;
      runTick();
      stopped = true; on = false; guard = null;
      // (a sound that is being taken is saved as far as it got, when the person stopped the camera; not when the page goes away)
      if (snip) { if (e && e.type === 'pagehide') stoppedHard = true; else { try { snip.h.stop(); } catch (er) {} } }
      // (stopped by the person: it stays off. A page that just goes away, a reload, comes back as a camera.)
      if (!(e && e.type === 'pagehide')) own.del('camOn');
      clearInterval(motT); clearInterval(lvT); clearInterval(engT); clearInterval(clockT); clearTimeout(idleT); clearTimeout(noticedT);
      try { eng.stop(); } catch (e) {}
      if (clip) { const c = clip; clip = null; clearTimeout(c.t); c.rec.stop().then(out => { if (out) return BVCLIPS.putClip(c.id, out.blob).then(size => BVCLIPS.getEvent(c.id).then(e => { if (e) { e.clip = 1; e.ms = out.ms; e.size = size; e.type = out.blob.type; return BVCLIPS.putEvent(e); } })); }).catch(() => {}); }
      // (every sound this page plays in the room is cut at once: a stopped camera is silent)
      sayStop(); lull.kill(); hush();
      document.removeEventListener('visibilitychange', onHide);
      document.removeEventListener('fullscreenchange', onFs); document.removeEventListener('webkitfullscreenchange', onFs);
      removeEventListener('beforeunload', onUnload);
      clearTimeout(hideT);
      appHooks.away = appHooks.full = appHooks.unfull = null;
      if (full) { full = false; if (APP_BG) native({ k: 'full', on: false }); else { try { if (fsNow()) (document.exitFullscreen || document.webkitExitFullscreen).call(document); } catch (er) {} } }
      if (earsOff) { try { earsOff.stop(); } catch (e) {} earsOff = null; }
      smart.stop(); whoS.stop();
      // (the phones that count on alerts hear that there will be none; the ones watching see it on their page)
      // (a locked camera that goes away was closed by someone at the camera, or its phone was switched off)
      const broke = wasOn && locked();
      if (wasOn) pushAll({ t: broke ? 'broke' : 'off' }, { force: true, keepalive: true });
      toAll(broke ? { k: 'bye', lock: true } : { k: 'bye' });
      if (R) { const r = R; R = null; setTimeout(() => r.close(), 150); }
      if (stream) { const s2 = stream; setTimeout(() => s2.getTracks().forEach(t => t.stop()), 200); }
      wake(false); bright('auto');
    }
    // A camera page that is no longer on the screen of a phone is not watching any more (the phone stops its camera
    // and may put the page to sleep): what it plays in the room is cut at once, and the phones that count on it are told.
    let awayAt = 0;
    function away() {
      if (stopped) return;
      sayStop(); lull.kill(); hush();
      if (on && Date.now() - awayAt > (locked() ? 20000 : 10 * 60000)) { awayAt = Date.now(); toAll({ k: 'note', what: 'away', lock: locked() }); pushAll({ t: locked() ? 'broke' : 'away' }, { keepalive: true }); }
    }
    const onHide = () => { if (document.hidden && (plat() !== 'desktop' || NATIVE)) away(); };
    document.addEventListener('visibilitychange', onHide);
    appHooks.away = away;
    leave = stopCamera;
    addEventListener('pagehide', stopCamera, { once: true });
    setup();
    // (straight on from the first page, once this device has been a camera before; the first time it asks what it
    // watches. And a camera that was running a moment ago, before a reload, say, starts again by itself.)
    // A locked camera starts by itself whenever its page opens: closing the page and opening it again unlocks nothing.
    if (cam.t && (autostart || locked() || Date.now() - (own.get('camOn', 0) || 0) < 10 * 60000)) start();
    // (for the checks on this computer: tools/test-monitor.js and the two-phone run)
    if (TEST) window.__cam = { status, eng, snd, mot, smart, who: whoS, viewers, api, start, setLens, S, fire: k => eng.fire(k), lull, onName, voices: () => voices, link: () => linkOf('w', cam.s), video, subs: () => pushSubs, away, stop: stopCamera,
      setMic, setSpk, setFull, full: () => full, lock: () => lock, locked, pinNew, lockTurn, pinTry };
  }

  // ---------------------------------------------------------------- watching a camera
  async function watchPage(secret, camId) {
    const ok = here();
    let sv = savedPut(secret, { seen: Date.now() });
    const prefs = { get: () => Object.assign({ chime: true, buzz: true }, own.get('mine', null) || {}), set: p => own.set('mine', Object.assign(prefs.get(), p)),
      // (alerts while Monitor is closed here: how this device can have them, whether it has, and the switch)
      away: { way: pushWay, on: () => (pushWay() === 'app' ? bgWant() : pushOn), set: v => { if (pushWay() === 'app') { own.set('bg', v ? 1 : 0); bg(); return Promise.resolve(!!v); } return setPush(v); } },
      snooze: { left: () => Math.max(0, Math.ceil(((own.get(snoozeKey, 0) || 0) - Date.now()) / 60000)), set: m => setSnooze(m) } };
    let R = null, P = null, st = null, phase = '', fails = 0, retryT = 0, lookT = 0, stopped = false, connecting = false, t0 = Date.now(), byeAt = 0;
    // (a TV plays the sound at once: nobody can tap it)
    let muted = !(NATIVE || TV || (navigator.userActivation && navigator.userActivation.hasBeenActive));
    let talking = false, latched = false, mic = null, micOffT = 0, silent = null, boost = false, fit = false, saveData = !!own.get('lowdata', 0), listen = false, unseen = 0, askN = 0, alertT = 0, clockT = 0;
    let full = false, hideT = 0, casting = '', castStop = null, mutedBefore = null, offT = 0, offTold = false, liveOnce = false, lastLv = 0, picT = 0;
    const pushOnKey = 'push:' + secret.slice(0, 12);
    let pushOn = !!own.get(pushOnKey, 0);
    // (inside the app on Android: Monitor keeps watching while the phone is locked or another app is in front)
    const bgCan = APP_BG && plat() === 'android' && !TV;
    let bgOn = false, bgSig = '';
    const subs = new Set(), asks = new Map(), files = new Map();

    // ---- the page
    const page = el('div', 'live' + (TV ? ' tv' : ''), root);
    const video = el('video', 'feed w', page); video.playsInline = true; video.autoplay = true; video.muted = true; video.setAttribute('playsinline', '');
    video.addEventListener('playing', () => { if (phase === 'live') page.classList.add('has'); });
    el('div', 'shade', page);
    const top = el('div', 'l-top', page);
    if (!TV) tbtn(top, 'back', T('Back'), () => back()).firstChild.classList.add('flipx');
    // Boo, next to the name, is the room at a glance: asleep while it is quiet, eyes open when there is something to
    // hear, and ringed in red while the camera notices something (that state is called "notice", never "alert": an
    // alert is the banner at the bottom, and its look must not land on Boo)
    const moodEl = el('div', 'mood', top); let moodNow = '';
    const nm = el('div', 'name', top), nb = el('b', '', nm, sv.name || T('Camera')), ns = el('small', '', nm), pulse = el('i', 'pulse', ns), nt = el('span', '', ns, '');
    const chips = el('div', 'chips', top);
    const cRec = el('span', 'chip rec', chips, T('REC')); cRec.hidden = true;
    const cBat = el('span', 'chip', chips); cBat.hidden = true;
    const cQuiet = el('span', 'chip', chips); cQuiet.appendChild(icon('belloff')); cQuiet.hidden = true;
    const cTv = el('span', 'chip tvon', chips); cTv.appendChild(icon('tv')); cTv.appendChild(document.createTextNode(T('On the TV'))); cTv.hidden = true;
    // (the camera's microphone is off there, so this device hears nothing; and the camera is locked with a PIN)
    const cMicOff = el('span', 'chip low', chips); cMicOff.appendChild(icon('micoff')); cMicOff.appendChild(document.createTextNode(T('Camera mic off'))); cMicOff.hidden = true;
    const cLocked = el('span', 'chip', chips); cLocked.appendChild(icon('lock')); cLocked.hidden = true; cLocked.title = T('The camera is locked.');
    // (to the right of the name: the picture on a TV, and the picture on the whole screen)
    const bCast = castWay() ? tbtn(top, 'cast', T('Show on a TV'), () => castSheet()) : null;
    const bFull = TV ? null : tbtn(top, 'full', T('Full screen'), () => setFull(!full));
    const tvClock = TV ? el('div', 'tv-clock', page, clock()) : null;
    const mid = el('div', 'l-mid', page);
    const talkChip = el('div', 'talking chip', page); talkChip.hidden = true;
    const alertBox = el('div', 'alerts', page);
    const pill = btn(T('Tap for sound'), { kind: 'mint', icon: 'vol' }, page, () => setMuted(false)); pill.classList.add('tap-sound'); pill.hidden = true;
    const meter = meterRow(page);
    const dock = el('div', 'dock', page);
    const dSound = dk(dock, 'mute', T('Sound'), () => setMuted(!muted));
    const dTalk = dk(dock, 'mic', T('Talk'), null, 'talk');
    const dLight = dk(dock, 'bulb', T('Light'), () => lightSheet(api), 'gold');
    const dLull = dk(dock, 'music', T('Soothe'), () => lullSheet(api));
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
      // (a camera that was live and stays away for half a minute: the person is told once, also with Monitor in the background)
      if (ph === 'live') {
        clearTimeout(offT); offT = 0;
        if (offTold) { offTold = false; toast(T('The camera is back.'), 'ok'); }
        liveOnce = true; page.classList.remove('gone');
      } else {
        page.classList.remove('has');
        const wasLocked = !!(st && st.lock === true);
        if (liveOnce && !offT && !offTold && ph !== 'full') offT = setTimeout(() => {
          offT = 0;
          if (stopped || phase === 'live') return;
          offTold = true;
          if (wasLocked) { lockBroke(); return; }
          alertLine('eye', T('The camera went offline'), T('It may have lost the internet, or its page was closed. Monitor keeps trying.'), null);
          ring('soft');
          notify(T('The camera went offline'), nb.textContent, null);
        }, (TEST && TEST.monOffline) || (wasLocked ? 8000 : 30000));
      }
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
      dLull.setAttribute('aria-pressed', String(!!(st && (st.lull || st.saying))));
      badge.hidden = !unseen; badge.textContent = unseen > 9 ? '9+' : String(unseen || '');
      dTalk.classList.toggle('held', talking);
      dTalk.setText(talking ? T('Talking') : T('Talk'));
      talkChip.hidden = !talking;
      talkChip.textContent = latched ? T('You are talking to the camera. Tap the microphone to stop.') : T('You are talking to the camera.');
      page.classList.toggle('boost', boost); page.classList.toggle('fill', fit);
      cTv.hidden = !casting;
      if (bCast) bCast.setAttribute('aria-pressed', String(!!casting));
      cQuiet.hidden = !(snoozed() && phase === 'live');
      cMicOff.hidden = !(st && st.mic === false && phase === 'live');
      cLocked.hidden = !(st && st.lock === true && phase === 'live');
      const mood = phase !== 'live' ? 'off' : (st && st.calm === -1) || alertBox.firstChild ? 'notice' : (st && st.calmAt && Date.now() - st.calmAt >= 60000) && lastLv < 12 ? 'asleep' : 'awake';
      if (mood !== moodNow) { moodNow = mood; moodEl.className = 'mood ' + mood; moodEl.innerHTML = BOO(mood === 'asleep' || mood === 'off' ? 'asleep' : ''); moodEl.title = mood === 'notice' ? T('The camera notices something') : mood === 'asleep' ? T('All quiet') : mood === 'awake' ? T('Listening') : ''; }
      bg();
    }
    // ---- alerts can rest for a while on this device (the list still fills, and the camera is told, so no alert
    // comes with Monitor closed either)
    const snoozeKey = 'snooze:' + secret.slice(0, 12);
    const snoozed = () => (own.get(snoozeKey, 0) || 0) > Date.now();
    function setSnooze(minutes) {
      const until = minutes > 0 ? Date.now() + minutes * 60000 : 0;
      if (until) own.set(snoozeKey, until); else own.del(snoozeKey);
      send({ k: 'push', snooze: until, dev: myDev() });
      paint();
    }

    // ---- the whole screen: the picture takes all of it, and the buttons step aside until the screen is touched
    const fsNow = () => document.fullscreenElement || document.webkitFullscreenElement || null;
    function paintFull() {
      page.classList.toggle('fs', full);
      if (bFull) { bFull.replaceChild(icon(full ? 'unfull' : 'full'), bFull.firstChild); bFull.setAttribute('aria-label', full ? T('Leave full screen') : T('Full screen')); bFull.setAttribute('aria-pressed', String(full)); }
      touched();
    }
    function touched() {
      page.classList.remove('idle');
      clearTimeout(hideT);
      if ((full || TV) && !stopped) hideT = setTimeout(() => { if ((full || TV) && phase === 'live' && !sheets.length && !talking && !alertBox.firstChild) page.classList.add('idle'); else touched(); }, TV ? 8000 : 3500);
    }
    async function setFull(v) {
      v = !!v;
      if (TV) return;
      // (inside the app, the app hides the phone's own bars and lets the screen turn)
      if (APP_BG) { full = v; native({ k: 'full', on: v, wide: video.videoWidth > video.videoHeight }); paintFull(); return; }
      const de = document.documentElement;
      try {
        if (v) {
          if (de.requestFullscreen) await de.requestFullscreen({ navigationUI: 'hide' });
          else if (de.webkitRequestFullscreen) de.webkitRequestFullscreen();
          // (an iPhone's browser fills the screen only with the picture itself, in the phone's own player)
          else if (video.webkitEnterFullscreen && video.srcObject) { video.webkitEnterFullscreen(); return; }
          else { full = true; paintFull(); return; }
          try { if (screen.orientation && screen.orientation.lock && video.videoWidth > video.videoHeight) await screen.orientation.lock('landscape'); } catch (e) {}
        } else {
          try { if (screen.orientation && screen.orientation.unlock) screen.orientation.unlock(); } catch (e) {}
          if (fsNow()) { if (document.exitFullscreen) await document.exitFullscreen(); else if (document.webkitExitFullscreen) document.webkitExitFullscreen(); }
          else { full = false; paintFull(); }
        }
      } catch (e) { full = v; paintFull(); }
    }
    const onFs = () => { full = !!fsNow(); paintFull(); };
    document.addEventListener('fullscreenchange', onFs); document.addEventListener('webkitfullscreenchange', onFs);
    // (leaving the phone's own player stops the picture on an iPhone: it starts again by itself)
    video.addEventListener('webkitendfullscreen', () => { setTimeout(() => { if (!stopped) playNow(); }, 300); });
    page.addEventListener('pointerdown', touched, { passive: true });
    const onKey = e => { if (e.target && /INPUT|TEXTAREA/.test(e.target.tagName)) return; if ((e.key === 'f' || e.key === 'F') && !e.ctrlKey && !e.metaKey && !e.altKey && !sheets.length && bFull) setFull(!full); };
    if (!TV) document.addEventListener('keydown', onKey);
    appHooks.full = v => { full = !!v; paintFull(); };
    // (the phone's Back button leaves the whole screen first, then the camera)
    appHooks.unfull = () => { if (!full) return false; setFull(false); return true; };

    // ---- the picture on a TV
    function castOver() { casting = ''; castStop = null; if (mutedBefore != null) { const m = mutedBefore; mutedBefore = null; if (!m && phase === 'live') setMuted(false); } paint(); }
    function castOn(way, stop) {
      casting = way; castStop = stop;
      // (the TV plays the sound now: this device goes quiet, so the room does not hear it twice)
      if (mutedBefore == null) { mutedBefore = muted; if (!muted) setMuted(true); }
      toast(T('The camera is on the TV now. The sound plays there.'), 'ok');
      paint();
    }
    async function castStart() {
      const way = castWay();
      if (way === 'app') { native({ k: 'cast', on: true, w: secret, l: lang, name: nb.textContent }); return; }
      if (way === 'present') {
        let conn = null;
        try { conn = await L.cast(tvLink(secret)); } catch (e) { toast(T('No TV or second screen was found. Check that it is on, and on the same Wi-Fi.'), 'bad'); return; }
        if (!conn || stopped) return;
        const gone = () => { if (casting === 'present') castOver(); };
        try { conn.onclose = gone; conn.onterminate = gone; } catch (e) {}
        castOn('present', () => { try { conn.terminate(); } catch (e) {} });
        return;
      }
      if (way === 'gcast') {
        const ctx = await gcast();
        if (!ctx) { toast(T('Casting is not there in this browser. Try Chrome.'), 'bad'); return; }
        try { await ctx.requestSession(); } catch (e) { return; }
        const ses = ctx.getCurrentSession();
        if (!ses || stopped) return;
        // (Blokvane's screen on the TV is told which camera to show, until it says it does)
        let tries = 0, told = false;
        const heard = (ns, text) => { let m = null; try { m = typeof text === 'string' ? JSON.parse(text) : text; } catch (e) {} if (m && m.k === 'mon' && m.ok) told = true; };
        try { ses.addMessageListener(CAST_NS, heard); } catch (e) {}
        const say = () => { if (told || stopped || casting !== 'gcast' || ++tries > 25) return; try { ses.sendMessage(CAST_NS, { k: 'mon', w: secret, l: lang }).catch(() => {}); } catch (e) {} setTimeout(say, 1000); };
        const ET = window.cast.framework.CastContextEventType, SS = window.cast.framework.SessionState;
        const onState = e => { if (e.sessionState === SS.SESSION_ENDED || e.sessionState === SS.SESSION_START_FAILED) { try { ctx.removeEventListener(ET.SESSION_STATE_CHANGED, onState); } catch (er) {} if (casting === 'gcast') castOver(); } };
        try { ctx.addEventListener(ET.SESSION_STATE_CHANGED, onState); } catch (e) {}
        castOn('gcast', () => { try { ctx.endCurrentSession(true); } catch (e) {} });
        say();
      }
    }
    // (the app says how its own Cast went: 'on', 'off', or 'none' when no TV was picked)
    appHooks.cast = state => { if (state === 'on') { if (!casting) castOn('app', () => native({ k: 'cast', on: false })); } else if (casting === 'app') castOver(); };
    function castSheet() {
      const way = castWay();
      sheet(T('Show on a TV'), (sh, close) => {
        const b = el('div', 'btns', sh);
        if (casting) {
          el('p', 'lead', sh, T('This camera is showing on the TV. The TV watches it by itself, so you can go on using this device.'));
          sh.appendChild(b);
          btn(T('Stop showing on the TV'), { kind: 'go', full: true, icon: 'x' }, b, () => { const st2 = castStop; castOver(); if (st2) st2(); close(); });
          return;
        }
        if (way === 'mirror') {
          el('p', 'lead', sh, T('An iPhone or iPad shows its whole screen on an Apple TV, or on a TV with AirPlay:'));
          const ol = el('ol', 'steps', sh);
          const step = (n, t, x) => { const li = el('li', '', ol); el('span', 'n', li, String(n)); const d = el('div', '', li); el('b', '', d, t); if (x) el('small', '', d, x); };
          step(1, T('Open Control Center'), T('Swipe down from the top right corner of the screen.'));
          step(2, T('Tap Screen Mirroring'), T('The two rectangles, one over the other.'));
          step(3, T('Pick your TV'), T('Then come back here and tap the full screen button.'));
          sh.appendChild(b);
          btn(T('Got it'), { kind: 'go', full: true }, b, () => close());
          return;
        }
        el('p', 'lead', sh, way === 'present' ? T('A Chromecast, a Google TV, or a second screen on this computer. The picture and the sound play there.') : T('A Chromecast or a Google TV on the same Wi-Fi. The picture and the sound play there, and this phone stays free.'));
        sh.appendChild(b);
        btn(T('Choose a TV'), { kind: 'go', full: true, huge: true, icon: 'cast' }, b, () => { close(); castStart(); });
        el('p', 'note', sh, T('The TV counts as one of the four devices that can watch a camera at the same time.'));
      });
    }

    // ---- inside the app on Android: watching goes on while the phone is locked or another app is in front. The app
    // shows one lasting notification that says how the camera is doing, and every alert as a notification of its own.
    const bgWant = () => bgCan && own.get('bg', 1) !== 0;
    function bg() {
      if (!bgCan) return;
      if (!bgWant() || stopped) { if (bgOn) { bgOn = false; bgSig = ''; native({ k: 'bg', on: false }); } return; }
      const sig = nb.textContent + '|' + nt.textContent;
      if (bgOn && sig === bgSig) return;
      bgOn = true; bgSig = sig;
      // (keep: what the lasting notification says right after the app was closed, until the small part that stays has
      // reached the camera by itself. Only an app that can do that is told; l: the language for it.)
      native({ k: 'bg', on: true, title: nb.textContent, text: nt.textContent, stop: T('Stop watching'), ch: T('Monitor is watching'), chAlert: T('Monitor alerts'), w: secret,
        keep: APP_POCKET ? T('Alerts are on. Tap to watch.') : '', l: lang,
        gone: T('Monitor stopped watching'), goneSub: T('Blokvane was closed, so the camera is not being watched any more. Open Blokvane to watch again.') });
    }
    // ("Stop watching" on the notification: watching ends for good, the alerts too)
    let quit = false;
    appHooks.bgStop = () => { quit = true; back(); };

    // ---- alerts while Monitor is closed on this device (a browser, or the icon on the home screen)
    async function pushTell() {
      if (pushWay() !== 'web' || !pushOn || !P || !P.open()) return;
      const sub = await pushSub(false);
      // (the browser no longer has an address for alerts, its data was cleared, say: off here, and the camera is told)
      if (!sub) { let perm = ''; try { perm = Notification.permission; } catch (e) {} if (perm !== 'granted') { pushOn = false; own.del(pushOnKey); send({ k: 'push', on: false, dev: myDev() }); } return; }
      pushWords();
      send({ k: 'push', on: true, dev: myDev(), sub, name: deviceName() });
    }
    async function setPush(v) {
      if (!v) { pushOn = false; own.del(pushOnKey); send({ k: 'push', on: false, dev: myDev() }); return false; }
      if (!P || !P.open()) { toast(T('The camera has to be on to switch this on.'), 'bad'); return false; }
      let perm = 'default';
      try { perm = TEST && TEST.monSub ? 'granted' : await Notification.requestPermission(); } catch (e) {}
      if (perm !== 'granted') { toast(T('Notifications are blocked for this page in the browser\'s settings.'), 'bad'); return false; }
      const sub = await pushSub(true);
      if (!sub) { toast(T('Alerts could not be switched on right now. Try again in a moment.'), 'bad'); return false; }
      pushOn = true; own.set(pushOnKey, 1);
      await pushWords();
      send({ k: 'push', on: true, dev: myDev(), sub, name: deviceName(), test: true });
      toast(T('Alerts are on. A test alert is on its way.'), 'ok');
      return true;
    }
    const onVis = () => { send({ k: 'vis', hidden: document.hidden }); };
    document.addEventListener('visibilitychange', onVis);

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
    function gotStream(s) { if (video.srcObject !== s) video.srcObject = s; playNow(); show('live'); if (!video.paused && video.readyState >= 2) page.classList.add('has'); }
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

    // ---- a closer look: two fingers spread the picture (up to four times), one finger moves it, two taps in a row
    // go in and out again. Only how this device shows it changes: the camera sends the same picture.
    let zm = 1, zx = 0, zy = 0;
    const touches = new Map();
    let pinch0 = null, lastTap = 0, dragged = false;
    function zoomPaint() {
      const r = page.getBoundingClientRect(), mx = (r.width * (zm - 1)) / 2, my = (r.height * (zm - 1)) / 2;
      zx = Math.max(-mx, Math.min(mx, zx)); zy = Math.max(-my, Math.min(my, zy));
      video.style.transform = zm > 1.01 ? 'translate(' + zx.toFixed(1) + 'px,' + zy.toFixed(1) + 'px) scale(' + zm.toFixed(3) + ')' : '';
      page.classList.toggle('zoomed', zm > 1.01);
    }
    function zoomTo(v, cx, cy, glide) {
      page.classList.toggle('glide', !!glide);
      const r = page.getBoundingClientRect(), old = zm;
      zm = Math.max(1, Math.min(4, v));
      // (the spot under the fingers stays under the fingers)
      if (cx != null) { const px = cx - r.left - r.width / 2, py = cy - r.top - r.height / 2; zx = px - (px - zx) * (zm / old); zy = py - (py - zy) * (zm / old); }
      if (zm <= 1.01) { zm = 1; zx = zy = 0; }
      zoomPaint();
    }
    const onFeed = e => e.target === video || e.target === mid || e.target === page || (e.target.classList && e.target.classList.contains('shade'));
    page.addEventListener('pointerdown', e => {
      if (TV || phase !== 'live' || !onFeed(e)) return;
      touches.set(e.pointerId, { x: e.clientX, y: e.clientY });
      dragged = false;
      if (touches.size === 2) { const [a, b] = [...touches.values()]; pinch0 = { d: Math.hypot(a.x - b.x, a.y - b.y) || 1, z: zm }; }
    });
    page.addEventListener('pointermove', e => {
      const t = touches.get(e.pointerId);
      if (!t) return;
      const dx = e.clientX - t.x, dy = e.clientY - t.y;
      t.x = e.clientX; t.y = e.clientY;
      if (touches.size === 2 && pinch0) { const [a, b] = [...touches.values()]; dragged = true; zoomTo(pinch0.z * (Math.hypot(a.x - b.x, a.y - b.y) / pinch0.d), (a.x + b.x) / 2, (a.y + b.y) / 2); }
      else if (touches.size === 1 && zm > 1.01) { if (Math.abs(dx) + Math.abs(dy) > 1) dragged = true; zx += dx; zy += dy; zoomPaint(); }
    });
    const liftUp = e => {
      if (!touches.delete(e.pointerId)) return;
      if (touches.size < 2) pinch0 = null;
      if (touches.size || dragged || e.type !== 'pointerup') return;
      const now = Date.now();
      if (now - lastTap < 320) { lastTap = 0; zoomTo(zm > 1.01 ? 1 : 2.5, e.clientX, e.clientY, true); } else lastTap = now;
    };
    page.addEventListener('pointerup', liftUp); page.addEventListener('pointercancel', liftUp);
    page.addEventListener('wheel', e => { if (TV || phase !== 'live' || !onFeed(e)) return; e.preventDefault(); zoomTo(zm * (e.deltaY < 0 ? 1.15 : 1 / 1.15), e.clientX, e.clientY); }, { passive: false });

    // ---- the picture in a small window of its own, over other apps or pages (where the browser can)
    const pipCan = () => { try { return !NATIVE && !TV && ((document.pictureInPictureEnabled && typeof video.requestPictureInPicture === 'function') || (typeof video.webkitSupportsPresentationMode === 'function' && video.webkitSupportsPresentationMode('picture-in-picture'))); } catch (e) { return false; } };
    const pipOn = () => { try { return document.pictureInPictureElement === video || video.webkitPresentationMode === 'picture-in-picture'; } catch (e) { return false; } };
    async function setPip(v) {
      try {
        if (video.requestPictureInPicture) { if (v) await video.requestPictureInPicture(); else if (document.pictureInPictureElement) await document.exitPictureInPicture(); }
        else if (video.webkitSetPresentationMode) video.webkitSetPresentationMode(v ? 'picture-in-picture' : 'inline');
      } catch (e) { toast(T('The floating picture did not start. Try again when the picture is playing.'), 'bad'); }
    }
    // (the last picture this device saw of the camera, small, for the first page; kept on this device only)
    function keepPicture() {
      try { if (TV || phase !== 'live' || !video.videoWidth) return; const u = BVCLIPS.thumb(video, 160); if (u) own.set('pic:' + secret.slice(0, 12), u); } catch (e) {}
    }
    picT = setInterval(keepPicture, 60000);
    setTimeout(keepPicture, 6000);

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
      if (st && st.spk === false) { toast(T('The speaker is off at the camera. Switch it on there to talk or play sounds.'), 'bad'); return false; }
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
      } else if (m.k === 'lv') { meter.set(m.s | 0); if (listen) ovMeter.set(m.s | 0); const was = lastLv; lastLv = m.s | 0; if ((was < 12) !== (lastLv < 12)) paint(); }
      else if (m.k === 'ev' && m.e && typeof m.e.id === 'string') gotEvent(m.e, m.what);
      else if (m.k === 'note' && m.what === 'battery') { alertLine('battery', T('The camera\'s battery is low ({n}%)', { n: m.l | 0 }), T('Plug it in so it keeps watching.'), null); ring('soft'); notify(T('The camera\'s battery is low ({n}%)', { n: m.l | 0 }), nb.textContent, null); }
      else if (m.k === 'note' && m.what === 'unplug') { alertLine('plug', T('The camera device was unplugged'), T('It runs on its battery now.'), null); ring('soft'); notify(T('The camera device was unplugged'), nb.textContent, null); }
      else if (m.k === 'note' && m.what === 'soothe') toast(T('The baby is crying: the camera started the sound you chose.'), 'ok');
      else if (m.k === 'note' && m.what === 'away' && m.lock === true) lockBroke();
      else if (m.k === 'note' && m.what === 'away') { alertLine('eye', T('The camera is no longer on its phone\'s screen'), T('It may stop watching. Open Monitor on the camera phone again.'), null); ring('soft'); notify(T('The camera is no longer on its phone\'s screen'), nb.textContent, null); }
      // (its microphone was switched off there: a silent monitor must never look like a quiet room)
      else if (m.k === 'note' && m.what === 'mic') {
        if (m.on === false) { alertLine('micoff', T('The microphone was switched off at the camera'), T('You will not hear the room, and sounds give no alerts.'), null); ring('soft'); notify(T('The microphone was switched off at the camera'), nb.textContent, null); }
        else toast(T('The camera\'s microphone is on again.'), 'ok');
      }
      else if (m.k === 'note' && m.what === 'spk') toast(T('The speaker is off at the camera. Switch it on there to talk or play sounds.'), 'bad');
      else if (m.k === 'note' && m.what === 'pin') { alertLine('lock', T('Someone is trying PINs at the camera'), T('Five wrong tries. The camera stays locked.'), null); ring('loud'); notify(T('Someone is trying PINs at the camera'), nb.textContent, null); }
      // (the notification service no longer knows this device: it asks again by itself where the browser lets it)
      else if (m.k === 'push' && m.lost) { pushSub(true).then(sub => { if (sub && pushOn) send({ k: 'push', on: true, dev: myDev(), sub, name: deviceName() }); else { pushOn = false; own.del(pushOnKey); } }); }
      else if (m.k === 'bye') { byeAt = Date.now(); if (m.lock === true) { offTold = true; lockBroke(); } }
      else if (m.k === 'full') { byeAt = Date.now(); show('full'); }
    }
    // a locked camera went away: someone closed Monitor on the camera phone, or the phone was switched off
    function lockBroke() {
      alertLine('lock', T('The locked camera was closed'), T('Someone left Monitor on the camera phone, or the phone was switched off.'), null);
      ring('loud');
      notify(T('The locked camera was closed'), nb.textContent, null);
    }
    function ring(kind) {
      if (snoozed()) return;
      const m = prefs.get();
      if (m.buzz) buzz(kind === 'soft' ? 'ok' : 'alert');
      if (m.chime) chime(kind);
    }
    // (inside the app the phone's own notification, with the small picture of the moment when the camera answers in time)
    function appAlert(title, body, e) {
      const m = { k: 'alert', id: e ? e.id : 'n' + Date.now(), title, text: body, at: e ? e.at : Date.now(), loud: !e || BVSENSE.isSound(e.top), w: secret };
      if (!e || !P || !P.open()) { native(m); return; }
      let sent = false;
      const out = pic => { if (sent) return; sent = true; if (pic) m.pic = pic; native(m); };
      setTimeout(() => out(''), 1200);
      api.thumb(e.id).then(u => out(/^data:image\/jpeg;base64,/.test(u) ? u : '')).catch(() => out(''));
    }
    function notify(title, body, e) {
      try {
        if (TV || snoozed()) return;
        if (bgCan) { if (bgOn) appAlert(title, body, e); return; }
        if (NATIVE || !document.hidden || !('Notification' in window) || Notification.permission !== 'granted') return;
        // (the same name as the alert that arrives while Monitor is closed, so one event never shows twice)
        const o = { body, tag: 'bvmon-' + (camMarks.get(secret) || 'x'), renotify: true, icon: 'mon-192.png', badge: 'mon-badge.png', data: { w: secret } };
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
      if (ev && ev.snd && !TV) { const hb = el('button', 'hear', a); hb.type = 'button'; hb.setAttribute('aria-label', T('Hear it')); hb.title = T('Hear it'); hb.appendChild(icon('vol')); hb.onclick = () => hear(api, ev, hb); soundButton(hb, ev.id); }
      if (ev && ev.clip && !TV) { const pl = el('button', '', a, T('Play')); pl.type = 'button'; pl.onclick = () => { stopSound(); playClip(api, ev, null); }; }
      const x = el('button', '', a); x.type = 'button'; x.setAttribute('aria-label', T('Close')); x.appendChild(icon('x')); x.onclick = () => { alertBox.textContent = ''; paint(); };
      clearTimeout(alertT);
      alertT = setTimeout(() => { if (a.isConnected) { a.remove(); paint(); } }, ev && ev.clip ? 90000 : ev && ev.snd ? 60000 : 30000);
    }
    function gotEvent(e, what) {
      // (how long it has been quiet is counted from the end of the last event, on this device's own clock)
      if (st && what === 'start') { st.calm = -1; st.calmAt = 0; }
      if (st && what === 'end') { st.calm = 0; st.calmAt = Date.now(); paint(); }
      if (what === 'start' || what === 'more') {
        if (what === 'start') unseen++;
        alertLine(evIcon(e), whatText(e), T('At the camera, {when}', { when: clock(new Date(e.at)) }), e);
        ring(BVSENSE.isSound(e.top) ? 'loud' : 'move');
        notify(whatText(e), (st && st.name) || sv.name || 'Blokvane Monitor', e);
        paint();
      } else if (what === 'still') ring('soft');
      else if ((what === 'clip' || what === 'end' || what === 'snd' || what === 'what') && (e.clip || e.snd || e.what)) {
        const a = alertBox.firstChild;
        if (a && a.dataset.id === e.id) alertLine(evIcon(e), whatText(e), T('At the camera, {when}', { when: clock(new Date(e.at)) }), e);
      }
    }
    function gotFile(f) { const r = f.meta && f.meta.r, w = r && files.get(r); if (w) { files.delete(r); w.res(f.blob); } }
    function gotPart(got, size, meta) { const w = meta && meta.r && files.get(meta.r); if (w && w.progress) { try { w.progress(got, size); } catch (e) {} } }
    const api = {
      remote: true, st: () => st, on: fn => { subs.add(fn); return () => subs.delete(fn); },
      set: p => send({ k: 'set', p }), lens: i => send({ k: 'lens', i }), zoom: v => send({ k: 'zoom', v }), light: v => send({ k: 'light', v }),
      lull: o => send(Object.assign({ k: 'lull' }, o)),
      fx: id => send({ k: 'fx', id }), say: id => send({ k: 'say', id }), voiceDel: id => send({ k: 'voice', del: id }),
      lock: o => ask(Object.assign({ k: 'lock' }, o)),
      // (a voice message goes to the camera as a small file; the camera says whether it kept it)
      voiceAdd: async (blob, name) => {
        if (!P || !P.open()) return false;
        const r = String(++askN);
        const kept = new Promise(res => { asks.set(r, { res: () => res(true), rej: () => res(false), t: setTimeout(() => { asks.delete(r); res(false); }, 25000) }); });
        try { await P.file(blob, { name: 'voice', type: 'audio/wav', label: clean(name, 24), r }); } catch (e) { const a = asks.get(r); if (a) { asks.delete(r); clearTimeout(a.t); } return false; }
        return kept;
      },
      events: async () => (await ask({ k: 'evs' })).list || [], log: h => ask({ k: 'log', h }), thumb: async id => (await ask({ k: 'thumb', id })).d || '',
      clip: (id, progress) => new Promise((res, rej) => { if (!P || !P.open()) { rej(new Error('off')); return; } const r = String(++askN); files.set(r, { res, rej, progress }); P.send({ k: 'clip', id, r }); }),
      sound: id => new Promise((res, rej) => { if (!P || !P.open()) { rej(new Error('off')); return; } const r = String(++askN); files.set(r, { res, rej, progress: null }); P.send({ k: 'clip', id, r, snd: 1 }); }),
      del: id => ask({ k: 'del', id }), delClip: id => ask({ k: 'del', id, clip: 1 }), clear: () => ask({ k: 'clear' })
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
        p.send({ k: 'hi', v: 3, name: TV ? T('A TV') : deviceName(), dev: TV ? '' : myDev(), hidden: document.hidden, tv: TV });
        if (saveData || listen) p.send({ k: 'q', v: listen ? 'audio' : 'low' });
        camMark(secret);
        pushTell().catch(() => {});
        if (snoozed()) p.send({ k: 'push', snooze: own.get(snoozeKey, 0), dev: myDev() });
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
        if (st && st.can && st.can.lock) btn(st.lock ? T('The camera is locked') : T('Lock the camera'), { full: true, icon: 'lock' }, b, () => { close(); lockSheet(); });
        const o = el('div', 'opt', sh);
        toggle(o, T('Brighten the picture'), DV(T('For a dark room. It only changes how this phone shows it.'), T('For a dark room. It only changes how this device shows it.')), boost, v => { boost = v; paint(); });
        toggle(o, T('Fill the screen'), T('The picture covers the whole screen. Its edges are cut off.'), fit, v => { fit = v; paint(); });
        if (pipCan()) toggle(o, T('Floating picture'), DV(T('The picture in a small window that stays on top while you use the phone for something else.'), T('The picture in a small window that stays on top while you do something else.')), pipOn(), v => { close(); setPip(v); });
        toggle(o, T('Use less data'), T('A smaller picture, for a slow connection or mobile data.'), saveData, v => { saveData = v; own.set('lowdata', v ? 1 : 0); send({ k: 'q', v: listen ? 'audio' : v ? 'low' : 'high' }); });
        toggle(o, T('Listen only'), T('The screen goes dark and only the sound comes through. It uses the least data and battery.'), listen, v => { close(); setListen(v); });
        const b2 = el('div', 'btns', sh);
        btn(T('Put this camera on the home screen'), { full: true, icon: 'addbox' }, b2, () => { close(); addHome({ s: secret, name: nb.textContent }); });
        btn(T('Add another phone'), { full: true, icon: 'qr' }, b2, () => {
          close();
          sheet(T('Add another phone'), sh2 => { el('p', 'lead', sh2, T('Scan this with the other phone, or send it the link. Whoever has the code can watch.')); qr(linkOf('w', secret), sh2); btn(T('Share the link'), { full: true, icon: 'share' }, el('div', 'btns', sh2), () => share(T('Watch our Blokvane camera:'), linkOf('w', secret))); });
        });
        btn(T('Rename'), { full: true, icon: 'edit' }, b2, () => { close(); nameSheet(nb.textContent, n => { if (st) send({ k: 'name', v: n }); sv = savedPut(secret, { name: n, own: st ? 0 : 1 }); paint(); }); });
        btn(T('Forget this camera'), { kind: 'ghost', full: true, icon: 'trash' }, b2, async () => { close(); if (await askYes(T('Forget this camera?'), T('It is taken off this list. To watch it again, scan its code again.'), T('Forget it'))) { savedDrop(secret); if (APP_POCKET) native({ k: 'pocket', on: false, w: secret }); back(); } });
      });
    }

    // The lock: a PIN chosen here keeps the camera phone to the picture. Nobody there can stop the camera, close it or
    // change anything without the PIN; from here it is locked, unlocked and given a new PIN.
    function lockSheet() {
      let off = null;
      sheet(T('Lock the camera'), (sh, close) => {
        const lead = el('p', 'lead', sh, '');
        const f = el('input', 'field pin', sh); f.type = 'password'; f.inputMode = 'numeric'; f.autocomplete = 'off'; f.maxLength = 8;
        f.addEventListener('input', () => { const d = f.value.replace(/\D/g, '').slice(0, 8); if (d !== f.value) f.value = d; });
        const er = el('p', 'note err', sh, ''); er.hidden = true;
        const b = el('div', 'btns', sh);
        const pin = () => { const p2 = f.value.trim(); if (!/^\d{4,8}$/.test(p2)) { er.textContent = T('Use 4 to 8 digits.'); er.hidden = false; try { f.focus(); } catch (e) {} return ''; } er.hidden = true; return p2; };
        const doIt = async (o, said) => {
          try { await api.lock(o); f.value = ''; toast(said, 'ok'); }
          catch (e) { toast(T('The camera did not answer. Try again.'), 'bad'); }
        };
        let was = null;
        const draw = () => {
          const lk = !!(st && st.lock);
          if (lk === was) return;
          was = lk;
          lead.textContent = lk ? T('The camera is locked. Nobody at the camera can stop it, close it or change anything there without the PIN.')
            : T('Locked, the camera phone shows only the picture. Stopping the camera, closing it or changing anything there asks for the PIN you choose here.');
          f.placeholder = lk ? T('A new PIN') : T('A PIN of 4 to 8 digits'); f.setAttribute('aria-label', f.placeholder);
          b.textContent = '';
          if (lk) {
            btn(T('Unlock the camera'), { kind: 'go', full: true, icon: 'unlock' }, b, () => doIt({ on: false }, T('Unlocked.')));
            btn(T('Change the PIN'), { full: true, icon: 'edit' }, b, async () => { const p2 = pin(); if (p2) await doIt({ pin: p2 }, T('The PIN is changed.')); });
          } else btn(T('Lock the camera'), { kind: 'go', full: true, icon: 'lock' }, b, async () => { const p2 = pin(); if (p2) await doIt({ on: true, pin: p2 }, T('The camera is locked.')); });
        };
        el('p', 'note', sh, T('In the Blokvane app on Android the camera phone also asks, once, to pin the camera to its screen. With a yes there, Home and the other apps stay away until the camera is unlocked. Android lets a pinned app be unpinned with the phone\'s own buttons: in that phone\'s settings, under App pinning, turn on asking for the phone\'s PIN first.'));
        el('p', 'note', sh, T('An iPhone or iPad used as the camera can be kept on the camera the same way with Guided Access: switch it on in that device\'s settings under Accessibility, then press its side button three times.'));
        el('p', 'note', sh, T('No app can stop someone from switching a phone off. If a locked camera goes away, or someone tries wrong PINs on it, you are told at once.'));
        off = api.on(draw); draw();
      }, { onClose: () => { if (off) off(); } });
    }

    leave = () => {
      if (stopped) return;
      stopped = true;
      keepPicture();
      clearInterval(lookT); clearTimeout(retryT); clearTimeout(alertT); clearTimeout(micOffT); clearInterval(clockT); clearTimeout(hideT); clearTimeout(offT); clearInterval(picT);
      try { if (pipOn()) setPip(false); } catch (e) {}
      document.removeEventListener('fullscreenchange', onFs); document.removeEventListener('webkitfullscreenchange', onFs);
      document.removeEventListener('visibilitychange', onVis); document.removeEventListener('keydown', onKey);
      appHooks.cast = appHooks.bgStop = appHooks.full = appHooks.unfull = null;
      stopSound();
      if (castStop) { const st2 = castStop; castStop = null; casting = ''; try { st2(); } catch (e) {} }
      if (full) { full = false; if (APP_BG) native({ k: 'full', on: false }); else { try { if (fsNow()) (document.exitFullscreen || document.webkitExitFullscreen).call(document); } catch (e) {} try { if (screen.orientation && screen.orientation.unlock) screen.orientation.unlock(); } catch (e) {} } }
      if (bgOn) {
        bgOn = false;
        // (inside the app on Android the alerts stay on after the person leaves the camera: the app's small part takes
        // the watching over, for words alone, until "Stop watching" is tapped on its notification. Not for a camera
        // this phone forgot, and not when the switch for it is off.)
        if (APP_POCKET && !quit && bgWant() && saved().some(x => x.s === secret)) native({ k: 'pocket', on: true, w: secret });
        else native({ k: 'bg', on: false });
      }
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
    clockT = setInterval(() => { paint(); ovClock.textContent = clock(); if (tvClock) tvClock.textContent = clock(); if (listen) ovIn.style.transform = 'translate(' + Math.round((Math.random() - 0.5) * 40) + 'px,' + Math.round((Math.random() - 0.5) * 80) + 'px)'; }, 30000);
    if (TV) touched();
    R = await L.room({ secret, label: 'bvmon', me: await member((TV ? 'tv:' : 'w:') + secret.slice(0, 10)), name: TV ? T('A TV') : deviceName(), role: 'viewer', open: true,
      // (a camera page from before this one only says "it is loud", to everyone in the room)
      onMsg: m => { if (m.k === 'loud' && !st) { alertLine('ear', T('Sound'), T('At the camera, {when}', { when: clock() }), null); ring('loud'); notify(T('Sound'), sv.name || 'Blokvane Monitor', null); } },
      onPeers: () => { const c = findCam(); if (c && c.name && !st && !sv.own && !sv.name) nb.textContent = c.name; if (!P && !connecting) connect(); } });
    if (!ok() || stopped) { if (R) { R.close(); R = null; } return; }
    lookT = setInterval(() => { if (!P && !connecting) connect(); }, 4000);
    connect();
    if (TEST) window.__watch = { api, st: () => st, phase: () => phase, pipe: () => P, video, talkOn, talkOff, setMuted, ask, setPush, pushOn: () => pushOn, setFull, full: () => full, casting: () => casting, castOn, castOver, prefs, lockSheet };
  }

  // ---------------------------------------------------------------- alerts after the app was closed
  // Inside the Blokvane app on Android. The app was swiped away, or the phone closed its screen, while a camera was
  // being watched. The small part of the app that stays (its lasting notification, MonitorService) then opens this
  // page by itself, with nothing to see: "?pocket=1#w.<secret>". It keeps a line for words only to the camera (no
  // picture and no sound travel, so it costs the camera nothing and takes none of its four seats) and hands what the
  // camera notices to the app, which shows it as the phone's own notification. The lasting notification says how the
  // camera is doing and has "Stop watching". Opening the camera in the app again takes over from here.
  async function pocketPage(secret) {
    const ok = here();
    let R = null, P = null, st = null, stopped = false, connecting = false, retryT = 0, lookT = 0, offT = 0, offTold = false, liveOnce = false, byeAt = 0, askN = 0, sig = '', t0 = Date.now(), phase = 'look';
    const asks = new Map();
    // (a camera this phone forgot meanwhile is not watched any more)
    let sv = saved().find(x => x.s === secret);
    if (!sv) { native({ k: 'bg', on: false, pocket: true }); return; }
    const name = () => (sv.own && sv.name) || (st && st.name) || sv.name || T('Camera');
    const snoozeKey = 'snooze:' + secret.slice(0, 12);
    const snoozed = () => (own.get(snoozeKey, 0) || 0) > Date.now();
    const words = () => (phase === 'live' ? T('Alerts are on. Tap to watch.') : phase === 'full' ? T('The camera is full') : phase === 'off' ? T('The camera is off') : T('Looking for the camera…'));
    function tell() {
      if (stopped) return;
      const now = name() + '|' + words();
      if (now === sig) return;
      sig = now;
      native({ k: 'bg', on: true, pocket: true, title: name(), text: words(), stop: T('Stop watching'), ch: T('Monitor is watching'), chAlert: T('Monitor alerts'), w: secret,
        keep: T('Alerts are on. Tap to watch.'), l: lang, gone: T('Monitor stopped watching'), goneSub: T('Blokvane was closed, so the camera is not being watched any more. Open Blokvane to watch again.') });
    }
    const ask = (m, ms) => new Promise((res, rej) => {
      if (!P || !P.open()) { rej(new Error('off')); return; }
      m.r = String(++askN);
      asks.set(m.r, { res, rej, t: setTimeout(() => { asks.delete(m.r); rej(new Error('timeout')); }, ms || 6000) });
      P.send(m);
    });
    const dropAsks = () => { for (const a of asks.values()) { clearTimeout(a.t); a.rej(new Error('lost')); } asks.clear(); };
    // one alert, as the phone's own notification, with the small picture of the moment when the camera answers in time
    function alertOut(title, e) {
      if (stopped || snoozed()) return;
      const m = { k: 'alert', id: e ? e.id : 'n' + Date.now(), title, text: name(), at: e ? e.at : Date.now(), loud: !e || BVSENSE.isSound(e.top), w: secret, pocket: true };
      if (!e || !P || !P.open()) { native(m); return; }
      let sent = false;
      const out = pic => { if (sent) return; sent = true; if (pic) m.pic = pic; native(m); };
      setTimeout(() => out(''), 1500);
      ask({ k: 'thumb', id: e.id }).then(r => out(typeof r.d === 'string' && /^data:image\/jpeg;base64,/.test(r.d) ? r.d : '')).catch(() => out(''));
    }
    function show(ph) {
      if (stopped) return;
      phase = ph;
      if (ph === 'live') { clearTimeout(offT); offT = 0; offTold = false; liveOnce = true; }
      else if (liveOnce && !offT && !offTold && ph !== 'full') {
        // (a camera that was there and stays away: said once, sooner for a locked one)
        const wasLocked = !!(st && st.lock === true);
        offT = setTimeout(() => {
          offT = 0;
          if (stopped || phase === 'live') return;
          offTold = true;
          alertOut(wasLocked ? T('The locked camera was closed') : T('The camera went offline'), null);
        }, (TEST && TEST.monOffline) || (wasLocked ? 8000 : 30000));
      }
      tell();
    }
    function fromCam(m) {
      if (m.r && asks.has(m.r)) { const a = asks.get(m.r); asks.delete(m.r); clearTimeout(a.t); if (m.k === 'no') a.rej(new Error(m.why || 'no')); else a.res(m); return; }
      if (m.k === 'st') {
        st = m;
        if (m.name && !sv.own && m.name !== sv.name && saved().some(x => x.s === secret)) { sv.name = clean(m.name, 30); const l = saved(), i = l.findIndex(x => x.s === secret); if (i >= 0) { l[i].name = sv.name; own.set('saved', l); } }
        tell();
      }
      else if (m.k === 'ev' && m.e && typeof m.e.id === 'string') { if (m.what === 'start' || m.what === 'more') alertOut(whatText(m.e), m.e); }
      else if (m.k === 'note' && m.what === 'battery') alertOut(T('The camera\'s battery is low ({n}%)', { n: m.l | 0 }), null);
      else if (m.k === 'note' && m.what === 'unplug') alertOut(T('The camera device was unplugged'), null);
      else if (m.k === 'note' && m.what === 'away') alertOut(m.lock === true ? T('The locked camera was closed') : T('The camera is no longer on its phone\'s screen'), null);
      else if (m.k === 'note' && m.what === 'mic' && m.on === false) alertOut(T('The microphone was switched off at the camera'), null);
      else if (m.k === 'note' && m.what === 'pin') alertOut(T('Someone is trying PINs at the camera'), null);
      else if (m.k === 'bye') { byeAt = Date.now(); if (m.lock === true) { offTold = true; alertOut(T('The locked camera was closed'), null); } }
      else if (m.k === 'full') { byeAt = Date.now(); show('full'); }
    }
    const findCam = () => { const l = R ? R.list().filter(p => p.role === 'camera') : []; return l.sort((a, b) => b.at - a.at)[0] || null; };
    async function connect() {
      clearTimeout(retryT);
      if (stopped || connecting || !R || (P && P.open())) return;
      const c = findCam();
      if (!c) { if (phase !== 'full' || Date.now() - byeAt > 60000) show(Date.now() - t0 > 12000 || Date.now() - byeAt < 60000 ? 'off' : 'look'); return; }
      connecting = true;
      try {
        // (words only: no picture and no sound are asked for)
        const p = await R.pipe(c.id, {});
        if (stopped) { p.close(); return; }
        P = p; st = null;
        p.onMsg = m => { try { fromCam(m); } catch (e) {} };
        p.onClose = () => { if (P !== p) return; P = null; dropAsks(); if (!stopped) { t0 = Date.now(); show(Date.now() - byeAt < 5000 ? 'off' : 'look'); retryT = setTimeout(connect, 1500); } };
        p.send({ k: 'hi', v: 3, name: deviceName(), dev: myDev(), hidden: false, tv: false, pocket: true });
        if (snoozed()) p.send({ k: 'push', snooze: own.get(snoozeKey, 0), dev: myDev() });
        show('live');
      } catch (e) { if (!stopped) retryT = setTimeout(connect, 6000); }
      finally { connecting = false; }
    }
    leave = () => {
      if (stopped) return;
      stopped = true;
      clearInterval(lookT); clearTimeout(retryT); clearTimeout(offT);
      dropAsks();
      if (P) { try { P.close(); } catch (e) {} P = null; }
      if (R) { const r = R; R = null; try { r.close(); } catch (e) {} }
    };
    addEventListener('pagehide', () => { if (leave && !stopped) leave(); }, { once: true });
    tell();
    R = await L.room({ secret, label: 'bvmon', me: await member('p:' + secret.slice(0, 10)), name: deviceName(), role: 'viewer', open: true,
      onPeers: () => { if (!P && !connecting) connect(); } });
    if (!ok() || stopped) { if (R) { R.close(); R = null; } return; }
    lookT = setInterval(() => { if (!P && !connecting) connect(); }, 4000);
    connect();
    if (TEST) window.__pocket = { st: () => st, phase: () => phase, pipe: () => P, words };
  }

  // ---------------------------------------------------------------- all the cameras on one screen
  // Every camera this device watches, side by side (four at most), each with its name and how it is doing. No sound
  // here: two rooms at once is only noise. A tap on a camera opens it alone, with everything it can do. Each one is
  // watched like on its own page, with a smaller picture, so the phone and the connection are not worn out.
  async function gridPage() {
    const cams = saved().slice(0, 4);
    const page = el('div', 'live wall n' + cams.length, root);
    const top = el('div', 'l-top', page);
    tbtn(top, 'back', T('Back'), () => back()).firstChild.classList.add('flipx');
    const nm = el('div', 'name', top); el('b', '', nm, T('All cameras')); el('small', '', nm, T('Tap a camera to open it.'));
    const wall = el('div', 'tiles', page);
    let stopped = false;
    const mine = () => Object.assign({ chime: true, buzz: true }, own.get('mine', null) || {});
    function tile(c) {
      const t = el('button', 'tile', wall); t.type = 'button';
      const video = el('video', 'feed', t); video.muted = true; video.playsInline = true; video.autoplay = true; video.setAttribute('playsinline', ''); video.setAttribute('muted', '');
      const last = own.get('pic:' + c.s.slice(0, 12), '');
      if (typeof last === 'string' && /^data:image\/(jpeg|webp);base64,/.test(last)) t.style.backgroundImage = 'url(' + last + ')';
      const cap = el('div', 'cap', t), dot = el('i', 'pulse warn', cap), tx = el('span', '', cap), nb = el('b', '', tx, c.name || T('Camera')), stx = el('small', '', tx, T('Looking for the camera…'));
      const chip = el('span', 'chip', t); chip.hidden = true;
      let R = null, P = null, off = false, connecting = false, retryT = 0, lookT = 0, chipT = 0, name = c.name || '';
      const t0 = Date.now();
      const state = (cls, text) => { dot.className = 'pulse ' + cls; stx.textContent = text; t.classList.toggle('has', cls === 'on'); };
      const snoozed = () => (own.get('snooze:' + c.s.slice(0, 12), 0) || 0) > Date.now();
      const noticed = e => {
        chip.textContent = ''; chip.appendChild(icon(evIcon(e))); chip.appendChild(document.createTextNode(whatText(e)));
        chip.hidden = false; t.classList.add('hot');
        clearTimeout(chipT); chipT = setTimeout(() => { chip.hidden = true; t.classList.remove('hot'); }, 20000);
      };
      const fromCam = m => {
        if (m.k === 'st') { if (m.name && !c.own && m.name !== name) { name = clean(m.name, 30); nb.textContent = name; savedPut(c.s, { name }); } }
        else if (m.k === 'ev' && m.e && typeof m.e.id === 'string') {
          if (m.what === 'start' || m.what === 'more') { noticed(m.e); if (!snoozed()) { const pr = mine(); if (pr.buzz) buzz('alert'); if (pr.chime) chime(BVSENSE.isSound(m.e.top) ? 'loud' : 'move'); } }
          else if (m.what === 'what' && !chip.hidden) noticed(m.e);
        }
        else if (m.k === 'bye') state('bad', T('The camera is off'));
        else if (m.k === 'full') { state('bad', T('The camera is full')); }
      };
      async function connect() {
        clearTimeout(retryT);
        if (off || connecting || !R || (P && P.open())) return;
        const cm = R.list().filter(x => x.role === 'camera').sort((a, b) => b.at - a.at)[0];
        if (!cm) { const late = Date.now() - t0 > 12000; state(late ? 'bad' : 'warn', late ? T('The camera is off') : T('Looking for the camera…')); return; }
        connecting = true;
        state('warn', T('Connecting…'));
        try {
          // (the picture only: the sound of several rooms at once helps nobody)
          const p = await R.pipe(cm.id, { recv: 'video' });
          if (off) { p.close(); return; }
          P = p;
          const got = st => { if (video.srcObject !== st) video.srcObject = st; video.play().catch(() => {}); state('on', T('Live')); };
          p.onStream = got;
          p.onMsg = m => { try { fromCam(m); } catch (e) {} };
          p.onClose = () => { if (P !== p) return; P = null; if (!off) { video.srcObject = null; state('warn', T('Connecting…')); retryT = setTimeout(connect, 2000); } };
          if (p.stream) got(p.stream);
          p.send({ k: 'hi', v: 3, name: deviceName(), dev: myDev(), hidden: document.hidden, tv: false });
          p.send({ k: 'q', v: 'low' });
        } catch (e) { if (!off) { state('bad', T('Can\'t connect')); retryT = setTimeout(connect, 6000); } }
        finally { connecting = false; }
      }
      t.onclick = () => go('w.' + c.s);
      (async () => {
        try {
          const r = await L.room({ secret: c.s, label: 'bvmon', me: await member('w:' + c.s.slice(0, 10)), name: deviceName(), role: 'viewer', open: true, onPeers: () => { if (!P && !connecting) connect(); } });
          if (off) { r.close(); return; }
          R = r;
          lookT = setInterval(() => { if (!P && !connecting) connect(); }, 4000);
          connect();
        } catch (e) { if (!off) state('bad', T('No internet right now. It keeps trying.')); }
      })();
      return { vis() { if (P) P.send({ k: 'vis', hidden: document.hidden }); }, stop() { off = true; clearTimeout(retryT); clearInterval(lookT); clearTimeout(chipT); try { video.srcObject = null; } catch (e) {} if (P) { try { P.close(); } catch (e) {} P = null; } if (R) { const r = R; R = null; try { r.close(); } catch (e) {} } }, state: () => dot.className, video };
    }
    const tiles = cams.map(tile);
    const onVis = () => { for (const t of tiles) t.vis(); };
    document.addEventListener('visibilitychange', onVis);
    leave = () => { if (stopped) return; stopped = true; document.removeEventListener('visibilitychange', onVis); for (const t of tiles) t.stop(); wake(false); };
    addEventListener('pagehide', () => { if (!stopped && leave) leave(); }, { once: true });
    wake(true);
    if (TEST) window.__grid = { tiles };
  }

  // ---------------------------------------------------------------- the Blokvane app talks to the page through this
  window.bvApp = {
    look(k) { try { if (window.BVTHEME && BVTHEME.get && BVTHEME.get() !== k) BVTHEME.set(k); } catch (e) {} },
    // (the app's language, unless the person picked one here)
    lang(code) { if (own.get('lang', '') || code === lang || !LANGS.some(l => l[0] === code)) return; setLang(code).then(rerender); },
    // a code the app scanned or was opened with: true when it is a monitor's
    // (a camera that is on the screen already, the one a tapped notification names, say, stays as it is)
    scanned(text) { const c = codeIn(text); if (!c) return false; closeSheets(); const to = (c.kind === 'c' ? 'c.' : 'w.') + c.s; if (to !== shown && !(c.kind === 'c' && shown === 'c' && myCam().s === c.s)) go(to); return true; },
    // the phone's Back button: true when the page took care of it
    back() { if (sheets.length) { closeSheets(); return true; } if (appHooks.unfull && appHooks.unfull()) return true; if (hashNow()) { back(); return true; } return false; },
    pinned(ok2) { toast(ok2 ? T('Look at your home screen: the icon is there.') : DV(T('This phone did not add the icon.'), T('This device did not add the icon.')), ok2 ? 'ok' : 'bad'); },
    // the app's own Cast: 'on' (the TV shows the camera), 'off', or 'none' (no TV was picked)
    cast(state) { if (appHooks.cast) appHooks.cast(String(state)); },
    // "Stop watching" was tapped on the app's lasting notification
    bgStop() { if (appHooks.bgStop) appHooks.bgStop(); },
    // the app left the screen (another app is in front, or Monitor's screen was closed): a camera goes quiet at once
    away() { if (appHooks.away) appHooks.away(); },
    // the phone's own way out of full screen was used
    full(v) { if (appHooks.full) appHooks.full(v === true); },
    // Monitor's screen was closed in the app, which keeps this page ready for the next time: back to the first page,
    // so a camera stops and a line to a camera closes. (A camera that asks before it stops, a locked one above all,
    // stays: false.)
    close() { closeSheets(); if (!hashNow() && !shown) return true; if (guard || ((own.get('lock', null) || {}).on === true && myCam().used)) return false; depth = 0; try { history.replaceState(history.state, '', location.pathname + location.search); } catch (e) { location.hash = ''; } route(); try { scrollTo(0, 0); } catch (e) {} return true; }
  };

  (async () => {
    await setLang(pickLang());
    try { if ('serviceWorker' in navigator && location.protocol === 'https:') navigator.serviceWorker.register('sw.js').catch(() => {}); } catch (e) {}
    route();
  })();
})();
