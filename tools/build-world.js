// The world robot: every 6 hours it writes world.json, what is going on now, in plain words, for Blokvane's "Scam
// weather" card on the phone and in the extension, and calls.json, the phone numbers people reported to the FTC (those
// once a day: the FTC publishes them once a weekday).
// Everything it reads is free and allowed in a paid product:
//  - CISA's Known Exploited Vulnerabilities catalog (CC0): flaws attackers are using right now. Only the programs
//    people have at home (Chrome, Windows, Office, iPhone, Android, WhatsApp ...) become "Update now" notes.
//  - The FTC's consumer alerts (U.S. government work, public domain; credit line "Source: FTC, consumer.ftc.gov").
//  - Australia's Scamwatch news and scam alerts, from the National Anti-Scam Centre (Creative Commons Attribution 3.0
//    Australia; credit line "Source: Scamwatch, Australian Competition and Consumer Commission, scamwatch.gov.au").
//  - The FBI's public service announcements from its Internet Crime Complaint Center, IC3 (U.S. government work,
//    public domain; credit line "Source: FBI Internet Crime Complaint Center, ic3.gov").
//  - CISA's alerts (U.S. government work, public domain; credit line "Source: CISA, cisa.gov"): only the ones about the
//    programs people have at home or about scams (security updates for Chrome, Windows, iPhone ..., phishing); not the
//    ones about factory and company systems, and not the catalog additions (those are in the "Update now" notes).
//  - The FTC's Do Not Call reported calls (public domain): every weekday, the numbers people reported. A number
//    reported 3 or more times in 30 days, from 2 or more states, is listed with how many times and what about.
//    Reports are not checked by the FTC and scammers fake real numbers, so the app only labels these calls and lets
//    people choose to silence the most reported ones: it never blocks a number on its own.
//  - The list robot's own newest list (security-delta.json): how many scam sites were added today, and the words their
//    makers chose most (the part of each name a scammer picked, not the hosting service's part), so the extension can
//    say which companies are faked most today.
// The Truth Engine (parts.trends): each company today's new scam sites pretend to be gets a status, with its receipts:
// Confirmed (an official agency's warning names it: the warning is the receipt), Developing (10 or more of today's new
// scam sites on Blokvane's list carry its name, and no official warning yet) or Unconfirmed (fewer). Its history
// (when it was first seen, and each change of status with its day) is kept in world.json for 30 days, which is public
// on GitHub like the rest of the list.
// If a source can't be read, world.json keeps that part from last time and says how old it is.
//   node tools/build-world.js --out <folder> [--lists <folder with security-delta.json>] [--prev <last world folder>]
//     [--daily: keep world.json if it was made less than 6 hours ago (--every <hours> for another number)]
//     [--flag <file>: written when there is a new world.json]
//   It never takes longer than 5 minutes (the list must not wait for it), and if it fails or is stopped, the folder to
//   publish still has last time's world.json and calls.json.
//   (offline tests: --from <folder> reads every file from that folder instead of the internet)
'use strict';
const fs = require('fs'), path = require('path');
const HERE = path.join(__dirname, 'lists');

const SOURCES = {
  kev: 'https://raw.githubusercontent.com/cisagov/kev-data/develop/known_exploited_vulnerabilities.json',
  alerts: 'https://consumer.ftc.gov/blog/gd-rss.xml',
  alertsAU: 'https://www.scamwatch.gov.au/rss/news-feed.xml',
  alertsIC3: 'https://www.ic3.gov/PSA/RSS',
  alertsCISA: 'https://www.cisa.gov/cybersecurity-advisories/alerts.xml',
  calls: (day) => 'https://www.ftc.gov/sites/default/files/DNC_Complaint_Numbers_' + day + '.csv',
};
const DAY = 86400000;
const iso = (t) => new Date(t).toISOString().slice(0, 10);

