// Blokvane Monitor: what the camera keeps. A list of what it noticed (when, what kind); the sound of each thing it
// heard, a few seconds long, so a person can listen to what it was; and, only when recording is switched on, a short
// video clip of each event. All of it stays on the camera device, in the browser's own storage for this page
// (IndexedDB): nothing is uploaded anywhere. A watching device sees the list and plays a clip by asking the
// camera for it over their own straight line. The newest are kept; the oldest make room by themselves.
// It also keeps the few voice messages a person recorded for the room (under 'v:' + id): those stay until that
// person removes them.
// Plain script for monitor.html: defines BVCLIPS.
var BVCLIPS = (() => {
  'use strict';
  const NAME = 'bvmon', MAX_EVENTS = 300, MAX_BYTES = 500 * 1024 * 1024;
  let dbP = null;
  function open() {
    if (dbP) return dbP;
    dbP = new Promise((res, rej) => {
      let rq;
      try { rq = indexedDB.open(NAME, 1); } catch (e) { rej(e); return; }
      rq.onupgradeneeded = () => {
        const db = rq.result;
        if (!db.objectStoreNames.contains('ev')) db.createObjectStore('ev', { keyPath: 'id' }).createIndex('at', 'at');
        if (!db.objectStoreNames.contains('clip')) db.createObjectStore('clip', { keyPath: 'id' });
      };
      rq.onsuccess = () => res(rq.result);
      rq.onerror = () => rej(rq.error || new Error('storage'));
      rq.onblocked = () => rej(new Error('storage'));
    });
    dbP.catch(() => { dbP = null; });
    return dbP;
  }
  const done = rq => new Promise((res, rej) => { rq.onsuccess = () => res(rq.result); rq.onerror = () => rej(rq.error); });
  async function store(name, mode) { return (await open()).transaction(name, mode).objectStore(name); }
  const can = () => { try { return typeof indexedDB === 'object' && !!indexedDB; } catch (e) { return false; } };

  // an event: { id, at, end, kinds, top, what (the sound's name, when known), clip: 0 (none) | 1 (kept), ms, size, type,
  //   snd: 0 | 1 (its sound is kept, under 's:' + id), sndMs, sndSize, thumb (a small picture, as text) }
  async function putEvent(ev) { try { await done((await store('ev', 'readwrite')).put(ev)); return true; } catch (e) { return false; } }
  async function events(limit) {
    try {
      const out = [], s = await store('ev', 'readonly');
      await new Promise((res, rej) => {
        const c = s.index('at').openCursor(null, 'prev');
        c.onsuccess = () => { const cur = c.result; if (!cur || out.length >= (limit || MAX_EVENTS)) return res(); out.push(cur.value); cur.continue(); };
        c.onerror = () => rej(c.error);
      });
      return out;
    } catch (e) { return []; }
  }
  async function getEvent(id) { try { return (await done((await store('ev', 'readonly')).get(id))) || null; } catch (e) { return null; } }
  // (a clip is kept as plain bytes with its kind: that reads back the same in every browser)
  async function putClip(id, blob) {
    const buf = await blob.arrayBuffer();
    await done((await store('clip', 'readwrite')).put({ id, type: blob.type || 'video/webm', buf }));
    return buf.byteLength;
  }
  async function getClip(id) {
    try { const c = await done((await store('clip', 'readonly')).get(id)); return c ? new Blob([c.buf], { type: c.type }) : null; } catch (e) { return null; }
  }
  async function drop(id) {
    try { const s = await store('clip', 'readwrite'); await done(s.delete(id)); await done(s.delete('s:' + id)); } catch (e) {}
    try { await done((await store('ev', 'readwrite')).delete(id)); } catch (e) {}
  }
  // (only the video clip of an event goes; the event and its sound stay)
  async function dropClip(id) {
    try { await done((await store('clip', 'readwrite')).delete(id)); } catch (e) {}
    const e = await getEvent(id);
    if (e) { e.clip = 0; e.size = 0; e.ms = 0; await putEvent(e); }
  }
  // (everything the camera noticed goes; the voice messages a person recorded for the room stay)
  async function dropAll() {
    try {
      const s = await store('clip', 'readwrite');
      const keys = await done(s.getAllKeys());
      for (const k of keys) if (!(typeof k === 'string' && k.indexOf('v:') === 0)) await done(s.delete(k));
    } catch (e) {}
    try { await done((await store('ev', 'readwrite')).clear()); } catch (e) {}
  }
  async function usage() {
    const list = await events(MAX_EVENTS + 50);
    let bytes = 0, clips = 0;
    for (const e of list) { if (e.clip) { clips++; bytes += e.size || 0; } if (e.snd) bytes += e.sndSize || 0; }
    return { events: list.length, clips, bytes };
  }
  // makes room: the oldest events go past 300, and the oldest clips go when they take too much space (half a
  // gigabyte, or less on a device that has little)
  async function trim() {
    try {
      let cap = MAX_BYTES;
      try { const est = await navigator.storage.estimate(); if (est && est.quota) cap = Math.min(cap, Math.max(40 * 1024 * 1024, est.quota * 0.4)); } catch (e) {}
      const list = await events(MAX_EVENTS + 200);
      for (const e of list.slice(MAX_EVENTS)) await drop(e.id);
      let bytes = 0;
      for (const e of list.slice(0, MAX_EVENTS)) {
        if (!e.clip && !e.snd) continue;
        bytes += (e.clip ? e.size || 0 : 0) + (e.snd ? e.sndSize || 0 : 0);
        if (bytes > cap) { try { const s = await store('clip', 'readwrite'); await done(s.delete(e.id)); await done(s.delete('s:' + e.id)); } catch (er) {} e.clip = 0; e.size = 0; e.snd = 0; e.sndSize = 0; await putEvent(e); }
      }
    } catch (e) {}
  }

  // ---------- recording a clip ----------
  // (MP4 where the browser can make one, because every phone plays it; WebM otherwise)
  function clipType() {
    try {
      if (typeof MediaRecorder !== 'function') return '';
      return ['video/mp4;codecs=avc1.42E01E,mp4a.40.2', 'video/webm;codecs=vp9,opus', 'video/webm;codecs=vp8,opus', 'video/webm', 'video/mp4'].find(t => MediaRecorder.isTypeSupported(t)) || '';
    } catch (e) { return ''; }
  }
  const canRecord = () => can() && !!clipType();
  // start(stream) gives back { stop() -> { blob, ms } or null, active() }
  function record(stream) {
    const type = clipType();
    if (!type) return null;
    let rec;
    try { rec = new MediaRecorder(stream, { mimeType: type, videoBitsPerSecond: 900000, audioBitsPerSecond: 64000 }); } catch (e) { return null; }
    const parts = [], t0 = Date.now();
    let over = null;
    rec.ondataavailable = e => { if (e.data && e.data.size) parts.push(e.data); };
    const ended = new Promise(res => { rec.onstop = () => res(); rec.onerror = () => res(); });
    try { rec.start(1000); } catch (e) { return null; }
    return {
      active: () => rec.state === 'recording',
      stop() {
        if (over) return over;
        over = (async () => {
          try { if (rec.state !== 'inactive') rec.stop(); } catch (e) {}
          await Promise.race([ended, new Promise(r => setTimeout(r, 4000))]);
          if (!parts.length) return null;
          return { blob: new Blob(parts, { type: type.split(';')[0] }), ms: Date.now() - t0 };
        })();
        return over;
      }
    };
  }
  // a small picture of what the camera sees right now, as text (for the list of events)
  function thumb(video, w) {
    try {
      if (!video || !video.videoWidth) return '';
      const cv = document.createElement('canvas');
      cv.width = w || 240; cv.height = Math.max(1, Math.round(video.videoHeight * cv.width / video.videoWidth));
      cv.getContext('2d').drawImage(video, 0, 0, cv.width, cv.height);
      const d = cv.toDataURL('image/jpeg', 0.6);
      return d.length < 40000 ? d : '';
    } catch (e) { return ''; }
  }
  // a very small picture for an alert that has to fit in a few thousand letters: the biggest of three sizes that fits
  function small(video, maxChars) {
    try {
      if (!video || !video.videoWidth) return '';
      for (const w of [144, 112, 80]) {
        const cv = document.createElement('canvas');
        cv.width = w; cv.height = Math.max(1, Math.round(video.videoHeight * w / video.videoWidth));
        cv.getContext('2d').drawImage(video, 0, 0, cv.width, cv.height);
        for (const [type, q] of [['image/webp', 0.5], ['image/jpeg', 0.45]]) {
          const d = cv.toDataURL(type, q);
          if (d.indexOf('data:' + type + ';base64,') === 0 && d.length <= maxChars) return d;
        }
      }
    } catch (e) {}
    return '';
  }

  // ---------- the sound of an event, from a little before it started ----------
  // The camera listens all the time (mon-sense.js hands the sound over in small pieces, 16,000 numbers a second). The
  // last few seconds are always held here, in memory only, and written over again and again. When the camera notices a
  // sound, those seconds are kept and the next ones are added: so the sound a person plays later begins BEFORE the
  // noise that set it off. It is saved as a plain WAV file, the one kind of sound every phone and computer can play.
  //   keeper(rate, before, after) -> { push(block), start() -> { stop() -> Promise<{ blob, ms } | null> } }
  function wav(samples, rate) {
    const n = samples.length, buf = new ArrayBuffer(44 + n * 2), v = new DataView(buf);
    const str = (at, t) => { for (let i = 0; i < t.length; i++) v.setUint8(at + i, t.charCodeAt(i)); };
    str(0, 'RIFF'); v.setUint32(4, 36 + n * 2, true); str(8, 'WAVE'); str(12, 'fmt '); v.setUint32(16, 16, true); v.setUint16(20, 1, true); v.setUint16(22, 1, true);
    v.setUint32(24, rate, true); v.setUint32(28, rate * 2, true); v.setUint16(32, 2, true); v.setUint16(34, 16, true); str(36, 'data'); v.setUint32(40, n * 2, true);
    for (let i = 0; i < n; i++) { const x = samples[i] > 1 ? 1 : samples[i] < -1 ? -1 : samples[i]; v.setInt16(44 + i * 2, Math.round(x * 32767), true); }
    return buf;
  }
  function keeper(rate, before, after) {
    rate = rate || 16000;
    const ring = new Float32Array(Math.round(rate * (before == null ? 2.5 : before)));
    const more = Math.round(rate * (after == null ? 9.5 : after));
    let at = 0, filled = 0, taking = null;
    return {
      push(block) {
        if (taking) {
          const room = taking.buf.length - taking.n, k = Math.min(room, block.length);
          taking.buf.set(k === block.length ? block : block.subarray(0, k), taking.n);
          taking.n += k;
          if (taking.n >= taking.buf.length) taking.finish();
        }
        for (let i = 0; i < block.length; i++) { ring[at] = block[i]; at = at + 1 === ring.length ? 0 : at + 1; }
        filled = Math.min(ring.length, filled + block.length);
      },
      // one sound at a time: a second start while one is being taken gives null
      start() {
        if (taking) return null;
        // (the seconds before, oldest first)
        const pre = new Float32Array(filled);
        const from = filled < ring.length ? 0 : at;
        for (let i = 0; i < filled; i++) pre[i] = ring[(from + i) % ring.length];
        const t = { buf: new Float32Array(more), n: 0, finish: null };
        const out = new Promise(res => { t.finish = () => { if (taking !== t) return; taking = null; const all = new Float32Array(pre.length + t.n); all.set(pre, 0); all.set(t.buf.subarray(0, t.n), pre.length); res(all.length < rate / 2 ? null : { blob: new Blob([wav(all, rate)], { type: 'audio/wav' }), ms: Math.round(all.length * 1000 / rate) }); }; });
        taking = t;
        return { stop() { t.finish(); return out; }, done: out };
      }
    };
  }
  return { can, canRecord, clipType, putEvent, getEvent, events, putClip, getClip, drop, dropClip, dropAll, usage, trim, record, thumb, small, keeper, wav };
})();
if (typeof module !== 'undefined' && module.exports) module.exports = BVCLIPS;
