// Ratings unit tests (part of `npm test`): DIM wish-list parser, tags and notes, the committed-table validator,
// personal overrides, wish-list matching, perk / combo scoring, weights and rescaling, and the shipped table.
const assert = require('assert');
const fs = require('fs'), path = require('path');
const C = require('../src/core.js');
let n = 0, failed = 0;
const t = (name, fn) => { n++; try { fn(); console.log('  ok  ', name); } catch (e) { failed++; console.log('  FAIL', name, '\n      ', e.message); } };

// ---------- parser ----------
const LIST = [
  'title:Test list',
  'description:Thanks to @a, u/b for their contributions.',
  '',
  '//notes:Block note (PvE PvE-Minor M+KB Controller): good for adds',
  'dimwishlist:item=100&perks=1,2,3,4',
  'dimwishlist:item=100&perks=1,2,3,5',
  'dimwishlist:item=100&perks=6,2,3,4#notes:Inline wins|tags:pvp,mkb',
  '',
  'dimwishlist:item=100&perks=7',
  'dimwishlist:item=-100&perks=8,9',
  'dimwishlist:item=-69420&perks=10',
  'dimwishlist:item=200',
  'dimwishlist:item=abc&perks=1',
  'dimwishlist:item=300&perks=1,x,<script>,2',
  'not a wish list line',
  'title:Second list PvP picks',
  'dimwishlist:item=400&perks=1#notes:no tags here',
].join('\n');
const W = C.parseWishlist(LIST);
t('parser: header, rolls, malformed lines skipped', () => {
  assert.strictEqual(W.title, 'Test list');
  assert.match(W.description, /@a, u\/b/);
  assert.strictEqual(W.rolls.length, 9);
  assert.ok(!W.rolls.some(r => r.item === 'abc'));
});
t('parser: //notes apply to the block until a blank line; #notes override', () => {
  assert.match(W.rolls[0].notes, /Block note/); assert.match(W.rolls[1].notes, /Block note/);
  assert.strictEqual(W.rolls[2].notes, 'Inline wins|tags:pvp,mkb');
  assert.strictEqual(W.rolls[3].notes, '');
});
t('parser: trash (-hash) and every-item (-69420) rolls', () => {
  assert.deepStrictEqual([W.rolls[4].item, W.rolls[4].trash], ['100', true]);
  assert.deepStrictEqual([W.rolls[5].item, W.rolls[5].trash], ['*', false]);
  assert.deepStrictEqual(W.rolls[6].perks, []); // item=200 with no perks
});
t('parser: only digit perk hashes survive', () => {
  assert.deepStrictEqual(W.rolls[7].perks, ['1', '2']);
});
t('parser: caps line length and roll count', () => {
  const big = 'dimwishlist:item=1&perks=' + '1,'.repeat(15000);
  assert.strictEqual(C.parseWishlist(big).rolls.length, 0);
  assert.strictEqual(C.parseWishlist('dimwishlist:item=1&perks=1\n'.repeat(50), 10).rolls.length, 10);
  assert.ok(C.parseWishlist('dimwishlist:item=1&perks=' + Array.from({ length: 40 }, (_, i) => i + 1).join(',')).rolls[0].perks.length <= 20);
});
t('tags: |tags:, a tag group in parentheses, the title, then words', () => {
  const { PVE, PVP, MKB, CTRL } = C.WL;
  assert.strictEqual(W.rolls[0].tags, PVE | MKB | CTRL);
  assert.strictEqual(W.rolls[2].tags, PVP | MKB);
  assert.strictEqual(W.rolls[8].tags, PVP); // from the title "Second list PvP picks"
  assert.strictEqual(C.wlTags('x|tags:controller,god-pve'), PVE | CTRL);
  assert.strictEqual(C.wlTags('pandapaxxy (PvP / Controller): ok'), PVP | CTRL);
  assert.strictEqual(C.wlTags('A PvE roll, or a bit of PvP'), 0); // both words, no tag list: untagged
  assert.strictEqual(C.wlTags('Great in PvE.'), PVE);
});
t('wlNote: drops the tag list and tag group, collapses space, shortens', () => {
  assert.strictEqual(C.wlNote('By @x (PvE PvE-Minor M+KB):  good\n roll|tags:pve'), 'By @x: good roll');
  const long = C.wlNote('word '.repeat(100), 50); assert.ok(long.length <= 50 && long.endsWith('…'));
  assert.strictEqual(C.wlNote('keep (this part) here'), 'keep (this part) here');
});

