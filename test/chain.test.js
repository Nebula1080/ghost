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
const snap = id('Incinerator Snap'), sear = id('Ember of Searing'), add = (x, tr, at, out, i, k) => C.chainPut(x, tr, out ? at + 1 : at - 1, i, k, out), ids = s => s.groups.flatMap(x => x.rows.map(r => r.id)), side = (tr, at, out, o) => C.chainSide(g, tr, at, out, { ix, ...o });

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
    for (const gr of C.chainSide(x, tr, 0, out, { ix, fit: true, extra: true }).groups) for (const r of gr.rows) { const a = add(x, tr, 0, out, r.id, gr.t); assert.strictEqual(!!C.chainLoop(x, a.tr), !!r.closes, `${p.id} ${out} ${gr.t} ${r.id}`); n += !!r.closes; } }
  assert(n > 500, n);
});
t('three steps: closing marks agree with the loop check', () => {
  let n = 0; for (const k of ['warlock.solar', 'titan.prism', 'hunter.void']) { const x = all[k], first = Object.values(x.P).filter(p => p.sec === 'melee' || p.sec === 'grenade').slice(0, 5);
    for (const p of first) for (const gr of C.chainSide(x, [{ id: p.id }], 0, true, { ix, fit: true }).groups) for (const r of gr.rows.slice(0, 4)) { const a = add(x, [{ id: p.id }], 0, true, r.id, gr.t);
      for (const [at, out] of [[1, true], [0, false]]) for (const g2 of C.chainSide(x, a.tr, at, out, { ix, fit: true, extra: true }).groups) for (const r2 of g2.rows) if (!r2.here) { const b = add(x, a.tr, at, out, r2.id, g2.t); assert.strictEqual(!!C.chainLoop(x, b.tr), !!r2.closes, [k, p.id, r.id, out, g2.t, r2.id].join(' ')); n++; } } }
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
t('filling slots: only the chosen slot changes', () => {
  const a = add(g, [{ id: snap }], 0, true, sear, 'scorch'); assert.deepStrictEqual(a, { tr: [{ id: snap }, { id: sear, t: 'scorch' }], at: 1 });
  const b = add(g, [{ id: sear }], 0, false, snap, 'scorch'); assert.deepStrictEqual(b, { tr: a.tr, at: 0 });
  assert.deepStrictEqual(C.chainDrop(a.tr, 0), [null, { id: sear }]); assert.deepStrictEqual(C.chainDrop(a.tr, 1), [{ id: snap }]);
  // a gap, then the piece that bridges it: both links are found, nothing else moves
  const gap = C.chainPut(g, a.tr, 3, id('Celestial Fire'), '', null).tr; assert.deepStrictEqual(gap, [{ id: snap }, { id: sear, t: 'scorch' }, null, { id: id('Celestial Fire') }]); assert.strictEqual(C.chainWhole(gap), null);
  let n = 0; for (const p of Object.values(g.P).slice(0, 80)) for (const k of [0, 1, 2, 3, 4, 5]) { if (gap.some(x => x?.id === p.id)) continue; const r = C.chainPut(g, gap, k, p.id, '', null).tr; n++;
    for (let j = 0; j < 6; j++) if (j !== k) assert.strictEqual(r[j]?.id, gap[j]?.id); assert.deepStrictEqual(C.chainClean(g, { tr: r, at: k }).tr, r, p.id + ' ' + k); }
  assert(n > 400); assert.strictEqual(gap.length, 4);
});
t('slots: five to start with, six at most, a new first step uses up an empty one', () => {
  assert.deepStrictEqual([1, 4, 5, 6].map(n => C.chainRoom(Array(n).fill({ id: snap }))), [5, 5, 6, 6]); const l = Object.keys(g.P).slice(0, 7).map(i => ({ id: i }));
  assert.strictEqual(C.chainPut(g, l.slice(0, 6), -1, l[6].id, '', null), null); assert.strictEqual(C.chainPut(g, l.slice(0, 6), 6, l[6].id, '', null), null); assert(C.chainAim(l.slice(0, 6), 5, true).full && C.chainAim(l.slice(0, 6), 0, false).full);
  const h = [...l.slice(0, 3), null, ...l.slice(4, 6)], r = C.chainPut(g, h, -1, l[6].id, '', null).tr; assert.deepStrictEqual(r.map(x => x.id), [6, 0, 1, 2, 4, 5].map(i => l[i].id));
});
t('dragging a piece: the others shift, nothing is lost, links that still hold stay', () => {
  const ids = Object.keys(g.P).slice(0, 5), S = [...ids.slice(0, 3).map(i => ({ id: i })), null, { id: ids[3] }], at = (a, b, L = S) => C.chainMove(g, L, a, b).tr.map(x => x ? ids.indexOf(x.id) : '-').join('');
  assert.strictEqual(at(0, 2), '120-3'); assert.strictEqual(at(2, 0), '201-3'); assert.strictEqual(at(1, 3), '0-213'); assert.strictEqual(at(4, 3), '0123'); assert.strictEqual(at(4, 1), '0312'); assert.strictEqual(at(0, 5), '-12-30');
  for (const [a, b] of [[1, 1], [3, 0], [0, 6], [0, -1], [9, 0]]) assert.strictEqual(C.chainMove(g, S, a, b), null);
  // moving the pair as a whole keeps the keyword it was linked with; the other way round gets its own
  const p = [{ id: snap }, { id: sear, t: 'scorch' }], w = C.chainMove(g, [null, ...p], 0, 1); assert.strictEqual(w, null);
  const r = C.chainMove(g, p, 0, 1); assert.deepStrictEqual(r, { tr: [{ id: sear }, { id: snap, t: 'meleeenergy' }], at: 1 }); assert.deepStrictEqual(C.chainMove(g, r.tr, 0, 1).tr, p);
  assert.deepStrictEqual(p, [{ id: snap }, { id: sear, t: 'scorch' }]);
  const all = Object.keys(g.P); for (let i = 0; i + 6 < all.length; i += 6) { const L = all.slice(i, i + 6).map((id, k) => k === i % 4 ? null : { id }); const F = C.chainClean(g, { tr: L, at: 0 }).tr;
    for (let a = 0; a < 6; a++) for (let b = 0; b < 6; b++) { const m = C.chainMove(g, F, a, b); if (!m) continue; assert.strictEqual(m.tr[b].id, F[a].id); assert.deepStrictEqual(m.tr.filter(Boolean).map(x => x.id).sort(), F.filter(Boolean).map(x => x.id).sort()); assert.deepStrictEqual(C.chainClean(g, m).tr, m.tr); } }
});
t('an empty slot is filled from both neighbours, and says what links to both', () => {
  const S = [{ id: snap }, null, { id: sear }], out = C.chainSlot(g, S, 1, true, { ix }), back = C.chainSlot(g, S, 1, false, { ix }); assert(out.from === 0 && out.to === 1 && out.far === sear && back.from === 2 && back.far === snap);
  let n = 0; for (const [s, o] of [[out, true], [back, false]]) for (const gr of s.groups) for (const r of gr.rows) { if (r.here) { assert(S.some(x => x?.id === r.id)); continue; } const p = C.chainPut(g, S, 1, r.id, gr.t, o).tr, w = C.chainWhole(p); if (r.links) { n++; assert(w && C.chainCause(g, r.id, p[1].t, p[2].t), r.id); } assert.strictEqual(!!w && !!C.chainLoop(g, w), !!r.closes); }
  assert(n > 5, n); assert.strictEqual(C.chainSlot(g, [{ id: snap }], 3, true, { ix }), null);
  const any = C.chainAny(g, [{ id: snap }], { fit: true }); assert(any.length > 8 && !any.some(x => x.sec === 'melee')); assert(C.chainAny(g, [], { q: 'searing' }).flatMap(x => x.rows).some(r => r.id === sear));
});
t('stored chains: only real pieces and links', () => {
  const tr = [{ id: snap }, { id: sear, t: 'scorch' }]; assert.deepStrictEqual(C.chainClean(g, { tr, at: 0 }), { tr, at: 0 });
  for (const v of [null, 5, {}, { tr: 'x' }, { tr: [null] }, { tr: [{ id: '__proto__' }] }, { tr: [{ id: 'constructor' }] }, { tr: [{ id: '<img src=x>' }] }]) assert.strictEqual(C.chainClean(g, v), null);
  assert.deepStrictEqual(C.chainClean(g, { tr: [{ id: snap, t: 'x' }, { id: sear, t: 'constructor' }], at: 9 }), { tr: [{ id: snap }, { id: sear }], at: 1 });
  assert.deepStrictEqual(C.chainClean(g, { tr: [null, { id: sear, t: 'scorch' }, { id: 'x' }], at: 4 }), { tr: [null, { id: sear }], at: 4 });
  assert.strictEqual(C.chainClean(g, { tr: Array.from({ length: 50 }, (_, i) => i % 2 ? { id: sear, t: 'scorch' } : { id: snap, t: 'meleeenergy' }) }).tr.length, 2);
});
console.log(`${pass} passed, ${fail} failed`); if (fail) process.exit(1);
