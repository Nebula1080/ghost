// Subclasses index: pieces per keyword and role, class filtering, perk kinds, weapon lists (node test/subindex.test.js)
const C = require('../src/core.js'), fs = require('fs'), path = require('path'), assert = require('assert');
let pass = 0, fail = 0;
const t = (name, fn) => { try { fn(); pass++; console.log('  ok  ' + name); } catch (e) { fail++; console.log('  FAIL ' + name + '\n       ' + e.message); } };

// the same bundle build.py makes (glossary, curated effects, piece metadata)
const dir = path.join(__dirname, '../data/interactions');
const ix = { t: {}, p: {}, m: {} };
for (const f of [path.join(dir, 'glossary.json'), ...fs.readdirSync(path.join(dir, 'glossary')).map(f => path.join(dir, 'glossary', f))])
  for (const [k, v] of Object.entries(JSON.parse(fs.readFileSync(f, 'utf8')).terms || {})) ix.t[k] ||= v;
for (const f of fs.readdirSync(path.join(dir, 'pieces'))) for (const r of JSON.parse(fs.readFileSync(path.join(dir, 'pieces', f), 'utf8'))) if (r.id !== '_skipped') ix.p[r.id] = r.fx || [];
for (const f of fs.readdirSync(path.join(dir, 'src'))) {
  if (f === 'glossary-sources.json') continue;
  for (const r of JSON.parse(fs.readFileSync(path.join(dir, 'src', f), 'utf8'))) ix.m[r.id] = [r.n, r.kind, Array.isArray(r.cls) ? r.cls : r.cls ? [r.cls] : [], r.subclasses || []];
}
const wix = JSON.parse(fs.readFileSync(path.join(__dirname, '../data/weapon-index.json'), 'utf8'));
const names = (idx, t, role) => (idx.terms[t]?.[role] || []).map(id => idx.pieces[id].n);

const dawn = C.subIndex(ix, wix, 'warlock', 'solar');
t('Dawnblade: Warlock kit makes Scorch, other classes left out', () => {
  const m = names(dawn, 'scorch', 'make');
  for (const n of ['Incinerator Snap', 'Hellion', 'Solar Grenade']) assert(m.includes(n), n + ' missing');
  for (const n of ['Golden Gun: Marksman', 'Hammer Strike', 'Consecration', 'Knife Trick']) assert(!m.includes(n), n + ' should be hidden');
});
t('Dawnblade: only Warlock exotic armor', () => {
  const xa = Object.values(dawn.pieces).filter(p => p.src === 'xa').map(p => p.n);
  assert(xa.includes('Dawn Chorus') && !xa.includes("Caliban's Hand") && !xa.includes("Khepri's Horn"));
});
t('perk kinds: legendary, origin and exotic perks are kept apart', () => {
  assert.strictEqual(dawn.pieces['wp:incandescent'].src, 'wl');
  assert.strictEqual(dawn.pieces['wp:pyrogenesis'].src, 'wx');
  assert.strictEqual(dawn.pieces['wp:sunblast'].src, 'wx');
  const origin = Object.values(dawn.pieces).find(p => p.kind === 'originTrait');
  assert(origin && origin.src === 'wo', 'an origin trait is in Origin traits');
});
t('roles: Ember of Searing pays off on Scorch and makes Firesprites', () => {
  assert(names(dawn, 'scorch', 'pay').includes('Ember of Searing'));
  assert(names(dawn, 'firesprite', 'make').includes('Ember of Searing'));
});
t('keyword groups: Solar keywords first for Dawnblade, Arc ones under other elements', () => {
  const g = C.idxGroups(ix, dawn, 'solar');
  assert(g.own.some(x => x.t === 'scorch') && !g.own.some(x => x.t === 'jolt'));
  assert(g.eco.some(x => x.t === 'orbofpower'));
});
t('Prismatic: every element counts as its own', () => {
  const p = C.subIndex(ix, wix, 'hunter', 'prism'); const g = C.idxGroups(ix, p, 'prism');
  assert(g.own.some(x => x.t === 'scorch') && g.own.some(x => x.t === 'jolt'));
});
t('weapon lists: one row per weapon, versions tagged, older copies apart', () => {
  const r = C.perkWeapons(wix, 'Incandescent');
  assert.strictEqual(r.kind, 'l');
  assert(r.now.length > 50);
  const names = r.now.map(w => w.n); assert.strictEqual(new Set(names.map((n, i) => n + r.now[i].type)).size, names.length, 'no weapon twice');
  const z = r.now.find(w => w.n === "Zaouli's Bane"); assert(z && z.now.includes('H') && !names.includes("Zaouli's Bane (Harrowed)"));
  assert.deepStrictEqual(C.perkWeapons(wix, 'No Such Perk'), { kind: '', now: [], old: [] });
});
t('exotic catalyst perks sit with exotic weapon perks, never legendary perks', () => {
  assert.strictEqual(C.perkWeapons(wix, 'Shiver Quiver').kind, 'c');
  assert.deepStrictEqual(C.perkWeapons(wix, 'Shiver Quiver').now.map(w => w.n), ['Verglas Curve']);
  for (const [id, meta] of Object.entries(ix.m)) {
    const k = wix.p[meta?.[0]]?.[0]; if (!id.startsWith('wp:') || (k !== 'c' && k !== 'x')) continue;
    assert.strictEqual(C.idxSource(id, ix.m[id], wix), 'wx', meta[0]);
  }
  // every catalyst perk in the game data reaches the index as kind c (or x when the exotic socket lists it too)
  for (const [n, v] of Object.entries(wix.p)) if (v[0] === 'c') assert(v[1].concat(v[2]).every(i => wix.w[i][4] === 'x'), n);
});
t('hostile / missing data never throws', () => {
  assert.deepStrictEqual(C.subIndex(null, null, 'warlock', 'solar'), { pieces: {}, terms: {} });
  const bad = { t: { x: { l: 'X' } }, p: { 'sub:a': 'nope', 'xw:b': [{ do: 'applies', t: 'missing' }, null], 'zz:c': [{ do: 'applies', t: 'x' }] }, m: {} };
  assert.deepStrictEqual(C.subIndex(bad, null, 'warlock', 'solar').terms, {});
});