// ---------- validators ----------
t('prepGhostRatings: hostile shapes are dropped or coerced', () => {
  const R = C.prepGhostRatings({
    wl: { p: ['A', 7, '<img onerror=x>'], n: ['n'], w: { '1': [[1, 0, [[0, 1, 99, -1, 'x']]], 'bad', [3]], 'x1': [[1, 0, [[0]]]], '__proto__': [[1, 0, [[0]]]], '*': [[2, 9, [[2]]]] } },
    ae: { tabs: ['Autos'], n: ['note'], w: { '5': ['S', 0, 0, [['A', 'Old'], ['Z', 'bad'], 'x']], '6': ['Q', 0, 0], '7': 'S' } },
    pk: { killclip: ['Kill Clip', 'w', 't', 'S', 'nope', 'src', 9, ['Auto Rifle', 5], 'Void'], wrong: ['Kill Clip', 'w'] },
    cb: [['A', 'B', 'S', 'A', 3], ['', 'B'], 'x'], meta: { credits: 42 },
  });
  assert.deepStrictEqual([...R.wl.w.keys()].sort(), ['*', '1']);
  assert.deepStrictEqual(R.wl.w.get('1')[0].sets, [[0, 1]]);
  assert.strictEqual(R.wl.p[1], '');
  assert.strictEqual(R.wl.w.get('*')[0].note, -1);
  assert.deepStrictEqual([...R.ae.w.keys()], ['5']);
  assert.deepStrictEqual(R.ae.w.get('5').alts, [['A', 'Old']]);
  assert.strictEqual(R.pk.size, 1);
  const kc = R.pk.get('killclip'); assert.strictEqual(kc.p, ''); assert.strictEqual(kc.sp, ''); assert.deepStrictEqual(kc.types, ['Auto Rifle']); assert.strictEqual(kc.el, 'Void');
  assert.strictEqual(R.cb.length, 1); assert.strictEqual(R.meta.credits, '');
  for (const bad of [null, 5, 'x', [], { wl: 'x', ae: [], pk: 3 }]) assert.doesNotThrow(() => C.prepGhostRatings(bad));
});
t('prepUserRatings: only known tiers, valid keys and weights in range', () => {
  const U = C.prepUserRatings({
    p: { killclip: { e: 'S', p: 'x' }, 'bad key': { e: 'S' }, rampage: { e: '<b>', p: 'Q' }, frenzy: 'S' },
    c: { 'killclip|rampage': { a: 'Kill Clip', b: 'Rampage', e: 'A' }, 'a|b': { a: 'X', b: 'Y', e: 'S' }, 'killclip|killclip': { a: 'Kill Clip', b: 'Kill Clip', e: 'S' } },
    w: { perks: 80, wish: -5, aegis: '30', extra: 9 },
  });
  assert.deepStrictEqual(U.p, { killclip: { e: 'S', p: 'x' } });
  assert.deepStrictEqual(Object.keys(U.c), ['killclip|rampage']);
  assert.deepStrictEqual(U.w, { perks: 80, wish: 25, aegis: 30 });
  for (const bad of [null, 'x', 7, { p: [], c: 'x', w: null }]) assert.deepStrictEqual(C.prepUserRatings(bad).w, C.DEFAULT_WEIGHTS);
});

