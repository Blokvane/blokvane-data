// Blokvane on your phone: your paired computer's home screen. One big tile for each thing this phone may do there
// (the computer says which). Tapping a tile opens its page (m/remote.js, m/send.js, m/family.js, m/party.js). The "?"
// at the top says what every tile does, in plain words.
GO.def('home', (pair) => {
  const { el, icon, view, btn, toast, buzz, sheet, store } = GO;
  if (!pair) { location.hash = ''; GO.route(); return; }
  const pc = GO.computer(pair);
  // (the computer stays connected while this phone's own pages are open, like its license: only when this computer's
  // page is the one showing may something the computer says draw it again)
  const showing = () => { const h = BVLIVE.parse(location.hash); return !!(h && h.kind === 'c1' && h.parts[1] === pair.cid); };
  const TILES = [
    { id: 'remote', perm: 'remote', icon: 'remote', tint: 'violet', name: 'Remote', hint: 'Pause, volume, next episode',
      help: 'Control whatever plays in Chrome on the computer: pause and play, the volume, skip the intro, the next episode.' },
    { id: 'party', perm: 'remote', icon: 'game', tint: 'pink', name: 'Party games', hint: 'Start a game on the TV. Everyone plays on their phone.', emoji: '🎉', row: '🧠🌍🎱',
      help: 'Pick one of 6 games and where it shows (the computer or a TV screen). This phone joins as the host; everyone else scans the code on the screen and plays from their own phone, with nothing to install. In 7 languages.' },
    { id: 'slides', perm: 'remote', icon: 'slides', tint: 'violet', name: 'Slides clicker', hint: 'Google Slides, PowerPoint, TV slideshows',
      help: 'Move through a presentation open on the computer, or the slideshows on your TV screens: next, back, pause.' },
    { id: 'gameday', perm: 'remote', icon: 'sparkle', tint: 'pink', name: 'Game day', hint: 'Celebrate big plays on the TVs',
      help: 'Celebrate a touchdown or a win on your TV screens, hide the score, and keep the screens in step with the TV broadcast.' },
    { id: 'send', perm: 'send', icon: 'send', tint: 'sky', name: 'Send', hint: 'Photos, files and links, both ways',
      help: 'Send photos, files and links from this phone to the computer, or from the computer to this phone. Nothing is uploaded anywhere.' },
    { id: 'here', perm: 'send', icon: 'phone', tint: 'sky', name: 'Continue here', hint: 'Open the computer\'s page on this phone',
      help: 'Opens on this phone the page the computer is showing, at the same spot (and a video at the same second).' },
    { id: 'clip', perm: 'clip', icon: 'clip', tint: 'mint', name: 'Clipboard', hint: 'Copy there, paste here',
      help: 'Something you copied on the computer shows up here to paste, and the other way around.' },
    { id: 'kid', perm: 'kid', icon: 'kid', tint: 'sun', name: 'Kid mode', hint: 'Requests, pause the internet, more time',
      help: 'When a child asks to open a site, you say yes or no here. You can also pause the internet or add time.' },
    { id: 'screens', perm: 'screens', icon: 'tv', tint: 'teal', name: 'Screen check', hint: 'What each TV shows right now',
      help: 'See which TV screens are on and what each one shows, from anywhere. Nothing is recorded on the TVs.' },
    { id: 'board', perm: 'board', icon: 'board', tint: 'teal', name: 'Family board and Now serving', hint: 'Post to the kitchen screen, move the line',
      help: 'Post a note, a list or a photo to the family board on a TV, or move the "Now serving" number forward.' },
    { id: 'camera', perm: 'camera', icon: 'camera', tint: 'teal', name: 'Camera on the TVs', hint: 'Show this phone\'s camera on every screen',
      help: 'Show this phone\'s camera live on your TV screens: a cooking demo, a close-up, the front door.' },
    { id: 'kv', perm: 'kv', icon: 'key', tint: 'gold', name: 'KeyVane', hint: 'Unlock by tapping Approve, look up a password',
      help: 'Unlock KeyVane on the computer by tapping Approve here, instead of typing the master password.' },
    { id: 'lost', perm: 'lost', icon: 'lock', tint: 'rose', name: 'Lost computer', hint: 'Lock it and sign it out of websites',
      help: 'Left the computer somewhere? Lock KeyVane on it and sign it out of every website, from here. The computer has to be on.' },
    { id: 'safety', perm: 'safety', icon: 'shield', tint: 'rose', name: 'Scam alerts', hint: 'What Blokvane stopped there, and check a link',
      help: 'When Blokvane stops a scam site on the computer, it shows here too (only the site\'s name). And paste a link you\'re not sure about: ScamVane checks it on the computer.' }
  ];
  const PARTS = { remote: 'remote', slides: 'remote', gameday: 'remote', send: 'send', clip: 'send', kid: 'family', screens: 'family', board: 'family', camera: 'family', kv: 'family', lost: 'family', safety: 'safety' };
  // (each tile's place: these two are always wide; if the rest don't pair up, the last one is wide too)
  const WIDE = new Set(['remote', 'party']);
  // (kept with the connection, not with this drawing of the page: the page is drawn anew each time you come back to
  // it, and what the computer says must reach the newest one)
  const st = pc.__homeState || (pc.__homeState = { badge: {}, onHome: false, draw: null });
  const badge = st.badge;
  // what the computer says by itself, wherever you are in the app
  if (!pc.__homeWired) {
    pc.__homeWired = true;
    pc.on('kidAsk', a => { buzz('long'); toast(`${a.host} needs a yes or no`, 'ok'); st.badge.kid = (st.badge.kid || 0) + 1; if (st.onHome && showing() && st.draw) st.draw(); });
    pc.on('kvAsk', a => { GO.need('family').then(F => F.kvPrompt(pc, a)); });
    // (a scam stopped on the computer: kept on this phone, and said)
    pc.on('safetySeen', a => { GO.need('safety').then(S => { const x = S.add(pc, a); if (!x) return; buzz('long'); toast(`Blokvane stopped a scam on ${pc.name}: ${x.host}`, 'bad'); st.badge.safety = (st.badge.safety || 0) + 1; if (st.onHome && showing() && st.draw) st.draw(); }).catch(() => {}); });
    pc.on('drop', d => { GO.need('send').then(S => S.incoming(pc, d)); });
    pc.on('continue', d => { GO.need('send').then(S => S.continueCard(pc, d)); });
    pc.on('clip', d => { GO.need('send').then(S => S.clipCard(pc, d)); });
    // (a file can arrive before that part of the page has loaded: it waits)
    pc.on('pipe', P => { const q = []; P.onFile = f => q.push(f); GO.need('send').then(S => { S.pipeIn(pc, P); for (const f of q) P.onFile(f); }); });
    // (the parts most likely to be needed load now, so a tap opens them at once)
    setTimeout(() => { GO.need('remote').catch(() => {}); GO.need('send').catch(() => {}); GO.need('family').catch(() => {}); }, 400);
  }
  function home() {
    st.onHome = true;
    const v = view(pc.name, { live: true });
    // the "?": what every tile does
    const hb = el('button', 'help', v.top);
    hb.type = 'button'; hb.title = 'What each button does'; hb.setAttribute('aria-label', 'What each button does');
    hb.appendChild(icon('help'));
    hb.onclick = () => helpSheet();
    // (a party game this phone was in a little while ago: one tap goes back in)
    if (GO.backCard) GO.backCard(v.body);
    const perms = pc.perms();
    // (inside the Blokvane app for Android the party games have their own tab)
    const can = TILES.filter(t => (!perms || perms.includes(t.perm)) && !(GO.native && t.id === 'party'));
    // ---- the buttons as this person arranged them: their order, which are wide, which are taken off (kept on this
    // phone). Hold a button to arrange: drag it, make it wide or normal, take it off; what was taken off can be added
    // back; "Put it back the way it was" shows once something was changed. The grid always fills its rows by itself.
    const saved = () => { const a = GO.store.get('home:arr', null); return a && typeof a === 'object' ? { order: Array.isArray(a.order) ? a.order.filter(x => typeof x === 'string') : [], wide: a.wide && typeof a.wide === 'object' ? a.wide : {}, off: Array.isArray(a.off) ? a.off.filter(x => typeof x === 'string') : [] } : { order: [], wide: {}, off: [] }; };
    const TEMPLATES = [
      ['As it comes', { order: [], wide: {}, off: [] }],
      // the couch: the remote big on top, then what a film night needs
      ['Living room', { order: ['remote', 'here', 'send', 'clip', 'party', 'slides', 'gameday'], wide: { remote: true, here: false, slides: false }, off: ['kid', 'board', 'camera', 'screens', 'lost', 'kv'] }],
      // someone who runs TV screens: the clicker and the screens first
      ['TV screens', { order: ['slides', 'screens', 'gameday', 'camera', 'board', 'send', 'remote'], wide: { slides: true, screens: true, remote: false }, off: ['kid', 'party', 'clip', 'here'] }],
      // a parent: what the children ask, and the family's own things
      ['Family', { order: ['kid', 'board', 'camera', 'lost', 'safety', 'kv', 'remote', 'send'], wide: { kid: true, remote: false }, off: ['gameday', 'slides', 'screens', 'party'] }]
    ];
    let arr = saved();
    const changed = () => arr.order.length > 0 || arr.off.length > 0 || Object.keys(arr.wide).length > 0;
    const keep = () => { if (changed()) GO.store.set('home:arr', arr); else GO.store.del('home:arr'); };
    const ordered = () => { const pos = id => { const i = arr.order.indexOf(id); return i < 0 ? 1000 + TILES.findIndex(t => t.id === id) : i; }; return can.filter(t => !arr.off.includes(t.id)).sort((a, b) => pos(a.id) - pos(b.id)); };
    const isWide = t => (t.id in arr.wide ? !!arr.wide[t.id] : WIDE.has(t.id));
    const top2 = el('div', 'arr-bar', v.body); top2.hidden = true;
    const grid = el('div', 'tiles', v.body);
    const backRow = el('div', 'arr-back', v.body); backRow.hidden = true;
    let editing = false, holdT = 0;
    const flip = fn => {
      // (the buttons glide to their new places)
      const was = new Map([...grid.children].map(n => [n, n.getBoundingClientRect()]));
      fn();
      for (const n of grid.children) { const a = was.get(n), b = n.getBoundingClientRect(); if (!a || n.classList.contains('drag')) continue; const dx = a.left - b.left, dy = a.top - b.top; if (!dx && !dy) continue;
        n.style.transition = 'none'; n.style.transform = `translate(${dx}px,${dy}px)`; requestAnimationFrame(() => { n.style.transition = 'transform .22s cubic-bezier(.2,.8,.2,1)'; n.style.transform = ''; }); }
    };
    const tidy = () => {
      // (a normal button left alone at the end of the grid takes the whole row, so there is never a hole)
      const kids = [...grid.children]; let run = 0;
      for (const n of kids) n.classList.remove('wide-auto');
      // (on a wide page the grid has three columns and fills itself)
      if (getComputedStyle(grid).gridTemplateColumns.trim().split(/\s+/).length !== 2) return;
      for (const n of kids) { n.classList.remove('wide-auto'); if (n.classList.contains('wide')) { if (run % 2) kids[kids.indexOf(n) - 1].classList.add('wide-auto'); run = 0; } else run++; }
      if (run % 2 && kids.length) kids[kids.length - 1].classList.add('wide-auto');
    };
    const orderNow = () => { arr.order = [...grid.children].map(n => n.dataset.id); keep(); };
    function bar() {
      top2.textContent = ''; top2.hidden = !editing;
      backRow.textContent = ''; backRow.hidden = !editing || !arr.off.some(id => can.some(t => t.id === id));
      if (!editing) return;
      const tx = el('div', 'arr-tx', top2); el('b', '', tx, 'Arrange your buttons'); el('small', '', tx, 'Touch and hold a button to move it. Pull the handle on its side, or pinch it, to make it wide or normal.');
      // ready-made arrangements to start from (only the buttons this computer allows are used)
      const tpl = el('div', 'arr-tpl', top2);
      for (const [name, T] of TEMPLATES) { const c = el('button', 'arr-chip' + (JSON.stringify(T) === JSON.stringify(arr) ? ' on' : ''), tpl, name); c.type = 'button'; c.onclick = () => { arr = JSON.parse(JSON.stringify(T)); keep(); draw(); bar(); buzz('ok'); }; }
      const r = el('div', 'arr-btns', top2);
      if (changed()) btn('Put it back the way it was', { kind: 'ghost', icon: 'refresh' }, r, () => { arr = { order: [], wide: {}, off: [] }; keep(); draw(); bar(); buzz('ok'); });
      btn('Done', { kind: 'go' }, r, () => { editing = false; draw(); bar(); });
      if (!backRow.hidden) { el('b', '', backRow, 'Add back');
        const ls = el('div', 'arr-chips', backRow);
        for (const t of can.filter(t => arr.off.includes(t.id))) { const c = el('button', 'arr-chip', ls, '+ ' + t.name); c.type = 'button'; c.onclick = () => { arr.off = arr.off.filter(x => x !== t.id); arr.order = [...grid.children].map(n => n.dataset.id).concat(t.id); keep(); draw(); bar(); buzz('tap'); }; } }
    }
    function draw() {
      grid.textContent = '';
      grid.classList.toggle('arranging', editing);
      for (const t of ordered()) {
        const wide = isWide(t);
        const b = el('button', 'tile' + (wide ? ' wide' : '') + (t.id === 'party' ? ' party' : ''), grid);
        b.type = 'button'; b.dataset.id = t.id;
        b.style.setProperty('--tint', `var(--${t.tint})`);
        const ic = el('span', 'ic', b);
        if (t.emoji) ic.textContent = t.emoji; else ic.appendChild(icon(t.icon));
        const tx = el('span', 'tx', b);
        el('b', '', tx, t.name);
        el('small', '', tx, t.hint);
        if (t.row && wide) el('span', 'row-e', b, t.row).setAttribute('aria-hidden', 'true');
        if (badge[t.id] && !editing) el('span', 'badge', b, String(badge[t.id]));
        if (editing) {
          const off = el('span', 'arr-x', b, '−'); off.setAttribute('role', 'button'); off.setAttribute('aria-label', 'Take off ' + t.name);
          off.onclick = e => { e.stopPropagation(); arr.off = arr.off.filter(x => x !== t.id).concat(t.id); orderNow(); flip(() => b.remove()); tidy(); bar(); buzz('tap'); };
          // the handle on its side: pulled outward (or tapped) it becomes wide, inward normal; two fingers do the same
          const setWide = to => { if (to === wide) return; arr.wide[t.id] = to; if (arr.wide[t.id] === WIDE.has(t.id)) delete arr.wide[t.id]; orderNow(); draw(); bar(); buzz('tap'); };
          const sz = el('span', 'arr-w', b); sz.setAttribute('role', 'button'); sz.setAttribute('aria-label', (wide ? 'Make normal: ' : 'Make wide: ') + t.name); el('i', '', sz);
          let hx = null, moved = false;
          sz.addEventListener('pointerdown', e => { e.stopPropagation(); hx = e.clientX; moved = false; try { sz.setPointerCapture(e.pointerId); } catch (er) {} });
          sz.addEventListener('pointermove', e => { if (hx == null) return; const d = (e.clientX - hx) * (document.documentElement.dir === 'rtl' ? -1 : 1); if (Math.abs(d) > 26) { moved = true; hx = null; setWide(d > 0); } });
          sz.addEventListener('pointerup', e => { e.stopPropagation(); if (hx != null && !moved) setWide(!wide); hx = null; });
          sz.onclick = e => e.stopPropagation();
          const two = new Map(); let from = 0;
          b.addEventListener('pointerdown', e => { two.set(e.pointerId, [e.clientX, e.clientY]); from = 0; });
          b.addEventListener('pointermove', e => { if (!two.has(e.pointerId)) return; two.set(e.pointerId, [e.clientX, e.clientY]); if (two.size !== 2) return; const [p, q] = [...two.values()], d = Math.hypot(p[0] - q[0], p[1] - q[1]); if (!from) { from = d; return; } if (d / from > 1.2) setWide(true); else if (d / from < .83) setWide(false); });
          for (const ev of ['pointerup', 'pointercancel']) b.addEventListener(ev, e => { two.delete(e.pointerId); from = 0; });
          dragOf(b);
        } else {
          b.onclick = () => open(t.id);
          // (holding a button starts arranging)
          const stop = () => clearTimeout(holdT);
          b.addEventListener('pointerdown', () => { stop(); holdT = setTimeout(() => { editing = true; buzz('ok'); draw(); bar(); }, 550); });
          for (const ev of ['pointerup', 'pointerleave', 'pointercancel', 'pointermove']) b.addEventListener(ev, e => { if (ev !== 'pointermove' || Math.abs(e.movementX) + Math.abs(e.movementY) > 6) stop(); });
          b.addEventListener('contextmenu', e => e.preventDefault());
        }
      }
      tidy();
    }
    // dragging a button to a new place: it follows the finger, the others make room
    function dragOf(b) {
      // (touch and hold first: a quick swipe over the buttons still scrolls the page)
      let sx = 0, sy = 0, on = false, id = null, armed = false, armT = 0;
      b.addEventListener('pointerdown', e => { if (e.target.closest('.arr-x,.arr-w')) return; id = e.pointerId; sx = e.clientX; sy = e.clientY; on = false; armed = false; clearTimeout(armT);
        armT = setTimeout(() => { if (id == null) return; armed = true; b.classList.add('drag'); buzz('tap'); try { b.setPointerCapture(id); } catch (er) {} }, 260); });
      b.addEventListener('touchmove', e => { if (armed) e.preventDefault(); }, { passive: false });
      b.addEventListener('pointermove', e => {
        if (e.pointerId !== id) return;
        const dx = e.clientX - sx, dy = e.clientY - sy;
        if (!armed) { if (Math.abs(dx) + Math.abs(dy) > 10) { clearTimeout(armT); id = null; } return; }
        on = true;
        e.preventDefault();
        b.style.transform = `translate(${dx}px,${dy}px) scale(1.04)`;
        b.style.pointerEvents = 'none';
        const under = document.elementFromPoint(e.clientX, e.clientY);
        b.style.pointerEvents = '';
        const over = under && under.closest ? under.closest('.tile') : null;
        if (!over || over === b || over.parentNode !== grid) return;
        const vis = b.getBoundingClientRect();     // where it is seen right now, under the finger
        flip(() => { const kids = [...grid.children]; if (kids.indexOf(b) < kids.indexOf(over)) over.after(b); else over.before(b); tidy(); });
        // (the button has a new place in the page: the start of the drag is moved with it, so it stays under the finger)
        b.style.transform = '';
        const at = b.getBoundingClientRect();
        sx = e.clientX - (vis.left - at.left); sy = e.clientY - (vis.top - at.top);
        b.style.transform = `translate(${e.clientX - sx}px,${e.clientY - sy}px) scale(1.04)`;
        try { b.setPointerCapture(id); } catch (er) {}
      });
      const end = e => { if (e.pointerId !== id) return; id = null; clearTimeout(armT); const was = armed; armed = false; b.classList.remove('drag'); if (!was) return; on = false; b.style.transition = 'transform .2s cubic-bezier(.2,.8,.2,1)'; b.style.transform = ''; setTimeout(() => { b.style.transition = ''; }, 220); orderNow(); bar(); };
      b.addEventListener('pointerup', end); b.addEventListener('pointercancel', end);
    }
    draw(); bar();
    if (!perms) el('p', 'muted small center', v.body, 'Connecting to your computer...').style.marginTop = '14px';
    // (the computer's own word on what this phone may do comes with its hello: the tiles follow it)
    if (!perms) { const off = pc.onStatus(() => { if (pc.perms() && st.onHome) { off(); if (showing() && st.draw) st.draw(); } }); }
    // what this phone does by itself: ad blocking, who is signed in and their licenses, a video for the TV
    GO.thisPhone(v.body).style.marginTop = '16px';
    // Blokvane's other two apps: the ad blocker for this phone, and the party games
    if (GO.appsCard) GO.appsCard(v.body, ['ads', 'games']).style.marginTop = '16px';
    // not on the home screen yet: one tap to make Blokvane an app icon
    if (GO.installCard) GO.installCard(v.body);
    const more = el('div', 'card', v.body); more.style.marginTop = '16px';
    el('h2', '', more, 'More');
    const row = el('div', 'grid2', more);
    btn('Rename this phone', { kind: 'ghost' }, row, () => rename());
    btn('Other computers', { kind: 'ghost' }, row, () => { GO.store.set('pick', 1); location.hash = ''; });
    // (the computer stopped answering: start the connection over; or connect again with a new code from the computer)
    btn('Reconnect to ' + pc.name, { kind: 'ghost', full: true, icon: 'refresh' }, more, () => { toast('Reconnecting...'); GO.reconnect(); }).style.marginTop = '10px';
    btn('Connect again with a new code', { kind: 'ghost', full: true, icon: 'phone' }, more, () => againSheet()).style.marginTop = '10px';
    if (!/\bBlokvaneApp\//.test(navigator.userAgent)) btn('Join a game with a code', { kind: 'ghost', full: true, icon: 'game' }, more, async () => (await GO.need('party'))('code', [])).style.marginTop = '10px';
    btn('Arrange these buttons', { kind: 'ghost', full: true, icon: 'dots' }, more, () => { editing = true; draw(); bar(); scrollTo({ top: 0, behavior: 'smooth' }); }).style.marginTop = '10px';
    btn('What each button does', { kind: 'ghost', full: true, icon: 'help' }, more, () => helpSheet()).style.marginTop = '10px';
    // (inside the Blokvane app for Android there is one More, the app's own)
    if (!/\bBlokvaneApp\//.test(navigator.userAgent)) btn('More: apps, look, tell a friend', { kind: 'ghost', full: true, icon: 'dots' }, more, () => GO.moreScreen({ back: home })).style.marginTop = '10px';
    GO.foot();
  }
  function helpSheet() {
    sheet('What each button does', sh => {
      el('p', 'muted', sh, 'Your computer decides which of these this phone may use (in Blokvane on the computer: Connect, then Your phone).');
      const box = el('div', 'helps', sh);
      const perms = pc.perms();
      for (const t of TILES) {
        if (GO.native && t.id === 'party') continue;
        const h = el('div', 'h', box);
        h.style.setProperty('--tint', `var(--${t.tint})`);
        const ic = el('span', 'ic', h); if (t.emoji) ic.textContent = t.emoji; else ic.appendChild(icon(t.icon));
        const d = el('div', '', h);
        el('b', '', d, t.name + (perms && !perms.includes(t.perm) ? ' (off for this phone)' : ''));
        el('p', '', d, t.help);
      }
      el('p', 'muted small', sh, 'Something not working? Make sure the computer is on, with Chrome open. The dot at the top turns green when it answers.').style.marginTop = '14px';
    });
  }
  // when Reconnect isn't enough (the computer removed this phone, or was set up again): a new code from the computer
  function againSheet() {
    sheet('Connect again', sh => {
      el('p', '', sh, 'If Reconnect doesn\'t help, connect this phone again with a new code. It takes one scan:');
      const ol = el('ol', 'steps-pic', sh);
      for (const [ic, t, sub] of [['laptop', 'On your computer, open Blokvane', 'Then Connect, then Your phone.'], ['monitor', 'Click "Connect another phone"', 'It says "Connect your phone" if no phone is listed there. This phone won\'t be added twice.'], ['camera', 'Scan the code with this phone\'s camera', 'Tap the link that shows up. This phone connects by itself.']]) {
        const li = el('li', '', ol); const b = el('span', 'ic', li); b.appendChild(icon(ic)); const d = el('div', '', li); el('b', '', d, t); el('small', '', d, sub);
      }
      el('p', 'muted small', sh, 'Make sure Chrome is open on the computer, and that both have internet.').style.marginTop = '14px';
    });
  }
  function rename() {
    sheet('This phone\'s name', (sh, close) => {
      const i = GO.input({ value: GO.deviceName(), max: 30 });
      sh.appendChild(i);
      btn('Save', { kind: 'go', full: true }, sh, () => { const n = BVLIVE.clean(i.value, 30); if (n) { store.set('name', n); if (pc.room) pc.room.setName(n); } close(); toast('Saved.'); }).style.marginTop = '12px';
    });
  }
  async function open(id) {
    st.onHome = false;
    badge[id] = 0;
    if (id === 'party') { (await GO.need('party'))('start', [], { pc, back: () => { history.replaceState(null, '', '#c1.' + pair.s + '.' + pair.cid); home(); } }); return; }
    if (id === 'here') {
      st.onHome = true;
      try { const d = await pc.ask('here', {}); const S = await GO.need('send'); S.continueCard(pc, d); }
      catch (e) { toast(e && e.message ? e.message : 'That didn\'t work. Try again.', 'bad'); }
      return;
    }
    const part = await GO.need(PARTS[id]);
    part.open(id, pc, home);
  }
  st.draw = home;
  home();
});
