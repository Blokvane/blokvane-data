// Blokvane on your phone: this phone's camera on the TV screens (a cooking demo, a close-up, the front door). The
// pet or baby monitor that used to be here is its own app now: monitor.html.
(() => {
  const { el, view, btn, toast, buzz, hero } = GO;
  const L = BVLIVE, C = BVWT_CORE;
  GO.def('camera', async (kind, parts) => {
    if (kind === 'monv' || kind === 'mon') return toMonitor(kind, parts);
    return tvCam(parts);
  });
  const wake = async () => { try { if (navigator.wakeLock) return await navigator.wakeLock.request('screen'); } catch (e) {} return null; };
  async function cameraStream(facing, audio) {
    return navigator.mediaDevices.getUserMedia({ video: { facingMode: facing, width: { ideal: 1280 }, height: { ideal: 720 } }, audio: !!audio });
  }
  // ---------- for a slide on the TVs ----------
  async function tvCam(parts) {
    const [s] = parts;
    const v = view('Camera for the TV', { tint: 'teal' });
    if (!s) { hero(v.body, 'This code isn\'t complete', 'Scan it again.', { sleepy: true }); return; }
    const vid = el('video', 'photo', v.body); vid.muted = true; vid.playsInline = true; vid.autoplay = true; vid.style.aspectRatio = '16/9'; vid.style.objectFit = 'cover';
    const st = el('p', 'lead center', v.body, 'This phone\'s camera shows on the TV screens that have this camera on a slide.');
    let facing = 'environment', stream = null, lock = null;
    const R = await L.room({ secret: s, label: 'bvcam', me: await GO.member('cam:' + s.slice(0, 10)), name: GO.deviceName(), role: 'camera', open: true, onPipe: () => {},
      onPeers: list => { const n = list.filter(p => p.role === 'tv').length; if (stream) st.textContent = n ? `Live on ${n} screen${n > 1 ? 's' : ''}. Keep this page open.` : 'Live. The screens connect in a moment.'; } });
    R.mediaFor = async () => stream;
    const row = el('div', 'grid2', v.body);
    const go = btn('Start the camera', { kind: 'go', icon: 'camera' }, row, async () => {
      stream = await cameraStream(facing, false);
      vid.srcObject = stream;
      lock = await wake();
      // (screens waiting for this camera hear it's on)
      R.send({ k: 'cam-on' });
      st.textContent = 'Live. The screens connect in a moment. Keep this page open.';
      go.hidden = true; buzz('ok');
    });
    btn('Flip camera', { icon: 'refresh' }, row, async () => {
      facing = facing === 'environment' ? 'user' : 'environment';
      if (!stream) return;
      const old = stream;
      stream = await cameraStream(facing, false);
      vid.srcObject = stream;
      old.getTracks().forEach(t => t.stop());
      // (each screen connects again, to get the new camera)
      for (const p of R.list()) { const P = R.pipeTo(p.id); if (P) P.close(); }
      R.send({ k: 'cam-on' });
    });
    addEventListener('pagehide', () => { if (stream) stream.getTracks().forEach(t => t.stop()); if (lock) lock.release().catch(() => {}); R.close(); });
  }

  // ---------- the pet or baby monitor has its own app now (monitor.html) ----------
  // A code from an older computer's set-up still leads here: "mon.<secret>" (this phone is the camera) and
  // "monv.<secret>" (watch it). Both are handed to Monitor, which is the same in a browser and inside the Blokvane
  // app (the app opens its own Monitor screen for that address). This page goes back to its start, so it is not
  // left on an empty screen behind it.
  function toMonitor(kind, parts) {
    const s = parts[0];
    if (!s || !/^[A-Za-z0-9_-]{16,64}$/.test(s)) { const v = view('Monitor', { tint: 'teal' }); hero(v.body, 'This code isn\'t complete', 'Scan it again.', { sleepy: true }); return; }
    try { history.replaceState(history.state, '', location.pathname + location.search); } catch (e) {}
    location.assign('monitor.html#' + (kind === 'monv' ? 'w.' : 'c.') + s);
  }
})();
