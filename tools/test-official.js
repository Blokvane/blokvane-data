// The official-sources robot (tools/build-official.js), checked with a made-up list in a folder of its own. Nothing
// is downloaded:  node --test tools/test-official.js
'use strict';
const test = require('node:test'), assert = require('node:assert');
const fs = require('fs'), os = require('os'), path = require('path');
const { spawnSync } = require('child_process');
const B = require('./build-official.js');

// The same examples are in the extension's tests (tests/check/dlofficial.unit.test.mjs): the two sides must agree.
const NAMES = [
  ['7z2606-x64.exe', '7z#-x#.exe'], ['7z2606.exe', '7z#.exe'], ['npp.8.9.Installer.x64.exe', 'npp-#-installer-x#.exe'],
  ['Firefox Setup 133.0.exe', 'firefox-setup-#.exe'], ['VSCodeUserSetup-x64-1.95.3.exe', 'vscodeusersetup-x#.exe'],
  ['Git-2.47.1-64-bit.exe', 'git-#-bit.exe'], ['vlc-3.0.21-win64.exe', 'vlc-#-win#.exe'], ['AnyDesk.exe', 'anydesk.exe'],
  ['TeamViewer_Setup_x64.exe', 'teamviewer-setup-x#.exe'], ['python-3.13.1-amd64.exe', 'python-#-amd#.exe'],
  ['7z2606-x64 (1).exe', '7z#-x#.exe'], ['ChromeSetup.exe', 'chromesetup.exe'], ['KeePass-2.62-Setup.exe', 'keepass-#-setup.exe'],
  ['4kvideodownloader_4.30.exe', '4kvideodownloader-#.exe'], ['setup.exe', 'setup.exe'], ['noending', ''], ['.exe', ''], ['', ''],
  ['Über Tool 2.msi', 'über-tool-#.msi'], ['a..b--c__1.2.3.zip', 'a-b-c-#.zip'], ['App 1 2 3.exe', 'app-#.exe'],
];
test('an installer name without its version numbers', () => {
  for (const [name, key] of NAMES) assert.strictEqual(B.nameKey(name), key, name);
});

const WHERE = [
  ['https://www.7-zip.org/a/7z2606-x64.exe', '7-zip.org', ['a', '7z2606-x64.exe']],
  ['https://GitHub.com/ip7z/7zip/releases/download/26.06/7z2606.exe', 'github.com', ['ip7z', '7zip', 'releases', 'download', '26.06', '7z2606.exe']],
  ['https://sourceforge.net/projects/keepass/files/KeePass%202.x/2.62/KeePass-2.62-Setup.exe/download', 'sourceforge.net', ['projects', 'keepass', 'files', 'keepass 2.x', '2.62', 'keepass-2.62-setup.exe', 'download']],
  ['https://downloads.sourceforge.net/project/keepass/KeePass%202.x/2.62/KeePass-2.62-Setup.exe', 'sourceforge.net', ['projects', 'keepass', 'keepass 2.x', '2.62', 'keepass-2.62-setup.exe']],
  ['https://netix.dl.sourceforge.net/project/keepass/x.exe?viasf=1', 'sourceforge.net', ['projects', 'keepass', 'x.exe']],
];
test('where an address is', () => {
  for (const [url, host, segs] of WHERE) assert.deepStrictEqual(B.whereOf(url), { host, segs }, url);
  for (const bad of ['', 'ftp://example.test/a.exe', 'javascript:alert(1)', 'https://localhost/a.exe', 'not an address']) assert.strictEqual(B.whereOf(bad), null, bad);
});

test('the newest version first', () => {
  const sorted = ['1.2', '1.10', '1.2.1', '2.0-beta', '2.0', '0.9', '1.02.0'].sort(B.versionCmp);
  assert.deepStrictEqual(sorted, ['2.0', '2.0-beta', '1.10', '1.2.1', '1.02.0', '1.2', '0.9']);
  assert.strictEqual(B.versionCmp('1.02', '1.2'), 0);
});

