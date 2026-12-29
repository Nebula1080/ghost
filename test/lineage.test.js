// Data Lineage, unit tests (npm test): search, stored comments, export, and that the tool stays out of builds it doesn't belong in.
const assert = require('assert'), fs = require('fs'), path = require('path');
const root = path.join(__dirname, '..');
global.Core = require('../src/core.js');
const L = require('../src/lineage-core.js');
let n = 0; const t = (name, f) => { f(); n++; console.log('  ok  ', name); };
const rd = f => JSON.parse(fs.readFileSync(path.join(root, f), 'utf8'));
const ix = rd('data/lineage/index.json'), health = rd('data/lineage/health.json');
const things = ix.t.map(([id, n, kind, sub, mask]) => ({ id, n, kind, sub, src: ix.srcOrder.filter((_, i) => mask & (1 << i)) }));
const gaps = new Set(Object.values(health.gaps).flatMap(g => g.ids.filter((_, i) => g.cat[i] === 'gap')));
const ctx = { gaps, uncurated: new Set(health.gaps.notCurated?.ids), skipped: new Set(), commented: new Set(['k:amplified']), srcName: s => ix.src[s].n };
const q = s => L.search(things, s, ctx).list;

t('every thing has an id the page accepts, in the shard the page looks in', () => {
  const sh = Array.from({ length: 64 }, (_, i) => rd(`data/lineage/d/${String(i).padStart(2, '0')}.json`));
  for (const x of things) { assert.ok(L.okId(x.id), x.id); assert.ok(sh[L.shard(x.id)][x.id], x.id + ' not in its shard'); }
});
t('search: names, kinds, sources, exclusion, or, brackets, flags', () => {
  assert.equal(q('Hard Light')[0].id, 'w:hardlight');
  assert.ok(q('kind:fragment element:void').every(x => x.kind === 'fragment' && /void/.test(x.sub)) && q('kind:fragment element:void').length > 5);
  const a = q('is:perk source:clarity').length, b = q('is:perk -source:clarity').length;
  assert.ok(a && b && a + b === q('is:perk').length);
  assert.equal(q('(name:amplified or name:"hard light") is:commented').map(x => x.id).join(), 'k:amplified');
  assert.ok(q('is:gap').length === gaps.size);
  assert.deepEqual(L.search(things, 'colour:red', ctx).unknown, ['colour']);
  assert.equal(q('').length, things.length);
});
t('search: every source finds exactly the things it is recorded on', () => { for (const s of ix.srcOrder) assert.equal(q('source:' + s).filter(x => x.src.includes(s)).length, things.filter(x => x.src.includes(s)).length, s); });
t('marked text keeps every character, whatever the ranges are', () => {
  for (const hl of [[[0, 3], [2, 5]], [[4, 99]], [[-5, 2]], [[3, 3]], 'x', null, [['a', 1]]]) assert.equal(L.segments('abcdefgh', hl).map(x => x[0]).join(''), 'abcdefgh');
  assert.deepEqual(L.segments('abcdef', [[1, 3]]), [['a', false], ['bc', true], ['def', false]]);
});
t('stored comments: anything malformed is dropped, the rest is cut to size', () => {
  const ok = { id: 'abc123', t: 'w:hardlight', n: 'Hard Light', src: 'clarity', w: 'x', do: 'remove', q: '', x: 'a'.repeat(9999), at: '2026-12-29' };
  const s = L.clean({ c: [ok, null, { ...ok, id: '"><img>' }, { ...ok, t: 'w:"><script>' }, { ...ok, x: ' ' }, { ...ok, id: 'abc124', do: 'constructor', src: '../x', at: 'now' }], r: { links: { clarity: 'https://a.example/x', compendium: 'javascript:alert(1)', '__proto__x': 'https://a' }, want: ['clarity', 'clarity', 5, '<b>'] } });
  assert.equal(s.c.length, 2); assert.equal(s.c[0].x.length, L.LIM.text); assert.deepEqual([s.c[1].do, s.c[1].src, s.c[1].at], ['other', '', '']);
  assert.deepEqual(s.r, { links: { clarity: 'https://a.example/x' }, want: ['clarity'] });
  for (const bad of [undefined, null, 5, 'x', [], { c: {}, r: [] }]) assert.deepEqual(L.clean(bad), { c: [], r: { links: {}, want: [] } });
});
t('export names the thing, the source entry, the change and the refresh requests', () => {
  const j = JSON.parse(L.exportJson(L.clean({ c: [{ id: 'abc1', t: 'w:hardlight', n: 'Hard Light', src: 'clarity', w: 'Tested', do: 'drop', q: '', x: '', at: '2026-12-29' }], r: { links: { compendium: 'https://a.example/' }, want: ['clarity'] } }), ix, '2026-12-29'));
  assert.deepEqual(j.comments[0], { thing: 'w:hardlight', name: 'Hard Light', source: 'clarity', sourceName: ix.src.clarity.n, entry: 'Tested', change: 'drop', comment: '', date: '2026-12-29' });
  assert.deepEqual(j.refresh.map(r => [r.source, r.newLink]), [['clarity', undefined], ['compendium', 'https://a.example/']]);
});
t('days since a snapshot', () => { assert.equal(L.daysOld('2026-12-22', Date.parse('2026-12-29T12:00:00Z')), 7); assert.equal(L.daysOld('', 0), null); });
t('artifact build has no trace of the tool; a hosted build without an owner has no data files', () => {
  const a = fs.readFileSync(path.join(root, 'dist/index.html'), 'utf8');
  assert.ok(!a.includes('Data Lineage</h1>') && a.includes('const LIN = null;') && a.includes('VS_OWNER = null') && !fs.existsSync(path.join(root, 'dist/lineage')));
  const h = fs.readFileSync(path.join(root, 'dist-hosted/index.html'), 'utf8');
  assert.equal(h.includes('VS_OWNER = {'), fs.existsSync(path.join(root, 'dist-hosted/lineage')));
  assert.ok(!fs.readFileSync(path.join(root, 'dist-hosted/sw.js'), 'utf8').includes('lineage'));
});
console.log(`lineage: ${n} tests passed`);
