// Checks of the list robot (tools/build-lists.js) and of the extension's side of it (tools/lists/filters.js), with
// made-up lists in a temporary folder. Nothing is downloaded and nothing is published.   node --test tools/test-lists.js
'use strict';
const test = require('node:test'), assert = require('node:assert'), fs = require('fs'), os = require('os'), path = require('path'), zlib = require('zlib');
const { build, readReported } = require('./build-lists.js');
const F = require('./lists/filters.js');

const AD_FILES = ['easylist.txt', 'filters.txt', 'filters-2020.txt', 'filters-2021.txt', 'filters-2022.txt', 'filters-2023.txt', 'filters-2024.txt', 'filters-2025.txt', 'filters-2026.txt',
  'quick-fixes.txt', 'unbreak.txt', 'resource-abuse.txt', 'filter.txt', 'AdmiraList.txt', 'easyprivacy.txt', 'privacy.txt', 'annoyances-cookies.txt'];
// (scale: each security list's least number of sites, from sources.json, made small enough for made-up lists: 100,000 becomes 5)
const FLOORS = { adRules: 5, listBytes: 5, scale: 0.00005 };
// the most-visited sites, made up: a shop, a page on a big platform (so the platform itself is above a popular site), one far down the list, and a
// sale shop that is very popular this month but was not on the list a year ago (202510.csv.gz, for the builds below, which run "in November 2026")
const TOPS = Array.from({ length: 12 }, (_, i) => 'https://top' + i + '.example,5000').join('\n') + '\n';
const popular = extra => zlib.gzipSync('origin,rank\nhttps://www.popular-shop.example,1000\nhttps://pages.big-platform.example,50000\nhttps://far-down.example,1000000\n' +
  'https://big-sale-this-month.example,1000\n' + TOPS + (extra || ''));
const popularThen = () => zlib.gzipSync('origin,rank\nhttps://popular-shop.example,5000\nhttps://pages.big-platform.example,1000000\nhttps://far-down.example,500000\n' + TOPS);
const REPORTED = ['2026-10-30 10:00:00,someone,domain,whole-site.example,#phishing #scam,https://x.com/someone/status/1',
  '2026-10-30 10:00:00,someone,url,http://whole-site.example/,#phishing #scam,https://x.com/someone/status/1',
  '2026-10-30 11:00:00,other,domain,hacked-shop.example,#phishing,https://x.com/other/status/2',
  '2026-10-30 11:00:00,other,url,https://hacked-shop.example/wp-content/x/login.php,#phishing,https://x.com/other/status/2',
  '2026-10-30 12:00:00,other,domain,control-server.example,#c2 #malware,https://x.com/other/status/3',
  '2026-10-30 12:00:00,other,url,http://203.0.113.9/login,#phishing,https://x.com/other/status/4',
  '2026-10-30 13:00:00,other,domain,Scam-Only.example,#Scam,https://x.com/other/status/5',
  '2026-10-30 13:00:00,other,sha256,780fa4d52e121810b8a350fe52ba14495ea830ff71cf24d3a08f8027c3403d7e,#phishing,https://x.com/other/status/6', 'not a line', ''].join('\n');
const tmp = () => fs.mkdtempSync(path.join(os.tmpdir(), 'bvlist-'));
const phish = n => Array.from({ length: n }, (_, i) => 'phish' + i + '.example').join('\n') + '\n';
function lists(dir, over) {
  const files = {
    'easylist.txt': '! Title: made up\n||ads.example^\n||ads2.example^$third-party\n/banner/ad_$image\n@@||good.example/ads.js$script\nexample.org##.ad-box\n##.sponsored\n||track.example^$script,domain=shop.example\n',
    'filters.txt': '||ubo-ads.example^\nnews.example##.promo\n/popunder.$script\n',
    'unbreak.txt': '@@||cdn.example^$script,domain=bank.example\nexample.org#@#.ad-box\n',
    'easyprivacy.txt': '||tracker.example^\n/pixel.gif?$image\n',
    'privacy.txt': '||spy.example^\n',
    'annoyances-cookies.txt': '||cookiewall.example^\ncookies.example##.cookie-bar\n',
    'filter.txt': '||dnsads.example^\n||dnsads2.example^\n',
    // (a list of names, one a line: AS_NAME_LISTS in filters.js)
    'AdmiraList.txt': 'wall-names.example\n203.0.113.7\n',
    'phishing-domains-ACTIVE.txt': phish(40) + 'google.com\nvideo.nflxvideo.net\nbad-both.example\nwww.with-www.example\nNOT A DOMAIN\n',
    'badware.txt': '! made up\n||malware1.example^\n||malware2.example^$doc\n||bad-both.example^\n||skipme.example^$script\n/path-only/*\n',
    // the newer scam lists: MetaMask's (config.json), polkadot{.js}'s (all.json), the sites reported this month (month.csv)
    'config.json': JSON.stringify({ version: 2, tolerance: 2, fuzzylist: [], whitelist: ['metamask.io'], blacklist: ['fake-wallet1.example', 'fake-wallet2.example', 'www.fake-wallet3.example'] }),
    'all.json': JSON.stringify({ allow: ['polkadot.network'], deny: ['fake-dot1.example', 'fake-wallet1.example'] }),
    'month.csv': REPORTED,
    'current.csv.gz': popular(),
    '202510.csv.gz': popularThen()
  };
  for (const f of AD_FILES) if (!files[f]) files[f] = '! made up\n||' + f.replace(/[^a-z0-9]/g, '') + '.example^\n';
  Object.assign(files, over || {});
  for (const [f, t] of Object.entries(files)) fs.writeFileSync(path.join(dir, f), t);
  return dir;
}
// (the extension's downloads, answered from a folder on this computer)
function serve(dir, seen) {
  global.fetch = async url => {
    let name = String(url);
    for (const root of F.BV_LIST_ROOTS) name = name.replace(root, '');
    if (seen) seen.push(name);
    const p = path.join(dir, name);
    if (!fs.existsSync(p)) return { ok: false, status: 404, text: async () => '' };
    return { ok: true, status: 200, text: async () => fs.readFileSync(p, 'utf8') };
  };
}
const memStore = () => { const m = new Map(); return { m, async get(id) { return m.has(id) ? m.get(id) : null; }, async put(id, t) { m.clear(); m.set(id, t); } }; };
const T0 = Date.parse('2026-11-01T00:00:00Z');

