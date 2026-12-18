// Checks of the world robot (tools/build-world.js), with made-up files in a temporary folder. Nothing is downloaded.
//   node --test tools/test-world.js
'use strict';
const test = require('node:test'), assert = require('node:assert'), fs = require('fs'), os = require('os'), path = require('path');
const W = require('./build-world.js');

const tmp = () => fs.mkdtempSync(path.join(os.tmpdir(), 'bvworld-'));
const NOW = Date.parse('2026-12-11T18:00:00Z');   // a Friday
// a made-up catalog: 500 old entries, and the newest ones the robot should pick
function kev(extra) {
  const old = Array.from({ length: 500 }, (_, i) => ({ cveID: 'CVE-2020-' + (1000 + i), vendorProject: 'Microsoft', product: 'Windows', vulnerabilityName: 'old', dateAdded: '2021-01-01', knownRansomwareCampaignUse: 'Unknown' }));
  return JSON.stringify({ catalogVersion: '2026.12.11', count: 0, vulnerabilities: old.concat(extra || [
    { cveID: 'CVE-2026-1', vendorProject: 'Google', product: 'Chromium V8', vulnerabilityName: 'Google Chromium V8 Type Confusion Vulnerability', dateAdded: '2026-12-09', knownRansomwareCampaignUse: 'Unknown' },
    { cveID: 'CVE-2026-2', vendorProject: 'Google', product: 'Chromium', vulnerabilityName: 'Google Chromium Use-After-Free Vulnerability', dateAdded: '2026-11-20', knownRansomwareCampaignUse: 'Unknown' },
    { cveID: 'CVE-2026-3', vendorProject: 'Microsoft', product: 'Windows', vulnerabilityName: 'Microsoft Windows Privilege Escalation Vulnerability', dateAdded: '2026-12-10', knownRansomwareCampaignUse: 'Known' },
    { cveID: 'CVE-2026-4', vendorProject: 'Fortinet', product: 'FortiOS', vulnerabilityName: 'Fortinet FortiOS Path Traversal Vulnerability', dateAdded: '2026-12-10', knownRansomwareCampaignUse: 'Unknown' },
    { cveID: 'CVE-2026-5', vendorProject: 'Cisco', product: 'IOS XE', vulnerabilityName: 'Cisco IOS XE Command Injection', dateAdded: '2026-12-08', knownRansomwareCampaignUse: 'Unknown' },
    { cveID: 'CVE-2026-6', vendorProject: 'Apple', product: 'iOS and iPadOS', vulnerabilityName: 'Apple iOS and iPadOS Memory Corruption Vulnerability', dateAdded: '2026-12-01', knownRansomwareCampaignUse: 'Unknown' },
    { cveID: 'CVE-2026-7', vendorProject: 'Google', product: 'Chromium', vulnerabilityName: 'too old for the window', dateAdded: '2026-10-01', knownRansomwareCampaignUse: 'Unknown' },
  ]) });
}
const RSS = `<?xml version="1.0"?><rss version="2.0"><channel><title>CFG Blog</title>
<item><title>Looking for seasonal work? Steer clear of job scams</title><link>https://consumer.ftc.gov/consumer-alerts/2026/12/looking-seasonal-work-steer-clear-job-scams</link><pubDate>December 10, 2026 | 9:45AM</pubDate></item>
<item><title><![CDATA[Family Dollar shoppers: You may be eligible to receive money]]></title><link>https://consumer.ftc.gov/consumer-alerts/2026/12/family-dollar</link><pubDate>December 3, 2026 | 2:39PM</pubDate></item>
<item><title>Not the FTC's page</title><link>https://evil.example/x</link><pubDate>December 3, 2026 | 2:39PM</pubDate></item>
</channel></rss>`;
// Scamwatch's feed (RSS 2.0, the way it is written: plain titles, full links, dates like "Fri, 20 Nov 2026 03:05:00 +0000")
const RSS_AU = `<?xml version="1.0" encoding="utf-8"?><rss version="2.0" xmlns:dc="http://purl.org/dc/elements/1.1/"><channel><title>Latest news from Scamwatch</title>
<item><title>Scam alert: Microsoft pop-up IT support scams</title><link>https://www.scamwatch.gov.au/about-us/news-and-alerts/scam-alert-microsoft-pop-up-it-support-scams</link><description>&lt;p&gt;made up&lt;/p&gt;</description><pubDate>Fri, 20 Nov 2026 03:05:00 +0000</pubDate><guid isPermaLink="false">101</guid></item>
<item><title>An FTC page in Scamwatch's feed</title><link>https://consumer.ftc.gov/consumer-alerts/2026/12/x</link><pubDate>Mon, 16 Nov 2026 01:00:00 +0000</pubDate></item>
<item><title>Only looks like Scamwatch</title><link>https://www.scamwatch.gov.au.evil.example/x</link><pubDate>Mon, 16 Nov 2026 01:00:00 +0000</pubDate></item>
<item><title>A date in the future</title><link>https://www.scamwatch.gov.au/about-us/news-and-alerts/later</link><pubDate>Mon, 01 Jan 2035 00:00:00 +0000</pubDate></item>
</channel></rss>`;
// the FBI's IC3 announcements (RSS 2.0, dates like "Sat, 05 Dec 2026 09:00:00 -05:00") and CISA's alerts
const RSS_IC3 = `<?xml version="1.0" encoding="utf-8"?><rss version="2.0"><channel><title>IC3.gov News</title>
<item><title>Scammers Impersonating USPS Ask for a Redelivery Fee</title><link>https://www.ic3.gov/PSA/2026/PSA261205</link><pubDate>Sat, 05 Dec 2026 09:00:00 -05:00</pubDate><guid>1</guid></item>
<item><title>Investment Fraud Scheme Involving Cryptocurrency</title><link>https://www.ic3.gov/PSA/2026/PSA261201</link><pubDate>Tue, 01 Dec 2026 10:00:00 -05:00</pubDate><guid>2</guid></item>
<item><title>Not the FBI's page</title><link>https://ic3.gov.evil.example/PSA</link><pubDate>Tue, 01 Dec 2026 10:00:00 -05:00</pubDate></item>
</channel></rss>`;
const RSS_CISA = `<?xml version="1.0" encoding="utf-8"?><rss version="2.0"><channel><title>Alerts</title>
<item><title>CISA Adds Two Known Exploited Vulnerabilities to Catalog</title><link>https://www.cisa.gov/news-events/alerts/2026/12/10/a</link><pubDate>Thu, 10 Dec 2026 12:00:00 EST</pubDate></item>
<item><title>CISA Releases Five Industrial Control Systems Advisories</title><link>https://www.cisa.gov/news-events/alerts/2026/12/10/b</link><pubDate>Thu, 10 Dec 2026 12:00:00 EST</pubDate></item>
<item><title>Google Releases Security Updates for Chrome</title><link>https://www.cisa.gov/news-events/alerts/2026/12/09/c</link><pubDate>Wed, 09 Dec 2026 12:00:00 EST</pubDate></item>
<item><title>Phishing Campaign Impersonating Microsoft 365</title><link>https://www.cisa.gov/news-events/alerts/2026/12/08/d</link><pubDate>Tue, 08 Dec 2026 12:00:00 EST</pubDate></item>
<item><title>Fortinet Releases Security Updates for FortiOS</title><link>https://www.cisa.gov/news-events/alerts/2026/12/07/e</link><pubDate>Mon, 07 Dec 2026 12:00:00 EST</pubDate></item>
</channel></rss>`;
const HEAD = 'Company_Phone_Number,Created_Date,Violation_Date,Consumer_City,Consumer_State,Consumer_Area_Code,Subject,Recorded_Message_Or_Robocall';
// one day of made-up reports
function calls(day) {
  const rows = [
    // reported every day from two states: listed
    '2069347788,' + day + ' 08:00:00,,Seattle,Washington,206,Imposters,Y',
    '2069347788,' + day + ' 09:00:00,,Portland,Oregon,503,Imposters,Y',
    // reported every day but always from the same state: not listed (one person's grudge looks like this)
    '3129347711,' + day + ' 08:00:00,,Chicago,Illinois,312,"Reducing your debt (credit cards, mortgage, student loans)",N',
    // not real numbers: too short, starts with 1 after the country code is removed, an N11 code, a 555-01xx example number, empty
    '12345,' + day + ' 08:00:00,,,Texas,214,Other,Y', '1115550000,' + day + ' 08:00:00,,,Texas,214,Other,Y', '4115551234,' + day + ' 08:00:00,,,Texas,214,Other,Y',
    '2125550142,' + day + ' 08:00:00,,,Texas,214,Other,Y', ',' + day + ' 08:00:00,,,Texas,214,Other,Y',
  ];
  return HEAD + '\n' + rows.join('\n') + '\n';
}
function files(dir, over) {
  const f = { 'known_exploited_vulnerabilities.json': kev(), 'gd-rss.xml': RSS, 'news-feed.xml': RSS_AU, 'RSS': RSS_IC3, 'alerts.xml': RSS_CISA };
  // weekdays from Nov 12 to Dec 11
  for (let t = NOW; t > NOW - 30 * 86400000; t -= 86400000) {
    const d = new Date(t), day = d.toISOString().slice(0, 10);
    if (d.getUTCDay() === 0 || d.getUTCDay() === 6) continue;
    f['DNC_Complaint_Numbers_' + day + '.csv'] = calls(day);
  }
  Object.assign(f, over || {});
  for (const [k, v] of Object.entries(f)) if (v !== null) fs.writeFileSync(path.join(dir, k), v);
  return dir;
}
function listsDir(names) {
  const d = tmp();
  fs.writeFileSync(path.join(d, 'security-delta.json'), JSON.stringify({ format: 1, base: 'b1', v: 'x', add: { phishing: names, malware: [] }, del: [] }));
  return d;
}

