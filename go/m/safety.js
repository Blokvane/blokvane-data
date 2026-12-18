// Blokvane on your phone: Scam alerts. When Blokvane stops a scam on the computer (a site on its list, or a page the
// Scam & Phishing Detector stopped), the computer tells this phone the site's name and nothing else (bg-live2.js,
// bvSafetySeen). They are kept on this phone for 30 days, here. And "check a link on the computer": a link copied on
// this phone opens in ScamVane there, with the computer's own checks and lists.
(() => {
  const { el, view, btn, toast, input, store } = GO;
  const KEEP = 30 * 86400000;
  const key = pc => 'safety:' + pc.cid;
  // the alerts this phone kept for that computer, newest first, never older than 30 days
  function list(pc) {
    const t = Date.now();
    const a = store.get(key(pc), []);
    return (Array.isArray(a) ? a : []).filter(x => x && typeof x.host === 'string' && typeof x.at === 'number' && t - x.at < KEEP && x.at <= t + 60000);
  }
  function add(pc, d) {
    const host = String(d && d.host || '').toLowerCase();
    if (!/^[a-z0-9.-]{1,253}$/.test(host) || !host.includes('.')) return null;
    const x = { host, kind: d.kind === 'site' ? 'site' : 'page', at: typeof d.at === 'number' && isFinite(d.at) ? Math.min(d.at, Date.now()) : Date.now(), from: String(d.from || '').slice(0, 30) };
    const a = list(pc).filter(y => y.host !== x.host);
    a.unshift(x);
    store.set(key(pc), a.slice(0, 50));
    return x;
  }
  const ago = t => {
    const m = Math.max(0, Math.round((Date.now() - t) / 60000));
    if (m < 1) return 'just now';
    if (m < 60) return m + ' min ago';
    const h = Math.round(m / 60);
    if (h < 24) return h + ' h ago';
    const d = Math.round(h / 24);
    return d === 1 ? 'yesterday' : d + ' days ago';
  };

  function open(id, pc, back) {
    const v = view('Scam alerts', { back, tint: 'rose', live: true });
    // check a link on the computer
    const c = el('div', 'card', v.body);
    el('h2', '', c, 'Check a link on ' + pc.name);
    el('p', '', c, 'Got a link you\'re not sure about? Paste it here: ScamVane opens on the computer with it and checks it there.');
    const i = input({ placeholder: 'https://...', max: 2000, mode: 'url' });
    c.appendChild(i);
    btn('Check it on ' + pc.name, { kind: 'primary', full: true, icon: 'send' }, c, async () => {
      const u = i.value.trim();
      if (!/^https?:\/\/\S+$/i.test(u)) { toast('Paste the whole link, starting with https://', 'bad'); return; }
      await pc.ask('safetyCheck', { url: u }, { timeout: 15000 });
      toast('ScamVane opened on ' + pc.name + ' with this link.', 'ok');
      i.value = '';
    }).style.marginTop = '10px';
    // what the computer stopped
    const box = el('div', 'card', v.body);
    el('h2', '', box, 'Stopped on ' + pc.name);
    const items = list(pc);
    if (!items.length) el('p', 'muted', box, 'Nothing lately. When Blokvane stops a scam site on the computer, it shows here too, so you know not to open it on this phone either.');
    for (const x of items) {
      const it = el('div', 'item', box);
      it.style.marginTop = '8px';
      it.appendChild(GO.icon('shield'));
      const t = el('div', 't', it);
      el('b', '', t, x.host);
      el('small', '', t, (x.kind === 'site' ? 'A site on Blokvane\'s list of scam sites' : 'A scam page the Scam & Phishing Detector stopped') + ', ' + ago(x.at));
    }
    el('p', 'muted', v.body, 'Only the site\'s name comes to this phone, never the page. The list stays on this phone for 30 days. You can turn these alerts off on the computer: Blokvane, Connect, Your phone, What it can do.');
  }
  GO.def('safety', { open, add, list });
})();
