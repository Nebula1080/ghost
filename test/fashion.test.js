// Fashion tab logic (part of `npm test`): the outfit index, saved looks from untrusted storage, looks from a screenshot, sets.
const assert = require('assert'), fs = require('fs'), path = require('path'); const C = require('../src/core.js');
const raw = JSON.parse(fs.readFileSync(path.join(__dirname, '../data/fashion/index.json'), 'utf8')), F = C.fashionIndex(raw);
let n = 0; const t = (name, f) => { f(); n++; console.log('  ok  ', name); };
const named = (name, cls) => [...F.by.values()].find(x => x.name === name && (cls === undefined || x.cls === cls));
t('the index covers every class, slot and shader, with model files for each piece', () => {
  assert.ok(F.slots[5].length > 650); for (let s = 0; s < 5; s++) for (let c = 0; c < 3; c++) assert.ok(F.slots[s].filter(x => x.cls === c && x.orn).length > 320, `slot ${s} class ${c}`);
  for (const it of F.by.values()) { const r = F.full(it); assert.ok(/^[0-9a-f]{32}$/.test(r.gear) && r.tex.every(x => /^[0-9a-f]{32}$/.test(x)) && r.geo.every(x => /^[0-9a-f]{32}$/.test(x)) && (it.slot === 5 || r.geo.length), it.name); assert.ok(/^https:\/\/www\.bungie\.net\/common\/destiny2_content\/icons\/[0-9a-f]{32}\.(jpg|png)$/.test(it.icon)); }
  assert.strictEqual(fs.statSync(path.join(__dirname, '../data/fashion/icons.bin')).size, raw.icons.length * 300, 'one thumbnail per icon');
});
t('exotic ornaments name the exotic they fit', () => { assert.ok([...F.by.values()].filter(x => x.fits).length > 150); assert.strictEqual(named('Rusting Grasp').fits, 'Contraverse Hold'); });
t('a broken index is refused', () => { for (const x of [null, {}, { ...raw, v: 2 }, { ...raw, tex: '../x' }]) assert.strictEqual(C.fashionIndex(x), null); });
t('looks from storage are cleaned', () => {
  const l = C.validLook({ id: 'abc', name: ' <b>\u0007x ', cls: 9, body: 'z', it: [1, -2, 1.5, '7', 2 ** 40], sh: 'no', pic: 'https://evil/x.png', extra: 1 });
  assert.deepStrictEqual(l, { id: 'abc', name: '<b> x', cls: 1, body: 'm', it: [1, 0, 0, 7, 0], sh: [0, 0, 0, 0, 0], pic: '', updated: 0 });
  for (const x of [null, 5, {}, { id: '<img>' }, { id: 'a'.repeat(40) }]) assert.strictEqual(C.validLook(x), null);
  for (const p of ['data:image/svg+xml;base64,AAAA', 'data:image/webp;base64,AA"onerror=', 'data:image/webp;base64,' + 'A'.repeat(130000)]) assert.strictEqual(C.validLook({ id: 'a', pic: p }).pic, '');
  assert.ok(C.validLook({ id: 'a', pic: 'data:image/webp;base64,AAAA' }).pic);
});
t('a screenshot’s rows become a look; doubts are marked', () => {
  const its = ['Ever Sunrise Mask', 'Luminopotent Grips', 'Vest of the New Pilgrim Guard', 'Ever Sunrise Strides', 'Wild Hunt Cloak'].map(x => named(x, 1)), sb = named('Superblack');
  const rows = its.map(x => ({ from: 'ornament', pics: [x.pic], shader: sb.pic, shaderSure: true })), a = C.lookFromPicture(F, { rows });
  assert.deepStrictEqual([a.cls, a.it, a.sh, a.check], [1, its.map(x => x.hash), Array(5).fill(sb.hash), {}]);
  const titan = F.slots[1].find(x => x.cls === 0 && x.orn && !F.slots[1].some(y => y.pic === x.pic && y.cls !== 0)); rows[1] = { ...rows[1], pics: [titan.pic, its[1].pic] };
  rows[2] = { ...rows[2], from: 'armor' }; rows[3] = { ...rows[3], pics: [] }; rows[4] = { ...rows[4], shaderSure: false }; const b = C.lookFromPicture(F, { rows });
  assert.strictEqual(b.it[1], its[1].hash, 'a Titan icon on a Hunter falls back to the next match'); assert.strictEqual(b.it[3], 0); assert.deepStrictEqual(Object.keys(b.check), ['2', '3', '4']);
});
t('full sets are found by name, for every class', () => {
  for (const h of [4129456190, 1740966079, 1428562840]) { const s = C.lookSet(F, F.by.get(h)); assert.ok(s && s.items.length === 5 && s.items.every((x, i) => x.slot === i && x.cls === F.by.get(h).cls)); }
  assert.strictEqual(C.lookSet(F, named('Superblack')), null); assert.strictEqual(C.lookSet(F, named('Rusting Grasp')), null);
});
console.log(`fashion.test: ${n} passed`);
