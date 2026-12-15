// Checks the Blokvane Monitor app (go/monitor.*, go/mon-*.js) without a browser:
//   - every text the app shows has its words in each of the six other languages (go/lang/mon-<code>.js), with the
//     same {places} as the English text, and no language file holds words the app no longer uses
//   - the page loads the files it names, they are all there (the two small models and their engine in go/ml too),
//     and the page may run them (its own scripts and WebAssembly, nothing made from text)
//   - nothing in the app is written with a long dash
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
for (const f of ['mon-sense.js', 'mon-clips.js', 'mon-tap.js', 'stores.js', 'sw.js', 'vendor/jsQR.min.js', 'mon-192.png', 'mon-512.png', 'mon-maskable-512.png', 'mon-apple-touch.png',
  'ml/tasks-audio.js', 'ml/audio_wasm_internal.js', 'ml/audio_wasm_internal.wasm', 'ml/yamnet.tflite', 'ml/tasks-vision.js', 'ml/vision_wasm_internal.js', 'ml/vision_wasm_internal.wasm', 'ml/efficientdet_lite0.tflite', 'ml/NOTICE.txt']) if (!fs.existsSync(path.join(GO, f))) bad.push('missing: go/' + f);
// (the scripts other files name by themselves)
const sense = read('mon-sense.js');
for (const m of sense.matchAll(/HERE \+ '([^'?]+)/g)) if (!fs.existsSync(path.join(GO, m[1]))) bad.push('mon-sense.js names a file that is not there: ' + m[1]);
for (const m of js.matchAll(/'(lang\/mon-|vendor\/)[^']*'/g)) { /* built from parts, checked above */ }
const csp = (/Content-Security-Policy" content="([^"]+)"/.exec(html) || [])[1] || '';
if (!/script-src 'self' 'wasm-unsafe-eval';/.test(csp)) bad.push('monitor.html: scripts must be the page\'s own, plus WebAssembly, and nothing else');
if (/unsafe-eval'/.test(csp.replace(/'wasm-unsafe-eval'/g, '')) || /script-src[^;]*'unsafe-inline'/.test(csp)) bad.push('monitor.html: the page may not run text as code');
try { const m = JSON.parse(read('monitor.webmanifest')); if (m.start_url !== 'monitor.html' || m.scope !== 'monitor.html' || !m.icons || m.icons.length < 3) bad.push('monitor.webmanifest: start, scope or icons are not right'); } catch (e) { bad.push('monitor.webmanifest cannot be read'); }
if (!/noiseSuppression: false/.test(js)) bad.push('monitor.js: the camera\'s microphone must be asked for without noise suppression (a cry is not recognized with it)');
// (the app's link for Android: the page may only be opened by Blokvane's own app)
try { const a = JSON.parse(fs.readFileSync(path.join(GO, '..', '.well-known', 'assetlinks.json'), 'utf8')); if (!a[0] || a[0].target.package_name !== 'com.blokvane.app' || !/^([0-9A-F]{2}:){31}[0-9A-F]{2}$/.test(a[0].target.sha256_cert_fingerprints[0])) bad.push('.well-known/assetlinks.json: the app or its key is not right'); } catch (e) { bad.push('.well-known/assetlinks.json is missing or cannot be read'); }
for (const f of ['monitor.js', 'monitor.css', 'monitor.html', 'monitor.webmanifest', 'mon-sense.js', 'mon-clips.js', 'mon-tap.js', 'stores.js', 'ml/NOTICE.txt'].concat(LANGS.map(c => 'lang/mon-' + c + '.js'))) {
  if (fs.existsSync(path.join(GO, f)) && /[—–]/.test(read(f))) bad.push('a long dash in go/' + f);
}
if (bad.length) { console.log(bad.slice(0, 80).join('\n')); console.log(bad.length + ' problem(s).'); process.exit(1); }
console.log('The Monitor app: ' + en.length + ' texts, each in ' + LANGS.length + ' more languages. All good.');
