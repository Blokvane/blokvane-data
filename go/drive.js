// Blokvane on the phone: signing in to Google Drive for "newer slideshows from your Drive" (tvdrive.js).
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
  var $ = function (id) { return document.getElementById(id); };
  var say = function (t, p) { $('t').textContent = t; $('p').textContent = p || ''; };
  var okState = function (s) { return typeof s === 'string' && /^[0-9a-f]{16,64}$/.test(s); };
  var h = location.hash.slice(1);
  try { history.replaceState(null, '', location.pathname); } catch (e) {}
  // 1. from the app: off to Google
  var m = /^go\.([0-9a-f]{16,64})$/.exec(h);
  if (m) {
    try { sessionStorage.setItem('bvdrive:state', m[1]); } catch (e) {}
    say('Opening Google...');
    location.replace('https://accounts.google.com/o/oauth2/v2/auth?' + new URLSearchParams({ client_id: CLIENT, redirect_uri: HERE, response_type: 'token',
      scope: 'https://www.googleapis.com/auth/drive.appdata', state: m[1], prompt: 'select_account' }));
    return;
  }
  // 2. back from Google: hand the permission to the Blokvane app
  var q = new URLSearchParams(h), want = '';
  try { want = sessionStorage.getItem('bvdrive:state') || ''; sessionStorage.removeItem('bvdrive:state'); } catch (e) {}
  var token = q.get('access_token') || '', state = q.get('state') || '';
  if (q.get('error')) { say('Google Drive was not connected', 'Go back to Blokvane and try again.'); return; }
  if (!token || !/^[A-Za-z0-9._~+\/=-]{20,4096}$/.test(token) || !okState(state) || state !== want) { say('Nothing to do here', 'Open this from the Blokvane app: TV screens, then "Get newer slideshows from Google Drive".'); return; }
  var exp = Math.max(60, Math.min(3600, +q.get('expires_in') || 3600));
  // (the permission is in the link's own address too: some browsers drop a link's extras)
  var link = 'intent://sync?state=' + state + '&exp=' + exp + '&t=' + encodeURIComponent(token) + '#Intent;scheme=blokvane;package=com.blokvane.app;S.token=' + encodeURIComponent(token) + ';S.exp=' + exp + ';end';
  say('Google Drive is connected', 'Tap the button to go back to Blokvane.');
  $('go').href = link;
  $('go').hidden = false;
  // (most phones go back by themselves; the button is there for the ones that ask for a tap)
  setTimeout(function () { try { location.href = link; } catch (e) {} }, 300);
})();