test('the first build makes a whole list the extension accepts', async () => {
  const from = lists(tmp()), out = tmp();
  const r = await build({ from, out, prev: '', floors: FLOORS, now: T0 });
  assert.deepStrictEqual(r.errors, []);
  assert.ok(r.ok && r.changed && r.publish);
  const meta = JSON.parse(fs.readFileSync(path.join(out, 'meta.json'), 'utf8'));
  assert.ok(F.bvListCheckMeta(meta).ads && F.bvListCheckMeta(meta).security);
  for (const f of ['ads.json', 'security-base.json', 'security-delta.json', 'CREDITS.txt']) assert.ok(fs.existsSync(path.join(out, f)), f);
  // the extension reads it back
  serve(out);
  const ads = await F.asBuildFromBlokvane('');
  assert.strictEqual(ads.v, meta.ads.v);
  assert.strictEqual(ads.rules.length, meta.ads.rules);
  const blocked = new Set(ads.rules.filter(x => x.action.type === 'block').flatMap(x => x.condition.requestDomains || []));
  for (const d of ['ads.example', 'ads2.example', 'ubo-ads.example', 'tracker.example', 'spy.example', 'dnsads.example', 'cookiewall.example']) assert.ok(blocked.has(d), d);
  assert.ok(ads.rules.some(x => x.action.type === 'allow' && x.condition.urlFilter === '||cdn.example^'), 'the unbreak allow rule');
  assert.ok(ads.cosmetic.generic.includes('.sponsored'));
  assert.deepStrictEqual(ads.cosmetic.specific['news.example'], ['.promo']);
  assert.deepStrictEqual(ads.cosmetic.exceptions['example.org'], ['.ad-box']);
  assert.deepStrictEqual(ads.cosmetic.cookieSpecific['cookies.example'], ['.cookie-bar']);
  assert.deepStrictEqual(await F.asBuildFromBlokvane(meta.ads.v), { same: true, v: meta.ads.v });
  const sec = await F.bvSecurityFromBlokvane('', memStore());
  assert.deepStrictEqual(sec.malware.sort(), ['bad-both.example', 'malware1.example', 'malware2.example']);
  // 40 + with-www.example (www. taken off) + 3 fake wallets + 1 more fake crypto site + 2 sites reported this month
  assert.strictEqual(sec.phishing.length, 47);
  assert.ok(sec.phishing.includes('with-www.example'));
  for (const d of ['google.com', 'video.nflxvideo.net', 'bad-both.example', 'skipme.example']) assert.ok(!sec.phishing.includes(d), d + ' must not be a phishing site');
  assert.match(fs.readFileSync(path.join(out, 'CREDITS.txt'), 'utf8'), /EasyList[\s\S]*Phishing\.Database[\s\S]*MIT[\s\S]*MetaMask[\s\S]*polkadot[\s\S]*Apache[\s\S]*TweetFeed/);
  // the licenses that ask to be passed on go with the list
  for (const f of ['Phishing.Database-LICENSE.txt', 'MetaMask-eth-phishing-detect-LICENSE.txt', 'polkadot-js-phishing-LICENSE.txt']) assert.ok(fs.statSync(path.join(out, 'licenses', f)).size > 500, f);
  // ... and so does the GPL's own text, for the lists that are under it (EasyList, uBlock Origin, AdGuard)
  const gpl = fs.readFileSync(path.join(out, 'licenses', 'GPL-3.0.txt'), 'utf8');
  assert.ok(/^\s*GNU GENERAL PUBLIC LICENSE\s+Version 3, 29 June 2007/.test(gpl) && gpl.length > 30000, 'the GPL goes with the list, whole');
});

test('the newer scam lists are read: fake crypto sites, and whole scam sites reported this month', async () => {
  const from = lists(tmp()), out = tmp();
  const r = await build({ from, out, prev: '', floors: FLOORS, now: T0 });
  assert.deepStrictEqual(r.errors, []);
  const base = JSON.parse(fs.readFileSync(path.join(out, 'security-base.json'), 'utf8'));
  for (const d of ['fake-wallet1.example', 'fake-wallet2.example', 'fake-wallet3.example', 'fake-dot1.example', 'whole-site.example', 'scam-only.example']) assert.ok(base.phishing.includes(d), d);
  // a real site that was broken into is reported with a page inside it: the whole site is not blocked. Nor is a
  // bare number address, something that is not a scam page, or a name from the lists' own "these are fine" parts.
  for (const d of ['hacked-shop.example', 'control-server.example', '203.0.113.9', 'metamask.io', 'polkadot.network']) assert.ok(!base.phishing.includes(d) && !base.malware.includes(d), d);
  assert.deepStrictEqual(readReported(REPORTED).sort(), ['scam-only.example', 'whole-site.example']);
  // how many sites each list gave is written down
  const m = JSON.parse(fs.readFileSync(path.join(out, 'meta.json'), 'utf8'));
  assert.deepStrictEqual(m.security.from.map(x => x.sites), [42, 3, 3, 2, 2, 0, 0]);
  assert.strictEqual(m.security.count, base.phishing.length + base.malware.length);
});

test('ScamSniffer\'s fake crypto sites are read from its plain list of names, and a popular site in it is kept out', async () => {
  const names = ['drainer1.example', 'drainer2.example', 'claim-airdrop3.example', 'Drainer4.Example', 'www.drainer5.example', 'fake-wallet1.example', 'popular-shop.example'];
  const from = lists(tmp(), { 'domains.json': JSON.stringify(names) }), out = tmp();
  const r = await build({ from, out, prev: '', floors: FLOORS, now: T0 });
  assert.deepStrictEqual(r.errors, []);
  assert.ok(!r.warnings.some(w => /ScamSniffer/.test(w)), r.warnings.join(' '));
  const base = JSON.parse(fs.readFileSync(path.join(out, 'security-base.json'), 'utf8'));
  for (const d of ['drainer1.example', 'drainer2.example', 'claim-airdrop3.example', 'drainer4.example', 'drainer5.example', 'fake-wallet1.example']) assert.ok(base.phishing.includes(d), d);
  assert.ok(!base.phishing.includes('popular-shop.example') && !base.malware.includes('popular-shop.example'));
  // (when it can't be read, the list is made without it and says so)
  const from2 = lists(tmp()), r2 = await build({ from: from2, out: tmp(), prev: '', floors: FLOORS, now: T0 });
  assert.deepStrictEqual(r2.errors, []);
  assert.match(r2.warnings.join(' '), /ScamSniffer scam database could not be used/);
});

test('harmful browser extensions: MalExt\'s list becomes extensions.json, and a broken list keeps the one published before', async () => {
  const A = 'a'.repeat(32), B = 'b'.repeat(32), C = 'c'.repeat(32), D = 'abcdefghijklmnopabcdefghijklmnop';
  const csv = '\ufeffextension_id,name,reason,source,insert_date_fmt,blocklist,store,version,sha256\r\n' +
    A + ',"Speed Reader, with ""Focus"" mode",Malware,Store Monitoring,2026-12-17,false,Google Chrome,1.0,x\r\n' +
    B + ',Free VPN,Policy Violation,https://example.org/report,2026-11-02,true,Google Chrome,2.0,y\r\n' +
    C + ',Coupons,Search Hijacking,MalExt Analysis,not a day,false,Microsoft Edge,3.0,z\r\n' +
    D + ',Wallpaper,Adware,Store Monitoring,2026-06-01,false,,4.0,w\r\n' +
    A + ',The same one again,Spyware,x,2026-12-18,false,,,\r\n' +
    'N/A,Not an id,Malware,x,2026-01-01,false,,,\r\n' + 'ABCDEFGHIJKLMNOPABCDEFGHIJKLMNOPQ,Too long,Malware,x,2026-01-01,false,,,\r\n';
  const from = lists(tmp(), { 'malicious_extensions_detailed.csv': csv }), out = tmp();
  const r = await build({ from, out, prev: '', floors: FLOORS, now: T0 });
  assert.deepStrictEqual(r.errors, []);
  assert.ok(!r.warnings.some(w => /MalExt/.test(w)), r.warnings.join(' '));
  const text = fs.readFileSync(path.join(out, 'extensions.json'), 'utf8');
  const e = JSON.parse(text);
  assert.strictEqual(e.format, 1);
  assert.deepStrictEqual(e.ids, { [D]: ['adware', '2026-06-01'], [A]: ['malware', '2026-12-17'], [B]: ['policy', '2026-11-02'], [C]: ['search'] });
  const m = JSON.parse(fs.readFileSync(path.join(out, 'meta.json'), 'utf8'));
  assert.strictEqual(m.extensions.n, 4);
  assert.strictEqual(m.extensions.sha256, require('crypto').createHash('sha256').update(text, 'utf8').digest('hex'));
  assert.match(fs.readFileSync(path.join(out, 'CREDITS.txt'), 'utf8'), /MalExt[\s\S]*CC BY 4\.0/);
  assert.ok(fs.existsSync(path.join(out, 'licenses', 'malext-CC-BY-4.0.txt')));
  // the extension reads it back, and checks it against its fingerprint
  serve(out);
  const got = await F.bvExtensionsFromBlokvane('');
  assert.strictEqual(got.v, m.extensions.v);
  assert.deepStrictEqual(got.ids[A], ['malware', '2026-12-17']);
  assert.deepStrictEqual(await F.bvExtensionsFromBlokvane(m.extensions.v), { same: true, v: m.extensions.v });
  // (a file that was changed after it was made is refused)
  fs.writeFileSync(path.join(out, 'extensions.json'), text.replace('adware', 'malware'));
  await assert.rejects(F.bvExtensionsFromBlokvane(''), /fingerprint/);
  fs.writeFileSync(path.join(out, 'extensions.json'), text);
  // the next hour MalExt's file is broken (an HTML error page): the list published last time stays
  const from2 = lists(tmp(), { 'malicious_extensions_detailed.csv': '<!doctype html><html>Error</html>' }), out2 = tmp();
  const r2 = await build({ from: from2, out: out2, prev: out, floors: FLOORS, now: T0 + 3600e3 });
  assert.deepStrictEqual(r2.errors, []);
  assert.match(r2.warnings.join(' '), /MalExt Sentry \(malext\.io\), harmful browser extensions could not be used this time/);
  assert.strictEqual(fs.readFileSync(path.join(out2, 'extensions.json'), 'utf8'), text);
  assert.deepStrictEqual(JSON.parse(fs.readFileSync(path.join(out2, 'meta.json'), 'utf8')).extensions, m.extensions);
});

