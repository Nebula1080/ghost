// Chain explorer (Core.chain*): causes, sides, loops, what fits together, stored chains, every subclass (node test/chain.test.js)
const C = require('../src/core.js'), fs = require('fs'), path = require('path'), assert = require('assert');
let pass = 0, fail = 0;
const t = (name, fn) => { try { fn(); pass++; console.log('  ok  ' + name); } catch (e) { fail++; console.log('  FAIL ' + name + '\n       ' + e.message); } };
const dir = path.join(__dirname, '../data/interactions'), read = f => JSON.parse(fs.readFileSync(f, 'utf8'));
const ix = { t: {}, p: {}, m: {} };
for (const f of [path.join(dir, 'glossary.json'), ...fs.readdirSync(path.join(dir, 'glossary')).map(f => path.join(dir, 'glossary', f))]) for (const [k, v] of Object.entries(read(f).terms || {})) ix.t[k] ||= v;
for (const f of fs.readdirSync(path.join(dir, 'pieces'))) for (const r of read(path.join(dir, 'pieces', f))) if (r.id !== '_skipped') ix.p[r.id] = r.fx || [];
for (const f of fs.readdirSync(path.join(dir, 'src'))) if (f !== 'glossary-sources.json') for (const r of read(path.join(dir, 'src', f))) ix.m[r.id] = [r.n, r.kind, Array.isArray(r.cls) ? r.cls : r.cls ? [r.cls] : [], r.subclasses || []];
const wix = read(path.join(__dirname, '../data/weapon-index.json')), defs = read(path.join(__dirname, '../data/defs.json'));
const CLS = ['warlock', 'titan', 'hunter'], EL = ['solar', 'arc', 'void', 'stasis', 'strand', 'prism'];
const all = {}; for (const c of CLS) for (const e of EL) all[c + '.' + e] = C.chainGraph(ix, wix, c, e, defs);
const g = all['warlock.solar'], id = n => Object.values(g.P).find(p => p.n === n).id;
const snap = id('Incinerator Snap'), sear = id('Ember of Searing'), ids = s => s.groups.flatMap(x => x.rows.map(r => r.id)), side = (tr, at, out, o) => C.chainSide(g, tr, at, out, { ix, ...o });

