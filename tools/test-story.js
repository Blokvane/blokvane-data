// The story rules robot (tools/build-story.js) and the rules file a person reviews (tools/lists/story.json).
//   node --test tools/test-story.js
'use strict';
const test = require('node:test'), assert = require('node:assert');
const fs = require('fs'), os = require('os'), path = require('path');
const B = require('./build-story.js');
const real = JSON.parse(fs.readFileSync(path.join(__dirname, 'lists', 'story.json'), 'utf8'));
const copy = () => JSON.parse(JSON.stringify(real));

test('the rules file in this repository is good', () => {
  assert.deepStrictEqual(B.problems(real), []);
  assert.strictEqual(real.on, true);
  assert.ok(real.moments.bank.hosts.length >= 50 && real.moments.crypto.hosts.length >= 10 && Object.keys(real.remote.sites).length >= 10);
  // a pause always needs two signs, and a visit to a bank is only stopped when a remote-control program is one of them
  for (const p of real.paths) {
    assert.ok((p.all || []).length >= 2 || (p.two || []).length >= 1, p.id);
    if (p.moments.includes('bank') || p.moments.includes('transfer')) assert.ok((p.all || []).includes('remote'), p.id + ' stops a bank visit without a remote-control program');
  }
});

test('anything but site names and plain words is refused', () => {
  const bad = (change, what) => { const d = copy(); change(d); const p = B.problems(d); assert.ok(p.some((x) => what.test(x)), JSON.stringify(p)); };
  bad((d) => { d.moments.bank.hosts.push('https://evil.example/x'); }, /not site names/);
  bad((d) => { d.moments.giftcard.pathWords.push('(gift|card)+'); }, /not plain words/);
  bad((d) => { d.moments.atm.words.push('<script>'); }, /not plain words/);
  bad((d) => { d.moments.moon = { hosts: ['moon.example'] }; }, /unknown money moment/);
  bad((d) => { d.moments.bank.code = 'x'; }, /unknown part/);
  bad((d) => { d.remote.sites['tool.example'] = '<b>Tool</b>'; }, /plain name/);
  bad((d) => { d.paths.push({ id: 'one', all: ['remote'], moments: ['bank'] }); }, /has to need two signs/);
  bad((d) => { d.paths.push({ id: 'x', all: ['remote', 'weak'], moments: ['bank'] }); }, /group of signs that does not exist/);
  bad((d) => { d.paths[0].moments = ['mars']; }, /no money moments/);
  bad((d) => { d.paths.push({ id: 'bankalone', two: ['pressure'], moments: ['bank'] }); }, /would stop a bank or payment visit without a remote-control program/);
  bad((d) => { d.wait = 0; }, /"wait"/);
  bad((d) => { d.hours = 500; }, /"hours"/);
  bad((d) => { d.on = 'yes'; }, /"on"/);
  for (const d of [null, [], {}, { format: 2 }]) assert.ok(B.problems(d).length);
});

test('published as it is, flagged only when it changed, and a bad file never replaces a good one', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'bv-story-'));
  try {
    const out1 = path.join(dir, 'out1'), out2 = path.join(dir, 'out2'), out3 = path.join(dir, 'out3'), flag = path.join(dir, 'flag');
    const r1 = B.build({ out: out1, flag });
    assert.ok(r1.changed && fs.readFileSync(flag, 'utf8') === 'story\n');
    assert.deepStrictEqual(JSON.parse(fs.readFileSync(path.join(out1, 'story.json'), 'utf8')), real);
    const r2 = B.build({ out: out2, prev: out1, flag });
    assert.ok(!r2.changed && fs.readFileSync(flag, 'utf8') === 'story\n');
    // the brake: "on": false goes out like any other change
    const off = path.join(dir, 'off.json');
    fs.writeFileSync(off, JSON.stringify(Object.assign(copy(), { on: false })));
    const r3 = B.build({ out: out3, prev: out2, flag, file: off });
    assert.ok(r3.changed && r3.on === false);
    const broken = path.join(dir, 'broken.json');
    fs.writeFileSync(broken, JSON.stringify(Object.assign(copy(), { paths: [] })));
    const out4 = path.join(dir, 'out4');
    assert.throws(() => B.build({ out: out4, prev: out3, file: broken }), /"paths" is missing/);
    B.keepLast({ out: out4, prev: out3 });
    assert.strictEqual(JSON.parse(fs.readFileSync(path.join(out4, 'story.json'), 'utf8')).on, false);
  } finally { fs.rmSync(dir, { recursive: true, force: true }); }
});
