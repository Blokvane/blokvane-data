// The page that opens a self-destructing message (app.blokvane.com/s/#<id>.<key>). The key is after the #, so it
// never leaves this page; the message is opened right here (sdcrypt.js). Blokvane's server is asked only whether the
// message is still there, and for the locked message itself once the proof (made from the key, and the passphrase
// when there is one) matches. Opening it uses up one of its opens; the last one deletes it.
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
  var W = SDWORDS[lang] || SDWORDS.en;
  document.documentElement.lang = lang;
  document.documentElement.dir = lang === 'ar' ? 'rtl' : 'ltr';
  function t(k, v) { var s = W[k] || SDWORDS.en[k] || k; if (v) Object.keys(v).forEach(function (x) { s = s.split('{' + x + '}').join(String(v[x])); }); return s; }
  function when(sec) {
    try { return new Intl.DateTimeFormat(lang === 'zh' ? 'zh-CN' : lang, { weekday: 'long', month: 'long', day: 'numeric', hour: 'numeric', minute: '2-digit' }).format(new Date(sec * 1000)); }
    catch (e) { return new Date(sec * 1000).toLocaleString(); }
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
  function card(kind, kids) {
    var c = el('section', { class: 'card ' + (kind || '') }, kids);
    app.replaceChildren(el('header', { class: 'top' }, [el('img', { src: 'keyvane.png', alt: '', width: '44', height: '44' }), el('span', { text: 'KeyVane' })]), c, live,
      el('footer', null, [el('p', { text: t('foot') }), el('a', { href: 'https://blokvane.com', rel: 'noopener', text: t('what') })]));
    return c;
  }
  function say(s) { live.textContent = ''; setTimeout(function () { live.textContent = s; }, 40); }

  function ask(path, body) {
    var ctl = typeof AbortController === 'function' ? new AbortController() : null;
    var timer = setTimeout(function () { if (ctl) ctl.abort(); }, 15000);
    return fetch(API + path, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body), credentials: 'omit', cache: 'no-store', referrerPolicy: 'no-referrer', signal: ctl ? ctl.signal : undefined })
      .then(function (r) { return r.json().then(function (d) { return { ok: r.ok, status: r.status, data: d && typeof d === 'object' ? d : {} }; }, function () { return { ok: false, status: r.status, data: {} }; }); })
      .then(function (x) { clearTimeout(timer); return x; }, function () { clearTimeout(timer); return { ok: false, status: 0, data: {} }; });
  }

  var link = SDCrypt.parse(location.hash);
  // (once the message is shown, its key leaves the address bar and this tab's history)
  function forgetKey() { try { history.replaceState(null, '', location.pathname + location.search); } catch (e) {} }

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
    ask('/v1/secret/look', { id: link.id }).then(function (r) {
      if (r.status === 404) { forgetKey(); gone(t('gone'), t('goneSub')); return; }
      if (r.status === 429) { gone(t('title'), t('slow')); return; }
      if (!r.ok) { offline(start); return; }
      ready(r.data);
    });
  }

  function ready(info) {
    var left = Math.max(0, +info.views_left || 0), until = +info.expires_at || 0, needs = info.pass === true;
    var kids = [el('img', { class: 'seal', src: 'seal.svg', alt: '', width: '84', height: '84' }), el('h1', { text: t('title') }), el('p', { class: 'sub', text: t('lead') })];
    var facts = el('ul', { class: 'facts' }, [
      el('li', { text: left === 1 ? t('once') : t('left', { n: num(left) }) }),
      until ? el('li', { text: t('until', { date: when(until) }) }) : null
    ]);
    kids.push(facts);
    var pass = null, err = el('p', { class: 'err', role: 'alert' });
    if (needs) {
      pass = el('input', { id: 'pass', class: 'in', type: 'password', autocomplete: 'off', autocapitalize: 'off', spellcheck: 'false', maxlength: '200' });
      kids.push(el('label', { for: 'pass', class: 'lbl', text: t('pass') }), pass, el('p', { class: 'hint', text: t('passHelp') }));
    }
    var btn = el('button', { class: 'btn', type: 'submit', text: t('show') });
    kids.push(err, btn, el('p', { class: 'hint small', text: t('warn') }));
    var form = el('form', { class: 'go', novalidate: true }, kids);
    card('', [form]);
    if (pass) pass.focus();
    var busy = false;
    form.addEventListener('submit', function (e) {
      e.preventDefault();
      if (busy) return;
      var p = pass ? pass.value : '';
      if (needs && !p) { err.textContent = t('needPass'); pass.focus(); return; }
      busy = true; btn.disabled = true; btn.textContent = t('opening'); err.textContent = '';
      var salt = needs ? String(info.salt || '') : '';
      SDCrypt.proof(link.key, p, salt).then(function (proof) {
        return ask('/v1/secret/open', { id: link.id, proof: proof }).then(function (r) {
          if (r.ok) {
            return SDCrypt.open(link.key, p, salt, r.data.iv, r.data.ct).then(function (text) { shown(text, r.data, proof); }, function () { forgetKey(); gone(t('title'), t('broken')); });
          }
          busy = false; btn.disabled = false; btn.textContent = t('show');
          if (r.status === 403 && r.data.error === 'wrong') { err.textContent = t('wrong', { n: num(+r.data.tries_left || 0) }); if (pass) { pass.select(); pass.focus(); } say(err.textContent); return; }
          if (r.status === 410) { forgetKey(); gone(t('gone'), t('goneTries')); return; }
          if (r.status === 404) { forgetKey(); gone(t('gone'), t('goneSub')); return; }
          err.textContent = r.status === 429 ? t('slow') : t('offline');
        });
      }, function () { busy = false; btn.disabled = false; btn.textContent = t('show'); err.textContent = t('broken'); });
    });
  }

  function shown(text, info, proof) {
    forgetKey();
    var left = Math.max(0, +info.views_left || 0);
    var box = el('div', { class: 'msg', tabindex: '0', 'aria-label': t('msg') });
    box.textContent = text;
    var copy = el('button', { class: 'btn', type: 'button', text: t('copy') });
    copy.addEventListener('click', function () {
      var done = function () { copy.textContent = t('copied'); copy.classList.add('ok'); say(t('copied')); setTimeout(function () { copy.textContent = t('copy'); copy.classList.remove('ok'); }, 2200); };
      if (navigator.clipboard && navigator.clipboard.writeText) navigator.clipboard.writeText(text).then(done, function () { selectAll(box); });
      else selectAll(box);
    });
    var kids = [el('h1', { text: t('msg') }), box, el('div', { class: 'row' }, [copy])];
    if (left > 0) {
      var del = el('button', { class: 'btn ghost', type: 'button', text: t('del') });
      var note = el('p', { class: 'hint', text: t('more', { date: when(+info.expires_at || 0), n: num(left) }) });
      del.addEventListener('click', function () {
        del.disabled = true;
        ask('/v1/secret/drop', { id: link.id, proof: proof }).then(function (r) {
          if (r.ok) { del.remove(); note.textContent = t('deleted'); say(t('deleted')); }
          else { del.disabled = false; note.textContent = t('offline'); }
        });
      });
      kids[2].appendChild(del);
      kids.push(note);
    } else kids.push(el('p', { class: 'hint warn', text: t('last') }));
    card('open', kids);
    box.focus();
    say(t('msg'));
  }
  function selectAll(node) { try { var r = document.createRange(); r.selectNodeContents(node); var s = getSelection(); s.removeAllRanges(); s.addRange(r); } catch (e) {} }

  window.addEventListener('hashchange', function () { var l = SDCrypt.parse(location.hash); if (l) { link = l; start(); } });
  start();
})();