// ---------- scoring ----------
// minimal defs: socket types for the perk names (b barrel, m magazine, t trait, o origin)
const defs = { pi: {} };
for (const [n, ty] of [['Arrowhead Brake', 'b'], ['Corkscrew Rifling', 'b'], ['Tactical Mag', 'm'], ['Flared Magwell', 'm'], ['Kill Clip', 't'], ['Outlaw', 't'], ['Rampage', 't'], ['Frenzy', 't'], ['Veist Stinger', 't'], ['Dealer\'s Choice', 'o']]) defs.pi[C.norm(n)] = [-1, ty, '', 1];
const weapon = (perks, hash = '100') => ({ kind: 'weapon', hash, name: 'Test Gun', frame: '', perks: perks.map(([n, s]) => ({ n, s: !!s })) });
// barrel (equipped Arrowhead), mag (equipped Tactical), trait 1 (Outlaw equipped, Kill Clip option), trait 2 (Rampage equipped)
const roll = () => weapon([['Arrowhead Brake', 1], ['Corkscrew Rifling'], ['Tactical Mag', 1], ['Outlaw', 1], ['Kill Clip'], ['Rampage', 1], ['Frenzy']]);
const P = ['Arrowhead Brake', 'Tactical Mag', 'Kill Clip', 'Outlaw', 'Rampage', 'Frenzy', 'Veist Stinger'];
const pi = n => P.indexOf(n);
const table = {
  wl: { p: P, n: ['PvE note', 'PvP note', 'trash'], w: {
    '100': [[C.WL.PVE, 0, [[pi('Arrowhead Brake')], [pi('Tactical Mag')], [pi('Outlaw')], [pi('Rampage')]]],
      [C.WL.PVP, 1, [[pi('Kill Clip')], [pi('Frenzy')]]]],
  } },
  ae: { tabs: ['Pulses'], n: ['his note'], w: { '100': ['A', 0, 0] } },
  pk: { arrowheadbrake: ['Arrowhead Brake', 'w', 'b', 'S', 'S'], tacticalmag: ['Tactical Mag', 'w', 'm', 'A', 'B'], outlaw: ['Outlaw', 'w', 't', 'B', 'C'],
    killclip: ['Kill Clip', 'w', 't', 'S', 'S'], rampage: ['Rampage', 'w', 't', 'A', 'A'], frenzy: ['Frenzy', 'w', 't', 'S', 'D'] },
  cb: [['Outlaw', 'Rampage', 'S', '']],
};
const R = C.prepGhostRatings(table);
t('wish list: equipped perks match fully, other options count 0.4, traits double', () => {
  const it = roll(); C.rateGhost(it, defs, R, C.prepUserRatings(null));
  assert.strictEqual(it.why.wish.e.score, 100); // every PvE set hit by an equipped perk
  // PvP roll: Kill Clip (option only, trait: 0.4×2) + Frenzy (option only, trait: 0.4×2) → 40
  assert.strictEqual(it.why.wish.p.score, 40);
  assert.strictEqual(it.why.wish.e.note, 'PvE note');
});
t('wish list: a fully matched trash roll sets that mode to 0; other items unaffected', () => {
  const T = C.prepGhostRatings({ ...table, wl: { ...table.wl, w: { '100': [...table.wl.w['100'], [C.WL.TRASH | C.WL.PVE, 2, [[pi('Outlaw')], [pi('Rampage')]]]] } } });
  const it = roll(); C.rateGhost(it, defs, T, null);
  assert.strictEqual(it.why.wish.e.score, 0); assert.ok(it.why.wish.e.trash);
  assert.strictEqual(it.why.wish.p.score, 40);
  const other = roll(); other.hash = '999'; C.rateGhost(other, defs, T, null); assert.strictEqual(other.why.wish, null);
});
t('wish list: every-item (*) rolls apply to any weapon', () => {
  const T = C.prepGhostRatings({ ...table, wl: { ...table.wl, w: { '*': [[0, 0, [[pi('Rampage')]]]] } } });
  const it = roll(); it.hash = '555'; C.rateGhost(it, defs, T, null);
  assert.strictEqual(it.why.wish.e.score, 100); assert.strictEqual(it.why.wish.p.score, 100); // untagged = both modes
});
t('perks: the best roll from every option counts, not just the equipped perks (traits ×2, best combo ×2)', () => {
  const it = roll(); C.rateGhost(it, defs, R, null);
  const e = it.why.perks.e;
  // equipped Outlaw (B) + Rampage (A) + their S combo: (100 + 85 + 70×2 + 85×2 + 100×2) / 8 = 86.9
  // unselected Kill Clip (S) + Frenzy (S), no combo:  (100 + 85 + 100×2 + 100×2) / 6 = 97.5  -> wins
  assert.deepStrictEqual(e.cols.map(c => c.pick), ['Arrowhead Brake', 'Tactical Mag', 'Kill Clip', 'Frenzy']);
  assert.deepStrictEqual(e.cols.map(c => c.switched), [false, false, true, true]);
  assert.deepStrictEqual(e.switched, ['Kill Clip', 'Frenzy']);
  assert.strictEqual(e.score, 98); assert.strictEqual(e.equipped, 87);
  assert.strictEqual(e.combos.length, 0);
  assert.strictEqual(it.why.perks.p.combos.length, 0); // the combo has no PvP tier
});
t('perks: a rated combo can make an unselected pair the best roll; ties keep the equipped perks', () => {
  // PvP: Kill Clip (S, option) + Rampage (A, equipped) scores 90; rating Kill Clip + Rampage S as a combo lifts it to 92.5
  const U = C.prepUserRatings({ c: { [C.comboKey('Kill Clip', 'Rampage')]: { a: 'Kill Clip', b: 'Rampage', p: 'S' } } });
  const it = roll(); C.rateGhost(it, defs, R, U); const p = it.why.perks.p;
  assert.deepStrictEqual(p.combos.map(c => [c.a, c.b, c.tier, c.equipped]), [['Kill Clip', 'Rampage', 'S', false]]);
  assert.strictEqual(p.score, 93); assert.deepStrictEqual(p.switched, ['Kill Clip']);
  // same tier on equipped and option: the equipped one is kept
  const T = C.prepUserRatings({ p: { outlaw: { e: 'S' }, rampage: { e: 'S' }, killclip: { e: 'S' }, frenzy: { e: 'S' } } });
  const t2 = roll(); C.rateGhost(t2, defs, R, T); assert.deepStrictEqual(t2.why.perks.e.switched, []);
  assert.deepStrictEqual(t2.why.perks.e.combos.map(c => c.a + '+' + c.b), ['Outlaw+Rampage']);
});
t('mix: weights 50/25/25, Aegis PvE only, rating = average of PvE and PvP', () => {
  const it = roll(); C.rateGhost(it, defs, R, null);
  const pe = it.why.perks.e.score, pp = it.why.perks.p.score;
  assert.strictEqual(it.pve, Math.round((pe * 50 + 100 * 25 + 85 * 25) / 100));
  assert.strictEqual(it.pvp, Math.round((pp * 50 + 40 * 25) / 75));
  assert.strictEqual(it.rating, Math.round((it.pve + it.pvp) / 2));
  assert.strictEqual(it.why.aegis.tier, 'A'); assert.strictEqual(it.why.aegis.tab, 'Pulses');
});
t('mix: missing parts are left out and the rest rescaled; nothing at all = unrated', () => {
  const it = roll(); it.hash = '777'; C.rateGhost(it, defs, R, null);
  assert.strictEqual(it.pve, it.why.perks.e.score); assert.strictEqual(it.pvp, it.why.perks.p.score);
  const bare = weapon([['Unknown Perk', 1]], '777'); C.rateGhost(bare, defs, R, null);
  assert.strictEqual(bare.rating, null); assert.strictEqual(bare.pve, null);
  const armor = { kind: 'armor', hash: '100', perks: [] }; C.rateGhost(armor, defs, R, null); assert.strictEqual(armor.rating, null);
});
t('overrides: a personal tier, "unrated", combos and weights change the score', () => {
  const base = roll(); C.rateGhost(base, defs, R, null);
  const U = C.prepUserRatings({ p: { killclip: { e: 'x' }, frenzy: { e: 'D' } } }); const it = roll(); C.rateGhost(it, defs, R, U);
  assert.ok(it.why.perks.e.score < base.why.perks.e.score);
  assert.deepStrictEqual(it.why.perks.e.cols.map(c => c.pick).slice(2), ['Outlaw', 'Rampage']); // back to the equipped pair + combo
  assert.strictEqual(C.perkTier('Kill Clip', 'e', R, U), ''); assert.strictEqual(C.perkTier('Kill Clip', 'p', R, U), 'S');
  const X = C.prepUserRatings({ p: { arrowheadbrake: { e: 'x', p: 'x' } } }); const x = roll(); C.rateGhost(x, defs, R, X);
  assert.strictEqual(x.why.perks.e.cols[0].score, null);
  const W0 = C.prepUserRatings({ w: { perks: 0, wish: 100, aegis: 0 } }); const w = roll(); C.rateGhost(w, defs, R, W0);
  assert.strictEqual(w.pve, 100); assert.strictEqual(w.pvp, 40);
  const none = C.prepUserRatings({ w: { perks: 0, wish: 0, aegis: 0 } }); const z = roll(); C.rateGhost(z, defs, R, none); assert.strictEqual(z.rating, null);
});
t('ratingGrade: nearest tier letter', () => {
  assert.deepStrictEqual([100, 93, 92, 85, 78, 77, 70, 63, 55, 48, 40, 33, 25, 18, 10, 0].map(C.ratingGrade).join(''), 'SSAAABBBCCDDEEFF'); // midpoints: 92.5 S|A, 77.5 A|B, 62.5 B|C …
  assert.strictEqual(C.ratingGrade(null), ''); assert.strictEqual(C.ratingGrade('x'), '');
});
t('perkRel: perk tiers feed the perk chips', () => {
  const it = roll(); C.rateGhost(it, defs, R, null);
  assert.deepStrictEqual(it.perkRel['Kill Clip'], { e: 'S', p: 'S', rel: 100 });
  assert.strictEqual(it.perkRel['Corkscrew Rifling'], undefined);
});
t('query keys rating / pve / pvp and sort work on the new fields', () => {
  const a = roll(); a.id = '1'; C.rateGhost(a, defs, R, null);
  const b = roll(); b.id = '2'; b.hash = '777'; C.rateGhost(b, defs, R, null);
  const ctx = C.buildCtx([a, b], null, defs);
  const r = C.runQuery(C.parseQuery(`pve>=${a.pve}`), [a, b], ctx);
  assert.ok(r.has('1')); assert.ok([...r.get('1')].includes('rating'));
  assert.deepStrictEqual(C.sortItems([b, a], 'rating', 'desc').map(i => i.id)[0], a.rating >= b.rating ? '1' : '2');
});

