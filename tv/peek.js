// Blokvane Screens, inside the Blokvane app for Android: a small look at what one TV screen plays.
//
// The app's TV screens page shows this page in a little window, with the screen's id after the #. It plays the real
// slideshow with the real player, from the copy of the TV screens this phone keeps (go/tvpack.js keeps it in this
// browser's own storage: the player, each screen's file, the pictures and videos). The files are handed to the same
// helper a TV uses (sw.js), in a box of this look's own. Nothing is fetched from anywhere and nothing is told to
// anyone: a phone with no copy shows nothing here, and the app keeps its drawing of the slide.
// The app is told 'play' when the slideshow is on, 'none' when there is nothing to play (BvPeek).
(function () {
  'use strict';
  const ROOT = 'https://bv.invalid/', BIG = 40 * 1024 * 1024;
  const frame = document.getElementById('player');
  const tell = m => { try { if (window.BvPeek && BvPeek.postMessage) BvPeek.postMessage(m); } catch (e) {} };
  const id = location.hash.slice(1);
  const okPath = p => typeof p === 'string' && /^[A-Za-z0-9_][A-Za-z0-9_.-]{0,95}(\/[A-Za-z0-9_][A-Za-z0-9_.-]{0,95}){0,5}$/.test(p) && !p.includes('..');
  if (!/^[A-Za-z0-9_-]{1,40}$/.test(id) || !window.caches || !navigator.serviceWorker || !window.crypto || !crypto.subtle) { tell('none'); return; }
  let ns = '', have = {}, started = false, busy = false, v = 0;
  const keyOf = p => new URL('/__bvtv/' + ns + '/' + p, location.origin).href;
  async function toSw(m) { const reg = await navigator.serviceWorker.ready; const sw = reg.active || navigator.serviceWorker.controller; if (sw) sw.postMessage(m); }

  // the copy, handed to the helper: only what changed since the last look
  async function once() {
    if (busy) return;
    busy = true;
    try {
      const src = await caches.open('bv-anywhere');
      const r = await src.match(ROOT + 'index.json');
      const ix = r ? await r.json().catch(() => null) : null;
      const sc = ix && ix.player && ix.player.files && ix.screens && ix.screens[id];
      if (!sc) { if (!started) tell('none'); return; }
      // (the same list a TV is given: the player, this screen's file, its pictures and videos)
      const files = {};
      for (const [p, x] of Object.entries(ix.player.files)) if (okPath(p)) files[p] = [+x[0] || 0, 'p' + ix.player.hash, 'p/' + p];
      files['d/state.json'] = [+sc.size || 0, String(sc.etag || ''), 's/' + id + '.json'];
      for (const name of sc.media || []) { const x = ix.media && ix.media[name]; if (x && okPath('m/' + name) && +x[0] <= BIG) files['m/' + name] = [+x[0] || 0, name + ':' + x[0], 'm/' + name]; }
      const dst = await caches.open('bvtv-' + ns);
      let changed = false;
      for (const [p, [, tag, where]] of Object.entries(files)) {
        if (have[p] === tag && await dst.match(keyOf(p))) continue;
        const f = await src.match(ROOT + where);
        if (!f) { if (p.startsWith('m/')) continue; if (!started) tell('none'); return; }
        const blob = await f.blob();
        await dst.put(keyOf(p), new Response(blob, { headers: { 'Content-Type': f.headers.get('Content-Type') || blob.type || 'application/octet-stream', 'X-BV-Etag': tag } }));
        have[p] = tag; changed = true;
      }
      for (const p of Object.keys(have)) if (!files[p]) { delete have[p]; await dst.delete(keyOf(p)).catch(() => {}); changed = true; }
      if (changed || !started) {
        v = Date.now();
        await dst.put(keyOf('__man.json'), new Response(JSON.stringify({ v, code: sc.code || '', files: Object.fromEntries(Object.entries(files).map(([p, x]) => [p, [x[0], x[1]]])) }), { headers: { 'Content-Type': 'application/json' } }));
        await toSw({ op: 'v', ns, v });
      }
      if (!started) {
        started = true;
        frame.addEventListener('load', () => setTimeout(() => tell('play'), 700), { once: true });
        frame.src = new URL('run/' + ns + '/' + encodeURIComponent(sc.code || 'tv'), new URL('./', location.href)).href;
        frame.hidden = false;
      }
    } catch (e) { if (!started) tell('none'); }
    finally { busy = false; }
  }

  // the helper's questions: what plays is told to nobody here, and a website a TV can't read directly is not read
  navigator.serviceWorker.addEventListener('message', e => {
    const m = e.data;
    if (m && m.ns === ns && m.op === 'proxy' && e.ports && e.ports[0]) e.ports[0].postMessage({ status: 503 });
  });
  try { navigator.serviceWorker.startMessages(); } catch (e) {}

  (async () => {
    const d = new Uint8Array(await crypto.subtle.digest('SHA-256', new TextEncoder().encode('bvpeek:' + id)));
    ns = [...d.subarray(0, 8)].map(b => b.toString(16).padStart(2, '0')).join('');
    await navigator.serviceWorker.register('sw.js', { scope: './' });
    await navigator.serviceWorker.ready;
    // (what an earlier look left: its list, so only what changed is handed over; looks at screens that are gone are let go)
    try { const r = await (await caches.open('bvtv-' + ns)).match(keyOf('__man.json')); const man = r ? await r.json() : null; if (man && man.files) for (const [p, x] of Object.entries(man.files)) have[p] = String(x[1] || ''); } catch (e) {}
    try {
      const list = JSON.parse(localStorage.getItem('bvpeek:boxes') || '{}'), ix = await (await (await caches.open('bv-anywhere')).match(ROOT + 'index.json')).json();
      for (const [sid, box] of Object.entries(list)) if (!(ix.screens && ix.screens[sid]) && /^[0-9a-f]{16}$/.test(box)) { await caches.delete('bvtv-' + box); delete list[sid]; }
      list[id] = ns;
      localStorage.setItem('bvpeek:boxes', JSON.stringify(list));
    } catch (e) {}
    await once();
    setInterval(once, 6000);
  })().catch(() => tell('none'));
})();