test('flaws attackers use right now become one "Update now" note per home program, newest first', () => {
  const u = W.readUpdates(kev(), NOW, 30);
  assert.deepStrictEqual(u.notes.map((n) => n.program), ['Windows', 'Chrome (and Edge, Brave, Opera: they are built on the same engine)', 'iPhone and iPad']);
  const chrome = u.notes.find((n) => /^Chrome/.test(n.program));
  assert.strictEqual(chrome.cve, 'CVE-2026-1');
  assert.strictEqual(chrome.more, 1);                 // the second Chrome flaw in the window, not the one from October
  assert.ok(u.notes.find((n) => n.program === 'Windows').ransomware);
  // ("Unknown" is not "Known": only the Windows flaw is used by ransomware gangs)
  assert.deepStrictEqual(u.notes.filter((n) => n.ransomware).map((n) => n.program), ['Windows']);
  assert.match(chrome.how, /About Google Chrome/);
  // (routers and company servers are not home programs: Fortinet, Cisco IOS XE)
  assert.ok(!u.notes.some((n) => /forti|cisco/i.test(n.flaw)));
  // a file that is too small to be the real catalog is not used
  assert.throws(() => W.readUpdates(JSON.stringify({ vulnerabilities: [] }), NOW, 30), /too few/);
});

