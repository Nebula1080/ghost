// Pins and the Wanted list: what a draft holds, what clashes, where each pin lands in a build (node test/pins.test.js)
const C = require('../src/core.js'), fs = require('fs'), path = require('path'), assert = require('assert');
let pass = 0, fail = 0;
const t = (name, fn) => { try { fn(); pass++; console.log('  ok  ' + name); } catch (e) { fail++; console.log('  FAIL ' + name + '\n       ' + e.message); } };
const rd = f => JSON.parse(fs.readFileSync(path.join(__dirname, '..', f), 'utf8'));
const D = rd('data/defs.json'), wix = rd('data/weapon-index.json'), ix = { t: {}, p: {}, m: {} };
for (const f of fs.readdirSync(path.join(__dirname, '../data/interactions/src'))) if (f !== 'glossary-sources.json') for (const r of rd('data/interactions/src/' + f)) ix.m[r.id] = [r.n, r.kind, Array.isArray(r.cls) ? r.cls : r.cls ? [r.cls] : [], r.subclasses || []];
D.artp = [{ h: 1, n: 'Small one', p: [[10, 'Argent Blade', 1]] }, { h: 2, n: 'Big one', p: [[20, 'Argent Blade', 1], [21, 'Amped Up', 3], [22, 'Arc Compounding', 3], [23, 'Anti-Champion Nose Cone', 3]] }];
const sc = D.sub.warlock.solar, h = (k, n) => sc.s[k].find(x => x.n === n).h, id = n => 'sub:' + C.norm(n);
const gun = (i, name, o = {}) => ({ id: String(i), hash: '9' + i, name, kind: 'weapon', rarity: 'Legendary', category: 'Kinetic Weapons', type: 'Hand Cannon', element: 'Kinetic', perks: [], stats: {}, ...o });
const arm = (i, name, type, o = {}) => ({ id: String(i), hash: '8' + i, name, kind: 'armor', rarity: 'Legendary', category: type, type, equippable: 'Warlock', perks: [], stats: {}, energy: 10, tier: 5, ...o });
const items = [gun(1, 'Sunshot', { rarity: 'Exotic', category: 'Energy Weapons', pve: 60 }), gun(2, 'Sunshot', { rarity: 'Exotic', category: 'Energy Weapons', pve: 90 }), gun(3, 'Plain'), gun(4, 'Burner', { perks: [{ n: 'Enhanced Incandescent', s: 0 }, { n: 'Rampage', s: 1 }] }),
  gun(5, 'Thunderlord', { rarity: 'Exotic', category: 'Power Weapons' }), arm(6, 'Dawn Chorus', 'Helmet', { rarity: 'Exotic' }), arm(7, 'Boots', 'Leg Armor'), arm(8, 'Tight Boots', 'Leg Armor', { energy: 1 })];
const byId = new Map(items.map(x => [x.id, x])), ref = i => ({ id: String(i), hash: byId.get(String(i)).hash, name: byId.get(String(i)).name });
const blank = (o = {}) => ({ id: 'b1', cls: 'warlock', el: 'solar', sub: { aspects: [], fragments: [] }, w: {}, a: {}, mods: {}, art: [], want: [], ...o });
const send = (b, ids, swap = []) => C.pinSend(b, ids, new Set(swap), D, items, byId, ix), to = (r, i) => r.rows.find(x => x.id === i)?.to;

