// The official-sources robot: once a day it writes official.json, the "address book" Blokvane's download check uses
// to say where an installer really comes from ("Official source", "Not the official home of this app", or nothing
// when it can't tell).
//
// It reads Microsoft's public list of Windows apps, winget-pkgs (github.com/microsoft/winget-pkgs, MIT license): for
// every app, the addresses its installers are published at, for every version on the list. Nothing else is read.
// What it writes is plain data (names, sites and short fingerprints of addresses), never code:
//   apps:  one row per app: [name, home, places, marks]
//          home:   the app's own site, to show a person ("7-zip.org")
//          places: where its installers are published. '=host' is that host only. '.host' is the app's own site, and
//                  its parts (get.videolan.org under videolan.org). '/host/a/b' is one corner of a site many people
//                  publish on (github.com/ip7z/7zip): only addresses under that corner count.
//          marks:  'r' for a remote-control program (AnyDesk, TeamViewer ...): the reviewed list in
//                  tools/lists/official-names.json ("remote"), each one described that way by its own maker
//   names: installer file names with the version numbers taken out ("7z#-x#.exe"), each with the rows it belongs to.
//          Only names that one publisher uses, and that are not everyday names like setup.exe.
//   exact: fingerprints of the installer addresses of each app's two newest versions, each with its row. A
//          fingerprint is 24 hex digits (96 bits) of the address's SHA-256: long enough that nobody can make up
//          another address with the same fingerprint, even with the whole list to aim at. (12 digits would be
//          cheap to hit: with 40,000 fingerprints to aim at, a few billion tries.)
// The same two small functions, nameKey and placeKey, are in the extension (blokvane/lib/dlofficial.js): keep them
// the same. Both sides are tested with the same examples.
//
//   node tools/build-official.js --out <folder> [--prev <folder with the files published last time>]
//     [--repo <a clone of winget-pkgs> | --clone <address to clone, default the real one>]
//     [--daily: keep today's file if it is already made] [--flag <file>: written when there is a new official.json]
//   If anything fails, the folder to publish keeps last time's official.json and official-meta.json.
'use strict';
const fs = require('fs'), os = require('os'), path = require('path'), crypto = require('crypto');
const { spawn, spawnSync } = require('child_process');
const HERE = path.join(__dirname, 'lists');
const WINGET = 'https://github.com/microsoft/winget-pkgs';
const FILES = ['official.json', 'official-meta.json'];
const iso = (t) => new Date(t).toISOString().slice(0, 10);
const sha = (s) => crypto.createHash('sha256').update(s).digest('hex');

// ---------- the two functions the extension has too (blokvane/lib/dlofficial.js)

