#!/usr/bin/env node
// The seal on Blokvane's list. Signs the files the extension trusts (meta.json, which names every other part of the
// list by its fingerprint, and world.json, official-meta.json, story.json) with Blokvane's own key, ECDSA P-256, and
// writes each signature next to its file (meta.json.sig: base64, one line). The extension checks them with the public
// half of the key (blokvane/lib/listkey.js and filters.js, bvListSealCheck), and so does blokvane.com's server for the
// phones' list.
//
//   BV_LIST_SIGNING_KEY="<the private key, PEM>" node tools/seal.js --out <folder with the list>
//
// The key is a GitHub secret of this repository (BV_LIST_SIGNING_KEY); only Hasan has it. Without it (an empty or
// missing secret) nothing is sealed and the list is published as before. Every seal is checked at once against the
// public half kept in this repository (tools/lists/seal-public.txt): a key that does not belong to it stops the
// publishing (the list published last time, with good seals, stays).
'use strict';
const fs = require('fs'), path = require('path'), crypto = require('crypto');

// (calls.json: the numbers the Blokvane app for Android labels when they call; the app checks its seal too)
const SEALED = ['meta.json', 'world.json', 'official-meta.json', 'story.json', 'calls.json'];
const PUBLIC_FILE = path.join(__dirname, 'lists', 'seal-public.txt');

// the public half as the extension has it: base64 of the key in SPKI form (DER)
function publicOf(keyPem) {
  return crypto.createPublicKey(keyPem).export({ type: 'spki', format: 'der' }).toString('base64');
}
function signText(text, keyPem) {
  return crypto.sign('sha256', Buffer.from(text, 'utf8'), { key: keyPem, dsaEncoding: 'ieee-p1363' }).toString('base64');
}
function verifyText(text, sigB64, publicB64) {
  const key = crypto.createPublicKey({ key: Buffer.from(publicB64, 'base64'), format: 'der', type: 'spki' });
  return crypto.verify('sha256', Buffer.from(text, 'utf8'), { key, dsaEncoding: 'ieee-p1363' }, Buffer.from(sigB64, 'base64'));
}
// Seals the files of SEALED that are in dir. keyPem: the private key ('' or nothing: no seals). publicB64: the public
// half kept in this repository ('' when there is none yet: then the key's own public half is used to check).
// Returns { sealed: [names], error }.
function sealFolder(dir, keyPem, publicB64) {
  keyPem = String(keyPem || '').trim();
  if (!keyPem) return { sealed: [], error: '' };
  let pub;
  try {
    const k = crypto.createPrivateKey(keyPem);
    if (k.asymmetricKeyType !== 'ec' || k.asymmetricKeyDetails.namedCurve !== 'prime256v1') return { sealed: [], error: 'The seal key is not a P-256 key.' };
    pub = publicOf(keyPem);
  } catch (e) { return { sealed: [], error: 'The seal key could not be read: ' + e.message }; }
  if (publicB64 && publicB64 !== pub) return { sealed: [], error: 'The seal key does not belong to the public key in tools/lists/seal-public.txt.' };
  const sealed = [];
  for (const name of SEALED) {
    const p = path.join(dir, name);
    if (!fs.existsSync(p)) continue;
    // (the exact bytes that are published: the extension checks the text it downloads)
    const text = fs.readFileSync(p, 'utf8');
    const sig = signText(text, keyPem);
    if (!verifyText(text, sig, publicB64 || pub)) return { sealed, error: 'A seal could not be checked after it was made: ' + name };
    fs.writeFileSync(p + '.sig', sig + '\n');
    sealed.push(name);
  }
  return { sealed, error: '' };
}

if (require.main === module) {
  const i = process.argv.indexOf('--out');
  const out = i > 0 ? process.argv[i + 1] : '';
  if (!out) { console.error('Give the folder: --out <folder>'); process.exit(2); }
  const publicB64 = fs.existsSync(PUBLIC_FILE) ? fs.readFileSync(PUBLIC_FILE, 'utf8').trim() : '';
  const r = sealFolder(out, process.env.BV_LIST_SIGNING_KEY, publicB64);
  if (r.error) { console.error('NOT SEALED. ' + r.error); process.exit(1); }
  console.log(r.sealed.length ? 'Sealed: ' + r.sealed.join(', ') : 'No seal key here: the list is published without seals, as before.');
}
module.exports = { sealFolder, signText, verifyText, publicOf, SEALED };