// ---------- the shipped table ----------
t('data/ratings.json: validates without losses and has every part', () => {
  const raw = JSON.parse(fs.readFileSync(path.join(__dirname, '../data/ratings.json'), 'utf8'));
  const RR = C.prepGhostRatings(raw);
  assert.strictEqual(RR.wl.w.size, Object.keys(raw.wl.w).length);
  assert.strictEqual(RR.ae.w.size, Object.keys(raw.ae.w).length);
  assert.ok(RR.wl.w.size > 500 && RR.ae.w.size > 500 && RR.pk.size > 300 && RR.cb.length > 50);
  for (const [k, p] of RR.pk) assert.strictEqual(k, C.norm(p.n));
  // notes are plain text (rendered escaped); nothing in the table looks like markup
  assert.ok(!/<\s*(script|img|iframe|svg|a)\b/i.test(JSON.stringify(raw)));
  assert.ok(fs.statSync(path.join(__dirname, '../data/ratings.json')).size < 2.5 * 1048576);
});

// ---------- Aegis's Endgame Analysis, all tabs (data/aegis.json) ----------
t('prepAegis: rebuilds records from the spec, drops hostile or broken input', () => {
  const evil = '<img src=x onerror=alert(1)>';
  const A = C.prepAegis({
    tabs: ['HCs'], keys: { Perks: { S: 'best', TOOLONG: 'x' } },
    w: [{ n: 'Kindled Orchid', tab: 0, t: 'S', r: 1, of: 68, rec: { b: ['Fluted Barrel', 7], p1: ['Repulsor Brace', 'Shoot to Loot'], o: 'not a list' }, note: evil, x: { Shield: '47', bad: 'x' }, extra: 'dropped' }, 'junk'],
    wh: { 123: 0, abc: 0, 456: 9 },
    x: [{ n: 'Gjallarhorn', t: 'S', roam: '✔', dps: '<b>', tags: ['DPS', { a: 1 }] }], xh: { 1363886209: 0 },
    xa: { swarmers: { n: 'Swarmers', t: 'F', dps: '✖', off: '<i>', u: evil }, wrongkey: { n: 'Other', t: 'S' }, cerberus: { n: 'Cerberus', t: 'Z' } },
    p: { kindledorchid: { n: 'Not matching key', t: 'S' }, repulsorbrace: { n: 'Repulsor Brace', t: 'S', ef: 'x'.repeat(5000) }, killclip: { n: 'Kill Clip', t: 'Z' } },
    arch: { cols: ['true RPM'], rows: [{ w: 'Hand cannon', f: ['Adaptive'], t: 'A', v: ['140', 'extra'] }, { w: '', f: [] }] },
    fr: { facetofpurpose: { n: 'Facet of Purpose', t: 'S' } }, am: { blindingjolts: [{ n: 'Blinding Jolts', t: 'S', col: 'II' }, { n: 'Other', t: 'S' }] }, sb: '__proto__',
  });
  assert.strictEqual(A.w.length, 1);
  assert.deepStrictEqual(A.w[0].rec.b, ['Fluted Barrel']);
  assert.deepStrictEqual(A.w[0].rec.o, []);
  assert.deepStrictEqual(A.w[0].x, { Shield: '47' });
  assert.ok(!('extra' in A.w[0]));
  assert.strictEqual(A.w[0].note, evil, 'kept as plain text; the page escapes it');
  assert.deepStrictEqual([...A.wh.keys()], ['123']);
  assert.deepStrictEqual([...A.xa.keys()], ['swarmers']); assert.strictEqual(A.xa.get('swarmers').off, '', 'only his marks'); assert.strictEqual(A.xa.get('swarmers').u, evil, 'plain text; the page escapes it');
  assert.strictEqual(A.x[0].roam, '✔'); assert.strictEqual(A.x[0].dps, '', 'only Aegis’s four marks');
  assert.deepStrictEqual(A.x[0].tags, ['DPS']);
  assert.deepStrictEqual([...A.p.keys()], ['repulsorbrace'], 'key must equal norm(name), tier must be S-F');
  assert.strictEqual(A.p.get('repulsorbrace').ef.length, 600);
  assert.strictEqual(A.arch.rows.length, 1); assert.deepStrictEqual(A.arch.rows[0].v, ['140']);
  assert.strictEqual(A.am.get('blindingjolts').length, 1);
  assert.deepStrictEqual(A.keys.Perks, { S: 'best' });
  assert.strictEqual(A.sb.size, 0);
  assert.strictEqual(C.prepAegis(null).w.length, 0);
});
t('aegisArch: Bungie type + frame + ammo find Aegis’s archetype rows', () => {
  const A = C.prepAegis({ arch: { cols: [], rows: [{ w: 'Grenade launcher - drum', f: ['Rapid-Fire', 'Spike Grenades'], t: 'C' }, { w: 'Grenade launcher - breech', f: ['Wave'], t: 'B' }, { w: 'SMG', f: ['Lightweight'], t: 'C' }, { w: 'Bow', f: ['Precision'], t: 'B' }] } });
  assert.strictEqual(C.aegisArch(A, 'Grenade Launcher', 'Rapid-Fire Frame', 'Heavy')[0].t, 'C');
  assert.strictEqual(C.aegisArch(A, 'Grenade Launcher', 'Rapid-Fire Frame', 'Special').length, 0);
  assert.strictEqual(C.aegisArch(A, 'Grenade Launcher', 'Wave Frame', 'Special')[0].t, 'B');
  assert.strictEqual(C.aegisArch(A, 'Submachine Gun', 'Lightweight Frame', 'Primary')[0].t, 'C');
  assert.strictEqual(C.aegisArch(A, 'Combat Bow', 'Precision Frame', 'Primary')[0].t, 'B');
  assert.deepStrictEqual(C.aegisArch(A, '', 'x'), []);
});
t('data/aegis.json: validates without losses and covers every tab Ghost reads', () => {
  const f = path.join(__dirname, '../data/aegis.json'); const raw = JSON.parse(fs.readFileSync(f, 'utf8'));
  const A = C.prepAegis(raw);
  assert.strictEqual(A.w.length, raw.w.length); assert.strictEqual(A.wh.size, Object.keys(raw.wh).length);
  assert.strictEqual(A.x.length, raw.x.length); assert.strictEqual(A.p.size, Object.keys(raw.p).length);
  assert.strictEqual(A.fr.size, Object.keys(raw.fr).length); assert.strictEqual(A.asp.size, Object.keys(raw.asp).length);
  assert.strictEqual(A.xa.size, Object.keys(raw.xa).length); assert.ok(A.xa.size > 130 && [...A.xa.values()].every(x => x.dps && x.off && x.def && x.uti && /^[HTW]$/.test(x.cls)));
  assert.strictEqual(A.sb.size, Object.keys(raw.sb).length); assert.strictEqual(A.am.size, Object.keys(raw.am).length);
  assert.ok(A.w.length > 600 && A.x.length > 100 && A.p.size > 250 && A.arch.rows.length > 80 && A.fr.size > 80 && A.asp.size > 50 && A.sb.size > 100 && A.am.size > 100);
  assert.ok(A.w.every(w => w.tabName && w.t));
  assert.ok(fs.statSync(f).size < 1.5 * 1048576);
});