t('pin ids: only known records survive, once each, capped', () => {
  assert.deepStrictEqual(C.pinIds([id('Hellion'), id('Hellion'), 'sub:nope', '<img>', 5, null, '__proto__', 'constructor', 'sub:__proto__', 'xw:sunshot'], ix), [id('Hellion'), 'xw:sunshot']);
  assert.deepStrictEqual(C.pinIds('x', ix), []); assert.deepStrictEqual(C.pinIds({ length: 9 }, ix), []);
  assert.strictEqual(C.pinIds(Object.keys(ix.m), ix).length, C.PIN_MAX);
});
t('every kit piece of every subclass can be pinned and finds its slot', () => {
  for (const [c, els] of Object.entries(D.sub)) for (const e of Object.keys(els)) for (const sec of ['super', 'classAbility', 'movement', 'melee', 'grenade', 'aspects', 'fragments']) for (const a of C.subList(els[e], sec)) assert.strictEqual(C.pinOf(id(a.n), c, e, D, ix)?.sec, sec, `${c} ${e} ${a.n}`);
});
t('another class or subclass: no pin', () => {
  assert.strictEqual(C.pinOf(id('Hellion'), 'titan', 'solar', D, ix), null); assert.strictEqual(C.pinOf(id('Hellion'), 'warlock', 'arc', D, ix), null);
  assert.strictEqual(C.pinOf('xa:wormhuskcrown', 'warlock', 'solar', D, ix), null);
});
t('clashes: two melees, three aspects, more fragments than slots, two exotics, perks of two exotics', () => {
  const k = l => C.pinClash(l, 'warlock', 'solar', D, ix, wix).map(x => x.k);
  assert.deepStrictEqual(k([id('Incinerator Snap'), id('Celestial Fire')]), ['melee']);
  assert.deepStrictEqual(k(['Hellion', 'Touch of Flame', 'Heat Rises'].map(id)), ['aspects']);
  const fr = sc.s.fragments.slice(0, 3).map(a => id(a.n)); assert.deepStrictEqual(k(fr), ['fragments']); assert.deepStrictEqual(k([id('Hellion'), ...fr]), ['fragments']); assert.deepStrictEqual(k([id('Hellion'), id('Touch of Flame'), ...fr]), []);
  assert.deepStrictEqual(k(['xa:dawnchorus', 'xa:solipsism']), ['xa']); assert.deepStrictEqual(k(['xw:sunshot', 'xw:thunderlord']), ['xw']);
  assert.deepStrictEqual(k(['xw:sunshot', 'wp:incandescent']), []); assert.deepStrictEqual(k(['xw:sunshot', 'wp:shiverquiver']), ['xw']); assert.deepStrictEqual(k(['xw:verglascurve', 'wp:shiverquiver']), []);
});
t('empty build: kit fills its slots, fragments follow the aspects, the rest is wanted', () => {
  const fr = sc.s.fragments.slice(0, 3).map(a => id(a.n)), r = send(blank(), [...fr, id('Incinerator Snap'), id('Hellion'), 'wp:incandescent', 'set:awishforprotection']);
  assert.strictEqual(r.b.sub.melee, h('melee', 'Incinerator Snap')); assert.deepStrictEqual(r.b.sub.aspects, [h('aspects', 'Hellion')]); assert.strictEqual(r.b.sub.fragments.length, 2);
  assert.deepStrictEqual(r.b.want, [fr[2], 'wp:incandescent', 'set:awishforprotection']); assert.strictEqual(r.rows.length, 7);
});
t('a taken slot is only replaced when ticked, and never one another pin just took', () => {
  const b = blank({ sub: { melee: h('melee', 'Celestial Fire'), aspects: [h('aspects', 'Hellion'), h('aspects', 'Heat Rises')], fragments: [] } }), s = JSON.stringify(b);
  let r = send(b, [id('Incinerator Snap'), id('Touch of Flame')]);
  assert.strictEqual(JSON.stringify(b), s, 'the build itself is untouched'); assert.strictEqual(to(r, id('Incinerator Snap')), 'swap'); assert.strictEqual(r.b.sub.melee, h('melee', 'Celestial Fire')); assert.strictEqual(r.b.want.length, 2);
  r = send(b, [id('Incinerator Snap'), id('Touch of Flame')], [id('Incinerator Snap'), id('Touch of Flame')]);
  assert.strictEqual(r.b.sub.melee, h('melee', 'Incinerator Snap')); assert.ok(r.b.sub.aspects.includes(h('aspects', 'Touch of Flame'))); assert.deepStrictEqual(r.b.want, []);
  r = send(blank(), [id('Incinerator Snap'), id('Celestial Fire')], [id('Celestial Fire')]); assert.strictEqual(to(r, id('Celestial Fire')), 'want');
});
t('exotics: best copy goes in; a second exotic needs a tick; one you don’t own waits', () => {
  let r = send(blank(), ['xw:sunshot', 'xw:thunderlord', 'xw:aceofspades', 'xa:dawnchorus']);
  assert.strictEqual(r.b.w.energy.id, '2'); assert.ok(!r.b.w.power); assert.strictEqual(to(r, 'xw:thunderlord'), 'want'); assert.strictEqual(to(r, 'xw:aceofspades'), 'want'); assert.strictEqual(r.b.a.head.id, '6');
  r = send(blank({ w: { power: ref(5) } }), ['xw:sunshot']); assert.strictEqual(to(r, 'xw:sunshot'), 'swap');
  r = send(blank({ w: { power: ref(5) } }), ['xw:sunshot'], ['xw:sunshot']); assert.ok(!r.b.w.power && r.b.w.energy);
});
t('armor mods: into a free socket that takes them, within the armor’s energy', () => {
  const m = D.am.legs.find(x => x[1] >= 2 && ix.m['mod:' + C.norm(x[0])]), p = 'mod:' + C.norm(m[0]);
  assert.strictEqual(to(send(blank(), [p]), p), 'want'); assert.strictEqual(to(send(blank({ a: { head: ref(6) } }), [p]), p), 'want');
  const r = send(blank({ a: { legs: ref(7) } }), [p]); assert.strictEqual(to(r, p), 'put'); assert.ok(r.b.mods.legs.includes(m[0]));
  assert.strictEqual(to(send(blank({ a: { legs: ref(8) } }), [p]), p), 'want', 'over the energy');
});
t('artifact perks pick the artifact that has the most of them and keep to its slots', () => {
  const r = send(blank(), ['art:argentblade', 'art:ampedup', 'art:arccompounding', 'art:antichampionnosecone']);
  assert.strictEqual(r.b.artA, 2); assert.strictEqual(r.b.art.length, 3); assert.strictEqual(r.b.want.length, 1);
  assert.strictEqual(to(send(blank({ artA: 1 }), ['art:ampedup']), 'art:ampedup'), 'want');
});
t('Wanted empties itself when the build has the piece, and hides pins of another subclass', () => {
  const b = blank({ want: ['wp:incandescent', id('Hellion'), 'xw:sunshot'] }); const left = () => C.wantLeft(b, D, byId, ix);
  assert.strictEqual(left().length, 3); b.w.kinetic = ref(4); assert.deepStrictEqual(left(), [id('Hellion'), 'xw:sunshot'], 'an unselected, enhanced copy of the perk counts');
  b.el = 'arc'; assert.deepStrictEqual(left(), ['xw:sunshot']); assert.strictEqual(b.want.length, 3);
});
t('sending twice adds nothing twice', () => {
  const l = [id('Hellion'), 'wp:incandescent'], a = send(blank(), l).b, r = send(a, l); assert.deepStrictEqual(r.b.want, ['wp:incandescent']); assert.strictEqual(to(r, id('Hellion')), 'in'); assert.strictEqual(r.b.sub.aspects.length, 1);
});
t('missing data never throws', () => { assert.deepStrictEqual(C.pinSend(blank(), ['sub:x', 'xw:sunshot'], null, {}, [], new Map(), {}).rows, []); assert.deepStrictEqual(C.wantLeft(blank({ want: ['sub:x'] }), {}, new Map(), null), []); });
console.log(`\n${pass} passed, ${fail} failed`); process.exit(fail ? 1 : 0);