// An installer's file name with its version numbers taken out, so every version of an app has the same key:
//   "7z2606-x64.exe" -> "7z#-x#.exe"     "npp.8.9.Installer.x64.exe" -> "npp-#-installer-x#.exe"
//   "Firefox Setup 133.0.exe" -> "firefox-setup-#.exe"     "VSCodeUserSetup-x64-1.95.3.exe" -> "vscodeusersetup-x#.exe"
// '' when the name has no usable ending.
function nameKey(name) {
  let s = String(name == null ? '' : name).slice(0, 300).toLowerCase().trim();
  // (the browser's own "(1)" for a second copy of the same file)
  s = s.replace(/\s*\(\d{1,3}\)(?=\.[a-z0-9]{1,12}$)/, '');
  const i = s.lastIndexOf('.');
  if (i <= 0) return '';
  const ext = s.slice(i + 1);
  let stem = s.slice(0, i);
  if (!/^[a-z0-9]{1,12}$/.test(ext)) return '';
  // a short number that starts the name and runs into a letter belongs to the name: 7z, 4k, 3d
  let head = '';
  const m = /^(\d{1,2})(?=[a-z])/.exec(stem);
  if (m) { head = m[1]; stem = stem.slice(head.length); }
  // every run of digits, with the dots, dashes and underscores between the digits, is one '#'
  stem = stem.replace(/\d+(?:[._-]\d+)*/g, '#');
  stem = stem.replace(/[^a-z#\u00e0-\uffff]+/g, '-').replace(/-*#(?:-*#)*-*/g, (x) => (x.startsWith('-') ? '-' : '') + '#' + (x.endsWith('-') ? '-' : '')).replace(/-{2,}/g, '-').replace(/^-+|-+$/g, '');
  const key = head + stem;
  return key ? key + '.' + ext : '';
}

// Where an address is, in the three shapes a place can have: { host, path: [first part, second part] }. '' parts
// are left out. SourceForge's many download hosts and its two ways of writing a project are one place.
function whereOf(url) {
  let u;
  try { u = new URL(String(url || '')); } catch (e) { return null; }
  if (!/^https?:$/.test(u.protocol)) return null;
  let host = u.hostname.toLowerCase().replace(/^www\./, '').replace(/\.$/, '');
  if (!/^[a-z0-9][a-z0-9.-]*\.[a-z0-9-]{2,}$/.test(host)) return null;
  let segs = [];
  try { segs = decodeURIComponent(u.pathname).split('/').filter(Boolean).map((x) => x.toLowerCase()); } catch (e) { segs = u.pathname.split('/').filter(Boolean).map((x) => x.toLowerCase()); }
  if (host === 'sourceforge.net' || host.endsWith('.sourceforge.net')) {
    if ((segs[0] === 'project' || segs[0] === 'projects') && segs[1]) { host = 'sourceforge.net'; segs = ['projects', segs[1], ...segs.slice(2)]; }
  }
  return { host, segs };
}

// ---------- reading the list's files (plain "Key: value" lines; no YAML library is needed for these fields)
const unquote = (v) => {
  v = String(v || '').trim();
  if ((v.startsWith('"') && v.endsWith('"')) || (v.startsWith('\'') && v.endsWith('\''))) v = v.slice(1, -1);
  return v.trim();
};
function readInstaller(text) {
  const urls = [];
  for (const line of String(text || '').split('\n')) {
    const m = /^\s*(?:-\s+)?InstallerUrl:\s*(\S.*?)\s*$/.exec(line);
    if (m) { const u = unquote(m[1]); if (/^https?:\/\//i.test(u) && u.length <= 2000) urls.push(u); }
  }
  return urls;
}
function readLocale(text) {
  const out = { name: '', publisher: '', packageUrl: '', publisherUrl: '', tags: [], type: '' };
  let inTags = false;
  for (const line of String(text || '').split('\n')) {
    if (inTags) {
      const t = /^\s*-\s+(\S.*?)\s*$/.exec(line);
      if (t) { out.tags.push(unquote(t[1]).toLowerCase().slice(0, 40)); continue; }
      if (/^\S/.test(line)) inTags = false;
    }
    const m = /^([A-Za-z]+):\s*(.*?)\s*$/.exec(line);
    if (!m) continue;
    const v = unquote(m[2]);
    if (m[1] === 'PackageName') out.name = v.slice(0, 80);
    else if (m[1] === 'Publisher') out.publisher = v.slice(0, 80);
    else if (m[1] === 'PackageUrl') out.packageUrl = v.slice(0, 500);
    else if (m[1] === 'PublisherUrl') out.publisherUrl = v.slice(0, 500);
    else if (m[1] === 'ManifestType') out.type = v;
    else if (m[1] === 'Tags') inTags = true;
  }
  return out;
}

// newest first: numbers by size, a longer number of parts is newer ("1.2.1" over "1.2"), words are older than no word
function versionCmp(a, b) {
  const pa = String(a).toLowerCase().split(/[.\-+_ ]+/), pb = String(b).toLowerCase().split(/[.\-+_ ]+/);
  for (let i = 0; i < Math.max(pa.length, pb.length); i++) {
    const x = pa[i], y = pb[i];
    if (x === y) continue;
    if (x === undefined) return /^\d+$/.test(y) ? 1 : -1;
    if (y === undefined) return /^\d+$/.test(x) ? -1 : 1;
    const nx = /^\d+$/.test(x), ny = /^\d+$/.test(y);
    if (nx && ny) { const dx = x.replace(/^0+(?=\d)/, ''), dy = y.replace(/^0+(?=\d)/, ''); if (dx === dy) continue; if (dx.length !== dy.length) return dy.length - dx.length; return dx < dy ? 1 : -1; }
    if (nx !== ny) return nx ? -1 : 1;
    return x < y ? 1 : -1;
  }
  return 0;
}

// ---------- which names are an app's own
// Words every installer has: they say nothing about which app it is.
const EVERYDAY = new Set(('setup install installer installation installed update updater upgrade launcher client app apps application win windows window ' +
  'x amd arm aarch ia i bit bits cpu gpu release latest full online offline web portable desktop user system machine msi exe zip v ver version final ' +
  'stable beta alpha rc nightly dev preview pro free lite standard enterprise community edition en us de fr es it ja zh cn tw ru multi lang all signed ' +
  'unsigned mini min max net core runtime sdk tool tools bin binary binaries package pkg dist build builds download downloads file files new old the ' +
  'for and with by of pc x86 x64 software program trial demo retail oem home plus gui cli cmd console server service standalone redist redistributable ' +
  'bundle bootstrapper stub single multi one mui intl global public production prod test debug static shared lts ga generic universal uwp store').split(' '));
function keyScore(key) {
  const stem = key.slice(0, key.lastIndexOf('.'));
  const words = stem.split(/[^a-z0-9\u00e0-\uffff]+/).filter(Boolean);
  let own = 0, other = 0;
  for (const w of words) { if (EVERYDAY.has(w.replace(/^\d+/, '')) || /^\d+$/.test(w)) other++; else own += w.length; }
  const marks = (stem.match(/#/g) || []).length;
  return { own, score: own + marks + other };
}
// Which names count as an app's own. An unrelated file must be unlikely to have the same name, because a match
// away from the app's home makes Blokvane say "not the official home of this app":
//  - never a name made of numbers (a file named after its own fingerprint);
//  - 8 or more letters of its own: always;
//  - 6 or 7 letters of its own: when the list has followed the app through 3 or more versions (an everyday word of
//    that length is too easily the name of a small project someone put on the list once);
//  - anything else (7z, vlc, npp, git, gimp, putty, rufus, node; anydesk, which the list keeps one version of) only
//    when a person has put the name on the reviewed list (tools/lists/official-names.json, "allow").
function ownName(key, versions) {
  const stem = key.slice(0, key.lastIndexOf('.'));
  if (stem.split('-').some((w) => (w.match(/#/g) || []).length >= 3)) return false;
  const own = keyScore(key).own;
  return own >= 8 || (own >= 6 && versions >= 3);
}

// ---------- reading many small files out of a git folder at once, without checking the folder out
function git(repo, args, max) {
  const r = spawnSync('git', ['-C', repo, ...args], { encoding: 'utf8', maxBuffer: max || 512 * 1024 * 1024 });
  if (r.status !== 0) throw new Error('git ' + args[0] + ': ' + String(r.stderr || r.error || '').trim().slice(0, 200));
  return r.stdout;
}
function catFiles(repo, ids, each) {
  return new Promise((resolve, reject) => {
    if (!ids.length) return resolve();
    const p = spawn('git', ['-C', repo, 'cat-file', '--batch'], { stdio: ['pipe', 'pipe', 'ignore'] });
    let buf = Buffer.alloc(0), n = 0, failed = null;
    p.stdout.on('data', (chunk) => {
      buf = buf.length ? Buffer.concat([buf, chunk]) : chunk;
      for (;;) {
        const nl = buf.indexOf(10);
        if (nl < 0) return;
        const head = buf.toString('latin1', 0, nl).split(' ');
        if (head[1] === 'missing') { buf = buf.subarray(nl + 1); try { each(n++, null); } catch (e) { failed = e; } continue; }
        const size = +head[2];
        if (!(size >= 0)) { failed = new Error('git cat-file answered something else'); p.kill(); return; }
        if (buf.length < nl + 1 + size + 1) return;
        const body = buf.toString('utf8', nl + 1, nl + 1 + size);
        buf = buf.subarray(nl + 1 + size + 1);
        try { each(n++, body); } catch (e) { failed = e; }
      }
    });
    p.on('error', reject);
    p.on('close', () => (failed ? reject(failed) : n === ids.length ? resolve() : reject(new Error('git cat-file gave ' + n + ' of ' + ids.length + ' files'))));
    p.stdin.on('error', () => {});
    p.stdin.end(ids.join('\n') + '\n');
  });
}

// ---------- the list itself
// Sites where anyone can publish: an address there only counts under the app's own corner of the site.
const SHARED_ALWAYS = ('github.com raw.githubusercontent.com gist.githubusercontent.com objects.githubusercontent.com release-assets.githubusercontent.com codeload.github.com ' +
  'gitlab.com bitbucket.org codeberg.org gitee.com sourceforge.net storage.googleapis.com s3.amazonaws.com amazonaws.com dropbox.com dl.dropbox.com ' +
  'dl.dropboxusercontent.com drive.google.com docs.google.com drive.usercontent.google.com onedrive.live.com 1drv.ms mega.nz mediafire.com archive.org ' +
  'web.archive.org cdn.discordapp.com media.discordapp.net fosshub.com softonic.com softpedia.com filehippo.com uptodown.com cnet.com download.cnet.com ' +
  'majorgeeks.com apps.microsoft.com microsoft.com google.com play.google.com apple.com apps.apple.com store.steampowered.com npmjs.com pypi.org nuget.org ' +
  'chocolatey.org community.chocolatey.org snapcraft.io flathub.org facebook.com twitter.com x.com youtube.com t.me discord.gg discord.com linkedin.com ' +
  'patreon.com ko-fi.com wikipedia.org en.wikipedia.org reddit.com medium.com notion.site bit.ly tinyurl.com').split(' ');
const INSTALLER = /\.(exe|msi|msix|msixbundle|appx|appxbundle|zip)$/i;

async function make(repo, opts) {
  const o = Object.assign({ newest: 2, tenants: 3, homeTenants: 5, maxApps: 60000 }, opts);
  let platform = [], suffixes = { exact: new Set(), wild: new Set(), exc: new Set() }, tune = { allow: [], deny: [], remote: [] };
  try { platform = JSON.parse(fs.readFileSync(path.join(HERE, 'never-block.json'), 'utf8')).platform || []; } catch (e) { platform = []; }
  try {
    for (const line of fs.readFileSync(path.join(HERE, 'public-suffixes.txt'), 'utf8').split('\n')) {
      const r = line.trim();
      if (!r || r.startsWith('//')) continue;
      if (r[0] === '!') suffixes.exc.add(r.slice(1)); else if (r.startsWith('*.')) suffixes.wild.add(r.slice(2)); else suffixes.exact.add(r);
    }
  } catch (e) { /* without the list no site counts as "the app's own site and its parts" (see ownSite) */ suffixes = null; }
  try { const t = o.tune || JSON.parse(fs.readFileSync(path.join(HERE, 'official-names.json'), 'utf8')); const list = (x) => (Array.isArray(x) ? x : []).filter((y) => typeof y === 'string'); tune = { allow: list(t.allow), deny: list(t.deny), remote: list(t.remote) }; } catch (e) { /* no reviewed names: the rules alone decide */ }
  const sharedAlways = new Set([...platform, ...SHARED_ALWAYS]);
  const isSuffix = (d) => !suffixes || (!suffixes.exc.has(d) && (suffixes.exact.has(d) || suffixes.wild.has(d) || suffixes.wild.has(d.split('.').slice(1).join('.'))));

  const commit = git(repo, ['rev-parse', 'HEAD']).trim();
  const when = git(repo, ['log', '-1', '--format=%cI']).trim();
  // every installer file and every "about this app" file on the list: [id of the file's bytes, path]
  const pk = new Map();   // app id -> { versions: Map(version -> { inst, locales: [[blob, name]] }) }
  for (const line of git(repo, ['ls-tree', '-r', 'HEAD', 'manifests/'], 1024 * 1024 * 1024).split('\n')) {
    const tab = line.indexOf('\t');
    if (tab < 0) continue;
    const blob = line.slice(0, tab).split(' ')[2], p = line.slice(tab + 1).replace(/^"|"$/g, '');
    const parts = p.split('/'), file = parts[parts.length - 1], version = parts[parts.length - 2];
    const m = /^(.+?)\.(installer|locale\.[A-Za-z0-9-]+)\.yaml$/.exec(file);
    if (!m || parts.length < 5) continue;
    let a = pk.get(m[1]);
    if (!a) { a = { versions: new Map() }; pk.set(m[1], a); }
    let v = a.versions.get(version);
    if (!v) { v = { inst: '', locales: [] }; a.versions.set(version, v); }
    if (m[2] === 'installer') v.inst = blob; else v.locales.push([blob, m[2]]);
  }
  if (!pk.size) throw new Error('the list has no apps in it');
  if (pk.size > o.maxApps) throw new Error('the list has ' + pk.size + ' apps: more than this robot was made for');

  // read: every installer file, and for the newest version of each app its "about" file (English when there is one)
  const want = [], what = [];
  for (const [id, a] of pk) {
    a.order = [...a.versions.keys()].filter((v) => a.versions.get(v).inst).sort(versionCmp);
    a.urls = new Map();   // version -> [address]
    a.about = null;
    for (const v of a.order) { want.push(a.versions.get(v).inst); what.push([a, 'i', v]); }
    const newest = a.order.length ? a.versions.get(a.order[0]) : null;
    if (newest) {
      const en = newest.locales.find((l) => l[1] === 'locale.en-US');
      for (const l of en ? [en] : newest.locales.slice(0, 6)) { want.push(l[0]); what.push([a, 'l', l[1]]); }
    }
    a.id = id;
  }
  await catFiles(repo, want, (k, text) => {
    if (text == null) return;
    const [a, kind, v] = what[k];
    if (kind === 'i') a.urls.set(v, readInstaller(text));
    else { const l = readLocale(text); if (l.name && (!a.about || l.type === 'defaultLocale' || v === 'locale.en-US')) a.about = l; }
  });

  // which hosts many publishers share (github.com ...), worked out from the list itself
  const pubOf = (id) => id.split('.')[0].toLowerCase();
  const tenants = new Map(), homeTenants = new Map();
  const count = (map, host, pub) => { let s = map.get(host); if (!s) { s = new Set(); map.set(host, s); } if (s.size < 50) s.add(pub); };
  for (const a of pk.values()) {
    for (const list of a.urls.values()) for (const u of list) { const w = whereOf(u); if (w) count(tenants, w.host, pubOf(a.id)); }
    for (const u of a.about ? [a.about.packageUrl, a.about.publisherUrl] : []) { const w = whereOf(u); if (w) count(homeTenants, w.host, pubOf(a.id)); }
  }
  const shared = (host) => sharedAlways.has(host) || (tenants.get(host) || { size: 0 }).size >= o.tenants;
  const sharedHome = (host) => shared(host) || (homeTenants.get(host) || { size: 0 }).size >= o.homeTenants;

  // the rows
  const remote = new Set(tune.remote.map((x) => x.toLowerCase()));
  const rows = [], keyRows = new Map(), exact = [];
  let withNames = 0;
  for (const a of [...pk.values()].sort((x, y) => (x.id < y.id ? -1 : 1))) {
    if (!a.order.length || !a.about || !a.about.name) continue;
    const all = [];
    for (const v of a.order) for (const u of a.urls.get(v) || []) all.push(u);
    if (!all.length) continue;
    const places = new Set();
    const byHost = new Map();
    for (const u of all) { const w = whereOf(u); if (!w) continue; let l = byHost.get(w.host); if (!l) { l = []; byHost.set(w.host, l); } l.push(w.segs); }
    for (const [host, list] of byHost) {
      if (!shared(host)) { places.add('=' + host); continue; }
      // a shared site: the app's own corner of it, two parts deep (github.com/owner/project), or one part deep
      for (const depth of [2, 1]) {
        const corners = new Set(list.filter((s) => s.length > depth).map((s) => s.slice(0, depth).join('/')));
        if (corners.size && corners.size <= 6) { for (const c of corners) places.add('/' + host + '/' + c); break; }
      }
    }
    let home = '';
    for (const u of [a.about.packageUrl, a.about.publisherUrl]) {
      const w = whereOf(u);
      if (!w) continue;
      if (sharedHome(w.host)) {
        // (a project's page on a shared site: github.com/owner/project, or github.com/owner)
        if (w.segs.length && shared(w.host) && sharedAlways.has(w.host) && /^(github\.com|gitlab\.com|bitbucket\.org|codeberg\.org|gitee\.com|sourceforge\.net)$/.test(w.host)) {
          const c = w.host === 'sourceforge.net' ? w.segs.slice(0, 2) : w.segs.slice(0, Math.min(2, w.segs.length));
          if (w.host !== 'sourceforge.net' || c.length === 2) { places.add('/' + w.host + '/' + c.join('/')); if (!home) home = w.host + '/' + c.join('/'); }
        }
        continue;
      }
      if (isSuffix(w.host) || !w.host.includes('.')) continue;
      places.add('.' + w.host);
      if (!home) home = w.host;
    }
    if (!home) { const first = [...places][0] || ''; home = first.replace(/^[=./]/, ''); }
    if (!places.size || !home) continue;
    const marks = remote.has(a.id.toLowerCase()) ? 'r' : '';
    const row = rows.length;
    const keys = new Set();
    for (const u of all) {
      // (the file's name is the last part of the address that looks like an installer: SourceForge writes
      // ".../KeePass-2.62-Setup.exe/download")
      let last = '';
      try { last = decodeURIComponent(new URL(u).pathname).split('/').filter(Boolean).reverse().find((x) => INSTALLER.test(x)) || ''; } catch (e) { last = ''; }
      if (!last) continue;
      const k = nameKey(last);
      if (k && k.length <= 120) keys.add(k);
    }
    rows.push({ row, id: a.id, pub: pubOf(a.id), name: a.about.name, publisher: a.about.publisher, home, places: [...places].sort().slice(0, 24), marks, versions: a.order.length, keys });
    for (const v of a.order.slice(0, o.newest)) for (const u of a.urls.get(v) || []) { const f = addressPrint(u); if (f) exact.push([f, row]); }
  }
  // a name belongs to an app only when one publisher uses it, and it is not an everyday name
  for (const r of rows) for (const k of r.keys) { let l = keyRows.get(k); if (!l) { l = []; keyRows.set(k, l); } l.push(r); }
  const names = {};
  const deny = new Set(tune.deny), allow = new Set(tune.allow);
  for (const [k, list] of keyRows) {
    if (deny.has(k) || new Set(list.map((r) => r.pub)).size !== 1) continue;
    if (!allow.has(k) && !ownName(k, Math.max(...list.map((r) => r.versions)))) { if (o.leftOut) o.leftOut.push([k, list[0].name, list[0].home, Math.max(...list.map((r) => r.versions))]); continue; }
    // (the plainest name first, "Brave" before "Brave Nightly": it is the one shown)
    names[k] = list.sort((x, y) => x.name.length - y.name.length || y.versions - x.versions || (x.id < y.id ? -1 : 1)).slice(0, 8).map((r) => r.row);
  }
  const named = new Set();
  for (const l of Object.values(names)) for (const i of l) named.add(i);
  withNames = named.size;
  // rows no name leads to keep only what the "exact address" answer shows
  const apps = rows.map((r, i) => [r.name, r.home, named.has(i) ? r.places : [], r.marks]);
  const seen = new Map();
  for (const [f, row] of exact) if (!seen.has(f)) seen.set(f, row);
  const sortedNames = {};
  for (const k of Object.keys(names).sort()) sortedNames[k] = names[k];
  return {
    data: { format: 1, from: 'winget-pkgs (github.com/microsoft/winget-pkgs), MIT license, Copyright (c) Microsoft Corporation', commit, asOf: when.slice(0, 10), apps, names: sortedNames, exact: [...seen].sort((x, y) => (x[0] < y[0] ? -1 : 1)).map(([f, row]) => f + row.toString(36)) },
    stats: { apps: apps.length, appsOnTheList: pk.size, withNames, names: Object.keys(names).length, exact: seen.size, remote: rows.filter((r) => r.marks).length,
      remoteMissing: tune.remote.filter((x) => !pk.has(x) && ![...pk.keys()].some((k) => k.toLowerCase() === x.toLowerCase())) },
  };
}
// the fingerprint of an address: the first 24 hex digits (PRINT) of the SHA-256 of the address as the browser writes
// it, without the part after '#'
const PRINT = 24;
function addressPrint(url) {
  let u;
  try { u = new URL(String(url || '')); } catch (e) { return ''; }
  if (!/^https?:$/.test(u.protocol)) return '';
  u.hash = '';
  return sha(u.href).slice(0, PRINT);
}

function keepLast(o) {
  if (!o.prev || !o.out) return;
  fs.mkdirSync(o.out, { recursive: true });
  for (const f of FILES) {
    try { if (fs.existsSync(path.join(o.prev, f)) && !fs.existsSync(path.join(o.out, f))) fs.copyFileSync(path.join(o.prev, f), path.join(o.out, f)); } catch (e) { /* nothing more can be done */ }
  }
}
function writeWhole(file, text) { const tmp = file + '.tmp'; fs.writeFileSync(tmp, text); fs.renameSync(tmp, file); }
// (the list's license asks to travel with what is made from it: its text goes into the folder to publish, next to
// the licenses of Blokvane's other lists)
function withLicense(o) {
  try {
    if (!o.out || !fs.existsSync(path.join(o.out, 'official.json'))) return;
    fs.mkdirSync(path.join(o.out, 'licenses'), { recursive: true });
    fs.copyFileSync(path.join(HERE, 'licenses', 'winget-pkgs-LICENSE.txt'), path.join(o.out, 'licenses', 'winget-pkgs-LICENSE.txt'));
  } catch (e) { /* the file itself names the list and its license ("from") */ }
}

async function build(opts) {
  const o = Object.assign({ minApps: 5000, minNames: 3000 }, opts);
  const now = o.now || Date.now();
  let prevMeta = null;
  try { if (o.prev) prevMeta = JSON.parse(fs.readFileSync(path.join(o.prev, 'official-meta.json'), 'utf8')); } catch (e) { prevMeta = null; }
  const prevOk = !!(prevMeta && prevMeta.format === 1 && typeof prevMeta.made === 'string' && o.prev && fs.existsSync(path.join(o.prev, 'official.json')));
  // (the list robot runs every hour; this file is made once a day)
  if (o.daily && prevOk && prevMeta.made.slice(0, 10) === iso(now)) { keepLast(o); withLicense(o); return { kept: true, meta: prevMeta }; }
  let repo = o.repo, tmp = '';
  if (!repo) {
    tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'bv-winget-'));
    repo = path.join(tmp, 'repo');
    const r = spawnSync('git', ['clone', '--quiet', '--depth', '1', '--no-checkout', '--single-branch', o.clone || WINGET, repo], { encoding: 'utf8', timeout: o.cloneMs || 8 * 60000 });
    if (r.status !== 0) { try { fs.rmSync(tmp, { recursive: true, force: true }); } catch (e) { /* the runner clears it */ } throw new Error('the list could not be copied: ' + String(r.stderr || r.error || '').trim().slice(0, 200)); }
  }
  try {
    const { data, stats } = await make(repo, o);
    if (stats.apps < o.minApps || stats.names < o.minNames) throw new Error('only ' + stats.apps + ' apps and ' + stats.names + ' names: fewer than it always has');
    const was = prevMeta && prevMeta.apps;
    if (was && (stats.apps < was * 0.7 || stats.apps > was * 1.6)) throw new Error('went from ' + was + ' apps to ' + stats.apps + ': too big a change to trust');
    const body = JSON.stringify(data);
    const meta = { format: 1, v: sha(body).slice(0, 16), sha256: sha(body), bytes: Buffer.byteLength(body), made: new Date(now).toISOString(), asOf: data.asOf, commit: data.commit, apps: stats.apps, names: stats.names, exact: stats.exact };
    fs.mkdirSync(o.out, { recursive: true });
    if (prevOk && prevMeta.sha256 === meta.sha256) {
      // (nothing changed on the list: the file published last time stays, only its "looked at" day moves)
      fs.copyFileSync(path.join(o.prev, 'official.json'), path.join(o.out, 'official.json'));
    } else writeWhole(path.join(o.out, 'official.json'), body);
    writeWhole(path.join(o.out, 'official-meta.json'), JSON.stringify(meta));
    withLicense(o);
    if (o.flag) fs.writeFileSync(o.flag, 'official\n', { flag: 'a' });
    return { meta, stats, data };
  } finally {
    if (tmp) { try { fs.rmSync(tmp, { recursive: true, force: true }); } catch (e) { /* the runner clears it */ } }
  }
}

module.exports = { build, make, keepLast, nameKey, whereOf, addressPrint, PRINT, readInstaller, readLocale, versionCmp, keyScore, ownName, EVERYDAY };

if (require.main === module) {
  const arg = (k) => { const i = process.argv.indexOf('--' + k); return i > 0 ? process.argv[i + 1] : undefined; };
  const o = { out: arg('out') || 'official-out', prev: arg('prev'), repo: arg('repo'), clone: arg('clone'), flag: arg('flag'), daily: process.argv.includes('--daily') };
  keepLast(o);
  build(o).then((r) => {
    if (r.kept) console.log('Today\'s official.json is already published: kept.');
    else {
      console.log('official.json: ' + r.stats.apps + ' apps (' + r.stats.withNames + ' with names of their own), ' + r.stats.names + ' installer names, ' + r.stats.exact + ' exact addresses, ' + r.stats.remote + ' remote-control programs, ' + r.meta.bytes + ' bytes, list as of ' + r.meta.asOf + '.');
      if (r.stats.remoteMissing.length) console.log('warning: no longer on the list (tools/lists/official-names.json, "remote"): ' + r.stats.remoteMissing.join(', '));
    }
  }).catch((e) => { console.error('official.json could not be made: ' + e.message + ' Last time\'s file is kept.'); keepLast(o); withLicense(o); process.exitCode = 1; });
}
