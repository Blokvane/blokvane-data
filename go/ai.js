// Blokvane AI for "Check a message" in the Blokvane app for Android: the same small language model as "Check a link or
// message" in Blokvane on a computer (blokvane/lib/checkai.js). It has read many phishing and normal messages and says
// how much a text reads like phishing. It runs right here, in this page inside the app (ONNX Runtime Web, ../ai/ort-1):
// nothing that is checked leaves the phone.
// The files (the model 29 MB, its word list, and the engine that runs it 14 MB) are downloaded once, when the person
// taps "Get Blokvane AI", from Blokvane's own public files. Each is checked against the fingerprint written here, so
// a changed file is refused, and kept in this page's own cache. They are checked again each time they are loaded.
// The model is bert-small-phishing (MIT license). It reads English.
// The app talks to this page with bvAi.state(), bvAi.get(), bvAi.score(id, text) and bvAi.forget(); the answers go
// back as messages: { k: 'ai', op: 'state' | 'progress' | 'got' | 'score', ... }.
(() => {
  'use strict';
  const NAME = 'blokvane-ai-1', ENGINE = 'ort-1';
  const HERE = new URL('../ai/', location.href).href, RAW = 'https://raw.githubusercontent.com/Blokvane/blokvane-data/main/ai/';
  // (folder, name, bytes, SHA-256)
  const FILES = [
    [NAME, 'model.onnx', 28990230, 'b82f10fd29dee2c9fe9cae51997529234bb889151965e0580c4f008e8124455e'],
    [NAME, 'tokenizer.json', 711396, 'd241a60d5e8f04cc1b2b3e9ef7a4921b27bf526d9f6050ab90f9267a1f9e5c66'],
    [ENGINE, 'ort-wasm-simd-threaded.wasm', 14264838, '06ba057753da3847e4c24f02d91ab133455b0817c69a44993a9a53a2146df9e3']
  ];
  const TOTAL = FILES.reduce((a, f) => a + f[2], 0);
  const CACHE = 'bv-' + NAME + '-app';
  const MAX_TOKENS = 512;
  const hex = buf => [...new Uint8Array(buf)].map(b => b.toString(16).padStart(2, '0')).join('');
  const key = f => 'https://blokvane.invalid/' + f[0] + '/' + f[1];
  const tell = o => { try { if (window.BvNative && BvNative.postMessage) BvNative.postMessage(JSON.stringify(Object.assign({ k: 'ai' }, o))); } catch (e) {} };

  // ---------- the words, cut the way the model learned them (BERT, lower case: the same steps as its tokenizer.json)
  const isPunct = c => { const n = c.codePointAt(0); return (n >= 33 && n <= 47) || (n >= 58 && n <= 64) || (n >= 91 && n <= 96) || (n >= 123 && n <= 126) || /\p{P}/u.test(c); };
  const isCjk = n => (n >= 0x4E00 && n <= 0x9FFF) || (n >= 0x3400 && n <= 0x4DBF) || (n >= 0x20000 && n <= 0x2A6DF) || (n >= 0x2A700 && n <= 0x2B73F) || (n >= 0x2B740 && n <= 0x2B81F) || (n >= 0x2B820 && n <= 0x2CEAF) || (n >= 0xF900 && n <= 0xFAFF) || (n >= 0x2F800 && n <= 0x2FA1F);
  function words(text) {
    let out = '';
    for (const c of String(text)) {
      const n = c.codePointAt(0);
      if (n === 0 || n === 0xFFFD || (/\p{C}/u.test(c) && c !== '\t' && c !== '\n' && c !== '\r')) continue;
      if (c === '\t' || c === '\n' || c === '\r' || /\p{Zs}/u.test(c)) { out += ' '; continue; }
      out += isCjk(n) ? ' ' + c + ' ' : c;
    }
    out = out.normalize('NFD').replace(/\p{Mn}/gu, '').toLowerCase();
    const list = [];
    for (const w of out.split(/\s+/)) {
      if (!w) continue;
      let cur = '';
      for (const c of w) { if (isPunct(c)) { if (cur) list.push(cur); list.push(c); cur = ''; } else cur += c; }
      if (cur) list.push(cur);
    }
    return list;
  }
  function pieces(word, vocab) {
    const chars = [...word];
    if (chars.length > 100) return [vocab.get('[UNK]')];
    const ids = [];
    let start = 0;
    while (start < chars.length) {
      let end = chars.length, id = -1;
      while (start < end) {
        const sub = (start > 0 ? '##' : '') + chars.slice(start, end).join('');
        if (vocab.has(sub)) { id = vocab.get(sub); break; }
        end--;
      }
      if (id < 0) return [vocab.get('[UNK]')];
      ids.push(id);
      start = end;
    }
    return ids;
  }
  // the ids of a text, without the start and end marks
  function encode(text, vocab) {
    const ids = [];
    for (const w of words(text)) { for (const id of pieces(w, vocab)) ids.push(id); if (ids.length > 4000) break; }
    return ids;
  }
  // up to three windows of a long text (the start, the middle, the end), each with its start and end marks
  function windows(ids, vocab) {
    const room = MAX_TOKENS - 2, CLS = vocab.get('[CLS]'), SEP = vocab.get('[SEP]');
    const wrap = a => [CLS, ...a, SEP];
    if (ids.length <= room) return [wrap(ids)];
    const out = [wrap(ids.slice(0, room))];
    if (ids.length > room * 2) { const m = Math.floor((ids.length - room) / 2); out.push(wrap(ids.slice(m, m + room))); }
    out.push(wrap(ids.slice(ids.length - room)));
    return out;
  }
  function vocabOf(tokenizerJson) {
    const v = tokenizerJson && tokenizerJson.model && tokenizerJson.model.vocab;
    if (!v || typeof v !== 'object') throw new Error('The word list could not be read.');
    const m = new Map(Object.entries(v));
    for (const t of ['[UNK]', '[CLS]', '[SEP]', '[PAD]']) if (!m.has(t)) throw new Error('The word list is not the right one.');
    return m;
  }

  // ---------- the files: in this page's cache once they are downloaded and checked
  async function cached(f) { try { const c = await caches.open(CACHE); const r = await c.match(key(f)); return r ? await r.arrayBuffer() : null; } catch (e) { return null; } }
  async function has() { try { const c = await caches.open(CACHE); for (const f of FILES) if (!(await c.match(key(f)))) return false; return true; } catch (e) { return false; } }
  async function fetchOne(f, done, onProgress) {
    let last = null;
    for (const root of [HERE, RAW]) {
      try {
        const r = await fetch(root + f[0] + '/' + f[1], { cache: 'no-store', credentials: 'omit' });
        if (!r.ok || !r.body) throw new Error('HTTP ' + r.status);
        const parts = [];
        let got = 0;
        const rd = r.body.getReader();
        for (;;) {
          const x = await rd.read();
          if (x.done) break;
          got += x.value.length;
          if (got > f[2] + 1024) { try { await rd.cancel(); } catch (e) {} throw new Error('too big'); }
          parts.push(x.value);
          if (onProgress) onProgress(Math.min(1, (done + got) / TOTAL));
        }
        const buf = new Uint8Array(got);
        let at = 0;
        for (const p of parts) { buf.set(p, at); at += p.length; }
        if (hex(await crypto.subtle.digest('SHA-256', buf)) !== f[3]) throw new Error('not the file Blokvane expects');
        return buf.buffer;
      } catch (e) { last = e; }
    }
    throw last || new Error('could not be downloaded');
  }
  // Downloads what is missing (onProgress: 0 to 1). Only ever called because the person asked for it.
  let getting = null;
  function download(onProgress) {
    if (!getting) getting = (async () => {
      const c = await caches.open(CACHE);
      let done = 0;
      for (const f of FILES) {
        if (!(await c.match(key(f)))) {
          const buf = await fetchOne(f, done, onProgress);
          await c.put(key(f), new Response(buf, { headers: { 'Content-Type': 'application/octet-stream', 'Content-Length': String(buf.byteLength) } }));
        }
        done += f[2];
        if (onProgress) onProgress(Math.min(1, done / TOTAL));
      }
      return true;
    })().finally(() => { getting = null; });
    return getting;
  }
  async function forget() { session = null; try { await caches.delete(CACHE); } catch (e) {} }

  // ---------- the model itself
  let session = null;
  function load() {
    if (!session) {
      session = (async () => {
        const [model, tok, engine] = [await cached(FILES[0]), await cached(FILES[1]), await cached(FILES[2])];
        if (!model || !tok || !engine || typeof ort === 'undefined') return null;
        // (a cache someone changed is not used: the files are checked again each time they are loaded)
        if (hex(await crypto.subtle.digest('SHA-256', model)) !== FILES[0][3] || hex(await crypto.subtle.digest('SHA-256', tok)) !== FILES[1][3] || hex(await crypto.subtle.digest('SHA-256', engine)) !== FILES[2][3]) { await forget(); return null; }
        const vocab = vocabOf(JSON.parse(new TextDecoder().decode(tok)));
        ort.env.wasm.wasmPaths = HERE + ENGINE + '/';
        ort.env.wasm.wasmBinary = engine;
        ort.env.wasm.numThreads = 1;
        ort.env.wasm.proxy = false;
        const s = await ort.InferenceSession.create(new Uint8Array(model), { executionProviders: ['wasm'], graphOptimizationLevel: 'all' });
        return { s, vocab };
      })().catch(e => { session = null; throw e; });
      session.then(x => { if (!x) session = null; }, () => {});
    }
    return session;
  }
  // How much a text reads like phishing, 0 to 1 (the highest of its windows), or null when the model isn't here.
  async function score(text) {
    const m = await load();
    if (!m) return null;
    const ids = encode(String(text || '').slice(0, 20000), m.vocab);
    if (!ids.length) return 0;
    let best = 0;
    for (const w of windows(ids, m.vocab)) {
      const n = w.length, big = a => BigInt64Array.from(a, x => BigInt(x));
      const feeds = {};
      for (const name of m.s.inputNames) {
        feeds[name] = new ort.Tensor('int64', name === 'input_ids' ? big(w) : name === 'attention_mask' ? big(new Array(n).fill(1)) : big(new Array(n).fill(0)), [1, n]);
      }
      const out = await m.s.run(feeds);
      const logits = out[m.s.outputNames[0]].data;
      const a = Number(logits[0]), b = Number(logits[1]), mx = Math.max(a, b);
      const p = Math.exp(b - mx) / (Math.exp(a - mx) + Math.exp(b - mx));
      if (p > best) best = p;
    }
    return best;
  }

  // ---------- what the app asks
  const state = async () => tell({ op: 'state', has: await has(), total: TOTAL, can: typeof ort !== 'undefined' && !!window.caches && typeof WebAssembly === 'object' });
  window.bvAi = {
    state,
    get: async () => {
      let last = -1;
      try {
        await download(v => { const n = Math.floor(v * 100); if (n !== last) { last = n; tell({ op: 'progress', v: n }); } });
        // (loaded once right away, so the first check does not wait, and a file that will not run is said now)
        const m = await load();
        tell({ op: 'got', ok: !!m });
      } catch (e) { tell({ op: 'got', ok: false }); }
    },
    score: async (id, text) => {
      const out = { op: 'score', id: String(id == null ? '' : id).slice(0, 40), p: null };
      try { const p = await score(text); out.p = typeof p === 'number' && isFinite(p) ? Math.max(0, Math.min(1, p)) : null; } catch (e) { out.err = true; }
      tell(out);
    },
    forget: async () => { await forget(); await state(); }
  };
  state();
})();
