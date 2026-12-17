// The rules of Scam Story Pause, published next to Blokvane's list as story.json, so a copy of Blokvane can pick up
// newer ones without a new release: the places where money moves, the sites of remote-control programs, and which
// signs make a story. The file a person reviews is tools/lists/story.json. It is made in the app's repository
// (blokvane-app: node tools/build-story.mjs writes blokvane/lib/guard/story.json) and copied here as it is.
//
// This robot only checks it and puts it in the folder to publish. A file with anything but site names and plain
// words in it is refused, and last time's story.json stays. Setting "on" to false in the file switches the card off
// in every copy of Blokvane within a day: the brake for a rule that turns out to stop people for nothing.
//
//   node tools/build-story.js --out <folder> [--prev <folder with the file published last time>] [--flag <file>]
'use strict';
const fs = require('fs'), path = require('path');
const HERE = path.join(__dirname, 'lists');
const MOMENTS = ['atm', 'giftcard', 'crypto', 'transfer', 'bank'], GROUPS = ['remote', 'fakehelp', 'pressure'];
const hostOk = (h) => typeof h === 'string' && h.length <= 120 && /^[a-z0-9][a-z0-9.-]*\.[a-z0-9-]{2,}$/.test(h);
const wordOk = (w) => typeof w === 'string' && w.length >= 3 && w.length <= 40 && /^[a-z0-9%+_ -]+$/.test(w);

// Every problem with the file, in plain words ([] when it is good).
function problems(d) {
  const out = [];
  if (!d || typeof d !== 'object' || Array.isArray(d) || d.format !== 1) return ['it is not a story rules file (format 1)'];
  if (typeof d.on !== 'boolean') out.push('"on" has to be true or false');
  if (!Number.isInteger(d.hours) || d.hours < 1 || d.hours > 72) out.push('"hours" has to be a whole number from 1 to 72');
  if (!Number.isInteger(d.wait) || d.wait < 5 || d.wait > 120) out.push('"wait" has to be a whole number from 5 to 120');
  if (typeof d.v !== 'string' || !/^[0-9a-z.-]{1,24}$/.test(d.v)) out.push('"v" has to be a short version, like a date');
  const m = d.moments;
  if (!m || typeof m !== 'object' || Array.isArray(m)) out.push('"moments" is missing');
  else {
    for (const k of Object.keys(m)) if (!MOMENTS.includes(k)) out.push('an unknown money moment: ' + k);
    for (const k of MOMENTS) {
      const one = m[k];
      if (!one) continue;
      for (const [field, ok] of [['hosts', hostOk], ['hostWords', wordOk], ['pathWords', wordOk], ['words', wordOk]]) {
        if (one[field] === undefined) continue;
        if (!Array.isArray(one[field])) { out.push(k + '.' + field + ' is not a list'); continue; }
        const bad = one[field].filter((x) => !ok(x));
        if (bad.length) out.push(k + '.' + field + ' has ' + bad.length + ' entries that are not ' + (ok === hostOk ? 'site names' : 'plain words') + ': ' + JSON.stringify(bad.slice(0, 3)));
      }
      for (const f of Object.keys(one)) if (!['hosts', 'hostWords', 'pathWords', 'words'].includes(f)) out.push(k + ' has an unknown part: ' + f);
    }
    if (!MOMENTS.some((k) => m[k])) out.push('no money moment is described');
  }
  const sites = d.remote && d.remote.sites;
  if (!sites || typeof sites !== 'object' || Array.isArray(sites)) out.push('"remote.sites" is missing');
  else for (const [h, name] of Object.entries(sites)) if (!hostOk(h) || typeof name !== 'string' || !name.trim() || name.length > 60 || /[<>]/.test(name)) out.push('a remote-control program site is not a site name with a plain name: ' + JSON.stringify([h, name]).slice(0, 80));
  if (!Array.isArray(d.paths) || !d.paths.length) out.push('"paths" is missing');
  else for (const p of d.paths) {
    if (!p || typeof p.id !== 'string' || !/^[a-z0-9]{1,20}$/.test(p.id)) { out.push('a path has no plain id'); continue; }
    const all = p.all || [], two = p.two || [];
    if (!Array.isArray(all) || !Array.isArray(two) || [...all, ...two].some((g) => !GROUPS.includes(g))) out.push('path ' + p.id + ' names a group of signs that does not exist');
    else if (!(all.length >= 2 || (!all.length && two.length >= 1))) out.push('path ' + p.id + ' has to need two signs: two groups under "all", or one or more under "two"');
    if (!Array.isArray(p.moments) || !p.moments.length || p.moments.some((x) => !MOMENTS.includes(x))) out.push('path ' + p.id + ' has no money moments, or one that does not exist');
    // (a visit to a bank or a payment app is everyday life: it is only ever stopped when a remote-control program is
    // one of the signs)
    else if ((p.moments.includes('bank') || p.moments.includes('transfer')) && !(Array.isArray(all) && all.includes('remote'))) out.push('path ' + p.id + ' would stop a bank or payment visit without a remote-control program among its signs');
  }
  return out;
}

function build(opts) {
  const o = Object.assign({ file: path.join(HERE, 'story.json') }, opts);
  const d = JSON.parse(fs.readFileSync(o.file, 'utf8'));
  const bad = problems(d);
  if (bad.length) throw new Error(bad.join('; '));
  const body = JSON.stringify(d);
  let prev = null;
  try { if (o.prev) prev = fs.readFileSync(path.join(o.prev, 'story.json'), 'utf8'); } catch (e) { prev = null; }
  fs.mkdirSync(o.out, { recursive: true });
  fs.writeFileSync(path.join(o.out, 'story.json'), body);
  const changed = prev !== body;
  if (changed && o.flag) fs.writeFileSync(o.flag, 'story\n', { flag: 'a' });
  return { changed, bytes: Buffer.byteLength(body), on: d.on };
}
function keepLast(o) {
  try { if (o.prev && o.out && fs.existsSync(path.join(o.prev, 'story.json')) && !fs.existsSync(path.join(o.out, 'story.json'))) { fs.mkdirSync(o.out, { recursive: true }); fs.copyFileSync(path.join(o.prev, 'story.json'), path.join(o.out, 'story.json')); } } catch (e) { /* nothing more can be done */ }
}

module.exports = { build, problems, keepLast };

if (require.main === module) {
  const arg = (k) => { const i = process.argv.indexOf('--' + k); return i > 0 ? process.argv[i + 1] : undefined; };
  const o = { out: arg('out') || 'story-out', prev: arg('prev'), flag: arg('flag') };
  try {
    const r = build(o);
    console.log('story.json: ' + r.bytes + ' bytes, the card is ' + (r.on ? 'on' : 'OFF for everyone') + (r.changed ? ', new.' : ', the same as last time.'));
  } catch (e) { console.error('story.json was not published: ' + e.message + ' Last time\'s file is kept.'); keepLast(o); process.exitCode = 1; }
}