test('the seal: the robot signs the list, and the extension takes it only when the seal is right (once it has seen one)', async () => {
  const S = require('./seal.js');
  const crypto = require('crypto');
  const keyPem = crypto.generateKeyPairSync('ec', { namedCurve: 'P-256' }).privateKey.export({ type: 'pkcs8', format: 'pem' });
  const otherPem = crypto.generateKeyPairSync('ec', { namedCurve: 'P-256' }).privateKey.export({ type: 'pkcs8', format: 'pem' });
  const pub = S.publicOf(keyPem);
  const from = lists(tmp()), out = tmp();
  const r = await build({ from, out, prev: '', floors: FLOORS, now: T0 });
  assert.deepStrictEqual(r.errors, []);
  fs.writeFileSync(path.join(out, 'story.json'), JSON.stringify({ format: 1, moments: {}, paths: [] }));
  // (and the numbers the phone app labels when they call)
  fs.writeFileSync(path.join(out, 'calls.json'), JSON.stringify({ format: 1, numbers: [['2025550143', 4, 50, 'Imposters']] }));
  // the robot: no key, nothing sealed; a key that is not the one in seal-public.txt, or not P-256, stops it
  assert.deepStrictEqual(S.sealFolder(out, '', pub), { sealed: [], error: '' });
  assert.match(S.sealFolder(out, otherPem, pub).error, /does not belong to the public key/);
  const rsa = crypto.generateKeyPairSync('rsa', { modulusLength: 2048 }).privateKey.export({ type: 'pkcs8', format: 'pem' });
  assert.match(S.sealFolder(out, rsa, '').error, /not a P-256 key/);
  assert.ok(!fs.existsSync(path.join(out, 'meta.json.sig')));
  const sealed = S.sealFolder(out, keyPem, pub);
  assert.deepStrictEqual(sealed, { sealed: ['meta.json', 'story.json', 'calls.json'], error: '' });
  assert.match(fs.readFileSync(path.join(out, 'meta.json.sig'), 'utf8'), /^[A-Za-z0-9+/]{86}==\n$/);
  assert.ok(S.verifyText(fs.readFileSync(path.join(out, 'calls.json'), 'utf8'), fs.readFileSync(path.join(out, 'calls.json.sig'), 'utf8').trim(), pub), 'the seal on calls.json');
  // the extension, with the public half of the key
  serve(out);
  global.BV_LIST_SEAL_KEY = pub;
  F.bvListSealStore.mem = false;
  try {
    const ads = await F.asBuildFromBlokvane('');
    assert.ok(ads.rules.length > 0);
    assert.strictEqual(F.bvListSealStore.mem, true, 'a good seal was seen');
    assert.strictEqual((await F.bvStoryFromBlokvane()).format, 1);
    // a seal of other words, or made with another key: refused
    const metaText = fs.readFileSync(path.join(out, 'meta.json'), 'utf8');
    fs.writeFileSync(path.join(out, 'meta.json'), metaText.replace('"format": 1', '"format":1'));
    await assert.rejects(F.bvSecurityFromBlokvane(''), /seal does not match/);
    fs.writeFileSync(path.join(out, 'meta.json'), metaText);
    fs.writeFileSync(path.join(out, 'meta.json.sig'), S.signText(metaText, otherPem) + '\n');
    await assert.rejects(F.bvSecurityFromBlokvane(''), /seal does not match/);
    // no seal at all, once one was seen: refused
    fs.unlinkSync(path.join(out, 'meta.json.sig'));
    await assert.rejects(F.bvSecurityFromBlokvane(''), /has no seal/);
    // ... but taken before the first good seal (the robot seals first, the extension with the key comes after)
    F.bvListSealStore.mem = false;
    assert.ok((await F.bvSecurityFromBlokvane('')).phishing.length > 0);
    assert.strictEqual(F.bvListSealStore.mem, false);
  } finally { delete global.BV_LIST_SEAL_KEY; F.bvListSealStore.mem = false; }
  // a version with no key takes the list as before, seal or not
  assert.ok((await F.bvSecurityFromBlokvane('')).phishing.length > 0);
});