test('reading the list\'s files', () => {
  assert.deepStrictEqual(B.readInstaller('PackageIdentifier: A.B\nInstallers:\n- Architecture: x64\n  InstallerUrl: https://a.test/x.exe\n  InstallerSha256: AB\n- InstallerUrl: "https://a.test/y.msi"\n  Other: ftp://no\n- InstallerUrl: ftp://a.test/z.exe\n'), ['https://a.test/x.exe', 'https://a.test/y.msi']);
  const l = B.readLocale('PackageIdentifier: A.B\nPublisher: "The Makers"\nPackageName: Thing\nPackageUrl: https://thing.test/get\nPublisherUrl: https://makers.test\nTags:\n- Remote-Control\n- x\nShortDescription: no\nManifestType: defaultLocale\n');
  assert.deepStrictEqual([l.name, l.publisher, l.packageUrl, l.publisherUrl, l.tags, l.type], ['Thing', 'The Makers', 'https://thing.test/get', 'https://makers.test', ['remote-control', 'x'], 'defaultLocale']);
});

test('which names count as an app\'s own', () => {
  for (const k of ['setup.exe', 'installer.exe', 'setup-x#.exe', 'app-#.exe', 'update.exe', 'win#-setup.msi', '7z#-x#.exe', 'vlc-#-win#.exe', 'flow-setup-#.exe']) assert.strictEqual(B.ownName(k, 50), false, k);
  for (const k of ['anydesk.exe', 'winscp-#-setup.exe', 'keepass-#-setup.exe']) { assert.strictEqual(B.ownName(k, 3), true, k); assert.strictEqual(B.ownName(k, 1), false, k); }
  for (const k of ['teamviewer-setup-x#.exe', 'chromesetup.exe', 'vscodeusersetup-x#.exe']) assert.strictEqual(B.ownName(k, 1), true, k);
  // (a file named after its own fingerprint is never a name)
  assert.strictEqual(B.ownName('#d#a#c#de#fabcdefgh.exe', 50), false);
});

// ---- a made-up list
function git(dir, ...args) { const r = spawnSync('git', ['-C', dir, ...args], { encoding: 'utf8' }); assert.strictEqual(r.status, 0, r.stderr); return r.stdout; }
function madeUp(apps) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'bv-official-test-'));
  git(dir, 'init', '-q');
  for (const a of apps) {
    for (const [version, urls] of Object.entries(a.versions)) {
      const d = path.join(dir, 'manifests', a.id[0].toLowerCase(), ...a.id.split('.'), version);
      fs.mkdirSync(d, { recursive: true });
      fs.writeFileSync(path.join(d, a.id + '.installer.yaml'), 'PackageIdentifier: ' + a.id + '\nPackageVersion: ' + version + '\nInstallers:\n' + urls.map((u) => '- Architecture: x64\n  InstallerUrl: ' + u + '\n  InstallerSha256: 00\n').join(''));
      fs.writeFileSync(path.join(d, a.id + '.locale.en-US.yaml'), 'PackageIdentifier: ' + a.id + '\nPublisher: ' + (a.publisher || 'P') + '\nPackageName: ' + a.name + '\n' + (a.home ? 'PackageUrl: ' + a.home + '\n' : '') + 'ManifestType: defaultLocale\n');
      fs.writeFileSync(path.join(d, a.id + '.yaml'), 'PackageIdentifier: ' + a.id + '\n');
    }
  }
  git(dir, 'add', '-A');
  git(dir, '-c', 'user.name=t', '-c', 'user.email=t@example.test', 'commit', '-q', '-m', 'made up');
  return dir;
}
const APPS = [
  { id: 'Sevenz.Tool', name: 'Sevenz', home: 'https://sevenz.test/', versions: {
    '1.0': ['https://sevenz.test/a/7z100-x64.exe'], '2.0': ['https://github.com/sevenz/tool/releases/download/2.0/7z200-x64.exe'], '3.0': ['https://github.com/sevenz/tool/releases/download/3.0/7z300-x64.exe'] } },
  { id: 'Farview.Remote', name: 'Farview', home: 'https://farview.test/download', versions: { '9': ['https://get.farview.test/Farview.exe'] } },
  { id: 'Longname.Wonderpad', name: 'Wonderpad', home: 'https://wonderpad.test/', versions: {
    '1': ['https://wonderpad.test/dl/WonderpadSetup-1.exe'], '2': ['https://wonderpad.test/dl/WonderpadSetup-2.exe'], '3': ['https://cdn.wonderpad.test/WonderpadSetup-3.exe'] } },
  { id: 'Longname.Wonderpad.Beta', name: 'Wonderpad Beta', home: 'https://wonderpad.test/', versions: { '4': ['https://wonderpad.test/beta/WonderpadSetup-4.exe'] } },
  // (the same distinctive name from two publishers: nobody's own)
  { id: 'One.Twinsoftware', name: 'Twin A', home: 'https://twin-a.test/', versions: { '1': ['https://twin-a.test/Twinsoftware-1.exe'] } },
  { id: 'Two.Twinsoftware', name: 'Twin B', home: 'https://twin-b.test/', versions: { '1': ['https://twin-b.test/Twinsoftware-1.exe'] } },
  // (three publishers on one host make it a shared host: only each one's own corner counts)
  { id: 'Aaa.Alphabetical', name: 'Alphabetical', versions: { '1': ['https://files.shared.test/aaa/alpha/Alphabetical-1.exe'] } },
  { id: 'Bbb.Betamaximum', name: 'Betamaximum', versions: { '1': ['https://files.shared.test/bbb/beta/Betamaximum-1.exe'] } },
  { id: 'Ccc.Gammaglobulin', name: 'Gammaglobulin', home: 'https://github.com/ccc/gamma', versions: { '1': ['https://files.shared.test/ccc/gamma/Gammaglobulin-1.exe'] } },
  { id: 'Plain.Setup', name: 'Plain', home: 'https://plain.test/', versions: { '1': ['https://plain.test/setup.exe'], '2': ['https://plain.test/setup.exe'], '3': ['https://plain.test/setup.exe'] } },
];
const TUNE = { allow: ['7z#-x#.exe'], deny: [], remote: ['Farview.Remote', 'Gone.Tool'] };