test('the update notes also know the parts of Windows, the phone makers and the home programs the catalog names on their own', () => {
  // (each line: how the catalog writes it, and the note it belongs to; from the real catalog of 2023 to 2026)
  for (const [vendor, product, note] of [
    ['Microsoft', 'Win32k', 'Windows'], ['Microsoft', 'Internet Explorer', 'Windows'], ['Microsoft', '.NET Framework', 'Windows'],
    ['Microsoft', 'Defender', 'Windows'], ['Microsoft', 'DirectX', 'Windows'], ['Microsoft', 'Visual Basic for Applications (VBA)', 'Microsoft Office'],
    ['Samsung', 'Mobile Devices', 'Samsung Galaxy phones and tablets'], ['Qualcomm', 'Multiple Chipsets', 'Android phones'],
    ['Arm', 'Mali Graphics Processing Unit (GPU)', 'Android phones'], ['Google', 'Pixel', 'Android phones'],
    ['Google', 'Skia', 'Chrome (and Edge, Brave, Opera: they are built on the same engine)'], ['Mozilla', 'Multiple Products', 'Firefox'],
    ['Plex', 'Media Server', 'Plex Media Server'], ['Notepad++', 'Notepad++', 'Notepad++'],
  ]) assert.strictEqual((W.PROGRAMS.find((p) => p.re.test(vendor + ' ' + product)) || {}).name, note, vendor + ' ' + product);
  // (company servers are still left out)
  for (const [vendor, product] of [['Microsoft', 'SharePoint'], ['Microsoft', 'Exchange Server'], ['Samsung', 'MagicINFO 9 Server'], ['Fortinet', 'FortiOS']])
    assert.ok(!W.PROGRAMS.some((p) => p.re.test(vendor + ' ' + product)), vendor + ' ' + product);
});

