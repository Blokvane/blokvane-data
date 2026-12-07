// The page of an invitation to a shared KeyVane folder (app.blokvane.com/f/#<folder>.<person>.<secret>). Someone shares
// a folder of their KeyVane with the person who got this link (family sharing). The secret is after the #, so it never
// leaves this device, and this page asks nobody anything. On a computer with Blokvane, KeyVane takes the link from
// here by itself and this page is never seen; everywhere else it says what to do, and lets the link be copied.
(function () {
  'use strict';
  // the language: ?l=xx when given, else the browser's own when Blokvane has it, else English
  var LANGS = ['en', 'es', 'fr', 'ar', 'hi', 'bn', 'zh'];
  var lang = 'en';
  try {
    var asked = new URLSearchParams(location.search).get('l');
    var tries = [asked].concat(navigator.languages || [navigator.language || 'en']);
    for (var i = 0; i < tries.length; i++) { var c = String(tries[i] || '').slice(0, 2).toLowerCase(); if (LANGS.indexOf(c) >= 0) { lang = c; break; } }
  } catch (e) {}
  var W = FWORDS[lang] || FWORDS.en;
  document.documentElement.lang = lang;
  document.documentElement.dir = lang === 'ar' ? 'rtl' : 'ltr';
  function t(k) { return W[k] || FWORDS.en[k] || k; }
  document.title = t('title');

  var app = document.getElementById('app');
  function el(tag, attrs, kids) {
    var e = document.createElement(tag);
    if (attrs) Object.keys(attrs).forEach(function (k) {
      if (k === 'text') e.textContent = attrs[k];
      else if (attrs[k] !== null && attrs[k] !== undefined && attrs[k] !== false) e.setAttribute(k, attrs[k] === true ? '' : attrs[k]);
    });
    (kids || []).forEach(function (x) { if (x) e.appendChild(typeof x === 'string' ? document.createTextNode(x) : x); });
    return e;
  }
  var live = el('p', { class: 'live', role: 'status', 'aria-live': 'polite' });
  function card(kind, kids) {
    app.replaceChildren(el('header', { class: 'top' }, [el('img', { src: '../s/keyvane.png', alt: '', width: '44', height: '44' }), el('span', { text: 'KeyVane' })]),
      el('section', { class: 'card ' + (kind || '') }, kids), live,
      el('footer', null, [el('p', { text: t('foot') }), el('a', { href: 'https://blokvane.com', rel: 'noopener', text: t('what') })]));
  }
  function say(s) { live.textContent = ''; setTimeout(function () { live.textContent = s; }, 40); }

  // a whole link: the folder, the person, the secret
  var ok = /^#[A-Za-z0-9_-]{22}\.[A-Za-z0-9_-]{22}\.[A-Za-z0-9_-]{43}$/.test(location.hash || '');
  function draw() {
    if (!ok) {
      card('gone', [el('div', { class: 'mark', 'aria-hidden': 'true', text: '✕' }), el('h1', { text: t('bad') }), el('p', { class: 'sub', text: t('badSub') })]);
      return;
    }
    var copy = el('button', { class: 'btn', type: 'button', text: t('copy') });
    copy.addEventListener('click', function () {
      var link = 'https://app.blokvane.com/f/' + location.hash;
      var done = function () { copy.textContent = t('copied'); say(t('copied')); setTimeout(function () { copy.textContent = t('copy'); }, 2500); };
      try { navigator.clipboard.writeText(link).then(done, function () {}); } catch (e) {}
    });
    card('', [el('img', { class: 'seal', src: '../s/seal.svg', alt: '', width: '84', height: '84' }), el('h1', { text: t('h1') }), el('p', { class: 'sub', text: t('lead') }),
      el('ol', { class: 'steps' }, [el('li', { text: t('step1') }), el('li', { text: t('step2') }), el('li', { text: t('step3') })]),
      el('div', { class: 'row' }, [copy, el('a', { class: 'btn ghost', href: 'https://blokvane.com', rel: 'noopener', text: t('get') })]),
      el('p', { class: 'hint small safe', text: t('safe') })]);
  }
  draw();
  window.addEventListener('hashchange', function () { ok = /^#[A-Za-z0-9_-]{22}\.[A-Za-z0-9_-]{22}\.[A-Za-z0-9_-]{43}$/.test(location.hash || ''); draw(); });
})();