test('the list becomes an address book', async () => {
  const repo = madeUp(APPS);
  try {
    const { data, stats } = await B.make(repo, { tune: TUNE });
    const row = (name) => data.apps.findIndex((a) => a[0] === name);
    const app = (name) => data.apps[row(name)];
    assert.strictEqual(data.format, 1);
    assert.match(data.commit, /^[0-9a-f]{40}$/);
    assert.match(data.from, /winget-pkgs.*MIT/);
    // an app's own site and its parts, its exact download host, and its corner of a shared site
    assert.deepStrictEqual(app('Sevenz'), ['Sevenz', 'sevenz.test', ['.sevenz.test', '/github.com/sevenz/tool', '=sevenz.test'], '']);
    // (one version of a 7-letter name is no name of its own, so the row keeps no places; the mark stays)
    assert.deepStrictEqual(app('Farview'), ['Farview', 'farview.test', [], 'r']);
    assert.deepStrictEqual(app('Alphabetical'), ['Alphabetical', 'files.shared.test/aaa/alpha', ['/files.shared.test/aaa/alpha'], '']);
    assert.deepStrictEqual(app('Gammaglobulin')[2], ['/files.shared.test/ccc/gamma', '/github.com/ccc/gamma']);
    // names: a short one only from the reviewed list, a long one by itself, a family under its plainest name
    assert.deepStrictEqual(data.names['7z#-x#.exe'], [row('Sevenz')]);
    assert.deepStrictEqual(data.names['wonderpadsetup-#.exe'], [row('Wonderpad'), row('Wonderpad Beta')]);
    assert.deepStrictEqual(data.names['alphabetical-#.exe'], [row('Alphabetical')]);
    // not names: one version of a 7-letter name, a name two publishers use, an everyday name
    assert.strictEqual(data.names['farview.exe'], undefined);
    assert.strictEqual(data.names['twinsoftware-#.exe'], undefined);
    assert.strictEqual(data.names['setup.exe'], undefined);
    // an app no name leads to keeps no places (only the exact answer shows it)
    assert.deepStrictEqual(app('Plain'), ['Plain', 'plain.test', [], '']);
    // exact addresses: the two newest versions of each app, each with its row
    const has = (u) => data.exact.find((x) => x.slice(0, B.PRINT) === B.addressPrint(u));
    // (a fingerprint is 24 hex digits, 96 bits: too long for anyone to make up an address that has the same one)
    assert.strictEqual(B.PRINT, 24);
    assert.ok(data.exact.length > 0 && data.exact.every((x) => /^[0-9a-f]{24}[0-9a-z]{1,6}$/.test(x)));
    assert.strictEqual(has('https://github.com/sevenz/tool/releases/download/3.0/7z300-x64.exe'), B.addressPrint('https://github.com/sevenz/tool/releases/download/3.0/7z300-x64.exe') + row('Sevenz').toString(36));
    assert.ok(has('https://github.com/sevenz/tool/releases/download/2.0/7z200-x64.exe'));
    assert.strictEqual(has('https://sevenz.test/a/7z100-x64.exe'), undefined);
    assert.deepStrictEqual([...data.exact].sort(), data.exact);
    assert.deepStrictEqual(stats.remoteMissing, ['Gone.Tool']);
    assert.strictEqual(stats.remote, 1);
    // every row a name points to exists, and nothing in the file is anything but plain text and numbers
    for (const l of Object.values(data.names)) for (const i of l) assert.ok(Number.isInteger(i) && data.apps[i]);
    for (const a of data.apps) { assert.strictEqual(a.length, 4); for (const p of a[2]) assert.match(p, /^[=./][a-z0-9.-]+(\/[^/]+){0,2}$/); }
  } finally { fs.rmSync(repo, { recursive: true, force: true }); }
});