test('a popular real site, a company\'s own site and shared storage are never blocked', async () => {
  const from = lists(tmp(), {
    // the newer lists name a popular shop, a platform that has a popular page on it, a page under that platform, and a site far down the list
    // (and a sale shop that is very popular this month but was not on the most-visited list a year ago)
    'config.json': JSON.stringify({ blacklist: ['popular-shop.example', 'www.popular-shop.example', 'big-platform.example', 'scam.pages.big-platform.example', 'far-down.example', 'big-sale-this-month.example',
      'fake-wallet1.example', 'fake-wallet2.example'] }),
    'all.json': JSON.stringify({ deny: ['top3.example', 'fake-dot1.example'] }),
    'month.csv': '2026-10-30 10:00:00,someone,domain,top4.example,#phishing,https://x.com/someone/status/1\n2026-10-30 10:00:00,someone,domain,whole-site.example,#phishing,https://x.com/someone/status/1\n',
    // the older list names companies' own sites (and parts of them), a storage address that holds everyone's files, a shared platform and one page on it
    'phishing-domains-ACTIVE.txt': phish(40) + 'paypal.com\nwww.paypal.com\namazon.ie\nl.instagram.com\nmercadolibre.com.ar\nlistado.mercadolibre.com.mx\ns3.us-east-1.amazonaws.com\ns3-eu-west-1.amazonaws.com\n' +
      'my-bucket.s3.us-east-1.amazonaws.com\npastebin.com\ngithub.io\nscam-page.github.io\nabc.host.secureserver.net\nevil.cloudapp.azure.com\ndev-123.okta.com\ntop5.example\n' +
      // (a public suffix, where many unrelated sites live, and one site under it)
      'user.fm\none-site.user.fm\n'
  }), out = tmp();
  const r = await build({ from, out, prev: '', floors: FLOORS, now: T0 });
  assert.deepStrictEqual(r.errors, []);
  const base = JSON.parse(fs.readFileSync(path.join(out, 'security-base.json'), 'utf8')), listed = new Set(base.phishing);
  for (const d of ['popular-shop.example', 'big-platform.example', 'top3.example', 'top4.example', 'paypal.com', 'amazon.ie', 'l.instagram.com', 'mercadolibre.com.ar', 'listado.mercadolibre.com.mx',
    's3.us-east-1.amazonaws.com', 's3-eu-west-1.amazonaws.com', 'pastebin.com', 'github.io', 'top5.example', 'user.fm']) assert.ok(!listed.has(d), d + ' must never be blocked');
  // still blocked: one page on a platform or in one bucket, a site far down the list, a customer's own name at a host or
  // a sign-in service, one site under a public suffix
  // (and a site that only became popular this month: a scam site can be popular for a few weeks)
  // (the older list is guarded now too: top5.example, popular for a year, is kept out like the others)
  for (const d of ['scam.pages.big-platform.example', 'far-down.example', 'big-sale-this-month.example', 'fake-wallet1.example', 'fake-dot1.example', 'whole-site.example', 'my-bucket.s3.us-east-1.amazonaws.com', 'scam-page.github.io',
    'abc.host.secureserver.net', 'evil.cloudapp.azure.com', 'dev-123.okta.com', 'one-site.user.fm']) assert.ok(listed.has(d), d + ' must be blocked');
  assert.strictEqual(r.security.spared, 6);
  // what was kept out, and why, is written for a person to look at
  const kept = new Map(JSON.parse(fs.readFileSync(path.join(out, 'kept-out.json'), 'utf8')).map(x => [x.name, x.why]));
  assert.strictEqual(kept.get('top5.example'), 'established popular site');
  assert.strictEqual(kept.get('user.fm'), 'public suffix');
});

test('Blokvane\'s own scam test robot: the scam sites it confirmed join the list, with every guard', async () => {
  const learned = JSON.stringify({ format: 1, made: '2026-10-31T12:00:00Z', sites: ['robot-find.example', 'www.robot-find2.example', 'popular-shop.example', 'user.fm', 'NOT A NAME', 7] });
  const from = lists(tmp(), { 'learned.json': learned }), out = tmp();
  const r = await build({ from, out, prev: '', floors: FLOORS, now: T0 });
  assert.deepStrictEqual(r.errors, []);
  assert.ok(!r.warnings.some(w => /scam test robot/.test(w)), r.warnings.join(' '));
  const base = JSON.parse(fs.readFileSync(path.join(out, 'security-base.json'), 'utf8'));
  for (const d of ['robot-find.example', 'robot-find2.example']) assert.ok(base.phishing.includes(d), d);
  // (never a popular site that has been popular for a year, never a public suffix)
  for (const d of ['popular-shop.example', 'user.fm']) assert.ok(!base.phishing.includes(d), d);
  const m = JSON.parse(fs.readFileSync(path.join(out, 'meta.json'), 'utf8'));
  assert.deepStrictEqual(m.security.from.find(x => /scam test robot/.test(x.name)).sites, 2);
  // an empty day is fine and says nothing; a broken answer is left out with a note, and the list is still made
  const from2 = lists(tmp(), { 'learned.json': JSON.stringify({ format: 1, sites: [] }) });
  const r2 = await build({ from: from2, out: tmp(), prev: '', floors: FLOORS, now: T0 });
  assert.deepStrictEqual([r2.errors, r2.warnings.filter(w => /scam test robot/.test(w))], [[], []]);
  const from3 = lists(tmp(), { 'learned.json': '<!doctype html><html>busy</html>' + ' '.repeat(50) });
  const r3 = await build({ from: from3, out: tmp(), prev: '', floors: FLOORS, now: T0 });
  assert.deepStrictEqual(r3.errors, []);
  assert.match(r3.warnings.join(' '), /scam test robot: fresh scam sites it confirmed could not be used this time/);
});

test('Report a mistake: a site a person took off is off for everyone, a popular one by itself, and a report never spares anything else', async () => {
  const sha = t => require('crypto').createHash('sha256').update(t, 'utf8').digest('hex');
  // uBlock's badware list is not guarded: it names a popular site, a listed site whose page a person marked as a mistake,
  // a site only reported (not popular), and a reported name a person put on always-block.json
  const badware = '! made up\n||malware1.example^\n||top6.example^\n||top7.example^\n||listed-parent.example^\n||only-reported.example^\n';
  const fixes = JSON.stringify({ format: 1, fixed: ['login.listed-parent.example', 'Not A Name', 'user.fm'], reported: [sha('top6.example'), sha('only-reported.example'), 'zz', sha('paypal.com')] });
  const from = lists(tmp(), { 'badware.txt': badware, 'site-fixes.json': fixes }), out = tmp();
  const r = await build({ from, out, prev: '', floors: FLOORS, now: T0 });
  assert.deepStrictEqual(r.errors, []);
  const base = JSON.parse(fs.readFileSync(path.join(out, 'security-base.json'), 'utf8')), listed = new Set([...base.malware, ...base.phishing]);
  // taken off: the site the marked page is on (the list blocked the whole site), and the popular site that was reported
  for (const d of ['listed-parent.example', 'top6.example']) assert.ok(!listed.has(d), d + ' is off the list');
  // still on: the other popular site nobody reported (this list is not guarded), and the site that was only reported
  for (const d of ['top7.example', 'only-reported.example', 'malware1.example']) assert.ok(listed.has(d), d + ' stays');
  const kept = new Map(JSON.parse(fs.readFileSync(path.join(out, 'kept-out.json'), 'utf8')).map(x => [x.name, x.why]));
  assert.strictEqual(kept.get('listed-parent.example'), 'reported as a mistake');
  assert.strictEqual(kept.get('top6.example'), 'reported as a mistake');
  // when the file can't be had, nothing is taken off, and the list is still made
  const from2 = lists(tmp(), { 'badware.txt': badware }), out2 = tmp();
  const r2 = await build({ from: from2, out: out2, prev: '', floors: FLOORS, now: T0 });
  assert.deepStrictEqual(r2.errors, []);
  assert.match(r2.warnings.join(' '), /Report a mistake \(blokvane\.com\) could not be read this time/);
  const base2 = JSON.parse(fs.readFileSync(path.join(out2, 'security-base.json'), 'utf8'));
  for (const d of ['listed-parent.example', 'top6.example']) assert.ok(base2.malware.includes(d), d + ' stays when nothing can be read');
});