async function fetchText(url, from, deadline) {
  if (from) {
    const p = path.join(from, url.replace(/\/+$/, '').split('/').pop());
    if (!fs.existsSync(p)) throw new Error('HTTP 404');
    return fs.readFileSync(p, 'utf8');
  }
  let last;
  for (let i = 0; i < 3; i++) {
    const left = (deadline || Infinity) - Date.now();
    if (left < 2000) throw new Error('out of time');
    try {
      const ctl = new AbortController(), t = setTimeout(() => ctl.abort(), Math.min(30000, left));
      try {
        const r = await fetch(url, { signal: ctl.signal, headers: { 'user-agent': 'blokvane-world-robot (+https://github.com/Blokvane/blokvane-data)' } });
        // (a missing file, or a site that refuses robots, is not asked again: that does not change in a few seconds)
        if (r.status === 404 || r.status === 403) throw new Error('HTTP ' + r.status);
        if (!r.ok) throw new Error('HTTP ' + r.status);
        return await r.text();
      } finally { clearTimeout(t); }
    } catch (e) { last = e; if (/^HTTP 40[34]$/.test(e.message)) break; await new Promise((r) => setTimeout(r, Math.min(3000 * (i + 1), Math.max(0, (deadline || Infinity) - Date.now())))); }
  }
  throw new Error(url + ': ' + (last && last.message));
}

// ---------- 1. flaws attackers are using right now, in the programs people have at home
// (each: which KEV products it covers, the name people know, and how to update, in plain words)
const PROGRAMS = [
  { re: /^google\b.*\b(chromium|chrome|skia|dawn)\b/i, name: 'Chrome (and Edge, Brave, Opera: they are built on the same engine)', how: 'Update your browser now. In Chrome: menu (3 dots) > Help > About Google Chrome, then Relaunch.' },
  { re: /^microsoft\b.*\bedge\b/i, name: 'Microsoft Edge', how: 'Update Edge now: menu (3 dots) > Help and feedback > About Microsoft Edge.' },
  { re: /^microsoft\b.*\b(office|outlook|word|excel|powerpoint|visual basic for applications)\b/i, name: 'Microsoft Office', how: 'Update Office now: open Word, then File > Account > Update Options > Update Now.' },
  // (parts of Windows that the catalog names on their own, all fixed by Windows Update: Win32k, Internet Explorer and its
  // MSHTML, DirectX, the .NET Framework, Defender)
  { re: /^microsoft\b.*(\b(windows|win32k|internet explorer|mshtml|directx|defender)\b|\.net framework\b)/i, name: 'Windows', how: 'Run Windows Update now: Start > Settings > Windows Update > Check for updates.' },
  { re: /^mozilla\b.*\b(firefox|thunderbird|multiple products)\b/i, name: 'Firefox', how: 'Update Firefox now: menu > Help > About Firefox.' },
  { re: /^apple\b.*\b(ios|ipados|iphone)\b/i, name: 'iPhone and iPad', how: 'Update now: Settings > General > Software Update.' },
  { re: /^apple\b.*\b(macos|mac os)\b/i, name: 'Mac', how: 'Update now: Apple menu > System Settings > General > Software Update.' },
  { re: /^apple\b.*\b(safari|webkit|multiple products)\b/i, name: 'iPhone, iPad and Mac (Safari)', how: 'Update now: on iPhone and iPad, Settings > General > Software Update; on a Mac, System Settings > General > Software Update.' },
  { re: /^samsung\b.*\bmobile\b/i, name: 'Samsung Galaxy phones and tablets', how: 'Update now: Settings > Software update > Download and install.' },
  // (the chips and graphics inside most Android phones, and Google's own Pixel phones, are fixed by the phone's update)
  { re: /^(google )?android\b|^google\b.*\b(android|pixel)\b|^qualcomm\b|^arm\b.*\bmali\b/i, name: 'Android phones', how: 'Update now: Settings, then Software update or System update (the name depends on the phone\'s maker).' },
  { re: /^meta platforms\b.*\bwhatsapp\b/i, name: 'WhatsApp', how: 'Update WhatsApp now in the App Store or Google Play.' },
  { re: /^adobe\b.*\b(acrobat|reader)\b/i, name: 'Adobe Acrobat and Reader', how: 'Update now: in Acrobat or Reader, Menu > Help > Check for updates.' },
  { re: /^7-zip\b/i, name: '7-Zip', how: 'Install the newest 7-Zip from 7-zip.org.' },
  { re: /^rarlab\b.*\bwinrar\b/i, name: 'WinRAR', how: 'Install the newest WinRAR from win-rar.com.' },
  { re: /^zoom\b/i, name: 'Zoom', how: 'Update Zoom now: in the Zoom app, your picture > Check for Updates.' },
  { re: /^plex\b/i, name: 'Plex Media Server', how: 'Install the newest Plex Media Server from plex.tv.' },
  { re: /^notepad\+\+/i, name: 'Notepad++', how: 'Install the newest Notepad++ from notepad-plus-plus.org.' },
  { re: /^telegram\b/i, name: 'Telegram', how: 'Update Telegram now in the App Store, Google Play or its desktop app.' },
];
function readUpdates(text, now, days) {
  let o;
  try { o = JSON.parse(text); } catch (e) { throw new Error('is not the JSON file it should be'); }
  if (!o || !Array.isArray(o.vulnerabilities) || o.vulnerabilities.length < 500) throw new Error('has too few entries to be the real catalog');
  const since = iso(now - days * DAY), until = iso(now + DAY), out = [];
  for (const v of o.vulnerabilities) {
    // (a real date, in the last 30 days, never in the future: a broken date must not sit on top of the card)
    if (!v || typeof v.dateAdded !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(v.dateAdded) || v.dateAdded < since || v.dateAdded > until) continue;
    const what = String(v.vendorProject || '') + ' ' + String(v.product || '');
    const p = PROGRAMS.find((x) => x.re.test(what));
    if (!p) continue;
    out.push({ program: p.name, how: p.how, added: v.dateAdded, cve: String(v.cveID || '').slice(0, 30), flaw: String(v.vulnerabilityName || '').slice(0, 140),
      ransomware: /^known$/i.test(String(v.knownRansomwareCampaignUse || '').trim()), source: 'CISA Known Exploited Vulnerabilities' });
  }
  // newest first; one note per program (its newest flaw, and how many more)
  out.sort((a, b) => (a.added < b.added ? 1 : a.added > b.added ? -1 : 0));
  const by = new Map();
  for (const u of out) { if (!by.has(u.program)) by.set(u.program, Object.assign({ more: 0 }, u)); else by.get(u.program).more++; }
  return { catalog: String(o.catalogVersion || ''), notes: [...by.values()] };
}

