// Blokvane Monitor: what the camera notices by itself. Everything here runs on the camera device and nowhere else:
// no sound and no picture is ever sent anywhere to be looked at.
//   ears      the microphone as plain numbers (16,000 a second), for the parts below
//   sound     how loud it is next to how quiet the room usually is; says when it gets loud
//   smart     what kind of sound it is: a baby crying, a dog barking, a cat, a cough, glass breaking. A small model
//             (YAMNet, in ml/) run by the browser. Checked with real recordings: see tools/test-monitor.js.
//   names     what a sound was, in a word, for the list a person reads: a voice, music, knocking, water... (the same
//             model; a name is given only when it is sure, and "Sound" stays "Sound" otherwise)
//   motion    how much of the picture changed since half a second ago; a lamp switched on is not movement
//   who       people, dogs and cats in the picture (a small model, EfficientDet-Lite0, in ml/); needs some light
//   engine    turns all of that into events: one event while something goes on, over a few seconds after it stops
// Plain script for monitor.html: defines BVSENSE.
var BVSENSE = (() => {
  'use strict';
  const LOCAL = typeof location !== 'undefined' && /^(127\.0\.0\.1|localhost)$/.test(location.hostname || '');
  const TEST = LOCAL && typeof window !== 'undefined' && window.BV_TEST && typeof window.BV_TEST === 'object' ? window.BV_TEST : null;
  const now = () => Date.now();
  const clamp = (v, a, b) => (v < a ? a : v > b ? b : v);
  const HERE = (() => { try { return new URL('.', document.currentScript.src).href; } catch (e) { return ''; } })();

  // ---------------------------------------------------------------- 16,000 numbers a second from any microphone
  // (a microphone gives 44,100 or 48,000 a second; the model wants 16,000. Each new number is a weighted mean of the
  // old ones around it, with weights that also take out what 16,000 a second cannot carry.)
  function resampler(rate) {
    if (rate === 16000) return { push: b => b };
    const step = rate / 16000, cut = Math.min(1, 16000 / rate) * 0.94, HALF = 12;
    let hist = new Float32Array(0), at = HALF;      // at: where the next output sits, in the kept samples
    return {
      push(block) {
        const buf = new Float32Array(hist.length + block.length);
        buf.set(hist, 0); buf.set(block, hist.length);
        const out = [];
        while (at + HALF < buf.length) {
          const c = Math.floor(at), frac = at - c;
          let s = 0, wsum = 0;
          for (let k = -HALF + 1; k <= HALF; k++) {
            const x = (k - frac) * cut;
            const sinc = Math.abs(x) < 1e-6 ? 1 : Math.sin(Math.PI * x) / (Math.PI * x);
            const w = sinc * (0.5 + 0.5 * Math.cos(Math.PI * (k - frac) / HALF));
            s += buf[c + k] * w; wsum += w;
          }
          out.push(s / (wsum || 1));
          at += step;
        }
        const keep = Math.max(0, Math.floor(at) - HALF);
        hist = buf.subarray(keep).slice();
        at -= keep;
        return Float32Array.from(out);
      }
    };
  }

  // The microphone of a stream, as blocks of numbers at 16,000 a second: fn(block) for each. Gives back a function
  // that stops it. (An AudioWorklet where the browser has one, the older ScriptProcessor where it does not.)
  async function ears(stream, fn, o) {
    o = o || {};
    const A = window.AudioContext || window.webkitAudioContext;
    if (!A || !stream.getAudioTracks().length) return null;
    const ctx = new A();
    try { if (ctx.state === 'suspended') await ctx.resume(); } catch (e) {}
    const src = ctx.createMediaStreamSource(new MediaStream([stream.getAudioTracks()[0]]));
    const rs = resampler(ctx.sampleRate);
    const quiet = ctx.createGain(); quiet.gain.value = 0; quiet.connect(ctx.destination);
    const take = block => { try { const b = rs.push(block); if (b.length) fn(b); } catch (e) {} };
    let node = null, kind = '';
    if (ctx.audioWorklet && !o.old && !(TEST && TEST.monOldTap)) {
      try {
        await ctx.audioWorklet.addModule(HERE + 'mon-tap.js?v=1');
        node = new AudioWorkletNode(ctx, 'bv-tap', { numberOfInputs: 1, numberOfOutputs: 1, channelCount: 1, channelCountMode: 'explicit' });
        node.port.onmessage = e => take(e.data);
        kind = 'worklet';
      } catch (e) { node = null; }
    }
    if (!node) {
      node = ctx.createScriptProcessor(4096, 1, 1);
      node.onaudioprocess = e => take(new Float32Array(e.inputBuffer.getChannelData(0)));
      kind = 'script';
    }
    src.connect(node); node.connect(quiet);
    // (a phone that took the sound away for a call, say, gives it back: the listening starts again by itself)
    const again = () => { if (ctx.state === 'suspended' || ctx.state === 'interrupted') ctx.resume().catch(() => {}); };
    const iv = setInterval(again, 4000);
    return { kind, ctx, stop() { clearInterval(iv); try { src.disconnect(); node.disconnect(); } catch (e) {} try { if (node.port) node.port.onmessage = null; else node.onaudioprocess = null; } catch (e) {} ctx.close().catch(() => {}); } };
  }

  // ---------------------------------------------------------------- how loud it is
  // Loudness is measured ten times a second, next to how quiet this room usually is (the "floor": it follows the room
  // down at once and up very slowly, so a fan that starts is noticed first and then becomes the new quiet).
  // o: { onLevel(0..100), onLoud(level) }. sens: 0 off, 1 only loud sounds, 2 normal, 3 quiet sounds too.
  const SOUND = { 1: { over: 22, ms: 900 }, 2: { over: 14, ms: 500 }, 3: { over: 8, ms: 300 } };
  function sound(o) {
    let sens = 2, extra = 0, floor = null, acc = new Float32Array(0), heldUntil = 0, born = now(), lastLoud = 0;
    const flags = [];
    const S = {
      floor: () => floor, db: -120, over: 0, level: 0,
      set(v) { sens = v | 0; },
      // (while the camera itself makes sound, a lullaby, it takes a little more to count as loud)
      extra(db) { extra = db || 0; },
      hold(ms) { heldUntil = Math.max(heldUntil, now() + ms); flags.length = 0; },
      unhold(tail) { heldUntil = now() + (tail || 0); flags.length = 0; },
      held: () => now() < heldUntil,
      push(block) {
        const buf = new Float32Array(acc.length + block.length);
        buf.set(acc, 0); buf.set(block, acc.length);
        let at = 0;
        for (; at + 1600 <= buf.length; at += 1600) frame(buf.subarray(at, at + 1600));
        acc = buf.subarray(at).slice();
      }
    };
    function frame(f) {
      let s = 0;
      for (let i = 0; i < f.length; i++) s += f[i] * f[i];
      const db = 20 * Math.log10(Math.max(1e-6, Math.sqrt(s / f.length)));
      if (floor == null) floor = db;
      else if (db < floor) floor += (db - floor) * 0.25;
      else floor += db - floor < 6 ? Math.min(0.05, (db - floor) * 0.01) : 0.003;
      // (a microphone that gives pure silence, or nearly, still counts as an ordinary quiet room)
      const over = db - Math.max(floor, -72);
      S.db = db; S.over = over;
      S.level = Math.round(clamp((over - 3) / 37, 0, 1) * 100);
      if (o.onLevel) { try { o.onLevel(S.level, db); } catch (e) {} }
      const p = SOUND[sens];
      // (not in the first seconds, while the room's quiet is still being learned; not while someone talks through the
      // camera's own speaker)
      const loud = !!p && db > -58 && over >= p.over + extra && now() - born > 4000 && now() >= heldUntil;
      flags.push(loud ? 1 : 0);
      if (flags.length > 20) flags.shift();
      if (loud && flags.reduce((a, b) => a + b, 0) * 100 >= p.ms && now() - lastLoud > 900) {
        lastLoud = now();
        if (o.onLoud) { try { o.onLoud(S.level); } catch (e) {} }
      }
    }
    return S;
  }

  // ---------------------------------------------------------------- what kind of sound it is
  // The model listens to the last second, twice a second, and only while there is something to hear (in a quiet room
  // it does not run at all). What it says counts when it is sure enough: the numbers below come from checking it with
  // real recordings (tools/test-monitor.js lists them).
  const KINDS = {
    cry: { idx: [20, 19], min: 0.30, need: 2 },                  // Baby cry, infant cry; Crying, sobbing
    bark: { idx: [69, 70, 71, 72, 73, 74, 75], min: 0.60, need: 1 },   // Dog, Bark, Yip, Howl, Bow-wow, Growling, Whimper (dog)
    meow: { idx: [76, 78, 79, 80], min: 0.45, need: 1 },         // Cat, Meow, Hiss, Caterwaul
    cough: { idx: [42], min: 0.50, need: 1 },                    // Cough
    glass: { idx: [435, 437, 463], min: 0.40, need: 1 }          // Glass, Shatter, Smash/crash
  };
  // ---------------------------------------------------------------- what a sound was, in a word
  // The model gives every second of sound 521 scores, one for each kind of sound it knows. The kind with the highest
  // score names that second, when that kind belongs to one of the groups below and its score reaches the group's
  // "min". An event gets the name most of its seconds agree on, when at least "need" of them do (namer(), below).
  // The numbers were chosen with 2,540 real recordings (the 2,000 clips of the ESC-50 collection, 428 clips of people
  // talking and 112 of music), each put through this very code: with them, every name below was right at least 93
  // times in 100, and a recording it could not name stayed "Sound". tools/test-monitor.js lists what was measured.
  const rng = (a, b) => { const o = []; for (let i = a; i <= b; i++) o.push(i); return o; };
  const NAMES = {
    voice: { idx: [0, 1, 2, 3, 4, 5, 63, 64, 65].concat(rng(6, 18), rng(24, 32)), min: 0.7, need: 1 },   // talking, shouting, laughing, singing
    cry: { idx: [19, 20, 21, 22], min: 0.6, need: 2 },                       // a baby crying, sobbing
    music: { idx: rng(132, 194).concat(rng(203, 276)), min: 0.8, need: 3 },  // music, and every instrument
    bells: { idx: rng(195, 202), min: 0.5, need: 2 },                        // a bell, chimes
    cough: { idx: [42, 43, 44], min: 0.5, need: 2 },                         // coughing, sneezing
    breath: { idx: [23, 36, 37, 38, 39, 40], min: 0.6, need: 2 },            // breathing, snoring
    steps: { idx: [46, 47, 48], min: 0.4, need: 2 },                         // footsteps
    clap: { idx: [58, 61, 62], min: 0.5, need: 2 },                          // clapping
    dog: { idx: rng(69, 75).concat([117]), min: 0.7, need: 2 },              // a dog
    cat: { idx: rng(76, 80), min: 0.5, need: 2 },                            // a cat
    bird: { idx: rng(106, 116), min: 0.6, need: 2 },                         // a bird
    knock: { idx: [353, 354], min: 0.5, need: 2 },                           // knocking, tapping
    glass: { idx: [435, 436, 437, 463, 464], min: 0.5, need: 1 },            // glass breaking, a crash
    water: { idx: [282, 283, 284, 285, 286, 287, 288, 289, 291, 364, 365, 366, 368, 438, 439, 440, 442, 443, 444, 445, 446, 450], min: 0.5, need: 2 },   // a tap, rain, a flush
    storm: { idx: [277, 278, 279, 280, 281], min: 0.5, need: 2 },            // thunder, wind
    alarm: { idx: [304, 313, 316, 317, 318, 319, 349, 350, 382, 389, 390, 391, 392, 393, 394, 475].concat(rng(383, 388)), min: 0.5, need: 2 },   // an alarm, a siren, a phone, a doorbell
    engine: { idx: rng(294, 303).concat(rng(305, 312), [315], rng(320, 347), [362, 363, 367, 370, 371, 376, 405, 406, 407], rng(412, 419)), min: 0.7, need: 2 },   // a car, a vacuum cleaner, a drill
    typing: { idx: [378, 379, 380], min: 0.6, need: 2 },                     // a keyboard
    bang: { idx: rng(420, 430).concat([352, 454, 455, 460]), min: 0.8, need: 2 }   // a bang, a thud, a slam
  };
  // kinds of sound that say nothing about what it was ("animal", "inside, small room", "noise"): never the winner
  const VAGUE = [56, 67, 68, 103, 133, 494, 498].concat(rng(500, 520));
  // kinds it knows but that get no name here (farm animals, insects and frogs, doors, fire, clocks): when one of
  // them wins a second, that second has no name, instead of the name of whatever came next
  const NAME_OF = (() => {
    const m = new Array(521).fill('');
    for (const i of VAGUE) m[i] = '-';
    for (const k in NAMES) for (const i of NAMES[k].idx) if (!m[i]) m[i] = k;
    return m;
  })();
  // one second of sound: sc is the model's scores by number. Gives { name, score }; name is '' when it has none.
  function nameOf(sc) {
    let best = -1, bs = 0;
    for (let i = 0; i < sc.length; i++) { const v = sc[i]; if (v > bs && NAME_OF[i] !== '-') { bs = v; best = i; } }
    const name = best >= 0 ? NAME_OF[best] : '';
    return { name: name && bs >= NAMES[name].min ? name : '', score: bs };
  }
  // the name of one event, from its seconds: add(name, score) for each, best() says what it is so far ('' = not sure)
  function namer() {
    const cnt = {}, sum = {};
    return {
      add(name, score) { if (!name || !NAMES[name]) return; cnt[name] = (cnt[name] || 0) + 1; sum[name] = (sum[name] || 0) + (score || 0); },
      best() {
        let top = '';
        for (const k in cnt) if (!top || cnt[k] > cnt[top] || (cnt[k] === cnt[top] && sum[k] > sum[top])) top = k;
        return top && cnt[top] >= NAMES[top].need ? top : '';
      }
    };
  }

  let audioLib = null, visionLib = null;
  const simd = () => { try { return WebAssembly.validate(new Uint8Array([0, 97, 115, 109, 1, 0, 0, 0, 1, 5, 1, 96, 0, 1, 123, 3, 2, 1, 0, 10, 10, 1, 8, 0, 65, 0, 253, 15, 253, 98, 11])); } catch (e) { return false; } };
  const canSmart = () => typeof WebAssembly === 'object' && simd();
  async function loadAudio() {
    if (!canSmart()) throw new Error('old');
    if (!audioLib) audioLib = import(HERE + 'ml/tasks-audio.js?v=1').catch(e => { audioLib = null; throw e; });
    return audioLib;
  }
  // o: { onKind(kind, score), onName(name, score) }. on: { cry: true, bark: false, ... } (which kinds to listen for);
  // more: { name: true } to also say what each second of sound was (onName; name is '' when it cannot tell)
  let clfP = null;
  function smart(o) {
    let clf = null, state = 'off', on = {}, any = false, naming = false, hop = 0, heldUntil = 0, tries = 0;
    const ring = new Float32Array(15600);
    let filled = 0;
    const hits = {};         // kind -> times of the last windows that said so
    const M = {
      state: () => state,   // 'off' | 'loading' | 'ready' | 'failed' | 'old' (this browser cannot run it)
      last: null,
      set(v, more) { on = Object.assign({}, v || {}); naming = !!(more && more.name); any = naming || Object.keys(KINDS).some(k => on[k]); if (any) load(); },
      hold(ms) { heldUntil = Math.max(heldUntil, now() + ms); },
      unhold(tail) { heldUntil = now() + (tail || 0); },
      // floorDb: the room's quiet, from sound(); the model only runs for something clearly above it
      push(block, db, floorDb) {
        if (block.length >= 15600) { ring.set(block.subarray(block.length - 15600)); filled = 15600; }
        else { ring.copyWithin(0, block.length); ring.set(block, 15600 - block.length); filled = Math.min(15600, filled + block.length); }
        hop += block.length;
        if (hop < 7800 || filled < 15600) return;
        hop = 0;
        if (!clf || !any || state !== 'ready' || now() < heldUntil) return;
        let s = 0;
        for (let i = 0; i < ring.length; i++) s += ring[i] * ring[i];
        const rms = Math.sqrt(s / ring.length), wdb = 20 * Math.log10(Math.max(1e-6, rms));
        if (wdb < -62 || (floorDb != null && wdb < floorDb + 4)) return;
        // (evened out to an ordinary loudness, so a far cry counts like a near one)
        const g = Math.min(30, Math.max(1, 0.05 / rms));
        let win = ring;
        if (g > 1.01) { win = new Float32Array(15600); for (let i = 0; i < 15600; i++) win[i] = clamp(ring[i] * g, -1, 1); }
        let cats;
        try { cats = clf.classify(win, 16000)[0].classifications[0].categories; } catch (e) { return; }
        const sc = [];
        for (const c of cats) sc[c.index] = c.score;
        if (naming && o.onName) { try { const n = nameOf(sc); o.onName(n.name, n.score); } catch (e) {} }
        let best = '', bestOver = 0, bestScore = 0;
        for (const k in KINDS) {
          if (!on[k]) continue;
          let v = 0;
          for (const i of KINDS[k].idx) if (sc[i] > v) v = sc[i];
          if (v >= KINDS[k].min && v - KINDS[k].min >= bestOver) { best = k; bestOver = v - KINDS[k].min; bestScore = v; }
        }
        M.last = { at: now(), best, score: bestScore };
        if (!best) return;
        const h = hits[best] = (hits[best] || []).filter(t => now() - t < 6000);
        h.push(now());
        if (h.length >= KINDS[best].need && o.onKind) { try { o.onKind(best, bestScore); } catch (e) {} }
      },
      stop() { clf = null; state = 'off'; }
    };
    async function load() {
      if (clf || state === 'loading' || state === 'old' || tries >= 3) return;
      if (!canSmart()) { state = 'old'; tell(); return; }
      state = 'loading'; tries++; tell();
      try {
        if (!clfP) clfP = loadAudio().then(mp => mp.AudioClassifier.createFromOptions({ wasmLoaderPath: HERE + 'ml/audio_wasm_internal.js', wasmBinaryPath: HERE + 'ml/audio_wasm_internal.wasm' },
          { baseOptions: { modelAssetPath: HERE + 'ml/yamnet.tflite' }, maxResults: -1, scoreThreshold: 0 })).catch(e => { clfP = null; throw e; });
        clf = await clfP;
        state = 'ready';
      } catch (e) { state = 'failed'; setTimeout(() => { if (state === 'failed' && any) load(); }, 20000); }
      tell();
    }
    function tell() { if (o.onState) { try { o.onState(state); } catch (e) {} } }
    return M;
  }

  // ---------------------------------------------------------------- movement
  // The picture, made very small and grey (64 by 48), next to itself half a second ago, in 192 squares. A square
  // counts as changed when it changed clearly more than the picture's own grain. Most of the picture changing at once
  // is the light (a lamp, the sun, the camera adjusting), not movement. o: { onLevel(0..100), onMove(part 0..1) }.
  // sens: 0 off, 1 only big movement, 2 normal, 3 small movement too.
  const MOVE = { 1: 0.07, 2: 0.022, 3: 0.008 };
  function motion(o) {
    const W = 64, H = 48, BW = 16, BH = 12;
    const cv = document.createElement('canvas'); cv.width = W; cv.height = H;
    const cx = cv.getContext('2d', { willReadFrequently: true });
    let prev = null, sens = 0, streak = 0, born = now(), skip = 0;
    const cur = new Float32Array(BW * BH), dif = new Float32Array(BW * BH);
    const M = {
      level: 0, part: 0, luma: 128, light: false, canvas: cv,
      set(v) { sens = v | 0; },
      reset() { prev = null; streak = 0; born = now(); },
      // one look at the picture (a <video>); call it about twice a second
      tick(video) {
        if (!video || !video.videoWidth) return;
        try { cx.drawImage(video, 0, 0, W, H); } catch (e) { return; }
        let d;
        try { d = cx.getImageData(0, 0, W, H).data; } catch (e) { return; }
        cur.fill(0);
        let sum = 0;
        for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) {
          const i = (y * W + x) * 4, l = d[i] * 0.3 + d[i + 1] * 0.59 + d[i + 2] * 0.11;
          cur[(y >> 2) * BW + (x >> 2)] += l; sum += l;
        }
        for (let i = 0; i < cur.length; i++) cur[i] /= 16;
        const luma = sum / (W * H);
        if (!prev) { prev = Float32Array.from(cur); M.luma = luma; return; }
        const shift = luma - M.luma;
        M.luma = luma;
        let same = 0;
        for (let i = 0; i < cur.length; i++) { const x = cur[i] - prev[i]; dif[i] = Math.abs(x); if (x * shift > 0 && dif[i] > 2) same++; }
        prev.set(cur);
        // (the picture's own grain: what the calmest quarter of the squares changed by. A square has to change by
        // much more than that to count.)
        const sorted = Float32Array.from(dif).sort();
        const thr = Math.max(4.5, sorted[sorted.length >> 2] * 10.5);
        let n = 0;
        for (let i = 0; i < dif.length; i++) if (dif[i] > thr) n++;
        const part = n / dif.length;
        // (the light: the whole picture got brighter or darker together. Something that moves changes its own
        // squares, some brighter and some darker, and leaves the rest alone.)
        M.light = Math.abs(shift) > 4 && same / cur.length > 0.8;
        if (M.light) { skip = 2; streak = 0; M.part = 0; M.level = 0; if (o.onLevel) o.onLevel(0); return; }
        if (skip > 0) { skip--; return; }
        M.part = part;
        M.level = Math.round(clamp(Math.sqrt(part / 0.3), 0, 1) * 100);
        if (o.onLevel) { try { o.onLevel(M.level); } catch (e) {} }
        const need = MOVE[sens];
        if (need && part >= need && now() - born > 3000) { streak++; if (streak >= 2 && o.onMove) { try { o.onMove(part); } catch (e) {} } }
        else streak = 0;
      }
    };
    return M;
  }

  // ---------------------------------------------------------------- people, dogs and cats in the picture
  // The model looks at a small copy of the picture (a dim one is brightened first; a dark one is not looked at, and
  // dark() says so). "In the picture" has to be seen twice in the last three looks, and "gone" takes four looks in a
  // row without, so a person half behind a door does not come and go ten times.
  // o: { onCome(what), onGo(what), onState(state) }. on: { person, dog, cat }.
  const WHO = ['person', 'dog', 'cat'];
  function who(o) {
    let det = null, state = 'off', on = {}, tries = 0, busy = false;
    const cv = document.createElement('canvas'), cx = cv.getContext('2d', { willReadFrequently: true });
    const seen = { person: [], dog: [], cat: [] }, here = { person: 0, dog: 0, cat: 0 }, miss = { person: 0, dog: 0, cat: 0 };
    let first = true, lastAt = 0;
    const M = {
      state: () => state, dark: false, here, lastMs: 0,
      any: () => WHO.some(k => on[k]),
      set(v) { const was = WHO.map(k => !!on[k]).join(); on = Object.assign({}, v || {}); if (WHO.map(k => !!on[k]).join() !== was) M.reset(); if (M.any()) load(); },
      // someone or something is "going": looks are wanted soon even without movement
      pending: () => WHO.some(k => on[k] && here[k] > 0 && miss[k] > 0),
      due: every => now() - lastAt >= every,
      reset() { for (const k of WHO) { seen[k] = []; here[k] = 0; miss[k] = 0; } first = true; },
      // one look (a <video>); gives back what it saw, or null when it did not look
      look(video) {
        if (!det || state !== 'ready' || busy || !video || !video.videoWidth) return null;
        busy = true;
        try {
          const k = 320 / video.videoWidth;
          cv.width = 320; cv.height = Math.max(1, Math.round(video.videoHeight * k));
          cx.drawImage(video, 0, 0, cv.width, cv.height);
          const im = cx.getImageData(0, 0, cv.width, cv.height), a = im.data;
          let sum = 0, n = 0;
          for (let i = 0; i < a.length; i += 16) { sum += a[i] * 0.3 + a[i + 1] * 0.59 + a[i + 2] * 0.11; n++; }
          const mean = sum / n;
          M.dark = mean < 18;
          lastAt = now();
          if (M.dark) return null;
          const g = Math.min(8, 105 / Math.max(1, mean));
          if (g > 1.25) { for (let i = 0; i < a.length; i += 4) { a[i] = Math.min(255, a[i] * g); a[i + 1] = Math.min(255, a[i + 1] * g); a[i + 2] = Math.min(255, a[i + 2] * g); } cx.putImageData(im, 0, 0); }
          const t0 = performance.now();
          const r = det.detect(cv);
          M.lastMs = Math.round(performance.now() - t0);
          const count = { person: 0, dog: 0, cat: 0 };
          for (const d of r.detections) {
            const c = d.categories[0], b = d.boundingBox;
            if (c && count[c.categoryName] != null && c.score >= 0.4 && b.width * b.height >= 0.02 * cv.width * cv.height) count[c.categoryName]++;
          }
          for (const w of WHO) {
            if (!on[w]) continue;
            const s = seen[w]; s.push(count[w]); if (s.length > 3) s.shift();
            // (how many are there: what at least two of the last three looks agree on)
            const sorted = s.slice().sort((x, y) => x - y), n2 = s.length >= 2 ? sorted[sorted.length - 2] : 0;
            if (n2 > here[w]) { const was = here[w]; here[w] = n2; miss[w] = 0; if (!first || was > 0) fire(o.onCome, w, n2); }
            else if (count[w] < here[w]) { miss[w]++; if (miss[w] >= 4) { here[w] = Math.max(...s.slice(-3)); miss[w] = 0; fire(o.onGo, w, here[w]); } }
            else miss[w] = 0;
          }
          // (who is there when the looking starts is not news)
          if (first && WHO.every(w => !on[w] || seen[w].length >= 3)) first = false;
          return count;
        } catch (e) { return null; } finally { busy = false; }
      },
      stop() { try { if (det) det.close(); } catch (e) {} det = null; state = 'off'; }
    };
    function fire(fn, w, n) { if (fn) { try { fn(w, n); } catch (e) {} } }
    async function load() {
      if (det || state === 'loading' || state === 'old' || tries >= 3) return;
      if (!canSmart()) { state = 'old'; tell(); return; }
      state = 'loading'; tries++; tell();
      try {
        if (!visionLib) visionLib = import(HERE + 'ml/tasks-vision.js?v=1').catch(e => { visionLib = null; throw e; });
        const mp = await visionLib;
        det = await mp.ObjectDetector.createFromOptions({ wasmLoaderPath: HERE + 'ml/vision_wasm_internal.js', wasmBinaryPath: HERE + 'ml/vision_wasm_internal.wasm' },
          { baseOptions: { modelAssetPath: HERE + 'ml/efficientdet_lite0.tflite', delegate: 'CPU' }, runningMode: 'IMAGE', scoreThreshold: 0.3, maxResults: 12, categoryAllowlist: WHO });
        state = 'ready';
      } catch (e) { state = 'failed'; setTimeout(() => { if (state === 'failed' && M.any()) load(); }, 20000); }
      tell();
    }
    function tell() { if (o.onState) { try { o.onState(state); } catch (e) {} } }
    return M;
  }

  // ---------------------------------------------------------------- moving again after a long quiet spell
  // A sleeper who wakes up moves, and keeps moving. So: no movement for a good while (ten minutes), then movement
  // on and off for some seconds. It is a rule of thumb, not a look at the eyes, and the page says so.
  // o: { onWake() }. tick(moving) with each look of motion().
  function stir(o) {
    const QUIET = (TEST && TEST.monQuiet) || 10 * 60000, SPAN = 20000, NEED = 5;
    let last = now(), start = 0, n = 0, up = false;
    return {
      quietFor: () => now() - last,
      tick(moving) {
        if (!moving) return;
        const t = now();
        if (up && t - last < 60000) { last = t; o.onWake(); return; }
        up = false;
        if (t - last >= QUIET) { start = t; n = 0; }
        last = t;
        if (start && t - start <= SPAN) { if (++n >= NEED) { up = true; start = 0; o.onWake(); } }
        else start = 0;
      }
    };
  }

  // ---------------------------------------------------------------- events
  // Whatever the parts above notice becomes one event for as long as it goes on: it starts with the first thing
  // noticed, grows as more is noticed (a movement, then a cry), and is over when nothing was noticed for a few
  // seconds. o: { onEvent(ev, what) } with what: 'start' | 'more' (a new kind in it) | 'still' (a minute on, and it
  // still goes on) | 'end'. ev: { id, at, end, kinds: [...], top }.
  // The kinds, the most telling first: what the alert says is the first of these that is in the event.
  const ORDER = ['glass', 'cry', 'bark', 'meow', 'cough', 'wake', 'in.person', 'out.person', 'in.dog', 'out.dog', 'in.cat', 'out.cat', 'sound', 'bigmove', 'move'];
  const SOUNDS = ['glass', 'cry', 'bark', 'meow', 'cough', 'sound'];
  const isSound = k => SOUNDS.includes(k);
  const topOf = kinds => ORDER.find(k => kinds.includes(k)) || kinds[0] || '';
  function engine(o) {
    const CALM = (TEST && TEST.monCalm) || 8000, LONG = (TEST && TEST.monLong) || 5 * 60000, STILL = (TEST && TEST.monStill) || 60000;
    let ev = null, lastAt = 0, stillAt = 0, lastEnd = 0;
    const tell = what => { if (o.onEvent) { try { o.onEvent(ev, what); } catch (e) {} } };
    const E = {
      current: () => ev,
      lastEnd: () => lastEnd,
      fire(kind) {
        const t = now();
        if (!ev) {
          ev = { id: t.toString(16) + Math.floor(Math.random() * 4096).toString(16).padStart(3, '0'), at: t, end: 0, kinds: [kind], top: kind };
          lastAt = stillAt = t;
          tell('start');
          return ev;
        }
        lastAt = t;
        if (!ev.kinds.includes(kind)) { ev.kinds.push(kind); const was = ev.top; ev.top = topOf(ev.kinds); tell(ev.top !== was ? 'more' : 'kind'); }
        return ev;
      },
      tick() {
        if (!ev) return;
        const t = now();
        if (t - lastAt >= CALM || t - ev.at >= LONG) { ev.end = t; tell('end'); lastEnd = t; ev = null; return; }
        if (t - stillAt >= STILL) { stillAt = t; tell('still'); }
      },
      stop() { if (ev) { ev.end = now(); tell('end'); lastEnd = ev.end; ev = null; } }
    };
    return E;
  }

  return { resampler, ears, sound, smart, motion, who, stir, engine, KINDS, NAMES, nameOf, namer, ORDER, WHO, isSound, topOf, canSmart };
})();
if (typeof module !== 'undefined' && module.exports) module.exports = BVSENSE;