test('a small extra list that is missing does not stop the list; a big one that breaks does', async () => {
  const from = lists(tmp()), out1 = tmp(), out2 = tmp(), out3 = tmp(), out4 = tmp(), out5 = tmp();
  await build({ from, out: out1, prev: '', floors: FLOORS, now: T0 });
  // the list of sites reported this month is gone: the rest is still made, with a note
  fs.unlinkSync(path.join(from, 'month.csv'));
  let r = await build({ from, out: out2, prev: out1, floors: FLOORS, now: T0 + 3600e3 });
  assert.ok(r.ok && r.changed);
  assert.match(r.warnings.join(' '), /TweetFeed could not be used/);
  let base = JSON.parse(fs.readFileSync(path.join(out2, 'security-delta.json'), 'utf8'));
  assert.deepStrictEqual(base.del.sort(), ['scam-only.example', 'whole-site.example']);
  // MetaMask's list comes back as something else, or nearly empty: the list published last time stays
  lists(from, { 'month.csv': REPORTED, 'config.json': '{"blacklist":"none"}' });
  r = await build({ from, out: out3, prev: out1, floors: FLOORS, now: T0 + 3600e3 });
  assert.ok(!r.ok && !r.changed);
  assert.match(r.errors.join(' '), /MetaMask[^:]*: has no "blacklist" list/);
  lists(from, { 'config.json': JSON.stringify({ blacklist: ['fake-wallet1.example'] }) });
  r = await build({ from, out: out4, prev: out1, floors: FLOORS, now: T0 + 3600e3 });
  assert.match(r.errors.join(' '), /MetaMask[^:]*: only 1 sites, fewer than the 3/);
  for (const f of ['security-base.json', 'security-delta.json', 'meta.json']) assert.strictEqual(fs.readFileSync(path.join(out4, f), 'utf8'), fs.readFileSync(path.join(out1, f), 'utf8'), f);
  // the list of most-visited sites can't be downloaded: the copy kept with the robot is used (wikipedia.org is on it)
  lists(from, { 'config.json': JSON.stringify({ blacklist: ['wikipedia.org', 'en.wikipedia.org', 'fake-wallet1.example', 'fake-wallet2.example', 'fake-wallet3.example'] }) });
  fs.unlinkSync(path.join(from, 'current.csv.gz'));
  r = await build({ from, out: out5, prev: out1, floors: FLOORS, now: T0 + 3600e3 });
  assert.deepStrictEqual(r.errors, []);
  assert.match(r.warnings.join(' '), /most-visited sites[^.]*could not be downloaded/);
  base = JSON.parse(fs.readFileSync(path.join(out5, 'security-base.json'), 'utf8'));
  assert.ok(!base.phishing.includes('wikipedia.org') && !base.phishing.includes('en.wikipedia.org') && base.phishing.includes('fake-wallet2.example'));
  // the same when only the list of a year ago is missing (without it nobody can tell an established site from a new one)
  lists(from);
  lists(from, { 'config.json': JSON.stringify({ blacklist: ['wikipedia.org', 'popular-shop.example', 'fake-wallet1.example', 'fake-wallet2.example', 'fake-wallet3.example'] }) });
  fs.unlinkSync(path.join(from, '202510.csv.gz'));
  const out6 = tmp();
  r = await build({ from, out: out6, prev: out1, floors: FLOORS, now: T0 + 3600e3 });
  assert.deepStrictEqual(r.errors, []);
  assert.match(r.warnings.join(' '), /most-visited sites[^.]*could not be downloaded \(the list of a year ago/);
  // (what the extension ends up with: the big part and the changes since)
  const b6 = JSON.parse(fs.readFileSync(path.join(out6, 'security-base.json'), 'utf8')), d6 = JSON.parse(fs.readFileSync(path.join(out6, 'security-delta.json'), 'utf8'));
  const now6 = new Set([...b6.phishing, ...d6.add.phishing].filter(x => !d6.del.includes(x)));
  assert.ok(!now6.has('wikipedia.org') && now6.has('popular-shop.example'), 'the kept copy decides: a made-up shop is not on it');
});

test('the next build publishes only what changed, and the extension ends up with exactly the new list', async () => {
  // (a list big enough that a handful of changes is a small part of it)
  const BIG = phish(400) + 'bad-both.example\nwww.with-www.example\n';
  const from = lists(tmp(), { 'phishing-domains-ACTIVE.txt': BIG }), out1 = tmp(), out2 = tmp(), out3 = tmp();
  await build({ from, out: out1, prev: '', floors: FLOORS, now: T0 });
  const m1 = JSON.parse(fs.readFileSync(path.join(out1, 'meta.json'), 'utf8'));
  // nothing changed: nothing to publish
  const same = await build({ from, out: out2, prev: out1, floors: FLOORS, now: T0 + 3 * 3600e3 });
  assert.ok(same.ok && !same.changed);
  assert.strictEqual(fs.readFileSync(path.join(out2, 'meta.json'), 'utf8'), fs.readFileSync(path.join(out1, 'meta.json'), 'utf8'));
  // two new phishing sites, one gone, one that is now on the malware list
  lists(from, { 'phishing-domains-ACTIVE.txt': phish(400).replace('phish7.example\n', '') + 'new-a.example\nnew-b.example\nmalware-now.example\n',
    'badware.txt': '||malware1.example^\n||malware2.example^\n||phish3.example^\n' });
  const r = await build({ from, out: out3, prev: out1, floors: FLOORS, now: T0 + 6 * 3600e3 });
  assert.deepStrictEqual(r.errors, []);
  assert.ok(r.changed);
  const m3 = JSON.parse(fs.readFileSync(path.join(out3, 'meta.json'), 'utf8'));
  assert.strictEqual(m3.security.base, m1.security.base, 'the big part is not replaced');
  assert.strictEqual(m3.security.baseSha256, m1.security.baseSha256);
  assert.notStrictEqual(m3.security.v, m1.security.v);
  assert.strictEqual(m3.ads.v, m1.ads.v, 'the ad part did not change');
  const delta = JSON.parse(fs.readFileSync(path.join(out3, 'security-delta.json'), 'utf8'));
  assert.deepStrictEqual(delta.add.phishing.sort(), ['malware-now.example', 'new-a.example', 'new-b.example']);
  assert.deepStrictEqual(delta.add.malware, ['phish3.example']);
  assert.deepStrictEqual(delta.del.sort(), ['bad-both.example', 'phish3.example', 'phish7.example', 'with-www.example'].sort());
  // an extension that has the base already downloads only the small file
  const store = memStore(), seen = [];
  serve(out1); await F.bvSecurityFromBlokvane('', store);
  serve(out3, seen);
  const sec = await F.bvSecurityFromBlokvane(m1.security.v, store);
  assert.deepStrictEqual(seen, ['meta.json', 'security-delta.json']);
  assert.deepStrictEqual(sec.malware.sort(), ['malware1.example', 'malware2.example', 'phish3.example']);
  const want = new Set(phish(400).trim().split('\n')); want.delete('phish7.example'); want.delete('phish3.example'); ['new-a.example', 'new-b.example', 'malware-now.example'].forEach(d => want.add(d));
  ['fake-wallet1.example', 'fake-wallet2.example', 'fake-wallet3.example', 'fake-dot1.example', 'whole-site.example', 'scam-only.example'].forEach(d => want.add(d));    // (the newer lists, unchanged)
  assert.deepStrictEqual(sec.phishing.sort(), [...want].sort());
  // and one that never had it gets the same list
  const fresh = await F.bvSecurityFromBlokvane('', memStore());
  assert.deepStrictEqual(fresh.phishing.sort(), sec.phishing.sort());
});

test('the big part is replaced after a week, or when too much of it changed', async () => {
  const from = lists(tmp()), out1 = tmp(), out2 = tmp(), out3 = tmp();
  await build({ from, out: out1, prev: '', floors: FLOORS, now: T0 });
  const m1 = JSON.parse(fs.readFileSync(path.join(out1, 'meta.json'), 'utf8'));
  lists(from, { 'phishing-domains-ACTIVE.txt': phish(41) });
  const week = await build({ from, out: out2, prev: out1, floors: FLOORS, now: T0 + 8 * 864e5 });
  assert.notStrictEqual(week.meta.security.base, m1.security.base);
  assert.deepStrictEqual(JSON.parse(fs.readFileSync(path.join(out2, 'security-delta.json'), 'utf8')).del, []);
  lists(from, { 'phishing-domains-ACTIVE.txt': phish(60) });
  const churn = await build({ from, out: out3, prev: out1, floors: FLOORS, now: T0 + 3600e3 });
  assert.notStrictEqual(churn.meta.security.base, m1.security.base);
  serve(out3);
  assert.strictEqual((await F.bvSecurityFromBlokvane('', memStore())).phishing.length, 66);         // 60 + the 6 from the newer lists
});

test('the ad list too: the next build publishes only the lines that changed, and the extension downloads only those', async () => {
  const many = Array.from({ length: 300 }, (_, i) => '||ad' + i + '.example^').join('\n') + '\n';
  const from = lists(tmp(), { 'easylist.txt': '! made up\n' + many + 'example.org##.ad-box\n##.sponsored\n' }), out1 = tmp(), out3 = tmp();
  await build({ from, out: out1, prev: '', floors: FLOORS, now: T0 });
  const m1 = JSON.parse(fs.readFileSync(path.join(out1, 'meta.json'), 'utf8'));
  assert.ok(m1.ads.base && m1.ads.deltaSha256, 'the ad list has a base and its changes');
  // one ad site gone, two new ones, one new hide rule
  lists(from, { 'easylist.txt': '! made up\n' + many.replace('||ad7.example^\n', '') + '||new-ad1.example^\n||new-ad2.example^\nexample.org##.ad-box\n##.sponsored\n##.new-promo\n' });
  const r = await build({ from, out: out3, prev: out1, floors: FLOORS, now: T0 + 2 * 3600e3 });
  assert.deepStrictEqual(r.errors, []);
  const m3 = JSON.parse(fs.readFileSync(path.join(out3, 'meta.json'), 'utf8'));
  assert.strictEqual(m3.ads.base, m1.ads.base, 'the big part stays');
  assert.notStrictEqual(m3.ads.v, m1.ads.v);
  const delta = JSON.parse(fs.readFileSync(path.join(out3, 'ads-delta.json'), 'utf8'));
  assert.ok(delta.add.length >= 3 && delta.add.length <= 8 && delta.del.length >= 1 && delta.del.length <= 4, JSON.stringify(delta).slice(0, 300));
  const full = fs.statSync(path.join(out3, 'ads.json')).size, small = fs.statSync(path.join(out3, 'ads-delta.json')).size;
  assert.ok(small * 10 < full, `the changes (${small} bytes) are much smaller than the whole list (${full} bytes)`);
  // an extension with the base downloads only the changes, and ends up with exactly the whole new list
  const store = memStore(), seen = [];
  serve(out1); await F.asBuildFromBlokvane('', store);
  serve(out3, seen);
  const got = await F.asBuildFromBlokvane(m1.ads.v, store);
  assert.deepStrictEqual(seen, ['meta.json', 'ads-delta.json']);
  const whole = F.bvListCheckAds(JSON.parse(fs.readFileSync(path.join(out3, 'ads.json'), 'utf8')));
  // the same rules (in any order) and the same hide rules
  const rulesOf = x => x.rules.map(r => JSON.stringify(r)).sort();
  assert.deepStrictEqual(rulesOf(got), rulesOf(whole));
  const cos = x => F.bvAdsItems({ rules: [], cosmetic: x.cosmetic }).sort();
  assert.deepStrictEqual(cos(got), cos(whole));
  assert.strictEqual(got.v, m3.ads.v);
});

test('a list that breaks is not used: the part published last time stays', async () => {
  const from = lists(tmp()), out1 = tmp(), out2 = tmp(), out3 = tmp(), out4 = tmp();
  await build({ from, out: out1, prev: '', floors: FLOORS, now: T0 });
  // the phishing list comes back nearly empty
  lists(from, { 'phishing-domains-ACTIVE.txt': phish(3) });
  let r = await build({ from, out: out2, prev: out1, floors: FLOORS, now: T0 + 3600e3 });
  assert.ok(!r.ok && !r.changed);
  assert.match(r.errors.join(' '), /Malware and phishing/);
  for (const f of ['security-base.json', 'security-delta.json', 'meta.json']) assert.strictEqual(fs.readFileSync(path.join(out2, f), 'utf8'), fs.readFileSync(path.join(out1, f), 'utf8'), f);
  // it shrinks by more than it ever should (above the floor, but far below last time)
  lists(from, { 'phishing-domains-ACTIVE.txt': phish(12) });
  r = await build({ from, out: out3, prev: out1, floors: FLOORS, now: T0 + 3600e3 });
  assert.match(r.errors.join(' '), /too big a change/);
  // an ad list is missing: the ad part stays, the security part still updates
  lists(from, { 'phishing-domains-ACTIVE.txt': phish(40) + 'one-more.example\n' });
  fs.unlinkSync(path.join(from, 'easyprivacy.txt'));
  r = await build({ from, out: out4, prev: out1, floors: FLOORS, now: T0 + 3600e3 });
  assert.ok(!r.ok && r.changed);
  assert.match(r.errors.join(' '), /Ads and trackers/);
  assert.strictEqual(fs.readFileSync(path.join(out4, 'ads.json'), 'utf8'), fs.readFileSync(path.join(out1, 'ads.json'), 'utf8'));
  serve(out4);
  assert.ok((await F.bvSecurityFromBlokvane('', memStore())).phishing.includes('one-more.example'));
  // a web page instead of a list (a "site is down" page)
  lists(from, { 'easyprivacy.txt': '<!doctype html><html><body>Service unavailable. ' + 'x'.repeat(200) + '</body></html>' });
  r = await build({ from, out: tmp(), prev: out1, floors: FLOORS, now: T0 + 3600e3 });
  assert.match(r.errors.join(' '), /Ads and trackers/);
});

test('the extension refuses anything in the list that is not a plain block or allow rule', () => {
  const ok = { priority: 1, action: { type: 'block' }, condition: { requestDomains: ['ads.example'], excludedResourceTypes: ['main_frame'] } };
  assert.deepStrictEqual(F.bvListCheckRule(ok), ok);
  const bad = [
    { priority: 1, action: { type: 'redirect', redirect: { url: 'https://evil.example/' } }, condition: { urlFilter: '||bank.example^' } },
    { priority: 1, action: { type: 'modifyHeaders', responseHeaders: [{ header: 'content-security-policy', operation: 'remove' }] }, condition: { urlFilter: '*' } },
    { priority: 1, action: { type: 'block', redirect: { url: 'https://evil.example/' } }, condition: { urlFilter: 'x' } },
    { priority: 250, action: { type: 'allow' }, condition: { urlFilter: '||phish.example^' } },
    { priority: 5, action: { type: 'allow' }, condition: { urlFilter: '||phish.example^' } },
    { priority: 1, action: { type: 'block' }, condition: { regexFilter: '.*' } },
    { priority: 1, action: { type: 'block' }, condition: {} },
    { priority: 1, action: { type: 'block' }, condition: { resourceTypes: ['main_frame'] } },
    { priority: 1, action: { type: 'block' }, condition: { requestDomains: ['Not A Domain'] } },
    { priority: 1, action: { type: 'block' }, condition: { urlFilter: 'x', tabIds: [1] } },
    { id: 7, priority: 1, action: { type: 'block' }, condition: { urlFilter: 'x' } },
    { priority: 2, action: { type: 'allowAllRequests' }, condition: { urlFilter: 'x', resourceTypes: ['script'] } },
    null, 'block', []
  ];
  for (const r of bad) assert.strictEqual(F.bvListCheckRule(r), null, JSON.stringify(r));
  // a list with more than a few such rules is not used at all
  assert.throws(() => F.bvListCheckAds({ format: 1, rules: [ok, bad[0], bad[1]], cosmetic: {} }), /failed the check/);
  const c = F.bvListCleanCosmetic(JSON.parse('{"generic":[".a",5,null],"specific":{"__proto__":[".x"],"a.example":[".b",{}]},"exceptions":"no"}'));
  assert.deepStrictEqual(c, { generic: ['.a'], specific: { 'a.example': ['.b'] }, exceptions: {}, cookieSpecific: {}, generichide: [] });
  assert.strictEqual(Object.getPrototypeOf(c.specific), Object.prototype);
});

test('the list teaches the addresses that scam pages crowd under, and the extension gets them with the list', async () => {
  // free-pages.example: 7 listed scam sites under it and no popular site. pages.big-platform.example: 6, but a popular
  // site sits there. small.example: too few. nflxvideo.net: a company's own address (and its sites are never listed).
  const under = (n, where) => Array.from({ length: n }, (_, i) => 'scam' + i + '.' + where).join('\n') + '\n';
  const extra = under(5, 'free-pages.example') + under(2, 'eu.free-pages.example') + under(6, 'pages.big-platform.example') + under(3, 'small.example') + under(6, 'nflxvideo.net');
  const src = lists(tmp(), { 'phishing-domains-ACTIVE.txt': phish(40) + extra }), out = tmp();
  const r = await build({ from: src, out, floors: FLOORS, now: T0, hintsMin: 5 });
  assert.ok(r.ok, r.errors.join(' | '));
  assert.deepStrictEqual(r.meta.hints.crowded, ['free-pages.example']);
  assert.match(r.meta.hints.v, /^[0-9a-f]{16}$/);
  serve(out);
  const got = await F.bvSecurityFromBlokvane('', memStore());
  assert.deepStrictEqual(got.hints, { crowded: ['free-pages.example'] });
  assert.ok(got.phishing.includes('scam0.free-pages.example'), 'the listed sites themselves are still blocked');
  // (the same list again: nothing to download, the hints still come along)
  assert.deepStrictEqual(await F.bvSecurityFromBlokvane(got.v, memStore()), { same: true, v: got.v, hints: { crowded: ['free-pages.example'] } });
  // with the usual threshold of 300 there is nothing to teach in a list this small
  const big = await build({ from: src, out: tmp(), floors: FLOORS, now: T0 });
  assert.deepStrictEqual(big.meta.hints.crowded, []);
  // this month's most-visited list can't be downloaded: what was taught last time is kept, nothing new is worked out
  const src2 = lists(tmp(), { 'phishing-domains-ACTIVE.txt': phish(40) + extra + under(9, 'other-pages.example') });
  fs.rmSync(path.join(src2, 'current.csv.gz'));
  const next = await build({ from: src2, prev: out, out: tmp(), floors: FLOORS, now: T0 + 3600e3, hintsMin: 5 });
  assert.ok(next.ok, next.errors.join(' | '));
  assert.deepStrictEqual(next.meta.hints, r.meta.hints);
  // the extension keeps plain names only, whatever the file says
  const clean = F.bvListCheckMeta({ format: 1, hints: { crowded: ['ok-pages.example', 'UPPER.example', 'no-dot', 'a b.example', 42, 'x'.repeat(90) + '.example'] } });
  assert.deepStrictEqual(clean.hints, { crowded: ['ok-pages.example'] });
});

test('a list that was changed on the way is not used', async () => {
  const from = lists(tmp()), out = tmp();
  await build({ from, out, prev: '', floors: FLOORS, now: T0 });
  const ads = path.join(out, 'ads.json'), delta = path.join(out, 'security-delta.json'), adsBase = path.join(out, 'ads-base.json');
  fs.writeFileSync(ads, fs.readFileSync(ads, 'utf8').replace('ads.example', 'bank.example'));
  fs.writeFileSync(adsBase, fs.readFileSync(adsBase, 'utf8').replace('ads.example', 'bank.example'));
  fs.writeFileSync(delta, fs.readFileSync(delta, 'utf8').replace('"del":[]', '"del":["phish1.example"]'));
  serve(out);
  await assert.rejects(F.asBuildFromBlokvane('', memStore()), /fingerprint/);
  await assert.rejects(F.bvSecurityFromBlokvane('', memStore()), /fingerprint/);
  // nothing published yet: the extension is told so, and downloads the lists itself
  serve(tmp());
  await assert.rejects(F.asBuildFromBlokvane(''));
  await assert.rejects(F.bvSecurityFromBlokvane('', memStore()));
});

// ---------- the phone part (phone.json): what a phone's ad blocking adds to the whole names in ads.json ----------
const readPhone = out => {
  const meta = JSON.parse(fs.readFileSync(path.join(out, 'meta.json'), 'utf8')), text = fs.readFileSync(path.join(out, 'phone.json'), 'utf8');
  assert.strictEqual(require('crypto').createHash('sha256').update(text, 'utf8').digest('hex'), meta.phone.sha256, 'phone.json matches its fingerprint in meta.json');
  return { meta: meta.phone, phone: JSON.parse(text) };
};
const fixFile = domains => { const f = path.join(tmp(), 'fixes.json'); fs.writeFileSync(f, JSON.stringify({ schema: 1, block: { domains } })); return f; };
const POPUPS = '||popup-ads.example^$popup\n||popunder.example^$popup,third-party\n||scoped-pop.example^$popup,domain=site.example\n||popular-shop.example^$popup\n' +
  '||d1abc.cloudfront.net^$popup\n||google.com^$popup\n||allowed-pop.example^$popup\n@@||allowed-pop.example^$popup\n||pop-script.example^$script\n||WWW.Upper-Pop.example^$popup\n';

test('phones get the pop-up ad servers the lists name and the fix file\'s addresses, never a real site', async () => {
  const from = lists(tmp(), { 'easylist.txt': '! Title: made up\n||ads.example^\n' + POPUPS, 'filters.txt': '||ubo-ads.example^\n||ubo-pop.example^$popup,3p\n' }), out = tmp();
  const r = await build({ from, out, prev: '', floors: FLOORS, now: T0, fixesFile: fixFile(['fix-ads.example', 'www.fix2.example', 'Not A Domain', 'paypal.com', 'popular-shop.example', 7]) });
  assert.deepStrictEqual(r.errors, []);
  const { meta, phone } = readPhone(out);
  // (a rule with uppercase letters is not one the lists write: left out like any line that is not a plain rule)
  assert.deepStrictEqual(phone.names, ['fix-ads.example', 'fix2.example', 'popunder.example', 'popup-ads.example', 'ubo-pop.example']);
  // left out: a pop-up rule for some sites only, a popular shop, a name on a big shared network, a name people need, one
  // a list lets through again, a rule that is not about pop-ups, a company's own site, and what is not a name at all
  assert.strictEqual(meta.names, 5);
  assert.strictEqual(meta.popups, 3);
  assert.strictEqual(meta.fixes, 2);
  assert.match(meta.v, /^[0-9a-f]{16}$/);
  // the extension's own reading of the list does not change: the phone part is for phones only
  assert.ok(F.bvListCheckMeta(JSON.parse(fs.readFileSync(path.join(out, 'meta.json'), 'utf8'))).ads);
});

test('phones block every name on the web endings ad companies use, and the real sites there still open', async () => {
  const on = (n, end, word) => Array.from({ length: n }, (_, i) => (word || 'bad') + i + '.' + end).join('\n') + '\n';
  // risky: 8 listed sites and one real one (a shop on this month's most-visited list). mixed: 8 listed and 2 real.
  // zz: a country's own ending. xyz: a big ending everybody uses. few: too few listed sites.
  const listed = on(8, 'risky') + 'x.bad0.risky\n' + on(8, 'mixed') + on(8, 'zz') + on(8, 'xyz') + on(2, 'few');
  const from = lists(tmp(), {
    'phishing-domains-ACTIVE.txt': phish(40) + listed,
    'current.csv.gz': popular('https://shop.real.risky,90000\nhttps://real1.mixed,90000\nhttps://real2.mixed,90000\n')
  }), out = tmp();
  const r = await build({ from, out, prev: '', floors: FLOORS, now: T0, fixesFile: fixFile([]), endings: { minListed: 5, maxReal: 1, ratio: 3 } });
  assert.deepStrictEqual(r.errors, []);
  const { meta, phone } = readPhone(out);
  assert.deepStrictEqual(phone.endings, ['risky']);
  assert.deepStrictEqual(meta.endings, ['risky']);
  // the real site on it stays open (with every name under it)
  assert.deepStrictEqual(phone.keep, ['real.risky']);
  assert.strictEqual(meta.keep, 1);
  // with the usual numbers (500 listed sites at least) nothing this small is an ending ad companies use
  const big = await build({ from, out: tmp(), prev: '', floors: FLOORS, now: T0, fixesFile: fixFile([]) });
  assert.deepStrictEqual(big.meta.phone.endings, []);
});

test('a list marked "endings": false blocks its sites but never makes a phone block a whole web ending', async () => {
  // ScamSniffer's list (domains.json) is marked that way: 8 fake crypto sites on one ending, and no other list names any
  const crowd = Array.from({ length: 8 }, (_, i) => 'drainer' + i + '.crowded');
  const from = lists(tmp(), { 'domains.json': JSON.stringify(crowd), 'current.csv.gz': popular('https://real.crowded,90000\n') }), out = tmp();
  const r = await build({ from, out, prev: '', floors: FLOORS, now: T0, fixesFile: fixFile([]), endings: { minListed: 5, maxReal: 1, ratio: 3 } });
  assert.deepStrictEqual(r.errors, []);
  const base = JSON.parse(fs.readFileSync(path.join(out, 'security-base.json'), 'utf8'));
  for (const d of crowd) assert.ok(base.phishing.includes(d), d);
  assert.deepStrictEqual(readPhone(out).phone.endings, []);
  // the same 8 sites named by a list that does count (Phishing.Database) do make it an ending: the mark is what decides
  const from2 = lists(tmp(), { 'phishing-domains-ACTIVE.txt': phish(40) + crowd.join('\n') + '\n', 'domains.json': JSON.stringify(crowd), 'current.csv.gz': popular('https://real.crowded,90000\n') }), out2 = tmp();
  const r2 = await build({ from: from2, out: out2, prev: '', floors: FLOORS, now: T0, fixesFile: fixFile([]), endings: { minListed: 5, maxReal: 1, ratio: 3 } });
  assert.deepStrictEqual(r2.errors, []);
  assert.deepStrictEqual(readPhone(out2).phone.endings, ['crowded']);
  assert.deepStrictEqual(readPhone(out2).phone.keep, ['real.crowded']);
});

test('the phone part published last time stays when a list it needs fails, and a sudden big change is not trusted', async () => {
  const many = Array.from({ length: 20 }, (_, i) => '||pop' + i + '.example^$popup').join('\n') + '\n';
  // (lists() writes every made-up list again: the pop-up rules go along each time)
  const ads = { 'easylist.txt': '! Title: made up\n||ads.example^\n' + many };
  const from = lists(tmp(), ads), out1 = tmp();
  const fixes = fixFile([]);
  await build({ from, out: out1, prev: '', floors: FLOORS, now: T0, fixesFile: fixes });
  const first = readPhone(out1);
  assert.strictEqual(first.meta.names, 20);
  // MetaMask's list breaks: the security part stays, so the phone part does too (exactly as it was)
  lists(from, Object.assign({}, ads, { 'config.json': '{"blacklist":"none"}' }));
  let out = tmp(), r = await build({ from, out, prev: out1, floors: FLOORS, now: T0 + 3600e3, fixesFile: fixes });
  assert.ok(!r.ok && !r.changed);
  assert.strictEqual(fs.readFileSync(path.join(out, 'phone.json'), 'utf8'), fs.readFileSync(path.join(out1, 'phone.json'), 'utf8'));
  assert.deepStrictEqual(JSON.parse(fs.readFileSync(path.join(out, 'meta.json'), 'utf8')).phone, first.meta);
  // the pop-up rules shrink to a quarter: not trusted, the phone part stays
  lists(from, { 'config.json': JSON.stringify({ blacklist: ['fake-wallet1.example', 'fake-wallet2.example', 'fake-wallet3.example'] }), 'easylist.txt': '! Title: made up\n||ads.example^\n' + many.split('\n').slice(0, 5).join('\n') + '\n' });
  out = tmp();
  r = await build({ from, out, prev: out1, floors: FLOORS, now: T0 + 3600e3, fixesFile: fixes });
  assert.match(r.errors.join(' '), /Phones: went from 20 names to 5/);
  assert.strictEqual(fs.readFileSync(path.join(out, 'phone.json'), 'utf8'), fs.readFileSync(path.join(out1, 'phone.json'), 'utf8'));
  // a few more is fine; and without this month's most-visited list the endings published last time stay
  lists(from, { 'easylist.txt': ads['easylist.txt'] + '||pop-new.example^$popup\n' });
  fs.unlinkSync(path.join(from, 'current.csv.gz'));
  out = tmp();
  r = await build({ from, out, prev: out1, floors: FLOORS, now: T0 + 3600e3, fixesFile: fixes });
  assert.deepStrictEqual(r.errors, []);
  const next = readPhone(out);
  assert.strictEqual(next.meta.names, 21);
  assert.deepStrictEqual([next.phone.endings, next.phone.keep], [first.phone.endings, first.phone.keep]);
});

test('the exact bad pages on shared sites are published, and the shared sites themselves stay open', async () => {
  const cid = 'bafybeigdyrzt5sfp7udm7hu76uh7y26nf3efuylqabf3oclgtqy55fbzdi';
  const from = lists(tmp(), {
    'phishing-links-ACTIVE.txt': 'https://sites.google.com/view/fake-bank-login/home\nhttps://sites.google.com/view\n' +
      'https://firebasestorage.googleapis.com/v0/b/x.appspot.com/o/index.html?alt=media&token=abc\nhttps://ipfs.io/ipfs/' + cid + '/login.html\n' +
      'https://scam-only.example/login\nnot a link\n'
  }), out = tmp();
  const r = await build({ from, out, prev: '', floors: FLOORS, now: T0 });
  assert.deepStrictEqual(r.errors, []);
  const pages = JSON.parse(fs.readFileSync(path.join(out, 'pages.json'), 'utf8'));
  assert.deepStrictEqual(pages.ipfs, [cid]);
  assert.ok(pages.pages.includes('sites.google.com/view/fake-bank-login/home'), 'the bad page is listed');
  assert.ok(pages.pages.includes('firebasestorage.googleapis.com/v0/b/x.appspot.com/o/index.html'), 'without its ?query part');
  assert.ok(!pages.pages.includes('sites.google.com/view'), 'never a whole part of a shared site');
  assert.ok(!pages.pages.some(x => x.startsWith('scam-only.example')), 'a site of its own is for the security list, not this one');
  const meta = JSON.parse(fs.readFileSync(path.join(out, 'meta.json'), 'utf8'));
  assert.strictEqual(meta.pages.sha256, require('crypto').createHash('sha256').update(JSON.stringify(pages), 'utf8').digest('hex'));
});