t('every non-Prismatic subclass has icons of its own element, all in the sprite sheet', () => {
  const fs = require('fs'), path = require('path'), rd = f => JSON.parse(fs.readFileSync(path.join(__dirname, '..', f), 'utf8'));
  const sub = rd('data/defs.json').sub, sheet = new Set(rd('data/sprite-index.json')), el = {}, bad = [];
  for (const [c, x] of Object.entries(sub)) for (const [e, sc] of Object.entries(x)) if (e !== 'prism') for (const [k, l] of Object.entries(sc.s)) for (const p of l) {
    if (!sheet.has(p.i)) bad.push(`${c} ${e} ${p.n}: not in the sheet`);
    if ((el[p.i] ??= e) !== e) bad.push(`${c} ${e} ${p.n} (${k}) uses the ${el[p.i]} icon`);
  }
  assert.deepStrictEqual(bad, []);
});

t('causes (via): every effect of a piece that needs something says which need causes it', () => {
  const via = (id, term) => ix.p[id].filter(e => ['creates', 'applies', 'grants'].includes(e.do) && e.t === term).map(e => (e.via || []).slice().sort().join());
  assert.deepStrictEqual(via('sub:emberofsearing', 'meleeenergy'), ['scorch']);
  assert.deepStrictEqual(via('sub:frostpulse', 'classenergy'), ['freeze']);          // freezing gives it, not the rift cast
  assert.deepStrictEqual(via('xw:heirloom', 'scorch'), ['', '']);                    // the weapon scorches by itself
  assert.deepStrictEqual(via('art:servedcold', 'meleeenergy'), ['voidbreach']);      // two pickups, two different payoffs
  const { check } = require('../tools/interactions/check.js'); assert.deepStrictEqual(check().errors, []);
});

t('mods nobody can equip now (artifact-only siphons) are left out, everything else stays', () => {
  const D = JSON.parse(fs.readFileSync(path.join(__dirname, '../data/defs.json'), 'utf8')), arts = JSON.parse(fs.readFileSync(path.join(dir, 'artifacts.json'), 'utf8')), offered = new Set(arts.flatMap(a => a.p.map(p => p[1])));
  assert(D.aml.length && !D.aml.some(n => offered.has(n)), 'no current artifact offers them');
  const live = C.liveIx({ t: ix.t, p: { ...ix.p }, m: { ...ix.m } }, D), gone = Object.keys(ix.m).filter(id => !live.m[id]);
  assert.deepStrictEqual(gone.map(id => ix.m[id][0]).sort(), [...D.aml].sort()); assert(gone.every(id => id.startsWith('mod:') && !live.p[id])); assert(live.m['mod:harmonicsiphon'] && live.m['mod:arcsiphon'] && live.m['art:elementalsiphon']);
  assert.strictEqual(C.liveIx(null, D), null); assert.deepStrictEqual(C.pinIds(gone, live), []);
});
console.log(`\nsubindex: ${pass} passed, ${fail} failed`);
if (fail) process.exit(1);