t('a weapon missing traits is marked down for them; exotics are not', () => {
  const RT = C.prepGhostRatings(JSON.parse(fs.readFileSync(path.join(__dirname, '../data/ratings.json'), 'utf8')));
  const mk = (rarity, perks) => { const it = { id: '1', hash: '1', kind: 'weapon', name: 'X', rarity, type: 'Auto Rifle', frame: 'Rapid-Fire Frame', stats: {}, base: {}, perks: perks.map(n => ({ n, s: true })) }; C.rateGhost(it, JSON.parse(fs.readFileSync(path.join(__dirname, '../data/defs.json'), 'utf8')), RT, null); return it; };
  const bare = mk('Common', ['Rapid-Fire Frame', 'Arrowhead Brake']); assert.strictEqual(bare.why.perks.e.miss, 2); assert.ok(bare.rating < 45, 'rated ' + bare.rating);
  assert.strictEqual(mk('Exotic', ['Rapid-Fire Frame', 'Arrowhead Brake']).why.perks.e.miss, 0);
  assert.strictEqual(mk('Legendary', ['Rapid-Fire Frame', 'Arrowhead Brake', 'Accurized Rounds', 'Outlaw', 'Rampage']).why.perks.e.miss, 0);
});
t('rank and is:outclassed compare a weapon with the rest of the vault', () => {
  const w = (id, name, rating, rarity = 'Legendary') => ({ id, name, kind: 'weapon', rarity, rating, type: '', category: '', perks: [], stats: {}, notes: '' });
  const V = [w('1', 'A', 90), w('2', 'A', 60), w('3', 'B', 70), w('4', 'C', 50), w('5', 'D', 99, 'Exotic'), w('6', 'E', null)], x = C.buildCtx(V, null, null);
  const q = s => [...C.runQuery(C.parseQuery(s), V, x).keys()].join('');
  assert.strictEqual(q('rank>=75'), '1'); assert.strictEqual(q('rank<25 is:legendary'), '4'); assert.strictEqual(q('is:outclassed'), '2');
  assert.strictEqual(q('is:outclassed or rank<25'), '245'); assert.strictEqual(q('rating<1'), '');
});
t('search: brackets group, nest and negate; loose brackets are harmless', () => {
  const w = (id, element, type) => ({ id, name: 'N' + id, kind: 'weapon', rarity: 'Legendary', element, type, category: '', perks: [], stats: {}, notes: '', source: '', set: '', frame: '' });
  const V = [w('1', 'Solar', 'Hand Cannon'), w('2', 'Arc', 'Hand Cannon'), w('3', 'Void', 'Hand Cannon'), w('4', 'Solar', 'Sword')], x = C.buildCtx(V, null, null);
  const q = s => [...C.runQuery(C.parseQuery(s), V, x).keys()].join('');
  assert.strictEqual(q('(is:solar or is:arc) is:handcannon'), '12'); assert.strictEqual(q('is:handcannon -(is:solar or is:arc)'), '3'); assert.strictEqual(q('not:(is:solar or is:arc)'), '3');
  assert.strictEqual(q('((is:solar or (is:arc)) is:handcannon)'), '12'); assert.strictEqual(q('is:sword (is:solar'), '4'); assert.strictEqual(q('() is:sword ()'), '4'); assert.strictEqual(q('('.repeat(5000) + 'is:sword' + ')'.repeat(5000)), '4');
  assert.deepStrictEqual(C.parseQuery('name:Jury(Adept)').groups[0][0].val, 'Jury(Adept)'); assert.strictEqual(C.parseQuery('(is:arc sort:power)').sort, 'power');
  for (const s of ['group:x', '-group:x', '(group:x)', '(:x', 'groups:x', '__proto__:x', 'constructor:x']) { q(s); C.queryIssues(C.parseQuery(s), V); } assert.strictEqual(q('group:x'), '');
});
t('search: a term that can never match is named, with the closest real one', () => {
  const V = [{ id: '1', name: 'Nyx: Dawn', kind: 'weapon', type: 'Sword', category: '', perks: [], stats: { Range: 5 } }];
  const q = s => C.queryIssues(C.parseQuery(s), V).map(x => x.term + '>' + x.hint).join();
  assert.strictEqual(q('is:solr'), 'is:solr>is:solar'); assert.strictEqual(q('elment:arc'), 'elment:arc>element:arc'); assert.strictEqual(q('stat:rnage>50'), 'stat:rnage>50>stat:range>50'); assert.strictEqual(q('-(is:blahblah)'), 'is:blahblah>');
  for (const s of ['is:', 'is:glaive', 'is:smg', 'perk:zzz', 'nyx:dawn', 'stat:range>=5', 'power:>=550', 'rank<25', 'tag:none', 'is:outclassed', 'exactset:x', 'just words']) assert.strictEqual(q(s), '', s);
});

t('the main score follows what you rate for: PvE, PvP or both', () => {
  const it = { pve: 90, pvp: 41 }; assert.deepStrictEqual(C.RATE_MODES.map(m => C.mainRating(it, m)), [90, 41, 66]);
  assert.strictEqual(C.mainRating({ pve: null, pvp: 41 }, 'pve') ?? null, null, 'no PvE score: unrated for PvE'); assert.strictEqual(C.mainRating({ pve: null, pvp: 41 }, 'both'), 41);
  assert.strictEqual(C.buildRating({ pve: 90, pvp: 10, rating: 10 }), 90, 'builds always use PvE');
});

console.log(`${n - failed}/${n} ratings tests passed`);
if (failed) process.exit(1);
