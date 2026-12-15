// Checks the Blokvane Monitor app (go/monitor.*, go/mon-*.js) without a browser:
//   - every text the app shows has its words in each of the six other languages (go/lang/mon-<code>.js), with the
//     same {places} as the English text, and no language file holds words the app no longer uses
//   - the page loads the files it names, they are all there (the two small models and their engine in go/ml too),
//     and the page may run them (its own scripts and WebAssembly, nothing made from text)
//   - nothing in the app is written with a long dash
//   - an alert for a phone that has Monitor closed is locked the standard way (go/mon-push.js gives the very bytes of
//     the example in RFC 8291), a sound gets a name only when enough of its seconds agree (go/mon-sense.js), and the
//     sound of an event starts before the noise that set it off (go/mon-clips.js)
//   node tools/test-monitor.js            checks, and says what is wrong (exit 1)
//   node tools/test-monitor.js --english  prints every English text, one per line (for a translator)
//
// How well the camera tells sounds apart was measured with real recordings (the ESC-50 set, 538 clips of 5 seconds,
// run through go/mon-sense.js itself, the way the camera page does; the clips are not kept here: they may be used
// for checks but not passed on). Out of 40 clips of each kind, and 498 clips of other sounds:
//   a baby crying    37 noticed   2 other sounds taken for one (a cat, a creaking door)
//   a dog barking    40 noticed   1 or 2
//   a cat            32 to 35     2 or 3 (a crying baby among them: the two can sound alike)
//   a cough          31 to 38     5 to 8 (a sneeze, a laugh, heavy breathing)
//   glass breaking   25 to 32     0 to 3
// (the lower numbers: the same clips made 30 dB quieter). People, dogs and cats in the picture were measured on 1,349
// photos the model had never seen (COCO val2017): a person 92% found (1.3% of photos without one said to have one),
// a cat 85%, a dog 80%; in dim light 88%, 77%, 73%; in the dark it does not work, and the camera says so.
// The browser's own "noise suppression" has to stay off for the camera's microphone: with it on, a cry is no longer
// known for one (measured). That is why monitor.js asks for the microphone without it.
//
// What a sound was ("A voice", "Music", "Knocking"...) was measured with 2,540 real recordings put through
// go/mon-sense.js itself (BVSENSE.nameOf for each second, BVSENSE.namer for the recording): the 2,000 clips of ESC-50
// (40 of each of 50 kinds), 428 clips of people talking (short single words among them) and 112 of music. A
// recording gets a name only when the model is sure; 1,511 got one, the others stayed "Sound". Of the recordings
// given each name, how many were that (and how many of all the recordings of that kind it found):
//   a voice 419 of 443 (found 90%)       a baby crying 31 of 32 (78%)        music 100 of 105 (89%)
//   a bell 39 of 39 (97%)                coughing or sneezing 43 of 45 (54%) breathing or snoring 49 of 51 (61%)
//   footsteps 20 of 20 (50%)             clapping 26 of 27 (65%)             a dog 38 of 40 (95%)
//   a cat 28 of 29 (70%)                 a bird 66 of 68 (82%)               knocking 21 of 22 (53%)
//   glass breaking 30 of 30 (75%)        water 151 of 160 (76%)              thunder or wind 43 of 44 (54%)
//   an alarm or ringing 71 of 76 (89%)   an engine or a machine 190 of 198 (53%)
//   typing 38 of 40 (47%)                a bang 40 of 42 (50%)
// So a name is right at least 93 times in 100 on these recordings, and about four in ten sounds keep the plain word
// "Sound". These are clean recordings of one thing at a time; in a real room, with echo and two sounds at once, it
// will be right less often. A phone ringing and a doorbell share the name "an alarm or ringing" and could not be
// measured (no such recordings in the set).
const fs = require('fs');
const path = require('path');
const GO = path.join(__dirname, '..', 'go');
const LANGS = ['es', 'fr', 'ar', 'hi', 'bn', 'zh'];
const read = f => fs.readFileSync(path.join(GO, f), 'utf8');
const js = read('monitor.js');

function english() {
  const out = [], seen = new Set();
  const re = /\bT\(\s*('(?:[^'\\]|\\.)*'|"(?:[^"\\]|\\.)*")/g;
  let m;
  while ((m = re.exec(js))) {
    const s = (0, eval)(m[1]);
    if (!seen.has(s)) { seen.add(s); out.push(s); }
  }
  return out;
}
function words(code) {
  const got = {};
  const BVMON = { add(c, w) { got[c] = w; } };
  try { new Function('BVMON', read('lang/mon-' + code + '.js'))(BVMON); } catch (e) { return null; }
  return got[code] || null;
}
const places = s => (s.match(/\{\w+\}/g) || []).sort().join(',');