test('the FTC\'s newest consumer alerts are read: titles and links to the FTC\'s own pages only', () => {
  const a = W.readAlerts(RSS);
  assert.strictEqual(a.length, 2);
  assert.strictEqual(a[0].date, '2026-12-10');
  assert.strictEqual(a[1].title, 'Family Dollar shoppers: You may be eligible to receive money');
  assert.throws(() => W.readAlerts('<html>not a feed</html>'), /not an RSS feed/);
});

test('Australia\'s Scamwatch alerts are read too: links to Scamwatch\'s own pages only, and no date from the future', () => {
  const a = W.readAlerts(RSS_AU, 'Scamwatch', NOW);
  assert.deepStrictEqual(a.map((x) => [x.title, x.date, x.source]), [
    ['Scam alert: Microsoft pop-up IT support scams', '2026-11-20', 'Scamwatch'],
    ['A date in the future', '', 'Scamwatch'],
  ]);
  // (each source keeps to its own site: read as the FTC's feed, only the FTC's page is taken)
  assert.deepStrictEqual(W.readAlerts(RSS_AU, 'FTC', NOW).map((x) => x.title), ['An FTC page in Scamwatch\'s feed']);
  assert.throws(() => W.readAlerts(RSS_AU, 'toString', NOW), /no known source/);
  // (a year that is not real is not a date either)
  const r = W.readAlerts('<rss><channel><item><title>x</title><link>https://www.scamwatch.gov.au/x</link><pubDate>Sat, 01 Jan 1972 00:00:00 +0000</pubDate></item></channel></rss>', 'Scamwatch', NOW);
  assert.strictEqual(r[0].date, '');
});

test('a number reported 3 or more times from 2 or more states is listed; one state, or a number that is not real, is not', () => {
  const days = ['2026-12-09', '2026-12-10', '2026-12-11'].map(calls);
  const c = W.readCalls(days, { minReports: 3, minStates: 2 });
  assert.deepStrictEqual(c.numbers, [['2069347788', 6, 100, 'Imposters']]);
  // the subject with commas inside quotes is read whole
  assert.ok(c.topics.some(([s]) => s === 'Reducing your debt (credit cards, mortgage, student loans)'));
  for (const bad of ['12345', '1115550000', '4115551234', '2125550142', '']) assert.strictEqual(W.usNumber(bad), '');
  assert.strictEqual(W.usNumber('+1 (206) 934-7788'), '2069347788');
  assert.throws(() => W.readCalls(['Phone,Date\n2069347788,x\n'], {}), /Company_Phone_Number/);
});

test('today\'s new scam sites: the words their makers chose, never the hosting service\'s own name', () => {
  const f = W.readFakes(JSON.stringify({ add: { phishing: ['usps-redelivery.wixsite.com', 'usps-track.pages.dev', 'secure-usps.example.co.uk', 'www.usps-help.top', 'paypal-login.web.app', 'paypal.login.example.com', 'ledger-live.xyz'], malware: [] } }));
  assert.strictEqual(f.added, 7);
  assert.deepStrictEqual(f.words.slice(0, 1), [['usps', 4]]);
  for (const w of ['wixsite', 'pages', 'dev', 'com', 'example', 'www', 'web', 'app']) assert.ok(!f.words.some(([x]) => x === w), w);
});

