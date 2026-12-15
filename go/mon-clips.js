// Blokvane Monitor: what the camera keeps. A list of what it noticed (when, what kind), and, only when recording is
// switched on, a short clip of each event. All of it stays on the camera device, in the browser's own storage for
// this page (IndexedDB): nothing is uploaded anywhere. A watching device sees the list and plays a clip by asking the
// camera for it over their own straight line. The newest are kept; the oldest make room by themselves.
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

  // an event: { id, at, end, kinds, top, clip: 0 (none) | 1 (kept), ms, size, type, thumb (a small picture, as text) }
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
    try { await done((await store('clip', 'readwrite')).delete(id)); } catch (e) {}
    try { await done((await store('ev', 'readwrite')).delete(id)); } catch (e) {}
  }
  async function dropAll() {
    try { await done((await store('clip', 'readwrite')).clear()); } catch (e) {}
    try { await done((await store('ev', 'readwrite')).clear()); } catch (e) {}
  }
  async function usage() {
    const list = await events(MAX_EVENTS + 50);
    let bytes = 0, clips = 0;
    for (const e of list) if (e.clip) { clips++; bytes += e.size || 0; }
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
        if (!e.clip) continue;
        bytes += e.size || 0;
        if (bytes > cap) { try { await done((await store('clip', 'readwrite')).delete(e.id)); } catch (er) {} e.clip = 0; e.size = 0; await putEvent(e); }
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
  return { can, canRecord, clipType, putEvent, getEvent, events, putClip, getClip, drop, dropAll, usage, trim, record, thumb };
})();