test('the file to publish: made once a day, kept when the list is the same, never lost', async () => {
  const repo = madeUp(APPS), out1 = fs.mkdtempSync(path.join(os.tmpdir(), 'bv-official-out-')), out2 = out1 + '-2', out3 = out1 + '-3', out4 = out1 + '-4', flag = path.join(out1, 'flag');
  try {
    const o = { repo, tune: TUNE, minApps: 3, minNames: 2 };
    const now = Date.UTC(2026, 11, 17, 9);
    const r1 = await B.build(Object.assign({ out: out1, flag, now }, o));
    assert.ok(!r1.kept && fs.readFileSync(flag, 'utf8') === 'official\n');
    assert.match(fs.readFileSync(path.join(out1, 'licenses', 'winget-pkgs-LICENSE.txt'), 'utf8'), /MIT License[\s\S]*Microsoft Corporation/);
    const meta = JSON.parse(fs.readFileSync(path.join(out1, 'official-meta.json'), 'utf8'));
    const body = fs.readFileSync(path.join(out1, 'official.json'), 'utf8');
    assert.strictEqual(meta.sha256, require('crypto').createHash('sha256').update(body).digest('hex'));
    assert.deepStrictEqual([meta.format, meta.v, meta.bytes, meta.apps], [1, meta.sha256.slice(0, 16), Buffer.byteLength(body), JSON.parse(body).apps.length]);
    // later the same day: kept as it is, the list is not read again
    const r2 = await B.build(Object.assign({ out: out2, prev: out1, daily: true, now: now + 3600e3, repo: '/nowhere' }, { tune: TUNE }));
    assert.ok(r2.kept);
    assert.strictEqual(fs.readFileSync(path.join(out2, 'official.json'), 'utf8'), body);
    // the next day, nothing new on the list: the same file, a new "made" day
    const r3 = await B.build(Object.assign({ out: out3, prev: out2, daily: true, now: now + 86400e3 }, o));
    assert.ok(!r3.kept && r3.meta.sha256 === meta.sha256 && r3.meta.made !== meta.made);
    assert.strictEqual(fs.readFileSync(path.join(out3, 'official.json'), 'utf8'), body);
    // a list that can't be read, or shrank to almost nothing: last time's files stay
    B.keepLast({ prev: out3, out: out4 });
    await assert.rejects(B.build(Object.assign({ out: out4, prev: out3, now: now + 2 * 86400e3 }, o, { repo: '/nowhere' })));
    await assert.rejects(B.build(Object.assign({ out: out4, prev: out3, now: now + 2 * 86400e3 }, o, { minApps: 500 })), /fewer than it always has/);
    assert.strictEqual(fs.readFileSync(path.join(out4, 'official.json'), 'utf8'), body);
    assert.strictEqual(JSON.parse(fs.readFileSync(path.join(out4, 'official-meta.json'), 'utf8')).sha256, meta.sha256);
  } finally { for (const d of [repo, out1, out2, out3, out4]) fs.rmSync(d, { recursive: true, force: true }); }
});