// ---------- 2. the newest scam warnings: the FTC's, the FBI's (IC3) and CISA's (U.S.) and Scamwatch's (Australia),
// titles and links only
// (read with plain searches, never open-ended patterns, so a broken or hostile feed can't make the robot slow; text is
// decoded once, so "&amp;lt;" stays "&lt;"; long dashes become plain ones, the way all of Blokvane is written)
const NAMED = { amp: '&', lt: '<', gt: '>', quot: '"', apos: "'", nbsp: ' ', rsquo: "'", lsquo: "'", ldquo: '"', rdquo: '"', hellip: '...', mdash: '-', ndash: '-' };
function plain(s) {
  return String(s || '').replace(/<!\[CDATA\[([\s\S]*?)\]\]>/g, '$1').replace(/<[^<>]*>/g, ' ')
    .replace(/&(#\d{1,7}|#x[0-9a-f]{1,6}|[a-z]{2,8});/gi, (m, e) => {
      if (e[0] !== '#') return Object.prototype.hasOwnProperty.call(NAMED, e.toLowerCase()) ? NAMED[e.toLowerCase()] : m;
      const n = e[1] === 'x' || e[1] === 'X' ? parseInt(e.slice(2), 16) : parseInt(e.slice(1), 10);
      return n > 31 && n < 0x110000 && !(n >= 0xd800 && n < 0xe000) ? String.fromCodePoint(n) : ' ';
    })
    .replace(/[\u2013\u2014\u2015]/g, '-').replace(/[\u0000-\u001f\u007f\u200b-\u200f\u2028\u2029\u202a-\u202e\u2066-\u2069\ufeff]/g, ' ')
    .replace(/\s+/g, ' ').trim();
}
const asciiLower = (s) => s.replace(/[A-Z]+/g, (x) => x.toLowerCase());
function findTag(lo, tag, from) {
  for (let a = lo.indexOf('<' + tag, from); a >= 0; a = lo.indexOf('<' + tag, a + 1)) {
    const c = lo[a + tag.length + 1];
    if (c === '>' || c === '/' || c === ' ' || c === '\t' || c === '\n' || c === '\r') return a;
  }
  return -1;
}
// (each source's own pages only)
const ALERT_SITES = {
  FTC: /^https:\/\/(consumer\.ftc\.gov|www\.ftc\.gov|ftc\.gov)\/[^\s"'<>\\]*$/,
  Scamwatch: /^https:\/\/www\.scamwatch\.gov\.au\/[^\s"'<>\\]*$/,
  IC3: /^https:\/\/www\.ic3\.gov\/[^\s"'<>\\]*$/,
  CISA: /^https:\/\/www\.cisa\.gov\/[^\s"'<>\\]*$/,
};
// (CISA's alerts that matter at home: a home program's security update, or a scam. Never the ones about factory and
// company systems, and never "CISA adds ... to the catalog": those flaws are the "Update now" notes already.)
const HOME_WORDS = /\b(chrome|chromium|google|microsoft|windows|office|outlook|edge|apple|iphone|ipad|ios|ipados|macos|safari|android|samsung|pixel|firefox|mozilla|whatsapp|zoom|adobe|acrobat|7-zip|winrar|telegram|phish\w*|scam\w*|fraud\w*|smishing|vishing|impersonat\w*|social engineering)\b/i;
const NOT_HOME = /known exploited vulnerabilit|industrial control|\bics\b|\bscada\b|\bot\b|operational technology|critical infrastructure/i;
const homeAlert = (title) => HOME_WORDS.test(title) && !NOT_HOME.test(title);
// o.max: how many alerts at most (6); o.keep(title): only the alerts it says yes to
function readAlerts(text, who, now, o) {
  o = o || {};
  who = who || 'FTC';
  const site = Object.prototype.hasOwnProperty.call(ALERT_SITES, who) ? ALERT_SITES[who] : null;
  if (!site) throw new Error('has no known source');
  if (typeof text !== 'string' || !/<rss|<channel/i.test(text)) throw new Error('is not an RSS feed');
  const items = [], lower = asciiLower(text);
  let pos = 0, seen = 0;
  while (items.length < (o.max || 6) && seen < 200) {
    const a = findTag(lower, 'item', pos);
    if (a < 0) break;
    const b = lower.indexOf('</item>', a);
    if (b < 0) break;
    seen++; pos = b + 7;
    const it = text.slice(a, b), lo = lower.slice(a, b);
    const get = (name) => {
      const tag = name.toLowerCase(), s0 = findTag(lo, tag, 1);
      const gt = s0 < 0 ? -1 : lo.indexOf('>', s0), e = gt < 0 ? -1 : lo.indexOf('</' + tag + '>', gt);
      return e < 0 ? '' : plain(it.slice(gt + 1, Math.min(e, gt + 1 + 4000)).replace(/<[^>]*$/, ''));
    };
    const title = get('title').slice(0, 160), link = get('link');
    if (!title || !site.test(link) || (o.keep && !o.keep(title))) continue;
    // (the FTC writes "December 10, 2026 | 9:45AM", Scamwatch "Fri, 20 Nov 2026 03:05:00 +0000", IC3 "Sat, 05 Dec 2026
    // 09:00:00 -05:00"; a date that can't be read, is before 2000 or is in the future is left out, so it can't put an
    // item on top of the card)
    const when = Date.parse(get('pubDate').replace(/\s*\|\s*/, ' ').replace(/(\d)(AM|PM)$/i, '$1 $2'));
    const real = when >= Date.UTC(2000, 0, 1) && when <= (now || Date.now()) + DAY;
    items.push({ title, link: link.slice(0, 300), date: real ? iso(when) : '', source: who });
  }
  if (!items.length) throw new Error('has no alerts in it');
  return items;
}

// ---------- 3. phone numbers people reported to the FTC (Do Not Call reported calls)
// A real 10-digit U.S. number: area code and exchange can't start with 0 or 1, no N11 codes, and not the 555-01xx
// numbers kept for films and examples.
const usNumber = (s) => {
  const d = String(s || '').replace(/\D/g, '').replace(/^1(?=\d{10}$)/, '');
  if (!/^[2-9]\d{2}[2-9]\d{6}$/.test(d) || /^.11/.test(d) || /^.11/.test(d.slice(3)) || /^\d{3}55501\d{2}$/.test(d)) return '';
  return d;
};
// (one CSV line: fields in double quotes may hold commas, like "Reducing your debt (credit cards, mortgage, student loans)")
// (whole pieces are cut out at once, not one character at a time, so a hostile 20 MB line is read fast; the answers are
// the same as reading it one character at a time, checked on 1,000,000 random lines)
function csvLine(line) {
  const out = [], n = line.length;
  let cur = '', q = false, i = 0;
  while (i < n) {
    if (q) {
      const j = line.indexOf('"', i);
      if (j < 0) { cur += line.slice(i); break; }
      cur += line.slice(i, j);
      if (line[j + 1] === '"') { cur += '"'; i = j + 2; } else { q = false; i = j + 1; }
    } else {
      let j = i;
      while (j < n && line[j] !== '"' && line[j] !== ',') j++;
      cur += line.slice(i, j);
      if (j >= n) break;
      if (line[j] === '"') q = true; else { out.push(cur); cur = ''; }
      i = j + 1;
    }
  }
  out.push(cur);
  return out;
}
function readCalls(texts, opts) {
  const min = opts.minReports || 3, minStates = opts.minStates || 2;
  const by = new Map();
  let rows = 0;
  for (const text of texts) {
    const lines = String(text).split(/\r?\n/);
    const head = csvLine(lines.shift() || '').map((x) => x.trim().toLowerCase());
    const col = (n) => head.indexOf(n);
    const iNum = col('company_phone_number'), iState = col('consumer_state'), iSubj = col('subject'), iRobo = col('recorded_message_or_robocall');
    if (iNum < 0) throw new Error('has no Company_Phone_Number column');
    for (const line of lines) {
      if (!line) continue;
      const f = csvLine(line);
      const n = usNumber(f[iNum]);
      if (!n) continue;
      rows++;
      const e = by.get(n) || { n: 0, robo: 0, states: new Set(), subj: new Map() };
      e.n++;
      if (iRobo >= 0 && /^y/i.test(f[iRobo] || '')) e.robo++;
      if (iState >= 0 && f[iState]) e.states.add(f[iState].trim().toLowerCase());
      const s = (iSubj >= 0 && f[iSubj] || '').trim();
      if (s && !/^no subject provided$|^other$/i.test(s)) e.subj.set(s, (e.subj.get(s) || 0) + 1);
      by.set(n, e);
    }
  }
  const numbers = [];
  const topics = new Map();
  for (const [n, e] of by) {
    for (const [s, c] of e.subj) topics.set(s, (topics.get(s) || 0) + c);
    if (e.n < min || e.states.size < minStates) continue;
    const top = [...e.subj.entries()].sort((a, b) => b[1] - a[1])[0];
    numbers.push([n, e.n, Math.round(100 * e.robo / e.n), top ? top[0].slice(0, 60) : '']);
  }
  numbers.sort((a, b) => b[1] - a[1] || (a[0] < b[0] ? -1 : 1));
  return { rows, distinct: by.size, numbers, topics: [...topics.entries()].sort((a, b) => b[1] - a[1]).slice(0, 8).map(([s, c]) => [s.slice(0, 60), c]) };
}

// ---------- 4. today's new scam sites, and the words their makers chose most
function suffixer() {
  const rules = fs.readFileSync(path.join(HERE, 'public-suffixes.txt'), 'utf8').split(/\s+/).filter((x) => x && !x.startsWith('//'));
  const exact = new Set(), wild = new Set(), exc = new Set();
  for (const r of rules) { if (r[0] === '!') exc.add(r.slice(1)); else if (r.startsWith('*.')) wild.add(r.slice(2)); else exact.add(r); }
  // the part of a name its owner chose: a.b.shop.co.uk gives a.b.shop, my-page.wixsite.com gives my-page
  // (the longest public suffix wins; an exception rule like !city.kawasaki.jp makes city.kawasaki.jp a site of its own)
  return (host) => {
    const p = host.split('.');
    for (let i = 0; i < p.length; i++) {
      const s = p.slice(i).join('.');
      if (exc.has(s)) return p.slice(0, i + 1).join('.');
      if (exact.has(s)) return p.slice(0, i).join('.');
      if (i + 1 < p.length && wild.has(p.slice(i + 1).join('.'))) return p.slice(0, i).join('.');
    }
    return p.slice(0, -1).join('.');
  };
}
function readFakes(text) {
  let o;
  try { o = JSON.parse(text); } catch (e) { throw new Error('is not the JSON file it should be'); }
  if (!o || !o.add) throw new Error('has no "add" part');
  // (only real names: a host name is at most 253 characters)
  const list = (x) => (Array.isArray(x) ? x : []);
  const names = [...list(o.add.phishing), ...list(o.add.malware)].filter((x) => typeof x === 'string' && x.length > 0 && x.length <= 253);
  const own = suffixer();
  const words = new Map();
  for (const h of names) {
    const toks = new Set(own(h.toLowerCase()).split(/[.-]/).filter((t) => t.length >= 3 && !/^\d+$/.test(t) && t !== 'www'));
    for (const t of toks) words.set(t, (words.get(t) || 0) + 1);
  }
  return { added: names.length, words: [...words.entries()].filter(([, c]) => c >= 3).sort((a, b) => b[1] - a[1] || (a[0] < b[0] ? -1 : 1)).slice(0, 60) };
}

// ---------- 5. the Truth Engine: a status for each word today's new scam sites carry, with its receipts and history
// alerts: the official warnings of this run ([{title, link, date, source}]); prev: last time's trends part (or nothing).
// A word gets an official warning as its receipt when the warning's title has it as a word, or as two or three words
// written together ("Bank of America" for bankofamerica); never as a piece of a longer word ("chase" is not in
// "purchase").
const STATUS_RANK = { confirmed: 3, developing: 2, unconfirmed: 1 };
function titleWords(title) {
  const w = String(title || '').toLowerCase().split(/[^a-z0-9]+/).filter(Boolean);
  const out = new Set();
  for (let i = 0; i < w.length; i++) for (let n = 1; n <= 3 && i + n <= w.length; n++) out.add(w.slice(i, i + n).join(''));
  return out;
}
function readTrends(words, alerts, prev, now, o) {
  o = Object.assign({ developing: 10, keepDays: 30, most: 60 }, o || {});
  const today = iso(now), since = iso(now - o.keepDays * DAY);
  const old = new Map();
  for (const t of Array.isArray(prev && prev.items) ? prev.items : []) {
    if (t && typeof t.key === 'string' && /^[a-z0-9]{3,40}$/.test(t.key) && typeof t.last === 'string' && t.last >= since) old.set(t.key, t);
  }
  const marks = (Array.isArray(alerts) ? alerts : []).map((a) => ({ a, w: titleWords(a.title) }));
  const items = new Map();
  for (const [key, count] of Array.isArray(words) ? words : []) {
    if (typeof key !== 'string' || !/^[a-z0-9]{3,40}$/.test(key) || !(count >= 3)) continue;
    const receipts = marks.filter((m) => m.w.has(key)).slice(0, 3).map((m) => ({ source: m.a.source, title: m.a.title, link: m.a.link, date: m.a.date }));
    const status = receipts.length ? 'confirmed' : count >= o.developing ? 'developing' : 'unconfirmed';
    const was = old.get(key);
    const history = was && Array.isArray(was.history) ? was.history.filter((h) => Array.isArray(h) && STATUS_RANK[h[0]] && /^\d{4}-\d{2}-\d{2}$/.test(h[1])).slice(-11) : [];
    if (!history.length || history[history.length - 1][0] !== status) history.push([status, today]);
    items.set(key, { key, status, sites: count, receipts, first: was && /^\d{4}-\d{2}-\d{2}$/.test(was.first) ? was.first : today, last: today, history });
  }
  // (a word not seen this time stays, as it was, for 30 days after it was last seen: its history is kept)
  for (const [key, t] of old) if (!items.has(key)) items.set(key, Object.assign({}, t, { sites: 0 }));
  // (how many new scam sites make a word "developing" goes with it, so the card's words always match)
  return { developing: o.developing, items: [...items.values()].sort((a, b) => (b.last > a.last) - (b.last < a.last) || STATUS_RANK[b.status] - STATUS_RANK[a.status] || b.sites - a.sites || (a.key < b.key ? -1 : 1)).slice(0, o.most) };
}

// ---------- build
// (a file is written next to its place and then moved there, so a stopped robot never leaves half a file)
function writeWhole(file, text) { fs.writeFileSync(file + '.part', text); fs.renameSync(file + '.part', file); }
// (last time's files go into the folder to publish first, so a robot that fails or is stopped can't take them away)
function keepLast(o) {
  if (!o.prev || !o.out) return;
  fs.mkdirSync(o.out, { recursive: true });
  for (const f of ['world.json', 'calls.json']) {
    try { if (fs.existsSync(path.join(o.prev, f)) && !fs.existsSync(path.join(o.out, f))) fs.copyFileSync(path.join(o.prev, f), path.join(o.out, f)); } catch (e) { /* nothing more can be done */ }
  }
}

async function build(opts) {
  const o = Object.assign({ days: 30, minReports: 3, minStates: 2, budget: 5 * 60000 }, opts);
  const now = o.now || Date.now(), deadline = Date.now() + o.budget;
  let prev = {};
  try { if (o.prev && fs.existsSync(path.join(o.prev, 'world.json'))) prev = JSON.parse(fs.readFileSync(path.join(o.prev, 'world.json'), 'utf8')) || {}; } catch (e) { prev = {}; }
  if (typeof prev !== 'object' || Array.isArray(prev)) prev = {};
  if (!prev.parts || typeof prev.parts !== 'object') prev.parts = {};
  // (the list robot runs every hour; world.json is made every 6 hours: with daily, a newer one is kept)
  const every = (o.every || 6) * 3600000, madeAt = typeof prev.made === 'string' ? Date.parse(prev.made) : NaN;
  if (o.daily && madeAt <= now && now - madeAt < every && fs.existsSync(path.join(o.prev, 'calls.json'))) {
    fs.mkdirSync(o.out, { recursive: true });
    for (const f of ['world.json', 'calls.json']) fs.copyFileSync(path.join(o.prev, f), path.join(o.out, f));
    return { world: prev, warnings: [], kept: true };
  }
  const world = { format: 1, made: new Date(now).toISOString(), parts: {} }, warnings = [];
  const part = async (name, fn) => {
    try { world.parts[name] = Object.assign({ asOf: iso(now) }, await fn()); }
    catch (e) {
      warnings.push(name + ': ' + e.message + (prev.parts[name] ? '. Last time\'s is kept.' : '.'));
      if (prev.parts[name]) world.parts[name] = prev.parts[name];
    }
  };
  await part('updates', async () => readUpdates(await fetchText(SOURCES.kev, o.from, deadline), now, o.days));
  await part('alerts', async () => ({ items: readAlerts(await fetchText(SOURCES.alerts, o.from, deadline), 'FTC', now) }));
  await part('alertsAU', async () => ({ items: readAlerts(await fetchText(SOURCES.alertsAU, o.from, deadline), 'Scamwatch', now) }));
  await part('alertsIC3', async () => ({ items: readAlerts(await fetchText(SOURCES.alertsIC3, o.from, deadline), 'IC3', now) }));
  await part('alertsCISA', async () => ({ items: readAlerts(await fetchText(SOURCES.alertsCISA, o.from, deadline), 'CISA', now, { max: 3, keep: homeAlert }) }));
  let calls = null;
  // (the reported calls once a day: a run later the same day keeps this morning's)
  const callsToday = prev.parts.calls && prev.parts.calls.asOf === iso(now) && o.prev && fs.existsSync(path.join(o.prev, 'calls.json'));
  if (callsToday) world.parts.calls = prev.parts.calls;
  else await part('calls', async () => {
    // (one file a weekday; weekend calls are in Monday's file. The last 30 days, newest first; a missing day is skipped)
    // (a day that fails is skipped; after 3 failed days, or when time is up, it stops and uses the days it has)
    const texts = [], got = [];
    let failed = 0;
    for (let t = now; t > now - o.days * DAY; t -= DAY) {
      const d = new Date(t).getUTCDay();
      if (d === 0 || d === 6) continue;
      try { texts.push(await fetchText(SOURCES.calls(iso(t)), o.from, deadline)); got.push(iso(t)); }
      catch (e) { if (/out of time/.test(e.message)) break; if (!/404/.test(e.message) && ++failed >= 3) break; }
    }
    if (got.length < 5) throw new Error('fewer than 5 days of reports could be read');
    calls = readCalls(texts, o);
    return { days: got.length, from: got[got.length - 1], to: got[0], reports: calls.rows, numbersReported: calls.distinct, listed: calls.numbers.length, topics: calls.topics };
  });
  if (o.lists) await part('fakes', async () => readFakes(fs.readFileSync(path.join(o.lists, 'security-delta.json'), 'utf8')));
  // the Truth Engine: today's words, with the official warnings of this run as receipts, and their history
  if (world.parts.fakes) {
    const alerts = [];
    for (const k of ['alerts', 'alertsAU', 'alertsIC3', 'alertsCISA']) for (const a of (world.parts[k] && world.parts[k].items) || []) alerts.push(a);
    await part('trends', async () => readTrends(world.parts.fakes.words, alerts, prev.parts.trends, now));
  } else if (prev.parts.trends) world.parts.trends = prev.parts.trends;
  world.sources = [
    { name: 'CISA Known Exploited Vulnerabilities catalog', license: 'CC0 1.0', home: 'https://www.cisa.gov/known-exploited-vulnerabilities-catalog' },
    { name: 'FTC consumer alerts', license: 'U.S. government work, public domain. Source: United States Federal Trade Commission, consumer.ftc.gov', home: 'https://consumer.ftc.gov/consumer-alerts' },
    { name: 'Scamwatch news and alerts (National Anti-Scam Centre, Australia)', license: 'Creative Commons Attribution 3.0 Australia. Source: Scamwatch, Australian Competition and Consumer Commission, scamwatch.gov.au', home: 'https://www.scamwatch.gov.au/about-us/news-and-alerts' },
    { name: 'FTC Do Not Call reported calls data', license: 'U.S. government work, public domain. Reports are not verified by the FTC.', home: 'https://www.ftc.gov/DNCData' },
    { name: 'FBI Internet Crime Complaint Center (IC3) public service announcements', license: 'U.S. government work, public domain. Source: FBI Internet Crime Complaint Center, ic3.gov', home: 'https://www.ic3.gov/PSA' },
    { name: 'CISA alerts (the ones about home programs and scams)', license: 'U.S. government work, public domain. Source: CISA, cisa.gov', home: 'https://www.cisa.gov/news-events/cybersecurity-advisories' },
  ];
  fs.mkdirSync(o.out, { recursive: true });
  writeWhole(path.join(o.out, 'world.json'), JSON.stringify(world));
  // (tells the list robot's workflow there is something new to publish)
  if (o.flag) fs.writeFileSync(o.flag, 'world\n', { flag: 'a' });
  // the numbers for the phone app: [number, reports, % recorded or robocalls, most common subject]
  if (calls) writeWhole(path.join(o.out, 'calls.json'), JSON.stringify({ format: 1, made: world.made, minReports: o.minReports, minStates: o.minStates, days: world.parts.calls.days, numbers: calls.numbers }));
  else if (callsToday) fs.copyFileSync(path.join(o.prev, 'calls.json'), path.join(o.out, 'calls.json'));
  else if (o.prev && fs.existsSync(path.join(o.prev, 'calls.json'))) fs.copyFileSync(path.join(o.prev, 'calls.json'), path.join(o.out, 'calls.json'));
  return { world, warnings };
}

module.exports = { build, keepLast, readUpdates, readAlerts, readCalls, readFakes, readTrends, titleWords, homeAlert, usNumber, csvLine, plain, PROGRAMS, SOURCES, ALERT_SITES };

if (require.main === module) {
  const arg = (k) => { const i = process.argv.indexOf('--' + k); return i > 0 ? process.argv[i + 1] : undefined; };
  const o = { out: arg('out') || 'world-out', lists: arg('lists'), prev: arg('prev'), from: arg('from'), flag: arg('flag'), daily: process.argv.includes('--daily'), every: +arg('every') || 6 };
  keepLast(o);
  build(o).then(({ world, warnings, kept }) => {
    for (const w of warnings) console.log('warning: ' + w);
    console.log(kept ? 'A world.json from the last few hours is published already: kept.' : 'world.json parts: ' + Object.keys(world.parts).join(', '));
    if (!Object.keys(world.parts).length) process.exitCode = 1;
  }).catch((e) => { console.error(e); keepLast(o); process.exitCode = 1; });
}