t('every class and subclass has a graph with its own kit only', () => {
  for (const [k, x] of Object.entries(all)) { const [c, e] = k.split('.'), P = Object.values(x.P); assert(P.length > 200, k + ' ' + P.length);
    for (const p of P) if (/^(sub|xa):/.test(p.id)) assert(C.pinOf(p.id, c, e, defs, ix), k + ' ' + p.id);
    for (const s of ['super', 'melee', 'grenade', 'classAbility', 'aspects', 'fragments']) assert(P.some(p => p.sec === s), k + ' has no ' + s); }
});
t('causes: only the need that leads to an effect counts', () => {
  assert(C.chainCause(g, snap, 'meleeenergy', 'scorch')); assert(!C.chainCause(g, snap, 'scorch', 'scorch'));
  for (const x of Object.values(all)) for (const p of Object.values(x.P)) for (const o of p.outs) { assert(Array.isArray(o.via)); for (const v of o.via) assert(p.ins.some(i => i.t === v), `${p.id}: ${o.t} comes from ${v}, which it doesn't need`); }
});
t('conditions other subclasses can’t meet are left out', () => { for (const k of ['warlock.solar', 'titan.arc']) for (const p of Object.values(all[k].P)) for (const x of [...p.ins, ...p.outs]) assert(!/subclass|undefined|null/.test(x.if), p.id + ' ' + x.if); });
t('what it feeds: users of what the step gives, in both directions', () => {
  const s = side([{ id: snap }], 0, true); const sc = s.groups.find(x => x.t === 'scorch'); assert(sc.rows.some(r => r.id === sear) && !ids(s).includes(snap));
  const b = side([{ id: sear }], 0, false); assert(b.groups.find(x => x.t === 'scorch').rows.some(r => r.id === snap));
});
t('Snap → Searing closes through melee energy', () => {
  const tr = [{ id: snap }, { id: sear, t: 'scorch' }]; assert.strictEqual(C.chainLoop(g, tr), 'meleeenergy'); assert.deepStrictEqual(C.chainNeeds(g, tr), ['meleeenergy']);
  assert.deepStrictEqual(C.chainSteps(g, tr, ix), [{ n: 'Incinerator Snap', t: 'Scorch' }, { n: 'Ember of Searing', t: 'Melee energy' }]);
  const back = side(tr, 1, true).groups[0]; assert(back.t === 'meleeenergy' && back.rows[0].id === snap && back.rows[0].shuts);
  assert.strictEqual(C.chainLoop(g, [{ id: snap }]), '');
});
t('every piece said to close the loop does, everywhere', () => {
  let n = 0; for (const x of Object.values(all)) for (const p of Object.values(x.P)) for (const out of [true, false]) { const tr = [{ id: p.id }];
    for (const gr of C.chainSide(x, tr, 0, out, { ix, fit: true, extra: true }).groups) for (const r of gr.rows) { const a = C.chainAdd(tr, 0, out, r.id, gr.t); assert.strictEqual(!!C.chainLoop(x, a.tr), !!r.closes, `${p.id} ${out} ${gr.t} ${r.id}`); n += !!r.closes; } }
  assert(n > 500, n);
});
t('three steps: closing marks agree with the loop check', () => {
  let n = 0; for (const k of ['warlock.solar', 'titan.prism', 'hunter.void']) { const x = all[k], first = Object.values(x.P).filter(p => p.sec === 'melee' || p.sec === 'grenade').slice(0, 5);
    for (const p of first) for (const gr of C.chainSide(x, [{ id: p.id }], 0, true, { ix, fit: true }).groups) for (const r of gr.rows.slice(0, 4)) { const a = C.chainAdd([{ id: p.id }], 0, true, r.id, gr.t);
      for (const [at, out] of [[1, true], [0, false]]) for (const g2 of C.chainSide(x, a.tr, at, out, { ix, fit: true, extra: true }).groups) for (const r2 of g2.rows) if (!r2.here) { const b = C.chainAdd(a.tr, at, out, r2.id, g2.t); assert.strictEqual(!!C.chainLoop(x, b.tr), !!r2.closes, [k, p.id, r.id, out, g2.t, r2.id].join(' ')); n++; } } }
  assert(n > 1000, n);
});
t('effects without the step before wait behind their own list', () => {
  let seen = 0; for (const p of Object.values(g.P)) for (const i of p.ins) { const m = g.makers[i.t]?.find(x => x !== p.id); if (!m) continue; const tr = [{ id: m }, { id: p.id, t: i.t }], s = side(tr, 1, true);
    if (s.extra) { seen++; for (const x of s.groups) assert(!x.own && p.outs.some(o => o.t === x.t && o.via.includes(i.t))); assert(side(tr, 1, true, { extra: true }).groups.length >= s.groups.length); } }
  assert(seen > 10, seen);
});
t('only pieces that fit in one build', () => {
  let hid = 0; for (const p of Object.values(g.P)) if (p.sec === 'grenade' || p.sec === 'xa') for (const o of [true, false]) { const same = f => ids(side([{ id: p.id }], 0, o, { fit: f })).filter(i => g.P[i].sec === p.sec).length; assert.strictEqual(same(true), 0, p.id); hid += same(false); }
  assert(hid > 5, hid);
  const asp = Object.values(g.P).filter(p => p.sec === 'aspects').map(p => p.id); assert(!C.chainClash(g, [{ id: asp[0] }], asp[1]) && C.chainClash(g, [{ id: asp[0] }, { id: asp[1] }], asp[2]));
});
t('search and the loop filter', () => {
  const s = side([{ id: snap }], 0, true, { q: 'searing' }); assert(ids(s).length && ids(s).every(i => /searing/i.test(g.P[i].n))); assert(side([{ id: snap }], 0, true, { q: 'scorch' }).groups[0].rows.length > 3); assert(!side([{ id: snap }], 0, true, { q: 'zzz' }).groups.length);
  const l = side([{ id: snap }], 0, true, { only: true }).groups.flatMap(x => x.rows); assert(l.length && l.every(r => r.closes || r.shuts));
});
t('adding and removing steps', () => {
  const a = C.chainAdd([{ id: snap }], 0, true, sear, 'scorch'); assert.deepStrictEqual(a, { tr: [{ id: snap }, { id: sear, t: 'scorch' }], at: 1 });
  const b = C.chainAdd([{ id: sear }], 0, false, snap, 'scorch'); assert.deepStrictEqual(b, { tr: a.tr, at: 0 });
  assert.deepStrictEqual(C.chainCut(a.tr, 0), [{ id: sear }]); assert.deepStrictEqual(C.chainCut(a.tr, 1), [{ id: snap }]);
});
t('stored chains: only real pieces and links', () => {
  const tr = [{ id: snap }, { id: sear, t: 'scorch' }]; assert.deepStrictEqual(C.chainClean(g, { tr, at: 0 }), { tr, at: 0 });
  for (const v of [null, 5, {}, { tr: 'x' }, { tr: [null] }, { tr: [{ id: '__proto__' }] }, { tr: [{ id: 'constructor' }] }, { tr: [{ id: '<img src=x>' }] }]) assert.strictEqual(C.chainClean(g, v), null);
  assert.deepStrictEqual(C.chainClean(g, { tr: [{ id: snap, t: 'x' }, { id: sear, t: 'constructor' }], at: 9 }), { tr: [{ id: snap }], at: 0 });
  assert.strictEqual(C.chainClean(g, { tr: Array.from({ length: 50 }, (_, i) => i % 2 ? { id: sear, t: 'scorch' } : { id: snap, t: 'meleeenergy' }) }).tr.length, 2);
});
console.log(`${pass} passed, ${fail} failed`); if (fail) process.exit(1);