test('a whole day\'s build writes world.json and calls.json; a source that fails keeps last time\'s part', async () => {
  const from = files(tmp()), out = tmp();
  const r = await W.build({ from, out, now: NOW, lists: listsDir(['usps-a.com', 'usps-b.net', 'usps-c.org']) });
  assert.deepStrictEqual(r.warnings, []);
  const w = JSON.parse(fs.readFileSync(path.join(out, 'world.json'), 'utf8'));
  assert.deepStrictEqual(Object.keys(w.parts).sort(), ['alerts', 'alertsAU', 'alertsCISA', 'alertsIC3', 'calls', 'fakes', 'trends', 'updates']);
  assert.deepStrictEqual(w.parts.alertsIC3.items.map((x) => [x.title, x.date, x.source]), [['Scammers Impersonating USPS Ask for a Redelivery Fee', '2026-12-05', 'IC3'], ['Investment Fraud Scheme Involving Cryptocurrency', '2026-12-01', 'IC3']]);
  // (CISA's: only a home program's update and the scam; not the catalog, the factory systems or a company firewall)
  assert.deepStrictEqual(w.parts.alertsCISA.items.map((x) => x.title), ['Google Releases Security Updates for Chrome', 'Phishing Campaign Impersonating Microsoft 365']);
  // the Truth Engine: "usps" is on 3 new scam sites and the FBI's warning names USPS: confirmed, with that warning as its receipt
  assert.deepStrictEqual(w.parts.trends.items.map((t) => [t.key, t.status, t.sites, t.receipts.map((r) => r.source)]), [['usps', 'confirmed', 3, ['IC3']]]);
  assert.deepStrictEqual(w.parts.trends.items[0].history, [['confirmed', '2026-12-11']]);
  assert.ok(w.sources.some((x) => /IC3/.test(x.name) && /public domain/.test(x.license)) && w.sources.some((x) => /CISA alerts/.test(x.name)));
  assert.deepStrictEqual(w.parts.alertsAU.items.map((x) => x.source), ['Scamwatch', 'Scamwatch']);
  assert.ok(w.sources.some((x) => /Scamwatch/.test(x.name) && /Creative Commons Attribution 3\.0 Australia/.test(x.license)));
  assert.strictEqual(w.parts.calls.days, 22);   // (the weekdays from Nov 12 to Dec 11)
  assert.strictEqual(w.parts.calls.listed, 1);
  assert.deepStrictEqual(w.parts.fakes.words, [['usps', 3]]);
  const c = JSON.parse(fs.readFileSync(path.join(out, 'calls.json'), 'utf8'));
  assert.deepStrictEqual(c.numbers, [['2069347788', 44, 100, 'Imposters']]);
  // next day: the catalog and both alert feeds can't be read, and only 3 days of calls are there
  const from2 = tmp();
  files(from2, { 'known_exploited_vulnerabilities.json': null, 'gd-rss.xml': null, 'news-feed.xml': null });
  for (const f of fs.readdirSync(from2)) if (/^DNC_/.test(f) && !/2026-12-(09|10|11)/.test(f)) fs.unlinkSync(path.join(from2, f));
  const out2 = tmp();
  const r2 = await W.build({ from: from2, out: out2, prev: out, now: NOW + 86400000 * 3 });
  assert.strictEqual(r2.warnings.length, 4);
  assert.ok(r2.warnings.every((x) => /Last time's is kept/.test(x)), r2.warnings.join(' | '));
  const w2 = JSON.parse(fs.readFileSync(path.join(out2, 'world.json'), 'utf8'));
  assert.deepStrictEqual(w2.parts.updates, w.parts.updates);
  assert.deepStrictEqual(w2.parts.alertsAU, w.parts.alertsAU);
  assert.deepStrictEqual(fs.readFileSync(path.join(out2, 'calls.json'), 'utf8'), fs.readFileSync(path.join(out, 'calls.json'), 'utf8'));
});

test('the Truth Engine: confirmed with an official warning as receipt, developing with many new scam sites, unconfirmed with a few; the history is kept', () => {
  const alerts = [{ title: 'Scammers pretending to be Bank of America', link: 'https://consumer.ftc.gov/a', date: '2026-12-10', source: 'FTC' },
    { title: 'A purchase scam on social media', link: 'https://consumer.ftc.gov/b', date: '2026-12-09', source: 'FTC' }];
  const t1 = W.readTrends([['bankofamerica', 4], ['chase', 12], ['ledger', 5], ['x', 50], ['paypal', 2]], alerts, null, NOW);
  assert.deepStrictEqual(t1.items.map((t) => [t.key, t.status, t.receipts.length]), [['bankofamerica', 'confirmed', 1], ['chase', 'developing', 0], ['ledger', 'unconfirmed', 0]]);
  assert.strictEqual(t1.developing, 10);
  // ("chase" is never found in "purchase"; a word shorter than 3 letters, or on fewer than 3 sites, is no trend)
  assert.strictEqual(t1.items.find((t) => t.key === 'chase').receipts.length, 0);
  // the next day: ledger grows to 10 sites (developing), bankofamerica is not seen (kept, with its history), chase is named by the FBI
  const t2 = W.readTrends([['ledger', 10], ['chase', 15]], [{ title: 'Chase customers targeted by text scam', link: 'https://www.ic3.gov/PSA/x', date: '2026-12-12', source: 'IC3' }], t1, NOW + 86400000);
  const by = Object.fromEntries(t2.items.map((t) => [t.key, t]));
  assert.deepStrictEqual(by.ledger.history, [['unconfirmed', '2026-12-11'], ['developing', '2026-12-12']]);
  assert.deepStrictEqual(by.chase.history, [['developing', '2026-12-11'], ['confirmed', '2026-12-12']]);
  assert.strictEqual(by.chase.first, '2026-12-11');
  assert.deepStrictEqual([by.bankofamerica.status, by.bankofamerica.sites, by.bankofamerica.last], ['confirmed', 0, '2026-12-11']);
  // ... and after 30 days without being seen, it is gone
  const t3 = W.readTrends([], [], t2, NOW + 32 * 86400000);
  assert.deepStrictEqual(t3.items.map((t) => t.key), []);
  // (a broken last trends part is never trusted)
  assert.deepStrictEqual(W.readTrends([['usps', 3]], [], { items: [{ key: '<b>', last: '2026-12-11' }, 'x', { key: 'usps', last: '2026-12-11', history: [['bad', 'x'], ['developing', '2026-12-10']], first: 'nope' }] }, NOW).items[0],
    { key: 'usps', status: 'unconfirmed', sites: 3, receipts: [], first: '2026-12-11', last: '2026-12-11', history: [['developing', '2026-12-10'], ['unconfirmed', '2026-12-11']] });
});

test('the list robot runs every hour, but world.json is made every 6 hours: later runs keep it, and the reported calls are read once a day', async () => {
  const from = files(tmp()), out = tmp();
  // (6 in the morning, so 7 hours later is still the same day)
  const T = NOW - 12 * 3600000;
  await W.build({ from, out, now: T, daily: true });
  const first = fs.readFileSync(path.join(out, 'world.json'), 'utf8');
  // an hour later, with every source gone: nothing is downloaded, and the same files are published again
  const out2 = tmp(), flag = path.join(tmp(), 'changed');
  const r = await W.build({ from: tmp(), out: out2, prev: out, now: T + 3600000, daily: true, flag });
  assert.ok(r.kept);
  assert.strictEqual(fs.readFileSync(path.join(out2, 'world.json'), 'utf8'), first);
  assert.ok(fs.existsSync(path.join(out2, 'calls.json')));
  assert.ok(!fs.existsSync(flag));
  // 7 hours later it is made again (and says so with the flag), but the reported calls of the morning are kept: no
  // call file is read (none is there)
  const from7 = files(tmp());
  for (const f of fs.readdirSync(from7)) if (/^DNC_/.test(f)) fs.unlinkSync(path.join(from7, f));
  const out3 = tmp();
  const r3 = await W.build({ from: from7, out: out3, prev: out2, now: T + 7 * 3600000, daily: true, flag });
  assert.ok(!r3.kept);
  assert.ok(fs.existsSync(flag));
  assert.deepStrictEqual(r3.warnings, []);
  assert.strictEqual(fs.readFileSync(path.join(out3, 'calls.json'), 'utf8'), fs.readFileSync(path.join(out, 'calls.json'), 'utf8'));
  // the next day the calls are read again
  const out4 = tmp();
  const r4 = await W.build({ from, out: out4, prev: out3, now: T + 86400000, daily: true });
  assert.ok(!r4.kept && r4.world.parts.calls.asOf === '2026-12-12');
});

// ---------- broken and hostile files (found by a hostile-input test on Dec 12, 2026; each of these was a real problem)
test('a broken date never reaches the card: a date in the future or not a date is skipped', () => {
  const r = W.readUpdates(kev([
    { cveID: 'CVE-2026-8', vendorProject: 'Microsoft', product: 'Windows', vulnerabilityName: 'future', dateAdded: '9999-99-99' },
    { cveID: 'CVE-2026-9', vendorProject: 'Microsoft', product: 'Windows', vulnerabilityName: 'not a date', dateAdded: '2026-12-10<b>' },
    { cveID: 'CVE-2026-10', vendorProject: 'Microsoft', product: 'Windows', vulnerabilityName: 'real', dateAdded: '2026-12-10' },
  ]), NOW, 30);
  assert.deepStrictEqual(r.notes.map((n) => [n.added, n.flaw, n.more]), [['2026-12-10', 'real', 0]]);
});

test('alert text is decoded once, numeric codes too, and long dashes become plain ones', () => {
  const r = W.readAlerts('<rss><channel><item><title>Don&#039;t pay &mdash; Tom &amp;amp; Jerry &amp;lt;b&amp;gt; &#x2014; ok</title><link>https://consumer.ftc.gov/x</link></item></channel></rss>');
  assert.strictEqual(r[0].title, "Don't pay - Tom &amp; Jerry &lt;b&gt; - ok");
});

test('a broken feed is answered at once: items that never end, a title made of tags, a link that only looks like the FTC', () => {
  const t = Date.now();
  assert.throws(() => W.readAlerts('<rss><channel>' + '<item><title>x</title>'.repeat(100000)), /has no alerts/);
  assert.ok(Date.now() - t < 1000, 'took ' + (Date.now() - t) + ' ms');
  assert.throws(() => W.readAlerts('<rss><channel><item><title>' + '<b>'.repeat(5000) + '</title><link>https://consumer.ftc.gov/x</link></item></channel></rss>'), /has no alerts/);
  assert.throws(() => W.readAlerts('<rss><channel><item><title>x</title><link>https://consumer.ftc.gov.evil.example/x</link></item><item><title>y</title><link>https://consumer.ftc.gov/x" onclick="x</link></item></channel></rss>'), /has no alerts/);
});

test('scam site names that are not a list, or too long to be a name, are skipped without slowing down', () => {
  assert.deepStrictEqual(W.readFakes(JSON.stringify({ add: { phishing: { a: 1 }, malware: 5 } })), { added: 0, words: [] });
  const t = Date.now();
  const r = W.readFakes(JSON.stringify({ add: { phishing: ['a.'.repeat(50000) + 'com', 'paypal-login-a.com', 'paypal-login-b.com', 'paypal-verify.com'] } }));
  assert.ok(Date.now() - t < 1000);
  assert.strictEqual(r.added, 3);
  assert.deepStrictEqual(r.words.find((w) => w[0] === 'paypal'), ['paypal', 3]);
});

test('a broken last world.json never stops the robot, and the folder to publish always keeps world.json and calls.json', async () => {
  const from = files(tmp(), { 'known_exploited_vulnerabilities.json': null, 'gd-rss.xml': null, 'news-feed.xml': null, 'RSS': null, 'alerts.xml': null }), prev = tmp(), out = path.join(tmp(), 'out');
  fs.writeFileSync(path.join(prev, 'world.json'), JSON.stringify({ made: 12345, parts: 'x' }));
  fs.writeFileSync(path.join(prev, 'calls.json'), '{"format":1,"numbers":[]}');
  for (const f of ['known_exploited_vulnerabilities.json', 'gd-rss.xml', 'news-feed.xml']) assert.ok(!fs.existsSync(path.join(from, f)));
  const r = await W.build({ out, prev, from, daily: true, now: NOW });
  assert.deepStrictEqual(Object.keys(r.world.parts), ['calls']);
  // (and when the robot can't even start, last time's files are put in the folder to publish)
  const out2 = path.join(tmp(), 'out2');
  W.keepLast({ prev, out: out2 });
  assert.ok(fs.existsSync(path.join(out2, 'world.json')) && fs.existsSync(path.join(out2, 'calls.json')));
  assert.ok(!fs.readdirSync(out).some((f) => f.endsWith('.part')));
});
