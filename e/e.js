// The page that opens a KeyVane emergency kit (app.blokvane.com/e/#<id>.<key>). Someone made the kit for the person
// they trust, in KeyVane, for the day they can't open KeyVane any more. The key is after the #, so it never leaves this
// page; the kit is opened right here (../s/sdcrypt.js, kvem.js). Blokvane's server is asked whether the kit is there and
// ready, and for the locked kit itself once the proof (made from the key) matches and its owner has not checked in for
// the days they chose. Before that, the person with the link can only ask for it: the owner is told at once.
(function () {
  'use strict';
  // Blokvane's server. A test on this computer may name another one (window.BV_TEST), believed only on this computer.
  var LOCAL = /^(127\.0\.0\.1|localhost)$/.test(location.hostname || '');
  var TEST = LOCAL && window.BV_TEST && typeof window.BV_TEST === 'object' ? window.BV_TEST : null;
  var API = TEST && typeof TEST.api === 'string' ? TEST.api.replace(/\/$/, '') : 'https://blokvane.com';

  // the language: ?l=xx when given, else the browser's own when Blokvane has it, else English
  var LANGS = ['en', 'es', 'fr', 'ar', 'hi', 'bn', 'zh'];
  var lang = 'en';
  try {
    var asked = new URLSearchParams(location.search).get('l');
    var tries = [asked].concat(navigator.languages || [navigator.language || 'en']);
    for (var i = 0; i < tries.length; i++) { var c = String(tries[i] || '').slice(0, 2).toLowerCase(); if (LANGS.indexOf(c) >= 0) { lang = c; break; } }
  } catch (e) {}
  var W = EMWORDS[lang] || EMWORDS.en;
  document.documentElement.lang = lang;
  document.documentElement.dir = lang === 'ar' ? 'rtl' : 'ltr';
  function t(k, v) { var s = W[k] || EMWORDS.en[k] || k; if (v) Object.keys(v).forEach(function (x) { s = s.split('{' + x + '}').join(String(v[x])); }); return s; }
  function day(ms) {
    try { return new Intl.DateTimeFormat(lang === 'zh' ? 'zh-CN' : lang, { year: 'numeric', month: 'long', day: 'numeric' }).format(new Date(ms)); }
    catch (e) { return new Date(ms).toLocaleDateString(); }
  }
  function num(n) { try { return new Intl.NumberFormat(lang === 'zh' ? 'zh-CN' : lang).format(n); } catch (e) { return String(n); } }
  document.title = t('title');

  var app = document.getElementById('app');
  function el(tag, attrs, kids) {
    var e = document.createElement(tag);
    if (attrs) Object.keys(attrs).forEach(function (k) {
      if (k === 'text') e.textContent = attrs[k];
      else if (k === 'on') Object.keys(attrs.on).forEach(function (ev) { e.addEventListener(ev, attrs.on[ev]); });
      else if (attrs[k] !== null && attrs[k] !== undefined && attrs[k] !== false) e.setAttribute(k, attrs[k] === true ? '' : attrs[k]);
    });
    (kids || []).forEach(function (x) { if (x) e.appendChild(typeof x === 'string' ? document.createTextNode(x) : x); });
    return e;
  }
  var live = el('p', { class: 'live', role: 'status', 'aria-live': 'polite' });
  function card(kind, kids, wide) {
    var c = el('section', { class: 'card ' + (kind || '') }, kids);
    app.classList.toggle('wide', !!wide);
    app.replaceChildren(el('header', { class: 'top' }, [el('img', { src: '../s/keyvane.png', alt: '', width: '44', height: '44' }), el('span', { text: 'KeyVane' })]), c, live,
      el('footer', null, [el('p', { text: t('foot') }), el('a', { href: 'https://blokvane.com', rel: 'noopener', text: t('what') })]));
    return c;
  }
  function say(s) { live.textContent = ''; setTimeout(function () { live.textContent = s; }, 40); }

  function ask(path, body) {
    var ctl = typeof AbortController === 'function' ? new AbortController() : null;
    var timer = setTimeout(function () { if (ctl) ctl.abort(); }, 20000);
    return fetch(API + path, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body), credentials: 'omit', cache: 'no-store', referrerPolicy: 'no-referrer', signal: ctl ? ctl.signal : undefined })
      .then(function (r) { return r.json().then(function (d) { return { ok: r.ok, status: r.status, data: d && typeof d === 'object' ? d : {} }; }, function () { return { ok: false, status: r.status, data: {} }; }); })
      .then(function (x) { clearTimeout(timer); return x; }, function () { clearTimeout(timer); return { ok: false, status: 0, data: {} }; });
  }

  var link = KVEm.parse(location.hash), info = null, proofP = null;
  function proof() { if (!proofP) proofP = SDCrypt.proof(link.key, '', ''); return proofP; }
  function owner() { return (info && info.owner) || t('someone'); }

  function gone(title, sub) {
    card('gone', [el('div', { class: 'mark', 'aria-hidden': 'true', text: '✕' }), el('h1', { text: title }), el('p', { class: 'sub', text: sub })]);
    say(title);
  }
  function offline(retry) {
    var c = card('', [el('h1', { text: t('title') }), el('p', { class: 'sub bad', text: t('offline') })]);
    c.appendChild(el('button', { class: 'btn', type: 'button', text: t('again'), on: { click: retry } }));
    say(t('offline'));
  }

  function start() {
    if (!link) { gone(t('bad'), t('badSub')); return; }
    card('', [el('div', { class: 'spin', 'aria-hidden': 'true' })]);
    ask('/v1/emergency/look', { id: link.id }).then(function (r) {
      if (r.status === 404) { gone(t('gone'), t('goneSub')); return; }
      if (r.status === 429) { gone(t('title'), t('slow')); return; }
      if (!r.ok) { offline(start); return; }
      info = { owner: String(r.data.owner || '').slice(0, 80), days: +r.data.days || 0, ready: r.data.ready === true, asked: r.data.asked === true };
      if (info.ready) ready(); else waiting();
    });
  }

  // not open yet: what it is, when it opens, and asking for it
  function waiting() {
    var kids = [el('img', { class: 'seal', src: '../s/seal.svg', alt: '', width: '84', height: '84' }), el('h1', { text: t('from', { owner: owner() }) }),
      el('p', { class: 'sub', text: t('waitLead', { owner: owner(), days: num(info.days) }) }),
      el('ul', { class: 'facts' }, [el('li', { text: t('lockedFact') }), el('li', { text: t('mailFact') }), el('li', { text: t('keep') })])];
    var note = el('p', { class: 'hint', role: 'status' });
    if (info.asked) { note.textContent = t('askedBefore', { owner: owner() }); note.className = 'hint warn'; }
    var btn = el('button', { class: 'btn', type: 'button', text: t('ask') });
    var busy = false;
    btn.addEventListener('click', function () {
      if (busy) return;
      busy = true; btn.disabled = true; btn.textContent = t('asking');
      proof().then(function (p) { return ask('/v1/emergency/ask', { id: link.id, proof: p }); }).then(function (r) {
        busy = false;
        if (r.ok) {
          btn.remove();
          note.className = 'hint warn';
          note.textContent = r.data.again ? t('askedAgain', { owner: owner() }) : t('asked', { owner: owner() });
          say(note.textContent);
          return;
        }
        btn.disabled = false; btn.textContent = t('ask');
        if (r.status === 403) { gone(t('title'), t('wrong')); return; }
        if (r.status === 404) { gone(t('gone'), t('goneSub')); return; }
        note.className = 'hint bad';
        note.textContent = r.status === 429 ? t('slow') : t('offline');
      }, function () { busy = false; btn.disabled = false; btn.textContent = t('ask'); note.textContent = t('broken'); });
    });
    kids.push(el('div', { class: 'askbox' }, [btn, el('p', { class: 'hint small', text: t('askSub', { owner: owner() }) }), note]));
    card('wait', kids);
    say(t('from', { owner: owner() }));
  }

  // ready: one press opens it
  function ready() {
    var btn = el('button', { class: 'btn', type: 'button', text: t('open') });
    var err = el('p', { class: 'err', role: 'alert' });
    btn.addEventListener('click', function () { openKit(btn, err); });
    card('ready', [el('img', { class: 'seal open', src: '../s/seal.svg', alt: '', width: '84', height: '84' }), el('h1', { text: t('ready') }),
      el('p', { class: 'sub', text: t('readyLead', { owner: owner(), days: num(info.days) }) }), err, btn, el('p', { class: 'hint small', text: t('private') })]);
    btn.focus();
    say(t('ready'));
  }
  function openKit(btn, err) {
    btn.disabled = true; btn.textContent = t('opening'); err.textContent = '';
    proof().then(function (p) { return ask('/v1/emergency/open', { id: link.id, proof: p }); }).then(function (r) {
      if (r.ok) {
        return SDCrypt.open(link.key, '', '', r.data.iv, r.data.ct).then(function (text) {
          var k = KVEm.read(text);
          if (!k) throw new Error('bad');
          if (!k.owner && r.data.owner) k.owner = String(r.data.owner);
          showKit(k);
        }).catch(function () { gone(t('title'), t('broken')); });
      }
      btn.disabled = false; btn.textContent = t('open');
      if (r.status === 423) { info.ready = false; if (r.data.days) info.days = +r.data.days; waiting(); return; }
      if (r.status === 403) { gone(t('title'), t('wrong')); return; }
      if (r.status === 404) { gone(t('gone'), t('goneSub')); return; }
      err.textContent = r.status === 429 ? t('slow') : t('offline');
    });
  }

  // ---------- the kit, open ----------
  var SECRET = {};
  KVEm.SECRET.forEach(function (k) { SECRET[k] = 1; });
  function label(type, kind, key) {
    if (type === 'login') return t('l_' + key);
    if (type === 'card') return t('c_' + key);
    if (type === 'identity') return W['i_' + key] || EMWORDS.en['i_' + key] ? t('i_' + key) : t('f_' + key);
    return t('f_' + key);
  }
  function what(o) { return o.type === 'note' && o.kind ? t('k_' + o.kind) : t('t_' + o.type); }
  var COLORS = 8;
  function copyBtn(get) {
    var b = el('button', { class: 'mini', type: 'button', text: t('copy') });
    b.addEventListener('click', function () {
      var done = function () { b.textContent = t('copied'); b.classList.add('ok'); say(t('copied')); setTimeout(function () { b.textContent = t('copy'); b.classList.remove('ok'); }, 1800); };
      if (navigator.clipboard && navigator.clipboard.writeText) navigator.clipboard.writeText(get()).then(done, function () {});
    });
    return b;
  }
  var painters = [];   // (each hidden field: shown or hidden again; printing shows them all)
  function row(name, value, secret, isLink) {
    var v = el('span', { class: 'v' + (secret ? ' sec' : ''), dir: 'auto' });
    var shown = !secret;
    var paint = function () { v.textContent = shown ? value : '••••••••'; };
    paint();
    var acts = [];
    if (isLink) {
      var a = null;
      try { var u = new URL(value); if (u.protocol === 'https:' || u.protocol === 'http:') a = el('a', { href: u.href, target: '_blank', rel: 'noopener noreferrer', text: value }); } catch (e) {}
      if (!a && /^[a-z0-9.-]+\.[a-z]{2,}(\/.*)?$/i.test(value)) a = el('a', { href: 'https://' + value, target: '_blank', rel: 'noopener noreferrer', text: value });
      if (a) { v.textContent = ''; v.appendChild(a); }
    }
    if (secret) {
      var sh = el('button', { class: 'mini', type: 'button', text: t('show'), 'aria-pressed': 'false' });
      var set = function (on) { shown = on; paint(); sh.textContent = shown ? t('hide') : t('show'); sh.setAttribute('aria-pressed', String(shown)); };
      sh.addEventListener('click', function () { set(!shown); });
      painters.push(set);
      acts.push(sh);
    }
    acts.push(copyBtn(function () { return value; }));
    return el('div', { class: 'fr' }, [el('span', { class: 'fk', text: name }), v, el('span', { class: 'fx' }, acts)]);
  }
  function itemCard(o) {
    var rows = o.fields.map(function (p) { return row(label(o.type, o.kind, p[0]), p[1], !!SECRET[p[0]], p[0] === 'website'); });
    o.sites.forEach(function (s) { rows.push(row(t('site'), s, false, true)); });
    var name = o.name || what(o);
    // (the page may use no inline styles: each color is a class of its own, in e.css)
    var kids = [el('header', null, [el('span', { class: 'av c' + ((name.charCodeAt(0) || 0) % COLORS), text: (name.trim()[0] || '?').toUpperCase(), 'aria-hidden': 'true' }),
      el('span', { class: 'nm' }, [el('b', { text: name, dir: 'auto' }), el('small', { text: what(o) })])])];
    if (rows.length) kids.push(el('div', { class: 'rows' }, rows));
    if (o.notes.trim()) kids.push(el('div', { class: 'nt', dir: 'auto' }, [el('span', { class: 'fk', text: t('notes') }), el('p', { text: o.notes })]));
    var c = el('article', { class: 'it' }, kids);
    c.dataset.hay = [o.name, o.folder, what(o), o.sites.join(' '), (o.fields.filter(function (p) { return !SECRET[p[0]]; }).map(function (p) { return p[1]; })).join(' ')].join(' ').toLowerCase();
    return c;
  }
  function showKit(k) {
    painters = [];
    var who = k.owner || owner();
    var top = [el('h1', { text: t('kit', { owner: who }) }), el('p', { class: 'sub', text: (k.made ? t('made', { date: day(k.made) }) + ' ' : '') + t('count', { n: num(k.items.length) }) })];
    if (k.note.trim()) top.push(el('figure', { class: 'letter' }, [el('figcaption', { text: t('wrote', { owner: who }) }), el('blockquote', { text: k.note, dir: 'auto' })]));
    var save = el('button', { class: 'btn', type: 'button', text: t('save') });
    save.addEventListener('click', function () {
      var blob = new Blob([KVEm.csv(k, label)], { type: 'text/csv;charset=utf-8' });
      var a = el('a', { href: URL.createObjectURL(blob), download: 'keyvane-emergency-kit.csv' });
      document.body.appendChild(a); a.click(); setTimeout(function () { URL.revokeObjectURL(a.href); a.remove(); }, 4000);
    });
    var print = el('button', { class: 'btn ghost', type: 'button', text: t('print') });
    // (on paper, everything shows: it is printed to be kept)
    print.addEventListener('click', function () { painters.forEach(function (p) { p(true); }); try { window.print(); } catch (e) {} });
    top.push(el('div', { class: 'row tools' }, [save, print]), el('p', { class: 'hint small', text: t('saveSub') }));
    var list = el('div', { class: 'kit' });
    var search = null;
    if (k.items.length > 6) {
      search = el('input', { class: 'in find', type: 'search', placeholder: t('search'), 'aria-label': t('search'), autocomplete: 'off', spellcheck: 'false' });
      top.push(search);
    }
    var none = el('p', { class: 'hint none', text: t('none'), hidden: true });
    var groups = [], cur = null;
    k.items.forEach(function (o) {
      if (!cur || cur.folder !== o.folder) { cur = { folder: o.folder, head: el('h2', { class: 'fold', text: o.folder || t('noFolder'), dir: 'auto' }), cards: [] }; groups.push(cur); }
      cur.cards.push(itemCard(o));
    });
    groups.forEach(function (g) { list.appendChild(g.head); g.cards.forEach(function (c) { list.appendChild(c); }); });
    if (search) search.addEventListener('input', function () {
      var q = search.value.trim().toLowerCase(), any = false;
      groups.forEach(function (g) {
        var n = 0;
        g.cards.forEach(function (c) { var on = !q || c.dataset.hay.indexOf(q) >= 0; c.hidden = !on; if (on) n++; });
        g.head.hidden = !n; if (n) any = true;
      });
      none.hidden = any;
    });
    var careBox = el('div', { class: 'care' }, [el('b', { text: t('careTitle') }), el('p', { text: t('care', { owner: who }) })]);
    card('kitcard', top.concat([list, none, careBox]), true);
    say(t('kit', { owner: who }));
  }

  window.addEventListener('hashchange', function () { var l = KVEm.parse(location.hash); if (l) { link = l; proofP = null; start(); } });
  start();
})();
