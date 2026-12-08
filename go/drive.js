// Blokvane on the phone: signing in to Google Drive for "newer slideshows from your Drive" (tvdrive.js), and the way
// back from Microsoft's sign-in for OneDrive (the app keeps the person's passwords there when they choose it). Also
// the way to Google Drive for KeyVane on the web (blokvane.com/kv), which reads the person's vault there, and for the
// Slideshow Studio on the website (blokvane.com/studio), which keeps the person's slideshows there.
// Google does not allow its sign-in inside an app's own pages, so the Blokvane app opens this page in the phone's
// browser. It sends the person to Google's own page, where they allow Blokvane to reach its own hidden folder in
// their Drive and nothing else. Google hands back a permission that lasts an hour; this page hands it to the
// Blokvane app, and only to that app (the link names it), then has nothing left: it keeps nothing and sends nothing
// anywhere else. The app checks the number it made up for this sign-in (state), so a made-up link is never believed.
(function () {
  'use strict';
  // Blokvane's public app id at Google (the same as the extension's lib/cloud-config.js; not a secret)
  var CLIENT = '665437214-n4t902s0g6qe2jcujdvfbpinvcbjps18.apps.googleusercontent.com';
  var HERE = location.origin + location.pathname;
  // KeyVane on the web and the Slideshow Studio on the website, the only other places this page ever hands a permission to
  var WEB_KV = 'https://blokvane.com/kv', WEB_SV = 'https://blokvane.com/studio';
  // Blokvane's extension on a computer signs in to Google through this page too (Google then names blokvane.com on its
  // own page, and sends people back only here). These are Blokvane's own copies of the extension, the only ones this
  // page ever hands an answer to: the Chrome Web Store's, the one Blokvane is tried out with before a release, and
  // the one in Microsoft Edge Add-ons.
  var EXT = ['cfocimpgajfghdpcehioknmnckhmjfhi', 'dopbblaabmhlajfoaiegijimbnogmmje', 'babaanicmancgfomocdojomakpncbcia'];
  var $ = function (id) { return document.getElementById(id); };
  // (the few words of this page in the phone's own language; English when it is another one)
  var W = {
    es: ['Un momento...', 'Volver a Blokvane', 'OneDrive no se conectó', 'Vuelve a Blokvane e inténtalo de nuevo.', 'OneDrive está conectado', 'Toca el botón para volver a Blokvane.', 'Abriendo Google...', 'Google Drive no se conectó', 'Aquí no hay nada que hacer', 'Abre esto desde Blokvane.', 'Google Drive está conectado', 'Volviendo a KeyVane...'],
    fr: ['Un instant...', 'Retour à Blokvane', 'OneDrive n’a pas été connecté', 'Retournez dans Blokvane et réessayez.', 'OneDrive est connecté', 'Touchez le bouton pour revenir à Blokvane.', 'Ouverture de Google...', 'Google Drive n’a pas été connecté', 'Rien à faire ici', 'Ouvrez ceci depuis Blokvane.', 'Google Drive est connecté', 'Retour à KeyVane...'],
    ar: ['لحظة...', 'العودة إلى Blokvane', 'لم يتم ربط OneDrive', 'ارجع إلى Blokvane وحاول مرة أخرى.', 'تم ربط OneDrive', 'اضغط الزر للعودة إلى Blokvane.', 'جارٍ فتح Google...', 'لم يتم ربط Google Drive', 'لا شيء لتفعله هنا', 'افتح هذا من Blokvane.', 'تم ربط Google Drive', 'العودة إلى KeyVane...'],
    hi: ['एक पल...', 'Blokvane पर वापस जाएँ', 'OneDrive नहीं जुड़ा', 'Blokvane पर वापस जाएँ और फिर से कोशिश करें।', 'OneDrive जुड़ गया है', 'Blokvane पर वापस जाने के लिए बटन पर टैप करें।', 'Google खुल रहा है...', 'Google Drive नहीं जुड़ा', 'यहाँ करने को कुछ नहीं है', 'इसे Blokvane से खोलें।', 'Google Drive जुड़ गया है', 'KeyVane पर वापस जा रहे हैं...'],
    bn: ['এক মুহূর্ত...', 'Blokvane-এ ফিরে যান', 'OneDrive যুক্ত হয়নি', 'Blokvane-এ ফিরে গিয়ে আবার চেষ্টা করুন।', 'OneDrive যুক্ত হয়েছে', 'Blokvane-এ ফিরে যেতে বোতামটি ট্যাপ করুন।', 'Google খোলা হচ্ছে...', 'Google Drive যুক্ত হয়নি', 'এখানে করার কিছু নেই', 'এটি Blokvane থেকে খুলুন।', 'Google Drive যুক্ত হয়েছে', 'KeyVane-এ ফিরে যাওয়া হচ্ছে...'],
    zh: ['请稍候...', '返回 Blokvane', 'OneDrive 未连接', '请返回 Blokvane 再试一次。', 'OneDrive 已连接', '点按按钮返回 Blokvane。', '正在打开 Google...', 'Google Drive 未连接', '这里没有要做的事', '请从 Blokvane 打开这个页面。', 'Google Drive 已连接', '正在返回 KeyVane...']
  };
  var EN = ['One moment...', 'Back to Blokvane', 'OneDrive was not connected', 'Go back to Blokvane and try again.', 'OneDrive is connected', 'Tap the button to go back to Blokvane.', 'Opening Google...', 'Google Drive was not connected', 'Nothing to do here', 'Open this from Blokvane.', 'Google Drive is connected', 'Back to KeyVane...'];
  var lang = String((navigator.languages && navigator.languages[0]) || navigator.language || 'en').toLowerCase().slice(0, 2);
  var T = function (s) { var i = EN.indexOf(s), w = W[lang]; return w && i >= 0 ? w[i] : s; };
  if (W[lang]) { document.documentElement.lang = lang; if (lang === 'ar') document.documentElement.dir = 'rtl'; }
  var say = function (t, p) { $('t').textContent = T(t); $('p').textContent = p ? T(p) : ''; };
  say('One moment...');
  $('go').textContent = T('Back to Blokvane');
  var okState = function (s) { return typeof s === 'string' && /^[0-9a-f]{16,64}$/.test(s); };
  // (the Blokvane app on an iPhone or iPad takes its own blokvane:// link: Apple's sign-in window hands it straight back
  // to the app. Android's link names the app, so only Blokvane can take it.)
  var IOS = /iPhone|iPad|iPod/.test(navigator.userAgent) || (/Macintosh/.test(navigator.userAgent) && navigator.maxTouchPoints > 1);
  var h = location.hash.slice(1), search = new URLSearchParams(location.search);
  try { history.replaceState(null, '', location.pathname); } catch (e) {}
  // 0. back from Microsoft's sign-in for OneDrive (the app opened it, with a number it made up and a secret only the
  //    app has, so the code that comes back is no use to anyone else): hand the code to the Blokvane app, and only to it
  if (search.has('state') && (search.has('code') || search.has('error'))) {
    var ms = search.get('state') || '', code = search.get('code') || '';
    if (search.get('error') || !okState(ms) || ms.length !== 32 || !/^[A-Za-z0-9._~*!-]{10,4096}$/.test(code)) { say('OneDrive was not connected', 'Go back to Blokvane and try again.'); return; }
    var back = IOS ? 'blokvane://onedrive?state=' + ms + '&code=' + encodeURIComponent(code)
      : 'intent://onedrive?state=' + ms + '&code=' + encodeURIComponent(code) + '#Intent;scheme=blokvane;package=com.blokvane.app;end';
    say('OneDrive is connected', 'Tap the button to go back to Blokvane.');
    $('go').href = back;
    $('go').hidden = false;
    setTimeout(function () { try { location.href = back; } catch (e) {} }, 300);
    return;
  }
  // 1. from the app, from KeyVane on the web (blokvane.com/kv, with #kv.<number>) or from the Studio on the website
  //    (blokvane.com/studio, with #sv.<number>): off to Google
  var m = /^(go|kv|sv)\.([0-9a-f]{16,64})$/.exec(h);
  if (m) {
    try { sessionStorage.setItem('bvdrive:state', m[2]); sessionStorage.setItem('bvdrive:to', m[1]); } catch (e) {}
    say('Opening Google...');
    location.replace('https://accounts.google.com/o/oauth2/v2/auth?' + new URLSearchParams({ client_id: CLIENT, redirect_uri: HERE, response_type: 'token',
      scope: 'https://www.googleapis.com/auth/drive.appdata', state: m[2], prompt: 'select_account' }));
    return;
  }
  // 2. back from Google: hand the permission to the Blokvane app
  var q = new URLSearchParams(h), want = '', to = '';
  try { want = sessionStorage.getItem('bvdrive:state') || ''; to = sessionStorage.getItem('bvdrive:to') || ''; sessionStorage.removeItem('bvdrive:state'); sessionStorage.removeItem('bvdrive:to'); } catch (e) {}
  var token = q.get('access_token') || '', state = q.get('state') || '';
  // 2a. back from Google for Blokvane's extension (its sign-in window asked Google itself, with a number of its own
  //     that begins with x and the copy's id): hand Google's answer, a yes or a no, to that copy and only to it. The
  //     address it goes to opens nothing in a browser: only that copy's own sign-in window can take it, and the
  //     extension believes it only with the number it made up.
  var X = /^x([a-p]{32})([0-9a-f]{32})$/.exec(state);
  if (X) {
    var out = new URLSearchParams(), err = q.get('error') || '';
    if (EXT.indexOf(X[1]) < 0) { say('Nothing to do here', 'Open this from Blokvane.'); return; }
    if (err) out.set('error', /^[a-z_]{1,40}$/.test(err) ? err : 'error');
    else if (token && /^[A-Za-z0-9._~+\/=-]{20,4096}$/.test(token)) { out.set('access_token', token); out.set('expires_in', String(Math.max(60, Math.min(3600, +q.get('expires_in') || 3600)))); }
    else { say('Nothing to do here', 'Open this from Blokvane.'); return; }
    out.set('state', state);
    say(err ? 'Google Drive was not connected' : 'Google Drive is connected', 'One moment...');
    location.replace('https://' + X[1] + '.chromiumapp.org/sync#' + out.toString());
    return;
  }
  if (q.get('error')) { say('Google Drive was not connected', 'Go back to Blokvane and try again.'); return; }
  if (!token || !/^[A-Za-z0-9._~+\/=-]{20,4096}$/.test(token) || !okState(state) || state !== want) { say('Nothing to do here', 'Open this from Blokvane.'); return; }
  var exp = Math.max(60, Math.min(3600, +q.get('expires_in') || 3600));
  // (KeyVane on the web: the permission goes back to that one page, in the part of its address that never reaches a
  // server; the page believes it only with the number it made up for this sign-in, in this same tab)
  if (to === 'kv' || to === 'sv') {
    say('Google Drive is connected', to === 'kv' ? 'Back to KeyVane...' : 'One moment...');
    location.replace((to === 'kv' ? WEB_KV : WEB_SV) + '#g.' + state + '.' + exp + '.' + encodeURIComponent(token));
    return;
  }
  // (the permission is in the link's own address too: some browsers drop a link's extras)
  var link = IOS ? 'blokvane://sync?state=' + state + '&exp=' + exp + '&t=' + encodeURIComponent(token)
    : 'intent://sync?state=' + state + '&exp=' + exp + '&t=' + encodeURIComponent(token) + '#Intent;scheme=blokvane;package=com.blokvane.app;S.token=' + encodeURIComponent(token) + ';S.exp=' + exp + ';end';
  say('Google Drive is connected', 'Tap the button to go back to Blokvane.');
  $('go').href = link;
  $('go').hidden = false;
  // (most phones go back by themselves; the button is there for the ones that ask for a tap)
  setTimeout(function () { try { location.href = link; } catch (e) {} }, 300);
})();