if (process.argv.includes('--english')) { console.log(english().join('\n')); process.exit(0); }
const bad = [];
const en = english();
for (const code of LANGS) {
  const w = words(code);
  if (!w) { bad.push(code + ': go/lang/mon-' + code + '.js is missing or cannot be read'); continue; }
  for (const s of en) {
    if (typeof w[s] !== 'string' || !w[s].trim()) bad.push(code + ': no words for: ' + s);
    else if (places(w[s]) !== places(s)) bad.push(code + ': other {places} than the English text: ' + s);
  }
  for (const k of Object.keys(w)) if (!en.includes(k)) bad.push(code + ': words for a text the app no longer has: ' + k);
}
// the page and its files
const html = read('monitor.html');
const v = (/const V = '([^']+)'/.exec(js) || [])[1];
for (const f of ['monitor.css', 'monitor.js']) {
  const m = new RegExp(f.replace('.', '\\.') + '\\?v=([0-9a-z.]+)').exec(html);
  if (!m) bad.push('monitor.html does not load ' + f + ' with a version');
  else if (m[1] !== v) bad.push('monitor.html loads ' + f + '?v=' + m[1] + ', the script says version ' + v);
}
for (const m of html.matchAll(/(?:src|href)="([^"?#:]+)(?:\?[^"]*)?"/g)) if (!fs.existsSync(path.join(GO, m[1]))) bad.push('monitor.html names a file that is not there: ' + m[1]);
for (const f of ['mon-sense.js', 'mon-clips.js', 'mon-push.js', 'mon-tap.js', 'stores.js', 'sw.js', 'cast-config.js', 'vendor/jsQR.min.js', 'mon-192.png', 'mon-512.png', 'mon-maskable-512.png', 'mon-apple-touch.png', 'mon-badge.png',
  'ml/tasks-audio.js', 'ml/audio_wasm_internal.js', 'ml/audio_wasm_internal.wasm', 'ml/yamnet.tflite', 'ml/tasks-vision.js', 'ml/vision_wasm_internal.js', 'ml/vision_wasm_internal.wasm', 'ml/efficientdet_lite0.tflite', 'ml/NOTICE.txt']) if (!fs.existsSync(path.join(GO, f))) bad.push('missing: go/' + f);
// (the scripts other files name by themselves)
const sense = read('mon-sense.js');
for (const m of sense.matchAll(/HERE \+ '([^'?]+)/g)) if (!fs.existsSync(path.join(GO, m[1]))) bad.push('mon-sense.js names a file that is not there: ' + m[1]);
for (const m of js.matchAll(/'(lang\/mon-|vendor\/)[^']*'/g)) { /* built from parts, checked above */ }
const csp = (/Content-Security-Policy" content="([^"]+)"/.exec(html) || [])[1] || '';
// (Google's Cast script is the one script from elsewhere: Chrome on Android needs it to show a camera on a TV, and
// monitor.js fetches it only when someone taps "Show on a TV")
if (!/script-src 'self' 'wasm-unsafe-eval' https:\/\/www\.gstatic\.com;/.test(csp)) bad.push('monitor.html: scripts must be the page\'s own, plus WebAssembly and Google\'s Cast script, and nothing else');
// (the page talks to the relays where two devices find each other, and to Blokvane's server for one thing: passing a
// locked alert on to a phone that has Monitor closed)
if (!/connect-src 'self' blob: https:\/\/blokvane\.com wss:;/.test(csp)) bad.push('monitor.html: the page may talk to the relays and to blokvane.com, and to nothing else');
if (!/frame-src 'none'/.test(csp) || !/object-src 'none'/.test(csp)) bad.push('monitor.html: no frames and no plug-ins');
if (/unsafe-eval'/.test(csp.replace(/'wasm-unsafe-eval'/g, '')) || /script-src[^;]*'unsafe-inline'/.test(csp)) bad.push('monitor.html: the page may not run text as code');
try { const m = JSON.parse(read('monitor.webmanifest')); if (m.start_url !== 'monitor.html' || m.scope !== 'monitor.html' || !m.icons || m.icons.length < 3) bad.push('monitor.webmanifest: start, scope or icons are not right'); } catch (e) { bad.push('monitor.webmanifest cannot be read'); }
if (!/noiseSuppression: false/.test(js)) bad.push('monitor.js: the camera\'s microphone must be asked for without noise suppression (a cry is not recognized with it)');
// (the app's link for Android: the page may only be opened by Blokvane's own app)
try { const a = JSON.parse(fs.readFileSync(path.join(GO, '..', '.well-known', 'assetlinks.json'), 'utf8')); if (!a[0] || a[0].target.package_name !== 'com.blokvane.app' || !/^([0-9A-F]{2}:){31}[0-9A-F]{2}$/.test(a[0].target.sha256_cert_fingerprints[0])) bad.push('.well-known/assetlinks.json: the app or its key is not right'); } catch (e) { bad.push('.well-known/assetlinks.json is missing or cannot be read'); }
for (const f of ['monitor.js', 'monitor.css', 'monitor.html', 'monitor.webmanifest', 'mon-sense.js', 'mon-clips.js', 'mon-push.js', 'mon-tap.js', 'sw.js', 'stores.js', 'ml/NOTICE.txt'].concat(LANGS.map(c => 'lang/mon-' + c + '.js'))) {
  if (fs.existsSync(path.join(GO, f)) && /[—–]/.test(read(f))) bad.push('a long dash in go/' + f);
}
// (text typed as an escape must stay an escape: a real "line separator" inside a script breaks it in some browsers)
for (const f of ['monitor.js', 'mon-push.js', 'mon-sense.js', 'mon-clips.js', 'sw.js']) if (/[\u2028\u2029\u0000]/.test(read(f))) bad.push('a character that breaks scripts in go/' + f);

// ---------- the parts that can be checked without a browser ----------
const SENSE = require(path.join(GO, 'mon-sense.js')), CLIPS = require(path.join(GO, 'mon-clips.js')), PUSH = require(path.join(GO, 'mon-push.js'));
// the names of sounds: the same ones in the camera's code, in the app's words and in the alert a closed phone shows
const nameKeys = Object.keys(SENSE.NAMES).sort().join();
const appNames = (/const NAMES = \(\) => \(\{([\s\S]*?)\}\);/.exec(js) || [])[1] || '';
if ([...appNames.matchAll(/(\w+): T\(/g)].map(m => m[1]).sort().join() !== nameKeys) bad.push('monitor.js: NAMES() must have the very names mon-sense.js can give');
const swNames = (/names: \{([\s\S]*?)\}, some:/.exec(read('sw.js')) || [])[1] || '';
if ([...swNames.matchAll(/(\w+): '/g)].map(m => m[1]).sort().join() !== nameKeys) bad.push('sw.js: the names of sounds must be the very names mon-sense.js can give');
{
  // one second of sound, as the model scores it: 521 numbers. The winner names it, when it is sure enough.
  const sec = o => { const a = new Array(521).fill(0); for (const k in o) a[+k] = o[k]; return a; };
  const one = o => SENSE.nameOf(sec(o)).name;
  if (one({ 0: 0.9 }) !== 'voice' || one({ 0: 0.6 }) !== '') bad.push('names: speech at 0.9 is a voice, and at 0.6 it is not sure');
  if (one({ 132: 0.95, 148: 0.5 }) !== 'music') bad.push('names: music is music');
  // ("animal" and "inside, small room" say nothing: the kind right after them names the second)
  if (one({ 67: 0.99, 500: 0.97, 70: 0.8 }) !== 'dog') bad.push('names: a bark under "animal" is a dog');
  // (a kind it knows but has no name for wins the second: no name, instead of the runner-up's)
  if (one({ 86: 0.9, 0: 0.8 }) !== '') bad.push('names: a cow that outscores a voice is not a voice');
  const ev = list => { const n = SENSE.namer(); for (const [name, score] of list) n.add(name, score); return n.best(); };
  if (ev([['dog', 0.9]]) !== '' || ev([['dog', 0.9], ['dog', 0.8]]) !== 'dog') bad.push('names: a dog needs two seconds that agree');
  if (ev([['voice', 0.9]]) !== 'voice' || ev([['glass', 0.6]]) !== 'glass') bad.push('names: a voice and breaking glass need one');
  if (ev([['music', 0.9], ['music', 0.9], ['voice', 0.9], ['voice', 0.9], ['voice', 0.8]]) !== 'voice') bad.push('names: most seconds decide');
  if (ev([['', 0.9], ['nothing', 0.9]]) !== '') bad.push('names: no name from seconds without one');
}
{
  // the sound of an event: 2.5 seconds are always held, so what is kept begins before the noise
  const k = CLIPS.keeper(16000, 2.5, 1);
  const quiet = new Float32Array(1600).fill(0.25), loud = new Float32Array(1600).fill(0.5);
  for (let i = 0; i < 40; i++) k.push(quiet);
  const h = k.start();
  if (!h || k.start() !== null) bad.push('sound: one sound is taken at a time');
  for (let i = 0; i < 12; i++) k.push(loud);
  const w = Buffer.from(CLIPS.wav(new Float32Array([0, 0.5, -0.5, 1]), 16000));
  if (w.toString('latin1', 0, 4) !== 'RIFF' || w.toString('latin1', 8, 12) !== 'WAVE' || w.readUInt32LE(24) !== 16000 || w.readInt16LE(46) !== 16384 || w.length !== 52) bad.push('sound: the file is not a plain 16-bit WAV');
  globalThis.__snd = h ? h.done : Promise.resolve(null);
}
(async () => {
  try {
    const out = await globalThis.__snd;
    if (!out || out.ms !== 3500 || out.blob.size !== 44 + 3.5 * 16000 * 2) bad.push('sound: 2.5 seconds before and 1 second after make 3.5 seconds');
    else { const b = Buffer.from(await out.blob.arrayBuffer()); if (b.readInt16LE(44) !== Math.round(0.25 * 32767) || b.readInt16LE(44 + 2 * 40000) !== Math.round(0.5 * 32767)) bad.push('sound: the seconds before the noise must come first'); }
  } catch (e) { bad.push('sound: ' + e.message); }
  try {
    // RFC 8291, section 5: the example message, with the example's keys and salt, has to come out byte for byte
    const asPub = 'BP4z9KsN6nGRTbVYI_c7VJSPQTBtkgcy27mlmlMoZIIgDll6e3vCYLocInmYWAmS6TlzAC8wEqKK6PBru3jl7A8', asPriv = 'yfWPiYE-n46HLnH0KqZOF1fJJU3MYrct3AELtAQ-oRw';
    const uaPub = 'BCVxsr7N_eNgVRqvHtD0zTZsEc6-VV-JvLexhqUzORcxaOzi6-AYWXvTBHm4bjyPjs7Vd8pZGH6SRpkNtoIAiw4', auth = 'BTBZMqHH6r4Tts7J_aSIgg', salt = 'DGv6ra1nlYgDCS1FRnbzlw';
    const want = 'DGv6ra1nlYgDCS1FRnbzlwAAEABBBP4z9KsN6nGRTbVYI_c7VJSPQTBtkgcy27mlmlMoZIIgDll6e3vCYLocInmYWAmS6TlzAC8wEqKK6PBru3jl7A_yl95bQpu6cVPTpK4Mqgkf1CXztLVBSt2Ks3oZwbuwXPXLWyouBWLVWGNWQexSgSxsj_Qulcy4a-fN';
    const raw = PUSH.unb64u(asPub), EC = { name: 'ECDH', namedCurve: 'P-256' };
    const keys = { privateKey: await crypto.subtle.importKey('jwk', { kty: 'EC', crv: 'P-256', x: PUSH.b64u(raw.slice(1, 33)), y: PUSH.b64u(raw.slice(33, 65)), d: asPriv }, EC, true, ['deriveBits']), publicKey: await crypto.subtle.importKey('raw', raw, EC, true, []) };
    const sub = { e: 'https://push.example.net/push/JzLQ3raZJfFBR0aqvOMsLrt54w4rJUsV', p: uaPub, a: auth };
    if (PUSH.b64u(await PUSH.seal(sub, 'When I grow up, I want to be a watermelon', { keys, salt: PUSH.unb64u(salt) })) !== want) bad.push('alerts: the locked message is not what RFC 8291 says it must be');
    if (!PUSH.okSub(sub) || PUSH.okSub({ e: 'http://push.example.net/push/abcdefgh', p: uaPub, a: auth }) || PUSH.okSub({ e: sub.e, p: uaPub, a: 'AAAA' })) bad.push('alerts: an address for alerts must be https, with a public key and a 16-byte secret');
    // (every alert is locked with a new key: the same words never give the same bytes twice)
    const a1 = PUSH.b64u(await PUSH.seal(sub, 'x')), a2 = PUSH.b64u(await PUSH.seal(sub, 'x'));
    if (a1 === a2) bad.push('alerts: two alerts with the same words must not look the same');
    let long = false; try { await PUSH.seal(sub, 'x'.repeat(PUSH.MAX + 1)); } catch (e) { long = true; }
    if (!long) bad.push('alerts: a message too long for one alert must be refused');
  } catch (e) { bad.push('alerts: ' + e.message); }
  if (bad.length) { console.log(bad.slice(0, 80).join('\n')); console.log(bad.length + ' problem(s).'); process.exit(1); }
  console.log('The Monitor app: ' + en.length + ' texts, each in ' + LANGS.length + ' more languages. All good.');
})();
