// KeyVane's emergency access: what goes into an emergency kit, the link that opens it, and the file the trusted person
// can save. The very same file is in Blokvane's extension (lib/kvemergency.js) and on the page that opens a kit
// (app.blokvane.com/e/kvem.js); the phone's app does the same in Dart (phone-app/lib/kv_emergency.dart), tested
// against the same shared cases, so a computer and a phone make the very same kit from the same vault and never send
// it again for nothing.
//
// A kit is locked like a self-destructing message (sdcrypt.js), with a link key of its own that is only in the link the
// owner gives their trusted person (after the #). What it holds, for each thing: its kind, name and folder, its fields
// (only the ones with something in them, in KeyVane's own order), a login's websites, and the notes. Never earlier
// passwords, and never dates.
var KVEm = (function () {
  var BASE = 'https://app.blokvane.com/e/';
  var DAYS = [7, 14, 30, 60, 90];
  // the fields of each kind of note, in KeyVane's order (lib/kvkinds.js; a test checks they agree)
  var KIND_FIELDS = {
    wifi: ['ssid', 'password', 'security'],
    bank: ['bank', 'holder', 'account', 'routing', 'iban', 'swift', 'pin', 'phone'],
    contact: ['fullName', 'mobile', 'phone', 'email', 'company', 'address', 'birthday', 'website'],
    server: ['host', 'port', 'username', 'password'],
    license: ['product', 'key', 'owner', 'email', 'version'],
    passport: ['fullName', 'number', 'country', 'issued', 'expires'],
    driver: ['fullName', 'number', 'region', 'issued', 'expires'],
    idcard: ['fullName', 'number', 'country', 'expires'],
    membership: ['org', 'memberId', 'website', 'phone', 'expires'],
    insurance: ['company', 'policy', 'phone', 'expires']
  };
  var IDENTITY = ['title', 'first', 'middle', 'last', 'email', 'phone', 'company', 'address1', 'address2', 'address3', 'city', 'state', 'zip', 'country', 'birthday'];
  // the fields shown hidden until asked for (a password, a card's number...)
  var SECRET = ['password', 'totp', 'number', 'code', 'account', 'routing', 'iban', 'pin', 'key', 'policy'];
  function s(v) { return v == null ? '' : String(v); }
  function has(o, k) { return Object.prototype.hasOwnProperty.call(o, k); }

  // ---------- the link ----------
  function link(id, key) { return BASE + '#' + id + '.' + key; }
  function parse(v) {
    var m = /^(?:https:\/\/app\.blokvane\.com\/e\/)?#?([A-Za-z0-9_-]{22})\.([A-Za-z0-9_-]{43})$/.exec(s(v).trim());
    return m ? { id: m[1], key: m[2] } : null;
  }

  // ---------- what goes in ----------
  // each folder's full name ("Family / Bank"), by its id
  function paths(folders) {
    var byId = {}, out = {};
    (Array.isArray(folders) ? folders : []).forEach(function (f) { if (f && typeof f.id === 'string' && f.id) byId[f.id] = f; });
    Object.keys(byId).forEach(function (id) {
      var names = [], seen = {}, f = byId[id];
      while (f && !seen[f.id] && names.length < 20) { seen[f.id] = 1; names.unshift(s(f.name) || 'Folder'); f = f.parent && has(byId, f.parent) ? byId[f.parent] : null; }
      out[id] = names.join(' / ');
    });
    return out;
  }
  // the folder chosen and every folder inside it
  function under(folders, top) {
    var kids = {}, out = {}, list = [top];
    (Array.isArray(folders) ? folders : []).forEach(function (f) { if (f && f.id && f.parent) (kids[f.parent] = kids[f.parent] || []).push(f.id); });
    while (list.length) { var id = list.pop(); if (out[id]) continue; out[id] = 1; (kids[id] || []).forEach(function (k) { list.push(k); }); }
    return out;
  }
  function pairs(list) { return list.filter(function (p) { return p[1] !== ''; }); }
  // one thing, as the kit holds it
  function slim(it, path) {
    var t = ['login', 'card', 'identity', 'note'].indexOf(it && it.type) >= 0 ? it.type : 'login';
    var o = { type: t, kind: '', name: s(it && it.name), folder: s(path), fields: [], sites: [], notes: s(it && it.notes) };
    if (t === 'login') {
      var l = (it && it.login) || {};
      o.fields = pairs([['username', s(l.username)], ['password', s(l.password)], ['totp', s(l.totp)]]);
      o.sites = (Array.isArray(l.uris) ? l.uris : []).map(function (u) { return s(u && typeof u === 'object' ? u.uri : u); }).filter(function (u) { return u !== ''; });
    } else if (t === 'card') {
      var c = (it && it.card) || {}, mm = s(c.expMonth), yy = s(c.expYear);
      o.fields = pairs([['holder', s(c.holder)], ['number', s(c.number)], ['brand', s(c.brand)], ['expires', mm && yy ? (mm.length < 2 ? '0' + mm : mm) + '/' + yy : mm || yy], ['code', s(c.code)]]);
    } else if (t === 'identity') {
      var d = (it && it.identity) || {};
      o.fields = pairs(IDENTITY.map(function (k) { return [k, s(d[k])]; }));
    } else if (it && has(KIND_FIELDS, s(it.kind))) {
      var f = it.fields && typeof it.fields === 'object' ? it.fields : {};
      o.kind = it.kind;
      o.fields = pairs(KIND_FIELDS[it.kind].map(function (k) { return [k, s(f[k])]; }));
    }
    return o;
  }
  function cmp(a, b) { return a < b ? -1 : a > b ? 1 : 0; }
  // The kit (without the moment it was made): cfg = { owner, note, scope: 'all' | 'folder', folder (its id) }.
  // In a fixed order (by folder, then name), so the same vault always makes the very same kit.
  function kit(items, folders, cfg) {
    cfg = cfg || {};
    var p = paths(folders), only = cfg.scope === 'folder' && cfg.folder ? under(folders, cfg.folder) : null;
    var list = (Array.isArray(items) ? items : []).filter(function (it) { return it && typeof it === 'object' && (!only || (it.folder && only[it.folder])); })
      .map(function (it) { return slim(it, it.folder && has(p, it.folder) ? p[it.folder] : ''); })
      .map(function (o) { return { o: o, j: JSON.stringify(o) }; });
    list.sort(function (a, b) { return cmp(a.o.folder, b.o.folder) || cmp(a.o.name, b.o.name) || cmp(a.j, b.j); });
    return { bv: 'keyvane-emergency', v: 1, owner: s(cfg.owner), note: s(cfg.note), items: list.map(function (x) { return x.o; }) };
  }
  // what tells two kits apart: the SHA-256 of the kit, written out (hex)
  function sum(k) {
    var bytes = new TextEncoder().encode(JSON.stringify(k));
    return crypto.subtle.digest('SHA-256', bytes).then(function (h) { return Array.prototype.map.call(new Uint8Array(h), function (b) { return (b < 16 ? '0' : '') + b.toString(16); }).join(''); });
  }
  // the text that is locked: the kit, and when it was made
  function text(k, made) { var o = {}; Object.keys(k).forEach(function (x) { o[x] = k[x]; }); o.made = +made || 0; return JSON.stringify(o); }
  // a kit as it came out of its lock, or null
  function read(t) {
    var k;
    try { k = JSON.parse(t); } catch (e) { return null; }
    if (!k || k.bv !== 'keyvane-emergency' || k.v !== 1 || !Array.isArray(k.items)) return null;
    k.items = k.items.filter(function (o) { return o && typeof o === 'object' && typeof o.type === 'string'; }).map(function (o) {
      return { type: s(o.type), kind: s(o.kind), name: s(o.name), folder: s(o.folder), notes: s(o.notes),
        fields: (Array.isArray(o.fields) ? o.fields : []).filter(function (p) { return Array.isArray(p) && p.length === 2; }).map(function (p) { return [s(p[0]), s(p[1])]; }),
        sites: (Array.isArray(o.sites) ? o.sites : []).map(s).filter(Boolean) };
    });
    return { owner: s(k.owner), note: s(k.note), made: +k.made || 0, items: k.items };
  }

  // ---------- the file the trusted person can save ----------
  // A .csv in the shape most password managers read (Bitwarden's): logins as logins, everything else as a note with
  // its fields written out. label(type, kind, field) -> the field's name in the page's language.
  // A spreadsheet app runs a cell that starts with = + - or @ as a formula: such a cell gets a ' in front (as KeyVane's
  // own export does), except a password, which must stay exactly as it is.
  var FORMULA_START = /^[=+\-@\t\r\n＝＋－＠]/;
  function core(v) { return v.replace(/^'+/, '').replace(/^[  　]+/, ''); }
  function looksLikeFormula(v) { return /^[=\t\r\n＝]/.test(v) || (/^[+\-@＋－＠]/.test(v) && /[|!"]|[A-Za-z_][\w.]*\s*\(/.test(v)); }
  function cell(v, how) {
    v = s(v);
    if (how !== 'exact' && (how === 'user' ? looksLikeFormula(core(v)) : FORMULA_START.test(core(v)))) v = "'" + v;
    return /[",\r\n]|^\s|\s$/.test(v) ? '"' + v.replace(/"/g, '""') + '"' : v;
  }
  function field(o, k) { for (var i = 0; i < o.fields.length; i++) if (o.fields[i][0] === k) return o.fields[i][1]; return ''; }
  function csv(k, label) {
    var rows = [['folder', 'favorite', 'type', 'name', 'notes', 'fields', 'reprompt', 'login_uri', 'login_username', 'login_password', 'login_totp']];
    (k.items || []).forEach(function (o) {
      if (o.type === 'login') rows.push([o.folder, '', 'login', o.name, o.notes, '', '0', o.sites.join(','), field(o, 'username'), field(o, 'password'), field(o, 'totp')]);
      else {
        var lines = o.fields.map(function (p) { return label(o.type, o.kind, p[0]) + ': ' + p[1]; }).join('\n');
        rows.push([o.folder, '', 'note', o.name, [lines, o.notes].filter(function (x) { return x.trim(); }).join('\n\n'), '', '0', '', '', '', '']);
      }
    });
    return rows.map(function (r) { return r.map(function (c, i) { return cell(c, i === 8 ? 'user' : i === 9 ? 'exact' : ''); }).join(','); }).join('\r\n') + '\r\n';
  }

  return { BASE: BASE, DAYS: DAYS, KIND_FIELDS: KIND_FIELDS, IDENTITY: IDENTITY, SECRET: SECRET, link: link, parse: parse, paths: paths, kit: kit, sum: sum, text: text, read: read, csv: csv, field: field };
})();
if (typeof module !== 'undefined' && module.exports) module.exports = KVEm;
