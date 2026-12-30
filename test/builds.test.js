// Build maker: keyword roles, interactions, limits and stats (node test/builds.test.js)
const C = require('../src/core.js'), fs = require('fs'), assert = require('assert');
const D = JSON.parse(fs.readFileSync(__dirname + '/../data/defs.json', 'utf8'));
let n = 0; const t = (name, f) => { f(); n++; console.log('ok', name); };
const roles = text => Object.fromEntries(Object.entries(C.synTags([['Bungie', text]])).map(([k, v]) => [k, Object.keys(v).sort().join('')]));

t('keyword roles: produce / use / mention', () => {
  assert.deepStrictEqual(roles('Powered melee attacks against combatants make you and nearby allies radiant.'), { radiant: 'p' });
  assert.deepStrictEqual(roles('While radiant, your weapons deal more damage.'), { radiant: 'u' });
  assert.deepStrictEqual(roles('Defeating scorched targets grants melee energy.'), { scorch: 'u', meleeenergy: 'p' });
  assert.deepStrictEqual(roles('A grenade that continuously damages and scorches targets trapped inside.'), { scorch: 'p' });
  assert.deepStrictEqual(roles('Your class ability recharges faster when you scorch targets.'), { scorch: 'u' });
  assert.deepStrictEqual(roles('Defeating a target spreads scorch to those nearby.'), { scorch: 'p' });
  assert.deepStrictEqual(roles('Precision final blows cause nearby targets to become severed.'), { sever: 'p' });
  assert.deepStrictEqual(roles('Targets damaged by the mortar are scorched.'), { scorch: 'p' });
  assert.deepStrictEqual(roles('Damage against jolted targets is increased.'), { jolt: 'u' });
  assert.deepStrictEqual(roles('Rapid final blows create an Orb of Power.'), { orb: 'p' });
  assert.deepStrictEqual(roles('Picking up an Orb of Power grants Armor Charge.'), { orb: 'u', armorcharge: 'p' });
});
t('word forms and false friends', () => {
  assert.deepStrictEqual(roles('Freezing a target makes it frozen.'), { freeze: 'p' });
  assert.ok(!('restoration' in roles('Weapon kills restore 10 HP.')), 'restore is not Restoration');
  assert.ok(!('slow' in roles('Slowly regenerates.')), 'slowly is not slow');
});
t('negated sentences are never claimed', () => {
  assert.deepStrictEqual(roles('This does not apply scorch to targets.'), {});
  assert.deepStrictEqual(roles('Cannot jolt combatants.'), {});
});
t('every keyword is element-tagged or generic, with a label', () => {
  for (const s of C.SYN) { assert.ok(s.l && s.re instanceof RegExp); assert.ok(['solar', 'arc', 'void', 'stasis', 'strand', 'prism', ''].includes(s.el), s.k); }
});

const sc = D.sub.warlock.solar; const h = (k, nm) => sc.s[k].find(x => x.n === nm).h;
t('limits: 2 aspects, fragments up to aspect slots, 3 mods a slot, unknown hashes dropped', () => {
  const b = C.normBuild({ cls: 'warlock', el: 'solar', sub: { super: 123, aspects: [h('aspects', 'Hellion'), h('aspects', 'Touch of Flame'), h('aspects', 'Heat Rises')], fragments: sc.s.fragments.map(f => f.h) }, mods: { head: ['a', 'b', 'c', 'd'] } }, D);
  assert.strictEqual(b.sub.super, undefined);
  assert.strictEqual(b.sub.aspects.length, 2);
  assert.strictEqual(C.fragSlots(b, D), 4);   // Hellion 2 + Touch of Flame 2 (Bungie energyCapacity)
  assert.strictEqual(b.sub.fragments.length, 4);
  // unknown mod names fit no socket; a default piece has 1 general + 3 helmet sockets
  assert.deepStrictEqual(b.mods.head, [null, null, null, null]);
  const g = D.am.general[0][0], hm = D.am.head[0][0], am = D.am.arms[0][0];
  // mods land in sockets of their kind only (general -> socket 0, helmet mods -> 1-3, an arms mod is dropped); a mod that already fits its socket stays there
  assert.deepStrictEqual(C.normBuild({ cls: 'warlock', el: 'solar', mods: { head: [hm, g, am, hm] } }, D).mods.head, [g, hm, null, hm]);
  assert.ok(C.modsFor('head', D, 's').every(x => !D.am.arms.some(y => y[0] === x[0]) || D.am.head.some(y => y[0] === x[0])), 'helmet sockets list helmet mods only');
});
// curated engine, on a fixed fixture (the user's case: Child of the Old Gods with Empowering Rift + Briarbinds)
const IXF = {
  t: { voidsoul: { l: 'Void Soul', kind: 'object', el: 'void' }, weaken: { l: 'Weaken', kind: 'debuff', el: 'void' }, grenadeenergy: { l: 'Grenade energy', kind: 'energy' }, meleeenergy: { l: 'Melee energy', kind: 'energy' }, healing: { l: 'Healing', kind: 'buff' }, rift: { l: 'Rift', kind: 'ability' }, grenade: { l: 'Grenade ability', kind: 'ability' }, classability: { l: 'Class ability', kind: 'ability' }, melee: { l: 'Melee', kind: 'ability' }, super: { l: 'Super', kind: 'ability' }, movement: { l: 'Movement', kind: 'ability' }, scorch: { l: 'Scorch', kind: 'debuff', el: 'solar' } },
  p: {
    'sub:childoftheoldgods': [
      { do: 'creates', t: 'voidsoul', q: 'Cast your rift to create a Void Soul.', s: 'bungie' },
      { do: 'uses', t: 'rift', q: 'Cast your rift to create a Void Soul.', s: 'bungie' },
      { do: 'applies', t: 'weaken', by: 'voidsoul', q: 'doing damage and weakening them', s: 'bungie' },
      { do: 'grants', t: 'grenadeenergy', by: 'voidsoul', if: [{ slot: 'classAbility', is: ['Healing Rift'] }], q: 'x', s: 'bungie' },
      { do: 'grants', t: 'meleeenergy', by: 'voidsoul', if: [{ slot: 'classAbility', is: ['Healing Rift'] }], q: 'x', s: 'bungie' },
      { do: 'grants', t: 'healing', by: 'voidsoul', if: [{ slot: 'classAbility', is: ['Empowering Rift'] }], q: 'or health (if running Empowering Rift)', s: 'bungie' },
      { do: 'counts', t: 'voidsoul', as: 'grenade', q: 'Void Soul counts as a Grenade Ability', s: 'clarity' }],
    'xa:briarbinds': [{ do: 'modifies', t: 'voidsoul', perk: 'One with the Void', q: 'Your Void Souls have a longer duration.', s: 'bungie' }],
    'sub:echoofremnants': [{ do: 'uses', t: 'grenade', q: 'grenade', s: 'bungie' }],
    'sub:echoofleeching': [{ do: 'uses', t: 'weaken', q: 'weakened', s: 'bungie' }],
  },
  pending: ['sub:echoofundermining'],
};
const vs = D.sub.warlock.void, vh = (k, nm) => vs.s[k].find(x => x.n === nm)?.h;
const voidBuild = rift => C.normBuild({ cls: 'warlock', el: 'void', sub: { classAbility: vh('classAbility', rift), grenade: vh('grenade', 'Vortex Grenade'), aspects: [vh('aspects', 'Child of the Old Gods'), vh('aspects', 'Feed the Void')], fragments: ['Echo of Leeching', 'Echo of Undermining'].map(n => vh('fragments', n)).filter(Boolean) } }, D);
const briar = { id: '6917529000000000099', kind: 'armor', type: 'Warlock Bond', category: '', hash: '1', name: 'Briarbinds', rarity: 'Exotic', perks: [], stats: {}, base: {} };
t('curated: conditions follow the build (Empowering Rift → healing, not energy)', () => {
  const b = voidBuild('Empowering Rift');
  const P = C.buildPieces(b, D, new Map()); const ev = C.ixEval(P, IXF, D);
  const child = P.findIndex(p => p.n === 'Child of the Old Gods');
  assert.ok(ev.fx.some(f => f.i === child && f.e.t === 'healing' && f.ok), 'health with Empowering Rift');
  const off = ev.inactive.filter(f => f.i === child).map(f => f.e.t).sort();
  assert.deepStrictEqual(off, ['grenadeenergy', 'meleeenergy'], 'energy only with Healing Rift');
  assert.match(ev.inactive.find(f => f.e.t === 'grenadeenergy').why[0], /needs Healing Rift \(you have Empowering Rift\)/);
  assert.ok(!ev.links.some(l => l.t === 'grenadeenergy' || l.t === 'meleeenergy'), 'no energy interaction is claimed');
  assert.ok(ev.links.some(l => l.t === 'rift' && l.to === child), 'Child of the Old Gods uses your rift');
  const hb = C.buildPieces(voidBuild('Healing Rift'), D, new Map()); const ev2 = C.ixEval(hb, IXF, D);
  assert.ok(ev2.links.some(l => l.t === 'grenadeenergy' && hb[l.to].slot === 'grenade'), 'with Healing Rift the energy feeds your grenade');
});
t('curated: objects, counts-as and modifies link pieces (Void Soul → Briarbinds, Void Soul as a grenade)', () => {
  const b = voidBuild('Empowering Rift'); b.a = { class: { id: briar.id } };
  const P = C.buildPieces(b, D, new Map([[briar.id, briar]])); const ev = C.ixEval(P, IXF, D);
  const child = P.findIndex(p => p.n === 'Child of the Old Gods'), bb = P.findIndex(p => p.n === 'Briarbinds'), rem = P.findIndex(p => p.n === 'Echo of Remnants');
  assert.ok(ev.links.some(l => l.t === 'voidsoul' && l.from === child && l.to === bb), 'Briarbinds changes the Void Soul from Child of the Old Gods');
  if (rem >= 0) assert.ok(ev.links.some(l => l.t === 'grenade' && l.from === child && l.via), 'the Void Soul counts as a grenade for grenade effects');
  const leech = P.findIndex(p => p.n === 'Echo of Leeching');
  assert.ok(ev.links.some(l => l.t === 'weaken' && l.from === child && l.to === leech), 'Void Soul weakens; Echo of Leeching pays off on weakened targets');
  assert.ok(ev.pending.some(i => P[i].n === 'Echo of Undermining'), 'uncurated pieces are listed as pending');
  for (const l of ev.links) assert.ok(l.from !== l.to);
});
t('curated: suggestions count switched-on effects (Healing Rift turns on the energy)', () => {
  const b = voidBuild('Empowering Rift'); const P = C.buildPieces(b, D, new Map());
  const r = C.subScore(b, D, 'classAbility', vh('classAbility', 'Healing Rift'), P, IXF);
  assert.ok(r.why.some(w => w.role === 'on' && w.k === 'grenadeenergy' && w.other === 'Child of the Old Gods'));
  assert.strictEqual(C.weaponSlot({ category: 'KineticSlot' }), 'kinetic'); assert.strictEqual(C.armorSlot({ category: '', type: 'Leg Armor' }), 'legs');
});
t('curated: no data means no claims', () => {
  const P = C.buildPieces(voidBuild('Healing Rift'), D, new Map()); const ev = C.ixEval(P, null, D);
  assert.strictEqual(ev.links.length, 0); assert.strictEqual(ev.keys.length, 0);
});
t('real curated data is valid (schema, terms, conditions, quotes)', () => {
  const r = require('../tools/interactions/check.js').check();
  assert.deepStrictEqual(r.errors, [], r.errors.slice(0, 10).join('\n'));
});
t('damage sources: payoffs that need weapon damage do not link to ability-applied effects; counts-as converts', () => {
  const ix = { t: { scorch: { l: 'Scorch', kind: 'debuff', el: 'solar' }, weapon: { l: 'Weapon damage', kind: 'damage' }, melee: { l: 'Melee', kind: 'ability' }, super: { l: 'Super', kind: 'ability' }, grenade: { l: 'Grenade', kind: 'ability' }, classability: { l: 'Class ability', kind: 'ability' }, movement: { l: 'Movement', kind: 'ability' }, damageresistance: { l: 'Damage resistance', kind: 'buff' } },
    p: { 'sub:incineratorsnap': [{ do: 'applies', t: 'scorch', q: 'x', s: 'bungie' }],
         'sub:emberofsearing': [{ do: 'uses', t: 'scorch', from: ['weapon'], q: 'x', s: 'bungie' }, { do: 'grants', t: 'damageresistance', amt: 20, vs: ['combatants'], q: '20', s: 'clarity' }],
         'sub:heatrises': [{ do: 'grants', t: 'damageresistance', amt: 25, vs: ['combatants'], on: 'while airborne', q: '25', s: 'clarity' }],
         'sub:emberofsingeing': [{ do: 'uses', t: 'scorch', from: ['melee'], q: 'x', s: 'bungie' }] } };
  const b = C.normBuild({ cls: 'warlock', el: 'solar', sub: { melee: h('melee', 'Incinerator Snap'), aspects: [h('aspects', 'Heat Rises'), h('aspects', 'Touch of Flame')], fragments: [h('fragments', 'Ember of Searing'), h('fragments', 'Ember of Singeing')] } }, D);
  const P = C.buildPieces(b, D, new Map()); const ev = C.ixEval(P, ix, D, 'solar');
  const nm = i => P[i].n;
  assert.ok(!ev.links.some(l => l.t === 'scorch' && nm(l.to) === 'Ember of Searing'), 'melee-applied scorch does not satisfy a weapon-only payoff');
  assert.ok(ev.unmatched.some(u => nm(u.c.i) === 'Ember of Searing'), 'listed as a source mismatch');
  assert.ok(ev.links.some(l => l.t === 'scorch' && nm(l.from) === 'Incinerator Snap' && nm(l.to) === 'Ember of Singeing'), 'melee scorch satisfies a melee payoff');
  // DR: 20% always, 25% situational -> 1 - 0.8 * 0.75 = 40% at most
  assert.strictEqual(ev.dr.combatants.always, 20); assert.strictEqual(ev.dr.combatants.all, 40);
});
t('stats: armor + fragment + mod bonuses (Bungie investment stats)', () => {
  const arm = { id: '1', kind: 'armor', type: 'Helmet', category: 'Helmet', hash: '0', name: 'H', perks: [], stats: { Health: 30, Melee: 13 }, base: { Health: 25, Melee: 10 } };
  const b = C.normBuild({ cls: 'warlock', el: 'solar', sub: { aspects: [h('aspects', 'Hellion')], fragments: [h('fragments', 'Ember of Torches')] }, a: { head: { id: '1' } }, mods: { head: ['Grenade Mod'] } }, D);
  const s = C.buildStats(b, D, new Map([['1', arm]]));
  assert.strictEqual(s.src, 'base');
  assert.strictEqual(s.stats.Health.armor, 25);
  assert.strictEqual(s.stats.Grenade.frag, -10);      // Ember of Torches
  assert.strictEqual(s.stats.Grenade.mods, 10);       // Grenade Mod
  assert.strictEqual(s.stats.Grenade.total, 0);
  assert.ok(C.modCost('Grenade Mod', 'head', D) > 0);
});
t('DIM loadout link: subclass socket overrides, items, mods, class', () => {
  const pr = D.sub.warlock.prism, ph = (k, nm) => pr.s[k].find(x => x.n === nm).h;
  assert.ok(!C.subList(pr, 'grenade').some(g => /prism_grenade$/.test(g.c)), 'transcendence grenade is not a grenade choice');
  assert.ok(C.subList(pr, 'transcendence').some(g => /prism_grenade$/.test(g.c)), 'it shows with Transcendence');
  const b = C.normBuild({ cls: 'warlock', el: 'solar', name: 'Sun', notes: 'n', sub: { super: sc.s.super[0].h, melee: h('melee', 'Incinerator Snap'), aspects: [h('aspects', 'Touch of Flame'), h('aspects', 'Heat Rises')], fragments: [h('fragments', 'Ember of Searing'), h('fragments', 'Ember of Torches')] }, w: { energy: { id: '6917529000000000001', hash: '1399243961', name: 'x' } }, mods: { head: ['Solar Siphon'] } }, D);
  const lo = C.dimLoadout(b, D, new Map(), 'u1');
  assert.strictEqual(lo.classType, 2); assert.strictEqual(lo.name, 'Sun'); assert.strictEqual(lo.notes, 'n');
  const sub = lo.equipped[0]; assert.strictEqual(sub.hash, sc.h); assert.ok(!('id' in sub));
  const ov = sub.socketOverrides, at = i => sc.so[i];
  for (const [i, ph2] of Object.entries(ov)) { const a = Object.values(sc.s).flat().find(x => x.h === ph2); assert.ok(at(+i).split('|').includes(a.c), `${a.n} placed in a socket that takes ${a.c}`); }
  assert.strictEqual(Object.keys(ov).length, 6);
  assert.deepStrictEqual(lo.equipped[1], { id: '6917529000000000001', hash: 1399243961 });
  assert.strictEqual(lo.parameters.mods.length, 1); assert.ok(Number.isInteger(lo.parameters.mods[0]));
  const url = C.dimLink(lo); assert.ok(url.startsWith('https://app.destinyitemmanager.com/loadouts?loadout='));
  assert.deepStrictEqual(JSON.parse(new URL(url).searchParams.get('loadout')), lo);
});
t('equip build: subclass plan keeps what is in place, clears unwanted fragments first, then aspects, abilities, new fragments', () => {
  const AD = JSON.parse(fs.readFileSync(__dirname + '/../data/api-defs.json', 'utf8'));
  const sc = D.sub.warlock.solar, init = AD.c[sc.h];
  assert.ok(Array.isArray(init) && init.length === sc.so.length, 'api-defs has the Dawnblade empty plugs');
  // on the character: Daybreak, Healing Rift, Heat Rises + Hellion, fragments Torches / Char / Tempering / Combustion
  const plugs = init.slice(); plugs[5] = 83039194; plugs[6] = 83039192; plugs[7] = 362132288; plugs[8] = 362132291; plugs[9] = 362132290; plugs[10] = 362132289;
  const b = { cls: 'warlock', el: 'solar', sub: { super: 2274196884, classAbility: 2979486802, aspects: [83039192, 83039193], fragments: [362132289, 362132288, 362132291] }, w: {}, a: {}, mods: {} };
  const plan = C.subclassPlan(b, D, { plugs }, init);
  assert.deepStrictEqual(plan.map(x => [x.si, x.h]), [[9, init[9]], [5, 83039193], [2, 2274196884], [0, 2979486802]]);
  assert.match(plan[0].label, /Remove fragment Ember of Tempering/); assert.match(plan[1].label, /Aspect: Touch of Flame/);
  // nothing to do when it already matches; new fragments go into open sockets
  const after = plugs.slice(); for (const x of plan) after[x.si] = x.h;
  assert.deepStrictEqual(C.subclassPlan(b, D, { plugs: after }, init), []);
  const b2 = { ...b, sub: { ...b.sub, fragments: [...b.sub.fragments, 362132290] } };
  assert.deepStrictEqual(C.subclassPlan(b2, D, { plugs: after }, init).map(x => [x.si, x.h]), [[9, 362132290]]);
  // Bungie profile -> subclass instances with their plugs
  const resp = { characters: { data: { '2305843009300000001': { classType: 2 } } },
    characterEquipment: { data: { '2305843009300000001': { items: [{ itemHash: sc.h, itemInstanceId: '6917529000000000009' }] } } },
    itemComponents: { sockets: { data: { '6917529000000000009': { sockets: plugs.map(h => ({ plugHash: h })) } } } } };
  const r = C.apiToItems(resp, AD);
  assert.deepStrictEqual(r.subs, [{ id: '6917529000000000009', hash: sc.h, cid: '2305843009300000001', eq: true, plugs }]);
  assert.strictEqual(r.weapons.length + r.armor.length, 0);
});
t('equip build: the artifact plan keeps perks in place, never holds a perk twice, and respects tiers', () => {
  const AD = JSON.parse(fs.readFileSync(__dirname + '/../data/api-defs.json', 'utf8')), artp = JSON.parse(fs.readFileSync(__dirname + '/../data/interactions/artifacts.json', 'utf8'));
  for (const a of artp) assert.ok(AD.a[a.h]?.length > Math.max(...a.s.map(x => x[0])) && a.s.every(([i]) => AD.a[a.h][i]), a.n + ' has an empty plug for every perk socket');
  const D2 = { ...D, artp }, a = artp.find(x => x.n === 'Tablet of Ruin'), init = AD.a[a.h], h = n => a.p.find(p => p[1] === n)[0], tier = x => a.p.find(p => p[0] === x)?.[2] || 0;
  const want = ['Dielectric', 'Volatile Marksman', 'Maligned Harvest', 'Flashover', 'Horde Shuttle', 'Heavy Ordnance Regeneration', 'Particle Reconstruction'].map(h), b = { artA: a.h, art: want };
  // run the plan like Bungie would: refuse a perk already slotted elsewhere or above the socket's tier
  const run = (plugs, bb = b) => { const plan = C.artifactPlan(bb, D2, { plugs }, init), cur = plugs.slice(); for (const x of plan) { if (x.n) { assert.ok(!cur.includes(x.h), 'perk twice: ' + x.n); assert.ok(tier(x.h) <= a.s.find(s => s[0] === x.si)[1], 'tier'); } cur[x.si] = x.h; } return { plan, cur }; };
  const done = c => assert.deepStrictEqual(c.slice(0, 7).sort(), want.slice().sort());
  let r = run(init); done(r.cur); assert.strictEqual(r.plan.length, 7, 'empty artifact: one step per perk');
  assert.deepStrictEqual(C.artifactPlan(b, D2, { plugs: r.cur }, init), [], 'already set: nothing to send');
  r = run([h('Dielectric'), h('Hold the Line'), h('No Bell'), h('Flashover'), h('Horde Shuttle'), h('To Shreds'), h('Particle Reconstruction'), 0]); done(r.cur);
  assert.deepStrictEqual(r.plan.map(x => [x.si, x.was, x.n]).sort(), [[1, 'Hold the Line', 'Volatile Marksman'], [2, 'No Bell', 'Maligned Harvest'], [5, 'To Shreds', 'Heavy Ordnance Regeneration']]);
  // low-tier perks sitting in the high slots have to move down, each leaving its old socket first
  r = run([h('Hold the Line'), h('Photonic Flare'), h('Maligned Harvest'), h('Dielectric'), h('Flashover'), h('Volatile Marksman'), h('Horde Shuttle'), 0]); done(r.cur);
  // fewer perks than slots: the other sockets keep what they hold; no artifact or an unknown one: no plan
  r = run([h('Hold the Line'), h('Dielectric'), 0, 0, 0, h('To Shreds'), 0, 0], { artA: a.h, art: [h('Dielectric')] }); assert.deepStrictEqual(r.plan, []);
  assert.strictEqual(C.artifactPlan({ art: [] }, D2, { plugs: init }, init), null);
});
t('builds from two open windows merge: one-sided changes win, then the newest; deletions hold', () => {
  const m = (base, mine, theirs) => C.mergeBuilds(new Map(base.map(b => [b.id, JSON.stringify(b)])), mine, theirs), A = (v, updated = 1) => ({ id: 'a', v, updated }), B = { id: 'b', v: 1, updated: 1 };
  assert.deepStrictEqual(m([A(1), B], [A(1), B], [A(2, 5), B]), [A(2, 5), B], 'an older window takes the newer pick');
  assert.deepStrictEqual(m([A(1), B], [A(3, 9), B], [A(1), B]), [A(3, 9), B], 'an edit here stays');
  assert.deepStrictEqual(m([A(1)], [A(3, 9)], [A(2, 5)]), [A(3, 9)]); assert.deepStrictEqual(m([A(1)], [A(3, 4)], [A(2, 5)]), [A(2, 5)]);
  assert.deepStrictEqual(m([A(1), B], [A(1)], [A(1), B]), [A(1)], 'deleted here'); assert.deepStrictEqual(m([A(1), B], [A(1), B], [A(1)]), [A(1)], 'deleted there');
  assert.deepStrictEqual(m([A(1)], [A(1), B], [A(1)]), [A(1), B], 'new here'); assert.deepStrictEqual(m([A(1)], [A(1)], [A(1), B]), [A(1), B], 'new there');
});
t('exotic class items have no artifice socket (Bungie lists a hidden locked one)', () => {
  const d = { ...D, sock: JSON.parse(fs.readFileSync(__dirname + '/../data/sockets.json', 'utf8')) }, hash = '2273643087';
  assert.deepStrictEqual(C.modLayout(hash, d, 5).map(x => x[1]), ['g', 's', 's', 's', 't']);
  assert.ok(Object.values(d.sock.a).some(i => d.sock.lay[i].some(x => x[1] === 'a')), 'real artifice armor keeps its socket');
  assert.ok(!d.sock.m.a.some(x => /locked|upgrade/i.test(x[0])), 'only real artifice mods are offered');
  const b = C.normBuild({ cls: 'warlock', el: 'prism', a: { class: { id: '1', hash } }, mods: { class: [null, null, null, null, null, 'Melee Forged'] } }, d);
  assert.ok(!b.mods.class.includes('Melee Forged'), 'a saved artifice mod drops');
});
t('artifact perks, set bonuses, natural states and damage-source rules', () => {
  // one artifact, 7 slots: 2 tier-1, 3 tier 1-2, 2 any tier
  const art = { h: 9, n: 'Art', d: '', i: '', p: [[1, 'A', 1, 'x', ''], [2, 'B', 1, '', ''], [3, 'C', 1, '', ''], [4, 'D', 2, '', ''], [5, 'E', 2, '', ''], [6, 'F', 2, '', ''], [7, 'G', 3, '', ''], [8, 'H', 3, '', ''], [10, 'I', 3, '', ''], [11, 'J', 1, '', '']] };
  const d = { ...D, artp: [art] };
  assert.deepStrictEqual(C.artValid([7, 8, 10, 99, 7], art), [7, 8], 'two tier-3 perks at most, unknown and duplicate hashes drop');
  assert.deepStrictEqual(C.artValid([4, 5, 6, 7, 8], art), [4, 5, 6, 7, 8], 'five slots take tier 2-3');
  assert.deepStrictEqual(C.artValid([4, 5, 6, 7, 8, 1, 2, 3], art), [4, 5, 6, 7, 8, 1, 2], 'seven perks at most');
  assert.deepStrictEqual(C.artValid([4, 5, 6, 7, 8, 9], art).length, 5);
  const b = { cls: 'warlock', el: 'arc', sub: { aspects: [], fragments: [] }, w: {}, a: {}, mods: {}, artA: 9, art: [1, 7] };
  const pcs = C.buildPieces(C.normBuild(b, d), d, new Map());
  assert.deepStrictEqual(pcs.filter(p => p.g === 'artifact').map(p => p.n), ['A', 'G']);
  assert.deepStrictEqual(C.normBuild({ ...b, artA: 5 }, d).art, [], 'perks of another artifact drop');
  assert.deepStrictEqual(C.ixIds({ g: 'artifact', n: 'Elemental Siphon' }), ['art:elementalsiphon']);
  assert.deepStrictEqual(C.ixIds({ g: 'armor', slot: 'set', n: "Stack 'Em Up" }), ['set:stackemup']);
  // natural states are never missing; Amplified is intrinsic to Arc only
  const ix = { t: { airborne: { kind: 'state', nat: true }, amplified: { kind: 'buff', nat: 'arc' } }, p: { 'mod:x': [{ do: 'uses', t: 'airborne' }, { do: 'uses', t: 'amplified' }] } };
  const gaps = el => C.ixEval([{ g: 'mod', n: 'X' }], ix, D, el).gaps.map(g => g.e.t);
  assert.deepStrictEqual(gaps('arc'), []);
  assert.deepStrictEqual(gaps('void'), ['amplified']);
  // a payoff on the damage term itself links to any piece that provides that term
  const ix2 = { t: { poweredmelee: { kind: 'ability' } }, p: { 'sub:howl': [{ do: 'creates', t: 'poweredmelee' }], 'mod:y': [{ do: 'uses', t: 'poweredmelee', from: ['poweredmelee'] }] } };
  const r = C.ixEval([{ g: 'subclass', slot: 'aspects', n: 'Howl' }, { g: 'mod', n: 'Y' }], ix2, D, 'stasis');
  assert.strictEqual(r.links.length, 1); assert.strictEqual(r.unmatched.length, 0);
});
t('exotic class items only count the Spirits this copy rolled (real data)', () => {
  const ix = { t: JSON.parse(fs.readFileSync(__dirname + '/../data/interactions/glossary.json', 'utf8')).terms, p: {} };
  for (const c of ['hunter', 'titan', 'warlock']) for (const r of JSON.parse(fs.readFileSync(`${__dirname}/../data/interactions/pieces/exotic-armor-${c}.json`, 'utf8'))) ix.p[r.id] = r.fx;
  const item = (name, ...sp) => ({ g: 'armor', slot: 'class', n: name, it: { name, kind: 'armor', rarity: 'Exotic', perks: sp.map(([n, s = 1]) => ({ n: 'Spirit of ' + n, s })) } });
  const run = pc => { const ev = C.ixEval([pc], ix, D, 'prism'); return { perks: [...new Set(ev.fx.map(f => f.e.perk))].sort(), gaps: ev.gaps.map(g => g.e.t) }; };
  // Taro's report: a Necrotic + Claw Solipsism listed the Swarm's Tangle under Missing
  assert.deepStrictEqual(run(item('Solipsism', ['the Necrotic'], ['the Claw'])), { perks: ['Spirit of the Necrotic'], gaps: [] });
  assert.deepStrictEqual(run(item('Solipsism', ['the Necrotic'], ['the Swarm'])), { perks: ['Spirit of the Necrotic', 'Spirit of the Swarm'], gaps: ['tangle'] });
  assert.deepStrictEqual(run(item('Solipsism', ['the Claw'], ['the Swarm', 0])).perks, [], 'a Spirit that is not on the copy does not count');
  assert.deepStrictEqual(run(item('Stoicism', ['Contact'], ['the Bear'])).perks, ['Spirit of Contact']);
  assert.deepStrictEqual(run(item('Relativism', ['the Dragon'], ['the Coyote'])).perks, ['Spirit of the Dragon']);
  // every effect of the three class items names a Spirit the game has, or it could never count
  for (const id of ['xa:solipsism', 'xa:stoicism', 'xa:relativism']) for (const e of ix.p[id]) assert.ok(/^Spirit of /.test(e.perk) && D.pi[C.norm(e.perk)], `${id}: ${e.perk}`);
});
t('healing yourself vs healing allies (real data): Devour does not feed Speaker\'s Sight, a Healing Grenade does', () => {
  const R = require('../tools/interactions/check.js'); const fs2 = require('fs'), path2 = require('path');
  const dir = path2.join(__dirname, '../data/interactions'); const ix = { t: {}, p: {} };
  for (const f of ['glossary.json', ...fs2.readdirSync(path2.join(dir, 'glossary')).map(f => 'glossary/' + f)]) Object.assign(ix.t, JSON.parse(fs2.readFileSync(path2.join(dir, f), 'utf8')).terms);
  for (const f of fs2.readdirSync(path2.join(dir, 'pieces'))) for (const r of JSON.parse(fs2.readFileSync(path2.join(dir, 'pieces', f), 'utf8'))) if (r.id !== '_skipped') ix.p[r.id] = r.fx;
  const links = pcs => C.ixEval(pcs, ix, D, 'void').links.map(l => `${pcs[l.from].n}>${pcs[l.to].n}:${l.t}`);
  const ss = { g: 'armor', n: "Speaker's Sight", it: { name: "Speaker's Sight", kind: 'armor', rarity: 'Exotic' } };
  const a = links([{ g: 'subclass', slot: 'aspects', n: 'Feed the Void' }, ss]);
  assert.ok(!a.some(l => /^Feed the Void>Speaker's Sight:heal/.test(l)), 'Devour (self heal) must not count as healing allies: ' + a.join(', '));
  const b = links([{ g: 'subclass', slot: 'grenade', n: 'Healing Grenade' }, ss]);
  assert.ok(b.some(l => /^Healing Grenade>Speaker's Sight:healallies$/.test(l)), 'Healing Grenade heals allies: ' + b.join(', '));
  assert.deepStrictEqual(ix.t.orbofpower.also, ['resource'], 'Orbs of Power also show under Resources');
});
t('weapon perk columns come from Bungie sockets (CSV flat list); armor sockets per piece', () => {
  const d = { ...D, sock: JSON.parse(fs.readFileSync(__dirname + '/../data/sockets.json', 'utf8')) };
  const r = C.parseDimCsv(fs.readFileSync(__dirname + '/fixtures/sample-weapons.csv', 'utf8'), 'weapon'); const items = r.items || r; C.applyDefs(items, d);
  const reed = items.find(i => i.name === "Reed's Regret" && i.perks.some(p => p.n === 'Clown Cartridge'));
  const cols = C.sockets(reed, d).cols.map(c => c.perks.map(p => p.n));
  // the DIM row lists Triple Tap*, Clown Cartridge, Firing Line*: Clown Cartridge is a Trait 1 option in Bungie's data
  assert.ok(cols.some(c => c.includes('Triple Tap') && c.includes('Clown Cartridge')), JSON.stringify(cols));
  assert.ok(cols.some(c => c.length === 1 && c[0] === 'Firing Line'), JSON.stringify(cols));
  // API items: grouped by socket index
  const api = { kind: 'weapon', name: 'X', hash: '0', perks: [{ n: 'Triple Tap', s: 1, si: 3 }, { n: 'Firing Line', s: 1, si: 4 }, { n: 'Clown Cartridge', s: 0, si: 3 }] };
  assert.deepStrictEqual(C.sockets(api, D).cols.map(c => c.perks.map(p => p.n)), [['Triple Tap', 'Clown Cartridge'], ['Firing Line']]);
  // a Techsec Hood has a general socket, 3 helmet sockets and a tuning socket
  const th = Object.entries(d.sock.a).find(([h]) => h === '2082858804');
  assert.deepStrictEqual(C.modLayout('2082858804', d).map(x => x[1]), ['g', 's', 's', 's', 't'], JSON.stringify(th));
});
t('exotic catalyst effects only count when the catalyst is applied', () => {
  assert.ok(D.cata?.blacktaloncatalyst, 'defs.cata has Black Talon Catalyst');
  const ix = { t: { weaken: { l: 'Weaken', kind: 'debuff' } }, p: { 'mod:w': [{ do: 'applies', t: 'weaken' }], 'xw:blacktalon': [{ do: 'uses', t: 'weaken', perk: 'Black Talon Catalyst', pay: 'more damage' }] } };
  const bt = perks => ({ g: 'weapon', n: 'Black Talon', it: { kind: 'weapon', name: 'Black Talon', rarity: 'Exotic', hash: Object.keys(D.wc).find(h => D.wc[h] === 'Black Talon Catalyst') || '0', element: 'Void', type: 'Sword', ammo: 'Heavy', perks } });
  const run = perks => C.ixEval([{ g: 'mod', n: 'W' }, bt(perks)], ix, D, 'void');
  const on = run([{ n: 'Black Talon Catalyst', s: 1 }]); const off = run([]);
  assert.strictEqual(on.links.filter(l => l.t === 'weaken').length, 1);
  assert.strictEqual(off.links.filter(l => l.t === 'weaken').length, 0);
  assert.ok(off.inactive.some(f => f.why.some(w => /Black Talon Catalyst applied/.test(w))), 'listed as Not active: needs the catalyst');
});
t('Armor 3.0: archetypes, masterwork on the 3 lowest stats, legacy +2, Balanced Tuning, tuning on Tier 5 only, mods counted once', () => {
  const d = { ...D, sock: JSON.parse(fs.readFileSync(__dirname + '/../data/sockets.json', 'utf8')) };
  assert.deepStrictEqual(C.archetypeOf('Bulwark', d), { n: 'Bulwark', pri: 'Health', sec: 'Class' });
  assert.deepStrictEqual(C.archetypeOf('Skirmisher', d), { n: 'Skirmisher', pri: 'Melee', sec: 'Weapons' });
  const S6 = o => Object.fromEntries(C.ARMOR3.map(k => [k, o[k] || 0]));
  const hood = '2082858804';   // Techsec Hood: general + 3 helmet + tuning sockets
  // Tier 5, Gunner 30/25/20, masterwork 5 -> +5 on the three 0 stats; a +Weapons/-Health tuning mod on it
  const base = S6({ Weapons: 30, Grenade: 25, Super: 20 });
  const cur = S6({ Weapons: 35, Grenade: 25, Super: 20, Health: 0, Class: 5, Melee: 5 });
  const it = { kind: 'armor', name: 'T5', hash: hood, tier: 5, frame: 'Gunner', tertiary: 'Super', tuning: 'Weapons', base, stats: cur, perks: [{ n: '+Weapons / -Health', s: 1 }] };
  const pt = C.armorParts(it, d, 'head');
  assert.strictEqual(pt.gen3, true); assert.deepStrictEqual(pt.low, ['Health', 'Class', 'Melee']); assert.strictEqual(pt.mwLevel, 5);
  assert.deepStrictEqual(pt.mw, S6({ Health: 5, Class: 5, Melee: 5 }), 'masterwork credited to the 3 lowest only');
  const st = C.buildStats({ cls: 'warlock', el: 'solar', sub: {}, a: { head: { id: '1', hash: hood } }, mods: { head: [] } }, d, new Map([['1', it]]));
  assert.strictEqual(st.stats.Weapons.tune, 5); assert.strictEqual(st.stats.Health.tune, -5);
  assert.strictEqual(st.stats.Weapons.total, 35); assert.strictEqual(st.stats.Health.total, 0, 'the mod already on the piece is not counted twice');
  // Balanced Tuning: +1 to the three lowest base stats
  const st2 = C.buildStats({ cls: 'warlock', el: 'solar', sub: {}, a: { head: { id: '1', hash: hood } }, mods: { head: [null, null, null, null, 'Balanced Tuning'] } }, d, new Map([['1', it]]));
  assert.deepStrictEqual(C.ARMOR3.map(k => st2.stats[k].tune), C.ARMOR3.map(k => ['Health', 'Class', 'Melee'].includes(k) ? 1 : 0));
  // tuning socket only on Tier 5
  assert.ok(C.modLayout(hood, d, 5).some(x => x[1] === 't')); assert.ok(!C.modLayout(hood, d, 4).some(x => x[1] === 't'));
  // legacy armor (no tier, six stats): masterwork +2 to every stat
  const leg = { kind: 'armor', name: 'Old', hash: '0', tier: null, frame: 'Paragon', base: S6({ Weapons: 10, Health: 10, Class: 10, Grenade: 20, Super: 10, Melee: 5 }), stats: S6({ Weapons: 12, Health: 12, Class: 12, Grenade: 22, Super: 12, Melee: 7 }), perks: [] };
  const lp = C.armorParts(leg, d, 'head'); assert.strictEqual(lp.gen3, false); assert.deepStrictEqual(Object.values(lp.mw), [2, 2, 2, 2, 2, 2]);
});
t('engine: charged melee is powered melee, weapons stun Champions, "any of" payoffs are not missing once one links', () => {
  const ix = { t: { poweredmelee: { kind: 'ability' }, melee: { kind: 'ability' }, stun: { kind: 'debuff' }, radiant: { kind: 'buff' }, devour: { kind: 'buff' }, weapon: { kind: 'damage' } },
    p: { 'mod:hh': [{ do: 'uses', t: 'poweredmelee', q: 'powered melee' }], 'art:defib': [{ do: 'uses', t: 'stun', q: 'stun' }], 'mod:r': [{ do: 'grants', t: 'radiant' }],
      'art:sc': [{ do: 'uses', t: 'radiant', q: 'while radiant or devour' }, { do: 'uses', t: 'devour', q: 'while radiant or devour' }] } };
  const pcs = [{ g: 'subclass', slot: 'melee', n: 'Snap', el: 'solar' }, { g: 'mod', n: 'HH' }, { g: 'artifact', n: 'Defib' }, { g: 'mod', n: 'R' }, { g: 'artifact', n: 'SC' },
    { g: 'weapon', n: 'Gun', it: { kind: 'weapon', name: 'Gun', rarity: 'Legendary', type: 'Hand Cannon', element: 'Kinetic', ammo: 'Primary', perks: [] } }];
  const r = C.ixEval(pcs, ix, D, 'solar'); const L = r.links.map(l => `${pcs[l.from].n}>${pcs[l.to].n}:${l.t}`);
  assert.ok(L.includes('Snap>HH:poweredmelee'), L.join(', '));
  assert.ok(L.includes('Gun>Defib:stun'), L.join(', '));
  assert.ok(L.includes('R>SC:radiant'), L.join(', '));
  assert.ok(!r.gaps.some(g => g.e.t === 'devour'), 'devour is an alternative, not missing');
});
t('a weapon perk\'s element condition checks that weapon; artifact slots fill like the game', () => {
  const ix = { t: { restoration: { kind: 'buff' }, woven: { kind: 'buff' } }, p: { 'xw:testgun': [{ do: 'grants', t: 'restoration', if: [{ weapon: 'solar' }] }, { do: 'grants', t: 'woven', if: [{ weapon: 'strand' }] }] } };
  const gun = (n, el) => ({ g: 'weapon', n, it: { kind: 'weapon', name: n, rarity: 'Exotic', type: 'Sword', element: el, ammo: 'Heavy', perks: [] } });
  const r = C.ixEval([gun('Test Gun', 'Strand'), gun('Sun Gun', 'Solar')], ix, D, 'solar');
  assert.ok(r.inactive.some(f => f.e.t === 'restoration' && /only when this weapon is Solar \(it's Strand\)/.test(f.why[0])), 'a Strand weapon\'s Solar-only perk is not active because another weapon is Solar');
  assert.ok(!r.inactive.some(f => f.e.t === 'woven'), 'its Strand perk is active');
  const art = { h: 1, n: 'A', d: '', i: '', p: [[1, 'a', 1, '', ''], [2, 'b', 1, '', ''], [3, 'c', 1, '', ''], [4, 'd', 2, '', ''], [5, 'e', 3, '', '']] };
  const rows = C.artSlots([1, 2, 3, 4, 5], art).map(r => r.map(p => p && p[1]));
  assert.deepStrictEqual(rows, [['a', 'b'], ['d', 'c', null], ['e', null]]);
});
t('character stats: per-point effects and ability cooldowns (Clarity Character Stats v2)', () => {
  const d = { ...D, stats: JSON.parse(fs.readFileSync(__dirname + '/../data/stats.json', 'utf8')) };
  assert.strictEqual(C.statAt('Weapons', 50, d).ReloadSpeed, 5, '0-100: reload 10% at 100, linear');
  assert.strictEqual(C.statAt('Weapons', 150, d).SpecialDamageIncrease, 7.5, '100-200: enhanced boss damage, linear to 15%');
  assert.strictEqual(C.statAt('Weapons', 250, d).LargeAmmoBrickChance, 100, 'values clamp at 200');
  const sc = D.sub.warlock.solar; const g = sc.s.grenade.find(x => x.n === 'Solar Grenade');
  const b = { cls: 'warlock', el: 'solar', sub: { grenade: g.h, aspects: [], fragments: [] }, a: {}, w: {} };
  const c0 = C.abilityCooldown('grenade', g, 0, b, d), c70 = C.abilityCooldown('grenade', g, 70, b, d), c100 = C.abilityCooldown('grenade', g, 100, b, d);
  assert.strictEqual(c0.base, 219.6); assert.deepStrictEqual(c0.applied, ['Warlock']); assert.strictEqual(c0.cd, 199.6, 'Warlock grenades recharge 10% faster');
  assert.ok(c70.cd < c0.cd / 2 && c100.cd < c70.cd && c100.cd > c70.cd * 0.85, 'most of the gain comes by 70');
  const hb = { ...b, cls: 'hunter' }; assert.strictEqual(C.abilityCooldown('grenade', g, 0, hb, d).cd, 219.6, 'no Warlock bonus for a Hunter');
  const sup = sc.s.super.find(x => x.n === 'Well of Radiance'); assert.strictEqual(C.abilityCooldown('super', sup, 0, b, d).cd, C.abilityCooldown('super', sup, 100, b, d).cd, 'Super cooldown does not scale with the stat');
  // overrides: an exotic changes only its own abilities, any of its versions counts, and the last new cooldown wins
  const dodge = D.sub.hunter.solar.s.classAbility.find(x => /Acrobat/.test(x.n)), h = { cls: 'hunter', el: 'solar', sub: { classAbility: dodge.h, aspects: [], fragments: [] }, a: {}, w: {} };
  assert.strictEqual(C.abilityCooldown('classAbility', dodge, 0, h, d).cd, 56); const cr = C.abilityCooldown('classAbility', dodge, 0, { ...h, sub: { ...h.sub, aspects: [3066103997] } }, d); assert.strictEqual(cr.cd, 42); assert.deepStrictEqual(cr.applied, ['Crackshot - Solar Aspect']);
  const bar = D.sub.titan.solar.s.classAbility.find(x => /Towering/.test(x.n)), ti = x => ({ cls: 'titan', el: 'solar', sub: { classAbility: bar.h, aspects: [], fragments: [] }, a: x ? { arms: { id: '1', hash: x, name: 'Arbor Warden' } } : {}, w: {} });
  assert.deepStrictEqual(['', '523456396', '2445247031'].map(x => C.abilityCooldown('classAbility', bar, 0, ti(x), d).cd), [101.3, 70, 70]);
  // every ability and Super Ghost offers has a cooldown, and every word in a tooltip has a value
  const S = d.stats.stats, none = []; for (const c in D.sub) for (const e in D.sub[c]) for (const k of ['super', 'classAbility', 'melee', 'grenade']) for (const a of C.subList(D.sub[c][e], k)) if (!(C.abilityCooldown(k, a, 100, { cls: c, el: e, sub: {} }, d)?.cd > 0)) none.push(`${c} ${e} ${a.n}`);
  assert.deepStrictEqual(none, []);
  const fmt = new Set(['Time', 'Percent', 'HP', 'PercentPerSecond', 'Enhancement', 'Cooldown', 'AbilityName']);
  for (const [k, s] of Object.entries(S)) for (const [, w] of (s.t.b + s.t.e).matchAll(/\{\{(\w+)/g)) assert.ok(fmt.has(w) || s.f[w] != null, `${k}: {{${w}}} has a value`);
});
t('artifact score: each perk scored against the build, best set fits the 7 slots', () => {
  const ix = { t: { weaken: { l: 'Weaken', kind: 'debuff', el: 'void' }, scorch: { l: 'Scorch', kind: 'debuff', el: 'solar' } },
    p: { 'mod:w': [{ do: 'applies', t: 'weaken' }], 'art:usesweaken': [{ do: 'uses', t: 'weaken' }], 'art:usesscorch': [{ do: 'uses', t: 'scorch' }], 'art:t3a': [{ do: 'uses', t: 'weaken' }], 'art:t3b': [{ do: 'uses', t: 'weaken' }], 'art:t3c': [{ do: 'uses', t: 'weaken' }] } };
  const art = { h: 1, n: 'Test Artifact', p: [[11, 'Uses Weaken', 1, ''], [12, 'Uses Scorch', 1, ''], [13, 'T3 A', 3, ''], [14, 'T3 B', 3, ''], [15, 'T3 C', 3, '']] };
  const pieces = [{ g: 'mod', n: 'W' }, { g: 'artifact', n: 'Uses Scorch' }];
  assert.ok(C.artPerkScore(art.p[0], art, pieces, ix, D).score > 0, 'a perk that uses what the build makes scores');
  assert.strictEqual(C.artPerkScore(art.p[1], art, pieces, ix, D).score, 0, 'a perk with nothing to use scores 0 (other artifact perks are left out)');
  const best = C.artBest(art, pieces, ix, D);
  assert.deepStrictEqual(best.picks.map(x => x.p[1]).sort(), ['T3 A', 'T3 B', 'Uses Weaken'], 'only 2 tier-3 perks fit; 0-score perks are left out');
  assert.strictEqual(best.score, best.picks.reduce((n, x) => n + x.score, 0));
  assert.ok(C.artFits([[0, '', 3], [0, '', 3], [0, '', 2], [0, '', 2], [0, '', 2], [0, '', 1], [0, '', 1]]));
  assert.ok(!C.artFits([[0, '', 3], [0, '', 3], [0, '', 3]]), 'three tier-3 perks do not fit');
  assert.ok(!C.artFits([[0, '', 2], [0, '', 2], [0, '', 2], [0, '', 2], [0, '', 2], [0, '', 2]]), 'six tier 2-3 perks do not fit');
});
t('a mod socket planned empty stays empty: no stats, no piece, kept in place, not in the DIM link', () => {
  const lay = [[0, 'g'], [1, 's'], [2, 's']];
  assert.deepStrictEqual(C.placeMods(['Grenade Mod', C.MOD_NONE, null], lay, 'head', D), ['Grenade Mod', C.MOD_NONE, null]);
  const b = C.normBuild({ cls: 'warlock', el: 'solar', a: {}, mods: { head: [null, C.MOD_NONE] } }, D);
  assert.strictEqual(b.mods.head[1], C.MOD_NONE, 'normBuild keeps the empty plan');
  assert.ok(!C.buildPieces(b, D, new Map()).some(p => p.n === C.MOD_NONE), 'not an interaction piece');
  assert.ok(!(C.dimLoadout(b, D, new Map(), 'x').parameters?.mods || []).length, 'no mod hash for it');
  assert.strictEqual(C.modCost(C.MOD_NONE, 'head', D), 0);
});
const DD = D;
t('DIM loadout: mods left on the armor go too, Tier 4 tuning does not, artifact perks as socket overrides; stats in game order', () => { const D0 = DD;
  const D = { ...D0, sock: JSON.parse(fs.readFileSync(__dirname + '/../data/sockets.json', 'utf8')) }; const sk = D.sock; const hash = Object.keys(sk.a).find(h => sk.lay[sk.a[h]].some(x => x[1] === 't') && sk.lay[sk.a[h]][0][1] === 'g' && sk.lay[sk.a[h]].at(-1)[1] === 't');
  const lay = sk.lay[sk.a[hash]]; const ti = lay.findIndex(x => x[1] === 't');
  const arm = t => ({ id: '6917529000000000009', kind: 'armor', type: 'Helmet', category: 'Helmet', hash, tier: t, name: 'H', perks: [{ n: 'Grenade Mod', s: true }], stats: { Health: 30, Grenade: 20 }, base: { Health: 30, Grenade: 10 } });
  const mods = Array(lay.length).fill(null); mods[ti] = 'Balanced Tuning';
  const b = C.normBuild({ cls: 'warlock', el: 'solar', a: { head: { id: '6917529000000000009', hash } }, mods: { head: mods } }, D);
  const gm = D.am.general.find(x => x[0] === 'Grenade Mod')[3], bt = D.sock.m.t.find(x => x[0] === 'Balanced Tuning')[3];
  const lo5 = C.dimLoadout(b, D, new Map([['6917529000000000009', arm(5)]]), 'x');
  assert.ok(lo5.parameters.mods.includes(gm), 'the Grenade Mod on the armor is sent'); assert.ok(lo5.parameters.mods.includes(bt), 'tuning on Tier 5');
  const lo4 = C.dimLoadout(b, D, new Map([['6917529000000000009', arm(4)]]), 'x');
  assert.ok(!lo4.parameters.mods.includes(bt), 'no tuning socket below Tier 5');
  assert.strictEqual(C.buildStats(b, D, new Map([['6917529000000000009', arm(4)]])).stats.Health.tune, 0, 'hidden tuning is not counted');
  const art = D.artp ? D.artp[0] : JSON.parse(fs.readFileSync(__dirname + '/../data/interactions/artifacts.json', 'utf8'))[0];
  const D2 = { ...D, artp: [art] }; const t1 = art.p.filter(p => p[2] === 1).slice(0, 2), t3 = art.p.filter(p => p[2] === 3).slice(0, 1);
  const b2 = C.normBuild({ cls: 'warlock', el: 'solar', artA: art.h, art: [...t1, ...t3].map(p => p[0]) }, D2); b2.artA = art.h; b2.art = [...t1, ...t3].map(p => p[0]);
  const ae = C.dimLoadout(b2, D2, new Map(), 'x').equipped.find(e => e.hash === art.h);
  assert.ok(ae, 'artifact equipped'); const ov = ae.socketOverrides;
  for (const [si, ph] of Object.entries(ov)) { const tier = art.s.find(x => x[0] === +si)[1]; assert.ok(art.p.find(p => p[0] === ph)[2] <= tier, 'perk in a socket of its tier or higher'); }
  assert.deepStrictEqual(Object.values(ov).sort(), [...t1, ...t3].map(p => p[0]).sort());
  assert.deepStrictEqual(C.STAT_ORDER, ['Health', 'Melee', 'Grenade', 'Super', 'Class', 'Weapons']);
});
t('exotic armor takes any tuning mod at any tier; legendaries follow Tier 5', () => {
  assert.strictEqual(C.tuneTier({ rarity: 'Exotic', tier: 2 }), 5);
  assert.strictEqual(C.tuneTier({ rarity: 'Legendary', tier: 4 }), 4);
  const d = { ...D, sock: JSON.parse(fs.readFileSync(__dirname + '/../data/sockets.json', 'utf8')) };
  const hash = Object.keys(d.sock.a).find(h => d.sock.lay[d.sock.a[h]].some(x => x[1] === 't'));
  const piece = (rarity, tuning) => C.optPiece({ id: '1', kind: 'armor', type: 'Helmet', category: 'Helmet', hash, tier: 3, rarity, tuning, name: 'H', perks: [], stats: { Health: 30 }, base: { Health: 30, Melee: 10, Grenade: 10, Super: 10, Class: 10, Weapons: 10 } }, d, {});
  const ex = piece('Exotic', 'Weapons'); assert.ok(ex && ex.tune && ex.tune.flex, 'exotic: any pair even with a Tuned stat');
  const lg = piece('Legendary', 'Weapons'); assert.ok(lg && !lg.tune, 'Tier 3 legendary: no tuning');
});
t('stats tracker: every source listed; swapping the mod on a piece without base stats changes the total', () => {
  const arm = { id: '1', kind: 'armor', type: 'Helmet', category: 'Helmet', hash: '0', name: 'H', perks: [{ n: 'Grenade Mod', s: true }], stats: { Health: 30, Grenade: 25 } };
  const by = new Map([['1', arm]]);
  const keep = C.buildStats(C.normBuild({ cls: 'warlock', el: 'solar', a: { head: { id: '1' } } }, D), D, by);
  assert.strictEqual(keep.stats.Grenade.total, 25, 'kept mod: same as the armor shows');
  assert.strictEqual(keep.stats.Grenade.armor, 15, 'base = current minus the mod on it');
  assert.ok(keep.stats.Grenade.src.some(([p, n, sl, v]) => p === 'mods' && n === 'Grenade Mod' && sl === 'head' && v === 10));
  const swap = C.buildStats(C.normBuild({ cls: 'warlock', el: 'solar', a: { head: { id: '1' } }, mods: { head: ['Health Mod'] } }, D), D, by);
  assert.strictEqual(swap.stats.Grenade.total, 15); assert.strictEqual(swap.stats.Health.total, 40);
  const DS = { ...D, sock: JSON.parse(fs.readFileSync(__dirname + '/../data/sockets.json', 'utf8')) };
  const tb = C.normBuild({ cls: 'warlock', el: 'solar', a: {} }, DS); tb.mods.head = ['+Health / -Melee'];
  const tuned = C.buildStats(tb, DS, new Map());
  assert.strictEqual(tuned.stats.Health.tune, 5); assert.strictEqual(tuned.stats.Melee.tune, -5);
});
t('DIM import: our own DIM link comes back as the same build (subclass, items, mods, artifact)', () => {
  const DS = { ...D, sock: JSON.parse(fs.readFileSync(__dirname + '/../data/sockets.json', 'utf8')), artp: JSON.parse(fs.readFileSync(__dirname + '/../data/interactions/artifacts.json', 'utf8')) };
  const sc0 = DS.sub.warlock.solar; const hh = (k, nm) => sc0.s[k].find(x => x.n === nm).h;
  const helm = { id: '6917529000000000011', kind: 'armor', type: 'Helmet', category: 'Helmet', hash: '111', name: 'H', rarity: 'Legendary', equippable: 'Warlock', perks: [], stats: {}, base: { Health: 10 } };
  const gun = { id: '6917529000000000012', kind: 'weapon', category: 'Energy', hash: '1399243961', name: 'G', perks: [], stats: {} };
  const art = DS.artp[0]; const ap = art.p.filter(p => p[2] === 1).slice(0, 2).map(p => p[0]);
  const b = C.normBuild({ cls: 'warlock', el: 'solar', name: 'Sun', notes: 'hi', sub: { melee: hh('melee', 'Incinerator Snap'), aspects: [hh('aspects', 'Touch of Flame'), hh('aspects', 'Heat Rises')], fragments: [hh('fragments', 'Ember of Searing')] },
    w: { energy: { id: gun.id, hash: gun.hash } }, a: { head: { id: helm.id, hash: '111' } }, mods: { head: ['Grenade Mod', 'Ashes to Assets'] }, artA: art.h, art: ap }, DS);
  const by = new Map([[helm.id, helm], [gun.id, gun]]);
  const url = C.dimLink(C.dimLoadout(b, DS, by, 'x'));
  const p = C.parseDimLoadout(url); assert.ok(p.lo, 'URL parsed');
  const r = C.fromDimLoadout(p.lo, DS, [helm, gun]); const nb = C.normBuild(r.b, DS);
  assert.strictEqual(nb.cls, 'warlock'); assert.strictEqual(nb.el, 'solar'); assert.strictEqual(nb.name, 'Sun'); assert.strictEqual(nb.notes, 'hi');
  assert.strictEqual(nb.sub.melee, b.sub.melee); assert.deepStrictEqual(nb.sub.aspects.sort(), b.sub.aspects.sort()); assert.deepStrictEqual(nb.sub.fragments, b.sub.fragments);
  assert.strictEqual(nb.w.energy.id, gun.id); assert.strictEqual(nb.a.head.id, helm.id);
  assert.deepStrictEqual(nb.mods.head.filter(Boolean).sort(), ['Ashes to Assets', 'Grenade Mod']);
  assert.strictEqual(nb.artA, art.h); assert.deepStrictEqual(nb.art.sort(), ap.sort());
  assert.deepStrictEqual(r.missing, []); assert.deepStrictEqual(r.unplaced, []);
  assert.strictEqual(C.parseDimLoadout('https://dim.gg/abcdefg/Sun').err, 'dimgg');
  assert.strictEqual(C.parseDimLoadout('https://example.com/loadouts?loadout={}').err, 'url');
  assert.ok(C.parseDimLoadout(JSON.stringify(p.lo)).lo, 'raw JSON works');
  const r2 = C.fromDimLoadout({ ...p.lo, equipped: [...p.lo.equipped, { id: '6917529000000000099', hash: 123 }] }, DS, [helm, gun]);
  assert.deepStrictEqual(r2.missing, [123], 'items not in the vault are reported');
});
t('sockets: Praxic Blade columns + mods, no duplicate perks, a perk named like an exotic intrinsic stays in its column', () => {
  const W = (name, hash, frame, perks) => { const it = { kind: 'weapon', name, hash, frame, rarity: 'Exotic', perks: perks.map(x => ({ n: x.replace(/\*$/, ''), s: x.endsWith('*') })) }; C.applyDefs([it], D); return it; };
  // Praxic Blade from the DIM CSV: tang / grip / two traits + Echoing Blade in columns; form, blade focus, core, crystal = mods; the skin hidden
  const px = C.sockets(W('Praxic Blade', '3049715579', 'Ranged Weapon', ['Ranged Weapon*', 'Fencing Tang*', 'Offensive Grip*', 'Cormorant Reversal*', 'Kill Tracker', 'Cormorant Combo*', 'Royal Guard Hilt*', 'Echoing Blade*', 'Dark Matter Crystal: Taken*', 'Forceful Blade*', 'Offensive Form*', 'Impact Core*']), D);
  assert.deepStrictEqual(px.intrinsic.map(p => p.n), ['Ranged Weapon']);
  assert.deepStrictEqual(px.cols.map(c => c.perks.map(p => p.n + (p.s ? '*' : '')).join('/')), ['Fencing Tang*', 'Offensive Grip*', 'Cormorant Reversal*', 'Cormorant Combo*', 'Echoing Blade*/Upper Hand/Hyperblade/Energy Conduit']);
  // the switchable sockets: Form first, each with its equipped choice first and every other option after it
  assert.deepStrictEqual(px.cfg.map(c => c.label), ['Form', 'Crystal', 'Blade Focus', 'Power Core']);
  assert.deepStrictEqual(px.cfg[0].perks.map(p => p.n + (p.s ? '*' : '')), ['Offensive Form*', 'Balanced Form', 'Defensive Form']);
  assert.deepStrictEqual(px.cfg.find(c => c.label === 'Power Core').perks.map(p => p.n + (p.s ? '*' : '')), ['Impact Core*', 'Refraction Core', 'Gyro Core']);
  assert.deepStrictEqual(px.mods, [], 'the special mods are no longer plain mods');
  // Vexcalibur's Authorization mod and Cull's Shadow's Soulfire trait are switchable too
  const vx = C.sockets(W('Vexcalibur', '3118061005', 'M1R Distribution Matrix', ['M1R Distribution Matrix*', 'Ballistic Tuning*', 'Extended Mag*', 'Perpetual Loophole*', 'Hand-Laid Stock*', 'Authorization Override*']), D);
  assert.deepStrictEqual(vx.cfg.map(c => c.label + ':' + c.perks.map(p => p.n + (p.s ? '*' : '')).join('/')), ['Authorization Mod:Authorization Override*/Expert Authorization Override']);
  const cs = C.sockets(W("Cull's Shadow", '2200470033', 'Soulburn', ['Soulburn*', 'Blades of Unmaking*', 'Fluted Barrel*', 'High-Caliber Rounds*', 'Soulforge*', 'Short-Action Stock*', 'Soulfire Zeal*']), D);
  assert.ok(cs.cols.some(c => c.perks[0].n === 'Soulfire Zeal' && c.perks.length === 4), "Cull's Shadow's Soulfire column lists all four");
  for (const n of ['Fencing Tang', 'Offensive Grip', 'Echoing Blade', 'Impact Core']) assert.ok(C.plugOf(n, D, 'weapon')?.[0], n + ' has an icon');
  // The Slammer: Honed Edge is one of its blade options, not Izanagi's Burden's intrinsic
  const sl = C.sockets(W('The Slammer', '2466028274', 'Vortex Frame', ['Vortex Frame*', 'Hungry Edge*', 'Honed Edge', 'Jagged Edge', 'Balanced Guard*', 'Enduring Guard']), D);
  assert.deepStrictEqual(sl.intrinsic.map(p => p.n), ['Vortex Frame']);
  assert.ok(sl.cols[0].perks.some(p => p.n === 'Honed Edge'), 'Honed Edge sits in the blade column');
  // Bungie-loaded Blasphemer: the equipped trait listed again among its socket's options shows once
  const bl = { kind: 'weapon', name: 'Blasphemer', hash: '2782847179', frame: 'Pinpoint Slug Frame', perks: [
    { n: 'Pinpoint Slug Frame', s: 1, si: 0 }, { n: 'Hammer-Forged Rifling', s: 1, si: 1 }, { n: 'Arrowhead Brake', s: 0, si: 1 },
    { n: 'Quickdraw', s: 1, si: 3 }, { n: 'Quickdraw', s: 0, si: 3 }, { n: 'Opening Shot', s: 1, si: 4 }, { n: 'Enhanced Opening Shot', s: 0, si: 4 }] };
  C.applyDefs([bl], D);
  const bs = C.sockets(bl, D);
  assert.deepStrictEqual(bs.cols.map(c => c.perks.map(p => p.n + (p.s ? '*' : '')).join('/')), ['Hammer-Forged Rifling*/Arrowhead Brake', 'Quickdraw*', 'Opening Shot*']);
});
t('tuning mods follow the Tuned stat whatever its case (DIM writes "weapons"); exotics take any', () => {
  assert.ok(C.tuneFits('+Weapons / -Melee', { rarity: 'Legendary', tuning: 'weapons' }));
  assert.ok(!C.tuneFits('+Super / -Health', { rarity: 'Legendary', tuning: 'weapons' }));
  assert.ok(C.tuneFits('+Super / -Health', { rarity: 'Exotic', tuning: '' }));
  assert.ok(C.tuneFits('Balanced Tuning', { rarity: 'Legendary', tuning: 'class' }));
});
t('gameplay loops: closed cycles in the interactions, each once, central pieces first', () => {
  const pieces = [{ g: 'subclass', slot: 'grenade', n: 'G' }, { g: 'subclass', slot: 'fragments', n: 'F' }, { g: 'mod', n: 'M' }, { g: 'subclass', slot: 'aspects', n: 'A' }];
  const links = [{ from: 0, to: 1, l: 'cure' }, { from: 1, to: 0, l: 'grenade energy' }, { from: 2, to: 3, l: 'orb' }, { from: 0, to: 2, l: 'kill' }, { from: 3, to: 0, l: 'grenade energy' }];
  const L = C.buildLoops(links, pieces, 5);
  assert.strictEqual(L.length, 2, 'two loops: G→F→G and G→M→A→G');
  assert.deepStrictEqual(L.map(l => l.map(s => s.n).join('>')).sort(), ['G>F', 'G>M>A']);
  assert.ok(L.every(l => l.every(s => s.t)), 'every step says what it gives the next');
  assert.deepStrictEqual(C.buildLoops([{ from: 0, to: 1, l: 'x' }], pieces), [], 'no cycle, no loop');
});
t('artifact-only siphons: flagged, not part of the build, left out of the DIM link', () => {
  assert.ok(D.aml.includes('Arc/Stasis Dual Siphon') && D.aml.includes('Kinetic Charge Siphon'));
  assert.ok(!D.aml.includes('Harmonic Siphon') && !D.aml.includes('Super Mod'), 'normal mods are not flagged');
  const b = C.normBuild({ cls: 'warlock', el: 'solar', a: {}, mods: { head: [null, 'Arc/Stasis Dual Siphon', 'Harmonic Siphon'] } }, D);
  assert.ok(!C.buildPieces(b, D, new Map()).some(p => p.n === 'Arc/Stasis Dual Siphon'), 'not an interaction piece');
  const mods = C.dimLoadout(b, D, new Map(), 'x').parameters.mods; const h = n => D.am.head.find(x => x[0] === n)[3];
  assert.ok(mods.includes(h('Harmonic Siphon')) && !mods.includes(h('Arc/Stasis Dual Siphon')));
});
t('in-game loadouts (Bungie): parsed, turned into a build, and matched exactly against Ghost builds', () => {
  const DS = { ...D, sock: JSON.parse(fs.readFileSync(__dirname + '/../data/sockets.json', 'utf8')) };
  const sc = DS.sub.warlock.solar; const h = (k, nm) => sc.s[k].find(x => x.n === nm).h;
  const hash = Object.keys(DS.sock.a).find(x => DS.sock.lay[DS.sock.a[x]][0][1] === 'g' && DS.sock.lay[DS.sock.a[x]][1][1] === 's');
  const lay = DS.sock.lay[DS.sock.a[hash]];
  const helm = { id: '6917529000000000031', kind: 'armor', type: 'Helmet', category: 'Helmet', hash, tier: 5, rarity: 'Legendary', name: 'H', perks: [], stats: {}, base: { Health: 10 } };
  const plugs = []; plugs[lay[0][0]] = DS.am.general.find(x => x[0] === 'Super Mod')[3]; plugs[lay[1][0]] = DS.am.head.find(x => x[0] === 'Harmonic Siphon')[3];
  const resp = { characterLoadouts: { data: { '2305843009300000001': { loadouts: [
    { items: [{ itemInstanceId: '6917529000000000030', plugItemHashes: [h('super', 'Daybreak'), h('melee', 'Incinerator Snap'), h('aspects', 'Heat Rises'), h('fragments', 'Ember of Searing')] }, { itemInstanceId: helm.id, plugItemHashes: plugs.map(x => x || 2166136261) }] },
    { items: [{ itemInstanceId: '0', plugItemHashes: [] }] } ] } } } };
  const lo = C.apiLoadouts(resp);
  assert.strictEqual(lo.length, 1, 'empty loadout slots are dropped');
  const subs = [{ id: '6917529000000000030', cid: '2305843009300000001', hash: sc.h, plugs: [] }], chars = [{ id: '2305843009300000001', cls: 'Warlock' }];
  const g = C.normBuild(C.fromBungieLoadout(lo[0], subs, chars, DS, [helm]), DS);
  assert.strictEqual(g.cls, 'warlock'); assert.strictEqual(g.el, 'solar');
  assert.strictEqual(g.sub.super, h('super', 'Daybreak')); assert.deepStrictEqual(g.sub.fragments, [h('fragments', 'Ember of Searing')]);
  assert.strictEqual(g.a.head.id, helm.id); assert.ok(g.mods.head.includes('Super Mod') && g.mods.head.includes('Harmonic Siphon'), 'mods by socket index');
  const by = new Map([[helm.id, helm]]);
  const mine = C.normBuild({ cls: 'warlock', el: 'solar', sub: { super: g.sub.super, melee: g.sub.melee, aspects: g.sub.aspects, fragments: g.sub.fragments }, a: { head: { id: helm.id, hash } }, mods: { head: g.mods.head.slice() } }, DS);
  assert.ok(C.sameLoadout(mine, g, DS, by), 'same choices, items and mods match');
  const other = structuredClone(mine); other.mods.head = other.mods.head.map(n => n === 'Super Mod' ? 'Grenade Mod' : n);
  assert.ok(!C.sameLoadout(other, g, DS, by), 'one different mod is not a match');
  // the artifact is an item of the loadout too: its perks come over, and a build without them is not the same loadout
  DS.artp = JSON.parse(fs.readFileSync(__dirname + '/../data/interactions/artifacts.json', 'utf8'));
  const art = DS.artp[0], ps = [...art.p.filter(p => p[2] === 1).slice(0, 2), ...art.p.filter(p => p[2] === 3).slice(0, 1)].map(p => p[0]);
  const lo2 = { ...lo[0], items: [...lo[0].items, { id: '6917529000000000032', plugs: [0, ps[0], ps[1], 2166136261, ps[2]] }, { id: '6917529000000000033', plugs: [1, 2] }] };
  const g2 = C.normBuild(C.fromBungieLoadout(lo2, subs, chars, DS, [helm]), DS);
  assert.strictEqual(g2.artA, art.h); assert.deepStrictEqual(g2.art, ps, 'artifact perks from the loadout');
  assert.ok(!C.sameLoadout(mine, g2, DS, by), 'a build without the artifact does not match');
  assert.ok(C.sameLoadout({ ...mine, artA: art.h, art: [...ps].reverse() }, g2, DS, by), 'the same artifact perks in any order match');
  assert.ok(C.sameLoadout({ ...mine, artA: art.h, art: ps }, g, DS, by), 'a loadout without an artifact does not compare it');
});
t('name search ignores spaces only between whole words', () => {
  const it = ['Action Item', 'Finite Maybe', "Dead Man's Tale", 'The Messenger', 'BxR-55 Battler'].map(name => ({ id: name, name, kind: 'weapon', perks: [], stats: {} }));
  const q = s => [...C.runQuery(C.parseQuery(`name:"${s}"`), it).keys()];
  assert.deepStrictEqual(q('item'), ['Action Item']); assert.deepStrictEqual(q('them'), []);
  for (const s of ['dead man', 'deadmanstale', 'dead man’s ta']) assert.deepStrictEqual(q(s), ["Dead Man's Tale"], s);
  for (const s of ['bxr 55', 'bxr5', 'bxr-55 batt']) assert.deepStrictEqual(q(s), ['BxR-55 Battler'], s);
  assert.deepStrictEqual(q('finitemaybe'), ['Finite Maybe']); assert.deepStrictEqual(q('the mess'), ['The Messenger']);
});
t('pickups: a created Firesprite gives grenade energy to the grenade (glossary pick)', () => {
  const ix = { t: { firesprite: { l: 'Firesprite', kind: 'object', pick: ['grenadeenergy'], def: 'x', q: 'q', src: 'compendium:solar' }, grenadeenergy: { l: 'Grenade energy', kind: 'energy' }, scorch: { l: 'Scorch', kind: 'debuff' } },
    p: { 'sub:emberofsearing': [{ do: 'creates', t: 'firesprite', q: 'creates a Firesprite', s: 'bungie' }] } };
  const sc = D.sub.warlock.solar; const h = (k, nm) => sc.s[k].find(x => x.n === nm).h;
  const b = C.normBuild({ cls: 'warlock', el: 'solar', sub: { grenade: h('grenade', 'Healing Grenade'), aspects: [h('aspects', 'Heat Rises'), h('aspects', 'Touch of Flame')], fragments: [h('fragments', 'Ember of Searing')] } }, D);
  const pieces = C.buildPieces(b, D, new Map()); const syn = C.ixEval(pieces, ix, D, 'solar');
  const l = syn.links.find(x => x.t === 'grenadeenergy' && pieces[x.from].n === 'Ember of Searing' && pieces[x.to].n === 'Healing Grenade');
  assert.ok(l, 'Ember of Searing → grenade energy (via its Firesprite) → Healing Grenade');
  assert.strictEqual(l.pf.pick, 'firesprite');
});
t('buildBreakers: weapon intrinsics, debuffs that stun, pieces whose text says so (with what they need)', () => {
  const ix = { t: { jolt: { l: 'Jolt', brk: { b: 2, q: 'Overload Champions become Stunned upon receiving Jolt damage.' } }, ignition: { l: 'Ignition', brk: { b: 3, q: 'x' } } },
    bk: [{ id: 'xa:ashenwake', b: 3, q: 'stun Unstoppable Champions', on: 'Fusion Grenades', need: { piece: ['Fusion Grenade'] } }] };
  const w = { kind: 'weapon', name: 'Gun', breaker: 'Shield Piercing', frame: 'Precision Frame', rarity: 'Legendary', perks: [] };
  const pieces = [{ g: 'weapon', n: 'Gun', it: w }, { g: 'subclass', slot: 'melee', n: 'Ball Lightning' }, { g: 'armor', n: 'Ashen Wake', it: { kind: 'armor', name: 'Ashen Wake', rarity: 'Exotic', perks: [] } }];
  const ev = { fx: [{ i: 1, ok: true, e: { do: 'applies', t: 'jolt', q: 'jolts targets' } }, { i: 1, ok: true, e: { do: 'applies', t: 'ignition', q: 'Stunning a Champion ignites it' } }] };
  let bk = C.buildBreakers(pieces, ev, ix, {});
  assert.deepStrictEqual(bk[1].map(x => x.n), ['Gun']);
  assert.deepStrictEqual(bk[2].map(x => x.n), ['Ball Lightning']);
  assert.strictEqual(bk[3].length, 0, 'ignition only after a stun is not a way to stun; Ashen Wake needs Fusion Grenade');
  bk = C.buildBreakers([...pieces, { g: 'subclass', slot: 'grenade', n: 'Fusion Grenade' }], ev, ix, {});
  assert.deepStrictEqual(bk[3].map(x => x.n), ['Ashen Wake']);
});
t('tuning per copy: one +Stat option = its Tuned stat, several = any tuning (like an exotic)', () => {
  const AD = JSON.parse(fs.readFileSync(__dirname + '/../data/api-defs.json', 'utf8'));
  const tun = Object.entries(AD.p).filter(([, v]) => v[1] === 'u'); const h = name => +tun.find(([, v]) => v[0] === name)[0];
  const sockets = Array.from({ length: 12 }, () => ({ plugHash: 0, isVisible: true })); sockets[11] = { plugHash: h('+Grenade / -Melee'), isVisible: true };
  const one = ['+Health / -Melee', '+Health / -Grenade'].map(n => ({ plugItemHash: h(n), canInsert: true, enabled: true }));
  const all = ['+Health / -Melee', '+Grenade / -Melee', '+Melee / -Super'].map(n => ({ plugItemHash: h(n), canInsert: true, enabled: true }));
  const resp = { characters: { data: { '2305843009300000001': { classType: 2 } } },
    characterInventories: { data: { '2305843009300000001': { items: [{ itemHash: 2414602118, itemInstanceId: '6917529000000000001' }, { itemHash: 2414602118, itemInstanceId: '6917529000000000002' }] } } },
    itemComponents: { sockets: { data: { '6917529000000000001': { sockets }, '6917529000000000002': { sockets } } },
      reusablePlugs: { data: { '6917529000000000001': { plugs: { 11: one } }, '6917529000000000002': { plugs: { 11: all } } } } } };
  const { armor } = C.apiToItems(resp, AD);
  const a1 = armor.find(x => x.id.endsWith('1')), a2 = armor.find(x => x.id.endsWith('2'));
  assert.strictEqual(a1.tuning, 'Health'); assert.strictEqual(a2.tuning, 'Any');
  assert.ok(!C.tuneFits('+Grenade / -Melee', { ...a1, rarity: 'Legendary' }) && C.tuneFits('+Health / -Melee', a1));
  assert.ok(C.tuneAny(a2) && C.tuneFits('+Grenade / -Melee', a2), 'an any-tuning copy takes every pair');
});
// build purpose + judgement (data/interactions/philosophy.json), on the real curated data
const RD = f => JSON.parse(fs.readFileSync(__dirname + '/../data/' + f, 'utf8'));
const PHX = (() => { const x = { t: {}, p: {}, pending: [], ph: RD('interactions/philosophy.json'), art: RD('interactions/artifacts.json') };
  for (const f of ['glossary.json', ...fs.readdirSync(__dirname + '/../data/interactions/glossary').map(f => 'glossary/' + f)]) for (const [k, v] of Object.entries(RD('interactions/' + f).terms)) x.t[k] ??= v;
  for (const f of fs.readdirSync(__dirname + '/../data/interactions/pieces')) for (const r of RD('interactions/pieces/' + f)) if (r.fx) x.p[r.id] = r.fx;
  return x; })();
const DP = { ...D, ae: C.prepAegis(RD('aegis.json')) };
const vt = (role, aspects = ['Controlled Demolition', 'Unbreakable']) => { const s = D.sub.titan.void.s; const x = (k, nm) => s[k].find(a => a.n === nm).h;
  return C.normBuild({ cls: 'titan', el: 'void', role, sub: { super: x('super', 'Ward of Dawn'), classAbility: x('classAbility', 'Towering Barricade'), grenade: x('grenade', 'Suppressor Grenade'), melee: x('melee', 'Shield Throw'), aspects: aspects.map(a => x('aspects', a)) } }, D); };
const wep = (name, type, element, ammo, frame = '') => ({ g: 'weapon', slot: 'energy', n: name, it: { kind: 'weapon', name, type, element, ammo, frame, rarity: 'Legendary', perks: [], stats: {} } });
t('fit score: strength and purpose outrank keyword links', () => {
  const b = vt('surv'); const P = C.buildPieces(b, DP, new Map()); const asp = nm => C.subScore(b, DP, 'aspects', D.sub.titan.void.s.aspects.find(a => a.n === nm).h, P, PHX);
  assert.ok(asp('Controlled Demolition').score > asp('Offensive Bulwark').score, 'the strong heal beats the better-linked melee aspect');
  for (const a of D.sub.titan.void.s.fragments) { const r = C.subScore(b, DP, 'fragments', a.h, P, PHX); assert.ok(r.fit.links <= PHX.ph.linkCap, a.n); assert.ok(Number.isInteger(r.score) && r.score >= 0, a.n); }
  const e = C.normBuild({ cls: 'titan', el: 'void', role: 'surv' }, D); const es = nm => C.subScore(e, DP, 'aspects', D.sub.titan.void.s.aspects.find(a => a.n === nm).h, C.buildPieces(e, DP, new Map()), PHX);
  assert.ok(es('Controlled Demolition').score >= es('Unbreakable').score && !es('Controlled Demolition').fit.note, 'an empty build is not missing anything');
  assert.ok(!asp('Controlled Demolition').fit.note, 'it applies the Volatile it uses');
  assert.strictEqual(C.roleOf('__proto__', PHX), ''); assert.strictEqual(C.roleOf('boss', PHX), 'boss'); assert.strictEqual(C.roleOf('boss', null), '');
});
t('fit score: another source of what the build already makes is worth less', () => {
  const ix = { t: { weaken: { l: 'Weaken', kind: 'debuff', el: 'void' } }, p: { 'mod:a': [{ do: 'applies', t: 'weaken' }], 'mod:b': [{ do: 'applies', t: 'weaken' }], 'mod:u': [{ do: 'uses', t: 'weaken' }] } };
  const m = nm => ({ g: 'mod', n: nm });
  assert.strictEqual(C.fitScore(m('B'), [m('U')], ix, D).fit.links, 2); assert.strictEqual(C.fitScore(m('B'), [m('U'), m('A')], ix, D).fit.links, 1);
});
t('fit score: purpose changes what is suggested', () => {
  const s = (n, slot, role, rest = []) => C.modScore(n, slot, DP, rest, PHX, role).score; const sn = [wep('S', 'Sniper Rifle', 'Solar', 'heavy')];
  assert.ok(s('Heavy Ammo Finder', 'head', 'mech') > s('Super Font', 'head', 'mech')); assert.ok(s('Super Font', 'head', 'boss') > s('Heavy Ammo Finder', 'head', 'boss'));
  assert.ok(s('Solar Weapon Surge', 'legs', 'boss', sn) > s('Solar Weapon Surge', 'legs', 'mech', sn));
  const off = C.modScore('Void Siphon', 'head', DP, sn, PHX, 'mech'); assert.strictEqual(off.score, 0); assert.ok(/no void weapon/.test(off.fit.note));
  assert.ok(C.modScore('Kinetic Entropy Siphon', 'head', DP, [wep('V', 'Auto Rifle', 'Void', 'primary')], PHX, 'mech').score > 0, 'dual siphons fit either element');
});
t('fit score: artifact perks the build cannot use score 0, idle ones keep little', () => {
  const art = n => PHX.art.find(a => a.p.some(p => p[1] === n)); const sc = (n, rest, role) => { const a = art(n); return C.artPerkScore(a.p.find(p => p[1] === n), a, rest, PHX, DP, role); };
  assert.strictEqual(sc("Sniper's Meditation", [wep('A', 'Auto Rifle', 'Void', 'primary')], 'boss').score, 0);
  assert.ok(sc("Sniper's Meditation", [wep('S', 'Sniper Rifle', 'Solar', 'heavy')], 'boss').score >= 12);
  const pt = sc('Pack Tactics', C.buildPieces(vt('boss'), DP, new Map()), 'boss'); assert.ok(pt.score <= 2 && /Threadling/.test(pt.fit.note), 'no Threadlings, no Pack Tactics');
});
t('mod copies: every mod is covered, wasted copies are named and score less', () => {
  for (const n of new Set(Object.values(D.am).flat().map(x => x[0]))) assert.ok(C.modRule(n, PHX), 'no philosophy row for ' + n);
  const w = mods => C.modWarnings(C.normBuild({ cls: 'titan', el: 'void', mods }, D), DP, new Map(), PHX).map(x => [x.slot, x.n, x.count, x.max]);
  assert.deepStrictEqual(w({ arms: [null, 'Void Loader', 'Void Loader'] }), [['arms', 'Void Loader', 2, 1]]);
  assert.deepStrictEqual(w({ chest: [null, 'Void Resistance', 'Void Resistance', 'Concussive Dampener'], head: [null, 'Heavy Ammo Finder', 'Heavy Ammo Finder', 'Heavy Ammo Finder'] }), []);
  assert.deepStrictEqual(w({ chest: [null, 'Void Resistance', 'Void Resistance', 'Void Resistance'] }), [['chest', 'Void Resistance', 3, 2]]);
  const c = k => C.modScore('Void Loader', 'arms', DP, [wep('V', 'Auto Rifle', 'Void', 'primary')], PHX, 'mech', k); assert.ok(c(1).score < c(0).score / 2 && c(1).fit.note);
});
t('damage resistance: the generic Resist buff counts once, other sources still multiply', () => {
  const a = n => ({ g: 'artifact', n }); const w = wep('A', 'Auto Rifle', 'Void', 'primary'); const dr = l => C.ixEval([w, ...l], PHX, DP, 'void').dr;
  assert.strictEqual(dr([a('Sustained Fire'), a('Total Carnage')]).all.all, 25); assert.strictEqual(dr([a('Sustained Fire'), a('Total Carnage')]).all.shared, true);
  assert.strictEqual(dr([a('Sustained Fire')]).all.shared, false);
  assert.strictEqual(dr([a('Sustained Fire'), { g: 'mod', slot: 'chest', n: 'Void Resistance' }]).void.all, 36.3, '25% and 15% multiply');
  const p = dr([{ g: 'armor', slot: 'set', n: 'So Very Thin' }]).players; assert.strictEqual(p.all, 7.5, 'PvP uses the PvP amount only');
});
t('job checklist: says what is covered, missing and doubled up', () => {
  const heavy = wep('S', 'Sniper Rifle', 'Solar', 'heavy'), trace = wep('T', 'Trace Rifle', 'Strand', 'special'), auto = wep('A', 'Auto Rifle', 'Void', 'primary'), mg = wep('M', 'Machine Gun', 'Void', 'heavy');
  const jobs = (P, role) => { const r = C.buildJobs(P, C.ixEval(P, PHX, DP, 'void'), PHX, DP, role); return { ...r, s: Object.fromEntries(r.jobs.map(j => [j.id, j.state])), need: r.jobs.filter(j => j.need).map(j => j.id) }; };
  const m = (n, slot) => ({ g: 'mod', n, slot }); const bare = jobs([heavy], 'mech');
  assert.strictEqual(bare.s.damage, 'have'); for (const k of ['clear', 'hits', 'ammo', 'alive', 'panic']) assert.strictEqual(bare.s[k], 'none', k);
  const full = jobs([...C.buildPieces(vt('mech'), DP, new Map()), heavy, trace, m('Heavy Ammo Finder', 'head'), m('Heavy Ammo Scout', 'head')], 'mech');
  for (const k of ['hits', 'ammo', 'alive', 'panic']) assert.strictEqual(full.s[k], 'have', k);
  assert.strictEqual(jobs([m('Heavy Ammo Finder', 'head')], 'mech').s.ammo, 'light');
  assert.strictEqual(jobs([m('Void Resistance', 'chest'), m('Arc Resistance', 'chest'), m('Concussive Dampener', 'chest')], 'mech').s.alive, 'light', 'resistance mods alone are not healing');
  assert.ok(!bare.need.includes('damage') && jobs([heavy], 'boss').need.includes('damage') && !jobs([heavy], 'boss').need.includes('ammo'));
  const choir = wep('Choir of One', 'Auto Rifle', 'Void', 'special'); choir.it.hash = '3698448090'; assert.strictEqual(jobs([choir], 'mech').s.clear, 'have', 'exotics count by their use marks');
  const jolts = ['Ascension', 'Gathering Storm'].map(n => ({ g: 'subclass', slot: 'aspects', n })); assert.strictEqual(jobs(jolts, 'mech').s.clear, 'light', 'small effects never add up to covered');
  assert.ok(/similar work/.test(jobs([trace, auto, mg], 'mech').notes[0])); assert.strictEqual(jobs([trace], 'mech').notes.length, 0);
  assert.strictEqual(C.buildJobs([], C.ixEval([], PHX, DP, ''), null, DP, ''), null);
});
t('orb healing mods are worth less once a piece already heals on Orbs', () => {
  const s = D.sub.hunter.prism.s, h = (k, n) => s[k].find(a => a.n === n).h; const b = C.normBuild({ cls: 'hunter', el: 'prism', sub: { super: s.super.find(a => /Golden Gun/.test(a.n)).h, aspects: [h('aspects', 'Ascension'), h('aspects', 'Threaded Specter')], fragments: [h('fragments', 'Facet of Purpose')] } }, D);
  const P = C.buildPieces(b, DP, new Map()); const without = P.filter(p => p.n !== 'Facet of Purpose'); const f = r => C.modScore('Better Already', 'legs', DP, r, PHX, 'mech');
  assert.ok(f(P).score < f(without).score && /Facet of Purpose/.test(f(P).fit.note)); assert.ok(!f(without).fit.note);
  const J = [...P, { g: 'mod', slot: 'legs', n: 'Better Already' }]; assert.ok(C.buildJobs(J, C.ixEval(J, PHX, DP, 'prism'), PHX, DP, 'mech').notes.some(n => /Better Already adds little/.test(n)));
});
t('exotics fill the jobs they are built for, and only with the ability or weapon they need', () => {
  const xa = n => ({ g: 'armor', slot: 'head', n, it: { kind: 'armor', name: n, rarity: 'Exotic', perks: [], stats: {} } }), sup = n => ({ g: 'subclass', slot: 'super', n });
  const jobs = P => { const r = C.buildJobs(P, C.ixEval(P, PHX, DP, ''), PHX, DP, 'mech'); return { ...r, by: (id, n) => r.jobs.find(j => j.id === id).by.find(x => P[x.i].n === n)?.w || 0 }; };
  const trace = wep('T', 'Trace Rifle', 'Strand', 'special'), heavy = wep('S', 'Sniper Rifle', 'Solar', 'heavy'), sword = wep('W', 'Sword', 'Void', 'heavy'), bow = wep('B', 'Combat Bow', 'Void', 'primary');
  const ceno = jobs([xa('Cenotaph Mask'), trace]); assert.strictEqual(ceno.by('ammo', 'Cenotaph Mask'), 2); assert.strictEqual(ceno.by('team', 'Cenotaph Mask'), 2);
  const no = jobs([xa('Cenotaph Mask'), heavy, sword, bow]); assert.strictEqual(no.by('ammo', 'Cenotaph Mask'), 0); assert.ok(no.notes.includes('Cenotaph Mask needs a Trace Rifle to do its job.'));
  assert.strictEqual(jobs([xa('Celestial Nighthawk'), sup('Golden Gun: Deadshot')]).by('damage', 'Celestial Nighthawk'), 2); assert.strictEqual(jobs([xa('Celestial Nighthawk'), sup('Gathering Storm')]).by('damage', 'Celestial Nighthawk'), 0);
  const ex = wep('Xenophage', 'Machine Gun', 'Solar', 'heavy'); assert.strictEqual(jobs([ex]).by('hits', 'Xenophage'), 0, 'slow-firing machine gun'); assert.strictEqual(jobs([ex]).by('clear', 'Xenophage'), 2);
});
t('team support: counts what reaches allies and names it', () => {
  const sub = (slot, n) => ({ g: 'subclass', slot, n }); const team = P => C.buildJobs(P, C.ixEval(P, PHX, DP, ''), PHX, DP, 'boss').jobs.find(j => j.id === 'team');
  const well = team([sub('super', 'Well of Radiance')]); assert.strictEqual(well.state, 'have'); assert.ok(well.need && well.by[0].gives.includes('Radiant'));
  assert.strictEqual(team([sub('aspects', 'Unbreakable')]).by.length, 0, 'a shield only for you is not team support');
  assert.strictEqual(team([{ g: 'mod', slot: 'head', n: 'Heavy Ammo Scout' }]).state, 'light');
  assert.strictEqual(team([]).state, 'none');
});
t('boss fights agree with the raid and dungeon guide picks', () => {
  const xw = (n, type, ammo) => { const w = wep(n, type, 'Void', ammo); w.it.rarity = 'Exotic'; const h = [...DP.ae.xh].find(([, v]) => v.n === n)?.[0]; if (h) w.it.hash = h; return w; };
  const sup = n => ({ g: 'subclass', slot: 'super', n }), xa = n => ({ g: 'armor', slot: 'head', n, it: { kind: 'armor', name: n, rarity: 'Exotic', perks: [], stats: {} } });
  const f = (P, size) => C.buildFights(P, PHX, DP, size), E = PHX.ph.fights.effort, ok = x => x.state === 'good' || x.state === 'strong';
  const fv = wep('Found Verdict', 'Shotgun', 'Arc', 'special'); fv.it.hash = '694500607'; const an = xw('Anarchy', 'Grenade Launcher', 'heavy'), mq = sup('Shadowshot: Moebius Quiver');
  const izzy = [xw("Izanagi's Burden", 'Sniper Rifle', 'special'), wep('Refurbished A499', 'Sniper Rifle', 'Kinetic', 'heavy')], div = xw('Divinity', 'Trace Rifle', 'special');
  // short melee phases: Anarchy with Found Verdict, the easy pick
  const af = f([an, fv]); assert.strictEqual(af.cells.c[0].state, 'strong'); assert.strictEqual(E[af.cells.c[0].effort], 'Easy and consistent');
  // long phases up close: Wolfsbane over Anarchy
  assert.ok(f([xw('Wolfsbane', 'Sword', 'heavy')]).cells.c[2].v > af.cells.c[2].v);
  // long ranged phases: Izanagi with A499 is the easy default; it holds on a moving boss with Divinity, and Divinity makes the crit easy
  const iz = f(izzy); assert.strictEqual(iz.cells.f[2].state, 'strong'); assert.strictEqual(E[iz.cells.f[2].effort], 'Easy and consistent');
  const izd = f([...izzy, div]); assert.ok(izd.cells.m[2].v > iz.cells.m[2].v); assert.strictEqual(izd.cells.m[2].state, 'strong'); assert.strictEqual(izd.cells.m[2].crit, 0);
  // Leviathan's Breath with Moebius Quiver: convenient in short and medium phases, runs dry in long ones
  const lb = f([xw("Leviathan's Breath", 'Combat Bow', 'heavy'), mq]); assert.strictEqual(lb.cells.f[0].state, 'strong'); assert.ok(!ok(lb.cells.f[2])); assert.ok(ok(lb.cells.m[0]));
  // Truth: strong burst, but it takes setup and fades in long phases
  const tr = f([xw('Truth', 'Rocket Launcher', 'heavy')]); assert.strictEqual(E[tr.cells.f[0].effort], 'Takes practice'); assert.ok(tr.notes.some(x => /Truthseeker/.test(x))); assert.ok(!ok(tr.cells.f[2]));
  // rockets and shotguns struggle on a moving boss; One Thousand Voices holds
  const hz = wep('Hezen Vengeance', 'Rocket Launcher', 'Void', 'heavy'); hz.it.hash = '2265407516'; const st = f([xw('Still Hunt', 'Hand Cannon', 'special'), hz]); assert.ok(st.cells.m[0].v < st.cells.f[0].v);
  const ok1 = f([xw('One Thousand Voices', 'Fusion Rifle', 'heavy')]); assert.strictEqual(ok1.cells.m[1].v, ok1.cells.f[1].v); assert.ok(ok1.notes.some(x => /agree on it as a team/.test(x)));
  // parasite then Super for very short windows
  assert.ok(ok(f([xw('Parasite', 'Grenade Launcher', 'heavy')]).cells.f[0]));
  // Moebius crossbows and Hierarchy for long phases with a huge crit, best in a full team
  const hn = [xw('Hierarchy of Needs', 'Combat Bow', 'primary'), mq]; assert.strictEqual(f(hn).cells.f[2].state, 'strong'); assert.ok(f(hn, '1').cells.f[2].v < f(hn).cells.f[2].v, 'Hierarchy needs a teammate’s ring');
  // dungeons: Supers carry more, the floor is lower, and the small-team note shows
  assert.ok(f([sup('Blade Barrage')], '3').cells.f[0].v > f([sup('Blade Barrage')]).cells.f[0].v);
  const lin = [wep('Lin', 'Linear Fusion Rifle', 'Arc', 'heavy')]; assert.ok(!ok(f(lin).cells.f[2])); assert.ok(ok(f(lin, '3').cells.f[2]), 'a linear is enough for a dungeon');
  assert.ok(f(lin, '3').notes.some(x => /small team/.test(x))); assert.ok(!f(lin).notes.some(x => /small team/.test(x)));
  assert.ok(f([xw('Gjallarhorn', 'Rocket Launcher', 'heavy')]).notes.some(x => /teammates’ rocket/.test(x))); assert.strictEqual(C.buildFights([], PHX, DP, 'bogus').cells.f[0].state, 'none');
  // mechanics tools: a rapid-fire sniper, a rocket sidearm, a trace or Shoot to Loot
  const job = P => C.buildJobs(P, C.ixEval(P, PHX, DP, ''), PHX, DP, 'mech').jobs.find(j => j.id === 'tools');
  assert.strictEqual(job([]).state, 'none'); assert.ok(job([]).need); assert.strictEqual(job([wep('Rf', 'Sniper Rifle', 'Arc', 'special', 'Rapid-Fire Frame')]).state, 'have');
  assert.strictEqual(job([wep('Rs', 'Sidearm', 'Arc', 'special', 'Rocket-Assisted Frame')]).state, 'have'); const sl = wep('Sl', 'Hand Cannon', 'Arc', 'primary'); sl.it.perks = [{ n: 'Shoot to Loot', s: true }];
  assert.strictEqual(job([sl]).state, 'have'); assert.strictEqual(job([wep('Hc', 'Hand Cannon', 'Arc', 'primary')]).state, 'none');
});

t('job corrections: Super mods, small ammo help, any Solar knife, overlaps and dead artifact perks', () => {
  const art = n => ({ g: 'artifact', slot: 'artifact', n }), mod = (n, slot = 'class') => ({ g: 'mod', slot, n }), sub = (slot, n) => ({ g: 'subclass', slot, n });
  const jobs = (P, role = 'boss') => C.buildJobs(P, C.ixEval(P, PHX, DP, ''), PHX, DP, role), st = (P, id, role) => jobs(P, role).jobs.find(j => j.id === id).state, says = (P, re, role) => jobs(P, role).notes.some(x => re.test(x));
  // two Dynamo cover Super generation; one helps; mods that wait for kills or only raise the stat never cover it alone
  assert.strictEqual(st([mod('Dynamo')], 'supergen'), 'light'); assert.strictEqual(st([mod('Dynamo'), mod('Dynamo')], 'supergen'), 'have');
  assert.strictEqual(st([mod('Super Font', 'legs'), mod('Super Font', 'legs'), mod('Hands-On', 'head'), mod('Ashes to Assets', 'head')], 'supergen'), 'light');
  assert.strictEqual(st([mod('Dynamo'), mod('Hands-On', 'head')], 'supergen'), 'have');
  const d = C.modRule('Dynamo', PHX); assert.strictEqual(d.max, 2); assert.strictEqual(d.x[2], 0); assert.strictEqual(C.modRule('Hands-On', PHX).max, undefined);
  // Gold from Lead is a small help
  assert.strictEqual(st([art('Gold from Lead')], 'ammo', ''), 'light');
  // Caliban's Hand takes any Solar knife, not another melee
  const cal = m => [{ g: 'armor', slot: 'arms', n: "Caliban's Hand", it: { kind: 'armor', name: "Caliban's Hand", rarity: 'Exotic', perks: [], stats: {} } }, sub('super', 'Blade Barrage'), sub('melee', m), sub('grenade', 'Tripmine Grenade'), sub('classAbility', "Gambler's Dodge")];
  for (const k of ['Knife Trick', 'Proximity Explosive Knife', 'Lightweight Knife', 'Weighted Throwing Knife']) assert.ok(!says(cal(k), /needs a Solar knife/), k);
  assert.ok(says(cal('Snare Bomb'), /Hand needs a Solar knife to do its job/));
  // effects that overlap
  const vwc = art('Void Weapon Channeling'), surge = mod('Void Weapon Surge', 'legs');
  assert.ok(says([vwc, surge], /don’t add up/)); assert.ok(!says([vwc, mod('Arc Weapon Surge', 'legs')], /don’t add up/)); assert.ok(!says([surge], /don’t add up/));
  const vw = wep('V', 'Auto Rifle', 'Void', 'primary'); assert.ok(C.fitScore(surge, [vw, vwc], PHX, DP, 'boss').score < C.fitScore(surge, [vw], PHX, DP, 'boss').score);
  assert.ok(says([{ g: 'armor', slot: 'set', n: 'Shock and Clear' }, sub('fragments', 'Spark of Ions')], /slot is free/));
  for (const s of ['Needlestorm', 'Silkstrike', 'Bladefury']) assert.ok(says([art('Limit Break'), sub('super', s)], /critical health/), s); assert.ok(!says([art('Limit Break'), sub('super', 'Thundercrash')], /critical health/));
  // perks that do nothing score nothing and say so
  assert.ok(says([art('Creeping Chill')], /doesn’t work/, '')); assert.ok(says([art('Torch')], /nothing against bosses/)); assert.ok(!says([art('Torch')], /nothing against bosses/, 'clear'));
  const stasis = [wep('S', 'Auto Rifle', 'Stasis', 'primary')]; assert.strictEqual(C.fitScore(art('Creeping Chill'), stasis, PHX, DP, '').score, 0); assert.strictEqual(C.fitScore(art('Torch'), stasis, PHX, DP, 'boss').score, 0);
});

t('Staying alive: healing, protection and enemy control are judged apart, and the purpose says how many it wants', () => {
  const sub = (slot, n) => ({ g: 'subclass', slot, n }), mod = n => ({ g: 'mod', slot: 'chest', n });
  const alive = (P, role = 'surv') => C.buildJobs(P, C.ixEval(P, PHX, DP, ''), PHX, DP, role).jobs.find(j => j.id === 'alive'), st = (P, id) => alive(P).parts.find(p => p.id === id).state;
  assert.deepStrictEqual(alive([]).parts.map(p => p.state), ['none', 'none', 'none']); assert.strictEqual(alive([]).state, 'none');
  const heal = sub('grenade', 'Healing Grenade'), wall = sub('classAbility', 'Rally Barricade'), stop = sub('grenade', 'Shackle Grenade');
  assert.strictEqual(st([heal], 'heal'), 'have'); assert.strictEqual(st([heal], 'control'), 'none'); assert.strictEqual(st([wall], 'guard'), 'have'); assert.strictEqual(st([stop], 'control'), 'have');
  // one part is enough for boss damage; survival and mechanics want two
  assert.strictEqual(alive([heal]).state, 'light'); assert.strictEqual(alive([heal], 'mech').state, 'light'); assert.strictEqual(alive([heal], 'boss').state, 'have'); assert.strictEqual(alive([heal, wall]).state, 'have');
  // the advice names only what's missing
  assert.ok(/wants two of the three\. Add a shield or damage resistance, or a way to stop/.test(alive([heal]).fix) && !/heals you/.test(alive([heal]).fix));
  // small resistances from mods never cover protection, however many; big ones do
  assert.strictEqual(st([mod('Concussive Dampener'), mod('Void Resistance'), mod('Arc Resistance'), sub('fragments', 'Facet of Protection')], 'guard'), 'light');
  // a piece can count for two parts, but shows once for the whole job
  const rift = [sub('classAbility', 'Healing Rift')]; assert.strictEqual(st(rift, 'heal'), 'have'); assert.strictEqual(st(rift, 'guard'), 'have'); assert.strictEqual(alive(rift).by.length, 1);
  // the notes tell healing and protection apart from control
  const tips = C.buildTips([heal, wall, sub('melee', 'Frenzied Blade')], C.ixEval([heal, wall, sub('melee', 'Frenzied Blade')], PHX, DP, ''), PHX, DP, 'surv').find(x => x.h === 'Staying alive').l.join(' ');
  assert.ok(/healing and protection: Healing Grenade and Rally Barricade/.test(tips) && /Keep enemies off you with Frenzied Blade/.test(tips), tips);
});

t('boss fights and artifacts follow the damage meta: floor, boosts, warnings, openers, Super generation', () => {
  const xw = (n, type, ammo) => { const w = wep(n, type, 'Void', ammo); w.it.rarity = 'Exotic'; const h = [...DP.ae.xh].find(([, v]) => v.n === n)?.[0]; if (h) w.it.hash = h; return w; };
  const sup = n => ({ g: 'subclass', slot: 'super', n }), xa = n => ({ g: 'armor', slot: 'head', n, it: { kind: 'armor', name: n, rarity: 'Exotic', perks: [], stats: {} } }), art = n => ({ g: 'artifact', slot: 'artifact', n });
  const f = (P, size) => C.buildFights(P, PHX, DP, size), ok = x => x.state === 'good' || x.state === 'strong';
  // weak setups stay below good and say why
  for (const P of [[xw('Outbreak Perfected', 'Pulse Rifle', 'primary')], [xa('Peacekeepers'), wep('Smg', 'Submachine Gun', 'Arc', 'primary')]]) { const r = f(P); assert.ok(![...r.cells.c, ...r.cells.f].some(ok)); assert.ok(r.notes.some(x => /under 6,000/.test(x))); }
  // Parasite boosts primaries and specials; Path of Burning Steps solar weapons; Turncoat heavy grenade launchers; CCN Thundercrash; Kinetic Rupture Izanagi
  const st = xw('Still Hunt', 'Hand Cannon', 'special'), par = xw('Parasite', 'Grenade Launcher', 'heavy');
  assert.ok(f([st, par]).cells.f[0].v >= f([st]).cells.f[0].v); assert.ok(f([st, par]).notes.some(x => /worm byproduct/.test(x)));
  const sol = wep('Sol', 'Sniper Rifle', 'Solar', 'heavy'); assert.ok(f([sol, xa('The Path of Burning Steps')]).cells.f[1].v > f([sol]).cells.f[1].v);
  const gl = wep('Gl', 'Grenade Launcher', 'Arc', 'heavy'); assert.ok(f([gl]).cells.f.every(x => x.v < 1.5), 'heavy grenade launchers are under the floor'); assert.ok(f([gl, xw('Turncoat', 'Hand Cannon', 'primary')]).notes.some(x => /carries over/.test(x)));
  assert.ok(f([sup('Thundercrash'), art('Conductive Cosmic Needle')]).cells.c[0].v > f([sup('Thundercrash')]).cells.c[0].v);
  const iz = [xw("Izanagi's Burden", 'Sniper Rifle', 'special')]; assert.ok(f([...iz, art('Kinetic Rupture')]).cells.f[1].v > f(iz).cells.f[1].v);
  assert.ok(f([art('Kinetic Rupture'), sol]).notes.some(x => /lowers damage/.test(x))); assert.ok(!f([art('Kinetic Rupture'), ...iz]).notes.some(x => /lowers damage/.test(x)));
  // warnings
  const clash = P => C.buildJobs(P, C.ixEval(P, PHX, DP, ''), PHX, DP, 'boss').notes;
  assert.ok(clash([art('Argent Quiver'), wep('Xb', 'Combat Bow', 'Solar', 'heavy')]).some(x => /crossbow swap/.test(x))); assert.ok(!clash([art('Argent Quiver')]).some(x => /crossbow swap/.test(x)));
  assert.ok(clash([xa('Dawn Chorus'), sup('Song of Flame')]).some(x => /snap ignitions/.test(x)));
  assert.ok(f([wep('Rl', 'Rocket Launcher', 'Solar', 'heavy')]).notes.some(x => /hurt you/.test(x)));
  assert.ok(f([xw('Witherhoard', 'Grenade Launcher', 'primary')]).notes.some(x => /only one player/.test(x)));
  // burst openers
  assert.ok(f([xw('Truth', 'Rocket Launcher', 'heavy')]).notes.some(x => /^Truth front-loads/.test(x))); assert.ok(!f([wep('Rl', 'Rocket Launcher', 'Solar', 'heavy')]).notes.some(x => /front-loads/.test(x)));
  // Super generation job
  const job = P => C.buildJobs(P, C.ixEval(P, PHX, DP, ''), PHX, DP, 'boss').jobs.find(j => j.id === 'supergen');
  assert.strictEqual(job([]).state, 'none'); assert.strictEqual(job([wep('Fr', 'Fusion Rifle', 'Arc', 'special')]).state, 'have'); assert.strictEqual(job([art('Elemental Supercharger')]).state, 'none', 'needs a weapon that matches the Super');
  assert.strictEqual(job([art('Elemental Supercharger'), { ...sup('Song of Flame'), el: 'solar' }, wep('S', 'Sidearm', 'Solar', 'primary')]).state, 'have'); assert.strictEqual(job([art('Elemental Supercharger'), { ...sup('Song of Flame'), el: 'solar' }, wep('S', 'Sidearm', 'Void', 'primary')]).state, 'none');
  assert.strictEqual(C.buildJobs([], C.ixEval([], PHX, DP, ''), PHX, DP, 'clear').jobs.find(j => j.id === 'supergen').need, false);
  // artifact perks by team size, purpose, partner piece and Overload weapon
  const ap = (n, P, role, size) => C.fitScore(art(n), P, PHX, DP, role, 0, size).score;
  assert.ok(ap('Solo Operative', [], 'boss', '1') > ap('Solo Operative', [], 'boss', ''));
  const fus = [wep('Fr', 'Fusion Rifle', 'Arc', 'special')]; assert.ok(ap('Particle Reconstruction', fus, 'boss', '1') > ap('Particle Reconstruction', fus, 'boss', ''));
  assert.ok(ap('Thunderous Retort', [sup('Thundercrash')], 'boss') > ap('Thunderous Retort', [sup('Golden Gun: Marksman')], 'boss'));
  const solw = [wep('Sw', 'Auto Rifle', 'Solar', 'primary')]; assert.ok(ap('Cauterized Darkness', solw, 'clear') > ap('Cauterized Darkness', solw, 'boss'));
  const ov = wep('Ov', 'Auto Rifle', 'Arc', 'primary'); ov.it.breaker = 'Disruption'; assert.ok(ap('Elemental Supercharger', [ov, { ...sup('Any'), el: ov.it.element.toLowerCase() }], 'boss') > ap('Elemental Supercharger', [wep('Pl', 'Auto Rifle', 'Arc', 'primary'), { ...sup('Any'), el: 'arc' }], 'boss'));
  { const izk = xw("Izanagi's Burden", 'Sniper Rifle', 'special'); izk.it.element = 'Kinetic'; assert.ok(ap('Kinetic Rupture', [izk], 'boss') > ap('Kinetic Rupture', [wep('Kr', 'Auto Rifle', 'Kinetic', 'primary')], 'boss')); }
});

t('covered choices, rocket artifacts, evasion, micro-missile launchers and measured Supers', () => {
  const sub = (slot, n) => ({ g: 'subclass', slot, n }), art = n => ({ g: 'artifact', slot: 'artifact', n }), xa = (n, slot) => ({ g: 'armor', slot, n, it: { kind: 'armor', name: n, rarity: 'Exotic', perks: [], stats: {} } });
  const fit = (p, P, role = '') => C.fitScore(p, P, PHX, DP, role), notes = P => C.buildJobs(P, C.ixEval(P, PHX, DP, ''), PHX, DP, 'boss').notes;
  // Speedloader Slacks already does what Marksman's Dodge does; without the exotic that dodge keeps its worth
  const slacks = xa('Speedloader Slacks', 'legs'), md = sub('classAbility', "Marksman's Dodge"), ad = sub('classAbility', "Acrobat's Dodge");
  for (const r of ['', 'boss', 'clear']) assert.ok(fit(md, [slacks], r).fit.base < fit(ad, [slacks], r).fit.base, 'dodge ' + r);
  assert.ok(fit(md, []).fit.base > fit(ad, []).fit.base); assert.ok(/adds little next to Speedloader Slacks/.test(fit(md, [slacks]).fit.note));
  assert.ok(notes([slacks, md]).some(x => /already reloads/.test(x))); assert.ok(!notes([slacks, ad]).some(x => /already reloads/.test(x)));
  // radiant doesn't add to Hazardous Propulsion's rocket bonus
  const hp = xa('Hazardous Propulsion', 'chest'), dawn = sub('fragments', 'Facet of Dawn'); const w0 = fit(dawn, [], 'boss').fit, w1 = fit(dawn, [hp], 'boss').fit;
  assert.ok(w1.base + w1.role < (w0.base + w0.role) / 2, JSON.stringify([w0, w1])); assert.ok(notes([hp, dawn]).some(x => /doesn’t add to/.test(x))); assert.ok(!notes([hp]).length);
  // artifact perks made for rockets rise with a rocket launcher, not with a grenade launcher
  const rl = wep('Rl', 'Rocket Launcher', 'Void', 'heavy'), gl = wep('Gl', 'Grenade Launcher', 'Void', 'heavy');
  assert.ok(fit(art('Blast Radius'), [rl], 'boss').fit.role > fit(art('Blast Radius'), [gl], 'boss').fit.role); assert.strictEqual(fit(art('Argent Ordnance'), [gl], 'boss').score, 0);
  // enemies missing you: Heat Rises protects, Skulking Wolf helps a little
  const guard = P => C.buildJobs(P, C.ixEval(P, PHX, DP, 'solar'), PHX, DP, 'surv').jobs.find(j => j.id === 'alive').parts.find(p => p.id === 'guard').state;
  const sw = wep('Sw', 'Auto Rifle', 'Solar', 'primary'), plain = guard([sw]); sw.it.perks = [{ n: 'Skulking Wolf', s: true }];
  assert.strictEqual(plain, 'none'); assert.strictEqual(guard([sw]), 'light'); assert.strictEqual(guard([sub('aspects', 'Heat Rises')]), 'have');
  // micro-missile grenade launchers clear groups
  const clear = fr => { const P = [wep('M', 'Grenade Launcher', 'Kinetic', 'special', fr)]; return C.buildJobs(P, C.ixEval(P, PHX, DP, ''), PHX, DP, 'clear').jobs.find(j => j.id === 'clear').state; };
  assert.strictEqual(clear('Micro-Missile Frame'), 'have'); assert.strictEqual(clear('Lightweight Frame'), 'none');
  // Supers say what they measured; one weaker than a weapon fills no cell
  const f = n => C.buildFights([sub('super', n)], PHX, DP);
  assert.ok(f('Blade Barrage').groups.tip.some(x => /13,000/.test(x))); const wr = f("Winter's Wrath"); assert.ok(wr.groups.tip.some(x => /2,300/.test(x))); assert.ok([...wr.cells.c, ...wr.cells.f, ...wr.cells.m].every(x => x.state === 'none'));
  assert.strictEqual(f('Gathering Storm').cells.f[0].state, 'good'); assert.strictEqual(f('Glacial Quake').cells.f[0].state, 'none'); assert.strictEqual(f('Glacial Quake').cells.c[1].state, 'good');
});

t('boss fights: range, length and crit spot follow from the weapons, Super and exotics', () => {
  const xw = (n, type, ammo) => { const w = wep(n, type, 'Void', ammo); w.it.rarity = 'Exotic'; const h = [...DP.ae.xh].find(([, v]) => v.n === n)?.[0]; if (h) w.it.hash = h; return w; };
  const sup = n => ({ g: 'subclass', slot: 'super', n }), xa = n => ({ g: 'armor', slot: 'head', n, it: { kind: 'armor', name: n, rarity: 'Exotic', perks: [], stats: {} } });
  const f = P => { const r = C.buildFights(P, PHX, DP); return { ...r, far: r.cells.f.map(x => x.state), near: r.cells.c.map(x => x.state), line: C.fightLine(r, PHX.ph.fights) }; };
  const truth = f([xw('Truth', 'Rocket Launcher', 'heavy')]); assert.deepStrictEqual(truth.far, ['strong', 'strong', 'some']); assert.strictEqual(truth.line, 'Strong in short and medium fights at range. No crit spot needed. Holds up when the boss moves.'); assert.ok(/runs out of ammo/.test(truth.notes[0]));
  const shot = wep('Threat Level', 'Shotgun', 'Kinetic', 'special'); shot.it.hash = '950894542'; const par = xw('Parasite', 'Grenade Launcher', 'heavy');
  assert.deepStrictEqual(f([par, shot]).near, ['strong', 'strong', 'strong']); assert.ok(/any length up close\. Needs a crit/.test(f([par, shot]).line)); assert.strictEqual(f([par]).near[2], 'none', 'Parasite alone does not last');
  assert.deepStrictEqual(f([xw('Wolfsbane', 'Sword', 'heavy')]).far, ['none', 'none', 'none']);
  const a499 = f([xw("Izanagi's Burden", 'Sniper Rifle', 'special'), wep('Refurbished A499', 'Sniper Rifle', 'Kinetic', 'heavy')]); assert.deepStrictEqual(a499.far, ['good', 'strong', 'strong']); assert.strictEqual(a499.cells.f[1].crit, 2);
  const song = f([sup('Song of Flame'), xa("Winter's Guile")]); assert.deepStrictEqual(song.near, ['strong', 'strong', 'none']); assert.strictEqual(f([sup('Song of Flame')]).near[0], 'good');
  assert.strictEqual(f([sup('Thundercrash'), xa('Cuirass of the Falling Star')]).near[0], 'strong'); assert.ok(!f([xw('Xenophage', 'Machine Gun', 'heavy')]).far.includes('good'), 'an exotic marked bad for damage stays low');
  assert.strictEqual(f([xw('Merciless', 'Fusion Rifle', 'special')]).backup.length, 1); assert.ok(/^Nothing here/.test(f([]).line)); assert.strictEqual(C.buildFights([], null, DP), null);
  const hon = xw('Hierarchy of Needs', 'Combat Bow', 'primary'), mq = sup('Shadowshot: Moebius Quiver');
  assert.ok(f([hon, mq]).cells.f[2].v > 2 * f([hon]).cells.f[2].v, 'Hierarchy is a Hunter setup'); assert.ok(f([hon]).notes.some(x => /without Moebius Quiver/.test(x))); assert.ok(!f([hon, mq]).notes.some(x => /without Moebius/.test(x)));
  assert.ok(f([xa("Fortune's Favor")]).notes.some(x => /Healing Rift/.test(x)), 'what the team must bring');
  const gj = f([xw('Gjallarhorn', 'Rocket Launcher', 'heavy')]); assert.ok(gj.cells.f.every(x => x.v < 1.5), 'under the floor'); assert.ok(gj.notes.some(x => /under 6,000/.test(x)));
  assert.strictEqual(f([sup('Grapple'), { g: 'subclass', slot: 'melee', n: 'Combination Blow' }]).cells.c.find(x => x.state !== 'none')?.effort, 3);
  const tl = shot, stl = wep('Ikelos', 'Sniper Rifle', 'Void', 'special'); stl.it.perks = [{ n: 'Shoot to Loot', s: true }];
  assert.ok(f([par, tl]).notes.some(x => /pick up its ammo bricks/.test(x))); assert.ok(!f([par, tl, stl]).notes.some(x => /ammo bricks/.test(x))); assert.ok(!f([par, tl, xa('Speedloader Slacks')]).notes.some(x => /ammo bricks/.test(x)));
  const wb = xw('Wolfsbane', 'Sword', 'heavy'), wbBa = xw('Wolfsbane', 'Sword', 'heavy'); wbBa.it.perks = [{ n: 'Burning Ambition', s: true }];
  assert.ok(f([wbBa, xa('Dawn Chorus')]).cells.c[0].v > f([wb, xa('Dawn Chorus')]).cells.c[0].v, 'Dawn Chorus doubles Burning Ambition ignitions');
  const clash = P => C.buildJobs(P, C.ixEval(P, PHX, DP, 'solar'), PHX, DP, 'boss').notes;
  assert.ok(clash([xa('Dawn Chorus'), { g: 'subclass', slot: 'aspects', n: 'Hellion' }]).some(x => /caps ignitions/.test(x))); assert.ok(!clash([xa('Dawn Chorus')]).some(x => /caps ignitions/.test(x)));
  assert.ok(clash([xa("Fortune's Favor"), par]).some(x => /only on part of the time/.test(x)));
  { const a = f([par]).cells, b = f([par, xa("Fortune's Favor")]).cells; for (const k of ['c', 'f']) { assert.strictEqual(a[k][0].v, 2); assert.strictEqual(b[k][0].v, 2.25, 'Fortune’s Favor gives Parasite a partial boost'); } }
  assert.strictEqual(f([xw('Gjallarhorn', 'Rocket Launcher', 'heavy'), xa("Fortune's Favor")]).cells.f[0].v, Math.min(1.4, f([xw('Gjallarhorn', 'Rocket Launcher', 'heavy')]).cells.f[0].v + 0.5));
  assert.ok(clash([mq, xw('Tractor Cannon', 'Shotgun', 'heavy')]).some(x => /replaces Tractor/.test(x))); assert.ok(clash([{ g: 'armor', slot: 'set', n: 'High Noon' }, xw('Divinity', 'Trace Rifle', 'special')]).some(x => /Divinity’s bubble/.test(x)));
  const jobs = P => { const r = C.buildJobs(P, C.ixEval(P, PHX, DP, ''), PHX, DP, 'boss'); return (id, n) => r.jobs.find(j => j.id === id).by.find(x => P[x.i].n === n)?.w || 0; };
  assert.strictEqual(jobs([xa("Winter's Guile")])('damage', "Winter's Guile"), 1); assert.strictEqual(jobs([xa("Winter's Guile"), sup('Song of Flame')])('damage', "Winter's Guile"), 2);
  assert.strictEqual(jobs([par, shot])('damage', 'Parasite'), 2); assert.strictEqual(jobs([{ g: 'subclass', slot: 'classAbility', n: 'Empowering Rift' }])('team', 'Empowering Rift'), 2);
  assert.strictEqual(jobs([wep('Sup', 'Auto Rifle', 'Solar', 'primary', 'Support Frame')])('team', 'Sup'), 2); assert.strictEqual(jobs([xw('Hierarchy of Needs', 'Combat Bow', 'primary')])('team', 'Hierarchy of Needs'), 2);
});
t('exotic armor: tier and marks set its strength, jobs and labels follow the review', () => {
  const xa = n => ({ g: 'armor', slot: 'head', n, it: { kind: 'armor', name: n, rarity: 'Exotic', perks: [], stats: {} } }), s = (slot, n) => ({ g: 'subclass', slot, n, subEl: 'solar' });
  const solar = [s('super', 'Well of Radiance'), s('melee', 'Incinerator Snap'), s('grenade', 'Healing Grenade'), s('classAbility', 'Empowering Rift')];
  const f = (n, role, rest = solar) => C.fitScore(xa(n), rest, PHX, DP, role); const boots = f('Boots of the Assembler', 'mech');
  assert.strictEqual(boots.fit.tier, 'S'); assert.strictEqual(boots.fit.base, 10); assert.strictEqual(boots.fit.role, 6, 'optimal utility');
  assert.ok(f('Sanguine Alchemy', 'boss').score > f('Boots of the Assembler', 'boss').score, 'boss damage reads the DPS mark');
  assert.ok(f('Karnstein Armlets', 'surv').score > f('Sanguine Alchemy', 'surv').score); assert.ok(f('Verity\'s Brow', 'clear').score > f('Claws of Ahamkara', 'clear').score);
  const gm = f('Geomag Stabilizers', 'boss'); assert.ok(gm.fit.base < 2 && /needs Chaos Reach/.test(gm.fit.note), 'a full solar kit has no room for Chaos Reach');
  assert.ok(!/needs/.test(f('Geomag Stabilizers', 'boss', []).fit.note), 'an empty build is not missing anything');
  assert.strictEqual(C.fitScore({ g: 'armor', slot: 'head', n: 'Plain Hood', it: { kind: 'armor', name: 'Plain Hood', perks: [], stats: {} } }, solar, PHX, DP, 'mech').fit.tier, '');
  const by = (P, id) => C.buildJobs(P, C.ixEval(P, PHX, DP, 'solar'), PHX, DP, 'mech').jobs.find(j => j.id === id).by.find(x => x.i === 0)?.w || 0;
  assert.strictEqual(by([xa('Dawn Chorus'), ...solar], 'clear'), 2, 'any ignition build, not only Daybreak'); assert.strictEqual(by([xa('Swarmers')], 'clear'), 0);
  assert.strictEqual(by([xa('Speaker\'s Sight'), ...solar], 'alive'), 1, 'a slow heal only helps'); assert.strictEqual(by([xa('Karnstein Armlets'), ...solar], 'alive'), 2);
  assert.strictEqual(by([xa('Sanguine Alchemy'), ...solar], 'damage'), 1); assert.strictEqual(by([xa('Sanguine Alchemy'), ...solar, wep('S', 'Sniper Rifle', 'Solar', 'heavy')], 'damage'), 2);
  assert.deepStrictEqual(C.exoticLabels('Nothing Manacles', PHX).map(x => x.k), ['fades']); assert.deepStrictEqual(C.exoticLabels('Sanguine Alchemy', PHX).map(x => x.l), ['Swap exotic']);
  // Titan and Hunter
  const one = (n, id, ...rest) => by([xa(n), ...rest], id), heavy = wep('S', 'Sniper Rifle', 'Solar', 'heavy');
  const maul = [s('super', 'Burning Maul'), s('melee', 'Throwing Hammer'), s('grenade', 'Thermite Grenade'), s('classAbility', 'Towering Barricade')];
  assert.strictEqual(one('Fortune\'s Favor', 'damage'), 1); assert.strictEqual(one('Fortune\'s Favor', 'damage', heavy), 2, 'a weapon damage exotic needs the weapon');
  for (const n of ['Hazardous Propulsion', 'Hallowfire Heart', 'Armamentarium']) assert.strictEqual(one(n, 'damage', ...maul), 1, n + ' only helps');
  assert.strictEqual(one('Lucky Pants', 'damage', wep('H', 'Hand Cannon', 'Solar', 'primary')), 1); assert.strictEqual(one('Oathkeeper', 'damage', wep('B', 'Combat Bow', 'Solar', 'primary')), 0);
  for (const n of ['Synthoceps', 'Wormgod Caress']) assert.strictEqual(one(n, 'clear'), 2, n);
  assert.strictEqual(one('Mask of Bakris', 'clear', heavy), 1); assert.strictEqual(one('Mask of Bakris', 'clear', wep('A', 'Fusion Rifle', 'Arc', 'special')), 2, 'its bonus is for Arc and Stasis weapons');
  for (const n of ['Dunemarchers', 'Balance of Power', 'Raiju\'s Harness']) assert.strictEqual(one(n, 'clear', s('melee', 'Threaded Specter')), 0, n);
  assert.strictEqual(one('Aeon Safe', 'ammo'), 1); assert.strictEqual(one('Crest of Alpha Lupi', 'team', ...maul), 1); assert.strictEqual(one('Antaeus Wards', 'alive'), 0); assert.strictEqual(one('Loreley Splendor Helm', 'alive', ...maul), 1);
  const wall = s('classAbility', 'Towering Barricade'), panic = (...P) => { const r = C.buildJobs(P, C.ixEval(P, PHX, DP, 'stasis'), PHX, DP, 'mech'); return [r.jobs.find(j => j.id === 'panic').state, r.notes.some(x => /changes Towering Barricade/.test(x))]; };
  assert.deepStrictEqual(panic(xa('Synthoceps'), wall), ['have', false]); assert.deepStrictEqual(panic(xa('Hoarfrost-Z'), wall, s('super', 'Glacial Quake')), ['none', true], 'a wall of crystals is no panic button'); assert.deepStrictEqual(panic(xa('Hoarfrost-Z'), wall, s('super', 'Burning Maul')), ['have', false], 'it only changes the barricade with a Stasis Super');
  assert.ok(C.buildJobs([xa('Arbor Warden'), wall], C.ixEval([xa('Arbor Warden'), wall], PHX, DP, 'solar'), PHX, DP, 'mech').notes.some(x => /Arbor Warden changes/.test(x)));
  for (const [n, k] of [['Hoarfrost-Z', 'cost'], ['Mechaneer\'s Tricksleeves', 'cost'], ['Shinobu\'s Vow', 'holds'], ['Caliban\'s Hand', 'fades'], ['Fr0st-EE5', 'swap']]) assert.deepStrictEqual(C.exoticLabels(n, PHX).map(x => x.k), [k], n);
  assert.deepStrictEqual(C.exoticLabels('__proto__', PHX), []); assert.deepStrictEqual(C.exoticLabels('Nothing Manacles', null), []);
});
// Finish this build (Core.fillSearch) on a small made-up vault
const FD = { ...DP, sock: RD('sockets.json'), artp: PHX.art };
const FV = (() => { let n = 1; const id = () => String(7000 + n++); const el = { kinetic: 'Kinetic', energy: 'Solar', power: 'Void' };
  const w = (slot, name, type, ammo, x = {}) => ({ id: id(), hash: '9' + n, name, kind: 'weapon', type, element: el[slot], ammo, category: slot === 'kinetic' ? 'KineticSlot' : slot, rarity: 'Legendary', frame: '', perks: [], stats: {}, rating: 60, ...x });
  const a = (type, st, x = {}) => ({ id: id(), hash: '8' + n, name: 'Plain ' + type, kind: 'armor', type, category: type, equippable: 'Titan', rarity: 'Legendary', tier: 4, energy: 10, perks: [], base: { ...st }, stats: { ...st }, ...x });
  const T = ['Helmet', 'Gauntlets', 'Chest Armor', 'Leg Armor', 'Titan Mark'];
  return [w('kinetic', 'K1', 'Hand Cannon', 'primary'), w('kinetic', 'K Junk', 'Trace Rifle', 'special', { tag: 'junk', rating: 100 }), w('energy', 'E1', 'Shotgun', 'special'), w('energy', 'E Exotic', 'Trace Rifle', 'special', { rarity: 'Exotic' }), w('power', 'P1', 'Rocket Launcher', 'heavy'), w('power', 'P Exotic', 'Sword', 'heavy', { rarity: 'Exotic' }),
    ...T.flatMap(t => [a(t, { Weapons: 30, Health: 25, Class: 20 }), a(t, { Melee: 30, Grenade: 5, Super: 5 }), a(t, { Weapons: 90, Health: 90 }, { equippable: 'Hunter', name: 'Wrong class' })]),
    a('Helmet', { Health: 30 }, { rarity: 'Exotic', name: 'Helm of Saint-14' }), a('Chest Armor', { Health: 30 }, { rarity: 'Exotic', name: 'Cuirass of the Falling Star' })]; })();
const FB = new Map(FV.map(i => [i.id, i])), fref = nm => { const i = FV.find(x => x.name === nm); return { id: i.id, hash: i.hash, name: i.name }; };
t('finish this build: fills every slot, keeps what was chosen and stays inside the limits', () => {
  for (const role of ['', 'boss', 'mech', 'clear', 'surv']) {
    const b = vt(role); b.w.energy = fref('E Exotic'); b.mods = { head: [null, 'Heavy Ammo Finder'] }; const before = JSON.stringify(b);
    const r = C.fillBuild(b, FV, FD, PHX), o = r.b; assert.strictEqual(JSON.stringify(b), before, 'the build itself is not touched');
    for (const k of ['super', 'classAbility', 'grenade', 'melee']) assert.strictEqual(o.sub[k], b.sub[k]); assert.deepStrictEqual(o.sub.aspects, b.sub.aspects); assert.strictEqual(o.w.energy.name, 'E Exotic');
    assert.ok(o.mods.head.includes('Heavy Ammo Finder')); assert.deepStrictEqual(r.empty, []); assert.ok(o.sub.movement && o.sub.fragments.length === C.fragSlots(o, FD));
    const it = [...Object.values(o.w), ...Object.values(o.a)].map(x => FB.get(x.id)); assert.strictEqual(it.length, 8);
    assert.strictEqual(it.filter(i => i.kind === 'weapon' && i.rarity === 'Exotic').length, 1, 'one exotic weapon'); assert.ok(it.filter(i => i.kind === 'armor' && i.rarity === 'Exotic').length <= 1, 'one exotic armor piece');
    assert.ok(!it.some(i => i.tag === 'junk' || i.name === 'Wrong class'), 'no junk, no other class');
    assert.ok(o.art.length <= C.ART_MAX); assert.deepStrictEqual(C.artValid(o.art, C.artOf(o, FD)), o.art);
    for (const s of C.A_SLOTS) { const p = FB.get(o.a[s].id); assert.ok(o.mods[s].reduce((n, m) => n + (m && m !== C.MOD_NONE ? C.modCost(m, s, FD) : 0), 0) <= p.energy, `${s} mods fit its energy`); assert.ok(o.mods[s].some(Boolean)); }
  }
});
t('finish this build: the Wanted list comes first, never over what was chosen', () => {
  const m = {}; for (const f of fs.readdirSync(require('path').join(__dirname, '../data/interactions/src'))) if (f !== 'glossary-sources.json') for (const r of RD('interactions/src/' + f)) m[r.id] = [r.n, r.kind, Array.isArray(r.cls) ? r.cls : r.cls ? [r.cls] : [], r.subclasses || []];
  const X = { ...PHX, m }, sc = FD.sub.titan.arc, id = n => 'sub:' + C.norm(n), names = (b, k) => [].concat(b.sub[k] || []).map(h => sc.s[k].find(a => a.h === h).n);
  const V = [...FV.map(i => i.name === 'K1' ? { ...i, rating: 99 } : i), { ...FV[0], id: '7900', hash: '7900', name: 'K Wanted', rating: 20, perks: [{ n: 'Demolitionist', s: 1 }] }], by = new Map(V.map(i => [i.id, i])), run = (want, o = {}) => C.fillBuild({ ...C.normBuild({ cls: 'titan', el: 'arc', role: 'boss', ...o }, FD), want }, V, FD, X);
  const free = run([]).b; assert.strictEqual(free.w.kinetic.name, 'K1'); assert.deepStrictEqual(run([]).wanted, []);
  // every super, melee, grenade, aspect and fragment the free run did not choose wins its slot once it is wanted
  for (const k of ['super', 'melee', 'grenade', 'aspects', 'fragments']) { const a = sc.s[k].find(a => !names(free, k).includes(a.n)), r = run([id(a.n)]); assert.ok(names(r.b, k).includes(a.n), k + ': ' + a.n); assert.deepStrictEqual(r.wanted, [id(a.n)]); assert.deepStrictEqual(r.b.want, [id(a.n)]); }
  const other = Object.values(free.a).some(x => x.name === 'Helm of Saint-14') ? 'Cuirass of the Falling Star' : 'Helm of Saint-14', xa = run(['xa:' + C.norm(other), 'wp:demolitionist']);
  assert.ok(Object.values(xa.b.a).some(x => x.name === other), 'the wanted exotic'); assert.strictEqual(xa.b.w.kinetic.name, 'K Wanted', 'the weapon that rolled the wanted perk');
  // several fragments: the aspects open enough slots for them
  const fr = sc.s.fragments.slice(-4).map(a => id(a.n)), most = Math.max(...sc.s.aspects.flatMap((a, i) => sc.s.aspects.slice(i + 1).map(b => (a.fc || 0) + (b.fc || 0)))); assert.strictEqual(run(fr).wanted.length, Math.min(4, most));
  // artifact perk and mod, within the armor's energy
  const free1 = C.artOf(free, FD), art = FD.artp.find(a => a.h !== free1.h), ap = art.p.find(p => 'art:' + C.norm(p[1]) in m && !free1.p.some(q => q[1] === p[1])); const a1 = run(['art:' + C.norm(ap[1])]); assert.ok(a1.wanted.length === 1, ap[1]);
  const md = run(['mod:elementalcharge']); assert.ok(md.b.mods.legs.concat(...Object.values(md.b.mods)).includes('Elemental Charge')); for (const s of C.A_SLOTS) assert.ok(md.b.mods[s].reduce((n, x) => n + (x && x !== C.MOD_NONE ? C.modCost(x, s, FD) : 0), 0) <= 10, s);
  // a chosen melee stays, two wanted melees give one, and what isn't owned stays wanted
  const [x, y] = sc.s.melee; const kept = run([id(y.n)], { sub: { melee: x.h, aspects: [], fragments: [] } }); assert.strictEqual(kept.b.sub.melee, x.h); assert.deepStrictEqual(kept.wanted, []); assert.strictEqual(run([id(x.n), id(y.n)]).wanted.length, 1); assert.deepStrictEqual(run(['xw:thunderlord']).wanted, []);
  // a wanted set bonus: enough pieces of the set
  const si = Object.keys(FD.sets).find(k => FD.sets[k].p.some(p => 'set:' + C.norm(p.n) in m)), bon = FD.sets[si].p.find(p => 'set:' + C.norm(p.n) in m), as = {}, V2 = [...V, ...['Helmet', 'Gauntlets', 'Chest Armor', 'Leg Armor', 'Titan Mark'].map((ty, i) => ({ ...FV.find(z => z.type === ty), id: '79' + (10 + i), hash: '79' + (10 + i), name: 'Set ' + ty, set: FD.sets[si].n, base: { Class: 40 }, stats: { Class: 40 } }))]; for (const i of V2) if (i.set) as[i.hash] = +si;
  const go = want => C.fillBuild({ ...C.normBuild({ cls: 'titan', el: 'arc', role: 'boss' }, FD), want }, V2, { ...FD, as }, X); assert.deepStrictEqual(go(['set:' + C.norm(bon.n)]).wanted, ['set:' + C.norm(bon.n)], bon.n);
});
t('finish this build: an exotic that fades in hard content is only picked where the content is easy', () => {
  const F = PHX.ph.exotics.fill; assert.deepStrictEqual(Object.keys(F).sort(), ['fades', 'swap']); for (const k in F) for (const r of ['', 'mech', 'boss', 'clear', 'surv']) assert.ok(F[k][r] >= 0, k + ' ' + r);
  assert.ok(F.fades[''] > 0 && F.fades.clear === 0 && F.swap.boss === 0);
  const g = C.fillBuild(C.normBuild({ cls: 'titan', el: 'arc', role: 'surv' }, FD), FV.map(i => i.name === 'Cuirass of the Falling Star' ? { ...i, name: 'Severance Enclosure' } : i), FD, PHX).b;
  assert.ok(!Object.values(g.a).some(x => x?.name === 'Severance Enclosure'));
});
t('finish this build: Winter’s Guile is picked for Boss damage with Song of Flame, not with other Supers', () => {
  const V = FV.map(i => i.kind !== 'armor' ? i : { ...i, equippable: 'Warlock', ...(i.name === 'Helm of Saint-14' ? { name: 'Winter\'s Guile', type: 'Gauntlets', category: 'Gauntlets' } : i.name === 'Cuirass of the Falling Star' ? { name: 'Sanguine Alchemy' } : {}) });
  const exo = (sup, role) => { const b = C.normBuild({ cls: 'warlock', el: 'solar', role }, FD); if (sup) b.sub.super = C.subList(FD.sub.warlock.solar, 'super').find(x => x.n === sup).h; return Object.values(C.fillBuild(b, V, FD, PHX).b.a).map(x => x.name).find(n => /Guile|Sanguine/.test(n)); };
  assert.strictEqual(exo('Song of Flame', 'boss'), "Winter's Guile"); assert.strictEqual(exo('', 'boss'), "Winter's Guile"); assert.strictEqual(exo('Daybreak', 'boss'), 'Sanguine Alchemy');
  for (const [k, p] of Object.entries(PHX.ph.exotics.pieces)) for (const [r, l] of Object.entries(p.fits || {})) { assert.ok(r in PHX.ph.exotics.fill.fades, k); for (const s of l) assert.ok(Object.values(FD.sub).some(c => Object.values(c).some(sc => (sc.s?.super || []).some(x => C.norm(x.n) === s))), k + ' names a real Super: ' + s); }
});
t('finish this build: every copy counts, junk only when clearly better, and nothing owned is cut off by the shortlist', () => {
  const b = () => C.normBuild({ cls: 'titan', el: 'arc', role: 'boss', w: { power: fref('P1') } }, FD), run = (V, x = b()) => C.fillBuild(x, V, FD, PHX).b, k1 = FV.find(i => i.name === 'K1');
  const V = FV.filter(i => i.name !== 'K Junk'), copy = (id, x) => ({ ...k1, id, ...x });
  // a lower rated roll wins when its perk does a job the build lacks (Heal Clip heals); the higher rated one is otherwise the same
  const heal = [{ n: 'Heal Clip', s: true }], links = C.ixIds({ g: 'weapon', it: copy('1', { perks: heal }) }, FD); assert.deepStrictEqual(links, ['wp:healclip']);
  const roll = [copy('601', { element: 'Arc', rating: 62 }), copy('602', { element: 'Arc', rating: 60, perks: heal })]; assert.strictEqual(run([...V.filter(i => i !== k1), ...roll]).w.kinetic.id, '602');
  // tagged items: a little better stays out, the only one there is goes in
  const near = tag => run([...V, copy('603', { rating: 90, tag })]).w.kinetic.id; assert.strictEqual(near(''), '603'); assert.strictEqual(near('junk'), k1.id); assert.strictEqual(near('infuse'), k1.id);
  assert.strictEqual(run([...V.filter(i => i !== k1), copy('604', { tag: 'junk' })]).w.kinetic.id, '604'); assert.ok(C.isTagged({ tag: 'infuse' }) && !C.isTagged({ tag: 'keep' }) && !C.isTagged(null));
  // forty better rated weapons of the same type don't hide the one that fits
  const crowd = Array.from({ length: 40 }, (_, i) => copy('7' + (100 + i), { hash: '77' + i, name: 'Crowd ' + i, element: 'Arc', rating: 61 })), fit = copy('605', { hash: '7799', name: 'Fits', element: 'Arc', rating: 55, perks: heal });
  assert.strictEqual(run([...V.filter(i => i !== k1), ...crowd, fit]).w.kinetic.name, 'Fits');
});
t('finish this build: looking back never leaves the build worse, and a time limit still returns a full build', () => {
  const need = b => { const g = C.fillGrade(b, FD, FB, PHX); return [g.jobs.jobs.filter(j => j.need && j.state === 'have').length, g.v]; };
  for (const role of ['boss', 'surv', '']) { const x = C.normBuild({ cls: 'titan', el: 'arc', role }, FD), go = ms => { const g = C.fillSearch(x, FV, FD, PHX, null, null, ms); let r; do r = g.next(); while (!r.done); return r.value; };
    const quick = go(-1), full = go(); assert.deepStrictEqual(quick.empty, []); assert.deepStrictEqual(full.empty, []); assert.ok(need(full.b)[0] >= need(quick.b)[0], role + ' jobs'); assert.ok(need(full.b)[1] >= need(quick.b)[1] - 8, role + ' grade');
    for (const r of [quick, full]) assert.ok(C.A_SLOTS.every(s => r.b.a[s] && r.b.mods[s].some(Boolean)) && r.b.art.length); }
});
t('artifact perks: a synergy counts only when every part of it is in the build, and the build decides more than the tier', () => {
  const x = (n, type, el, o) => ({ g: 'weapon', slot: 'power', n, label: '', parts: [], it: { kind: 'weapon', name: n, type, element: el, ammo: 'heavy', rarity: 'Legendary', perks: [], ...o } });
  const fit = (n, P, ix = PHX) => C.fitScore({ g: 'artifact', slot: 'artifact', n }, P, ix, FD, '', 0, '');
  // Perpetual Destruction doesn't work with exotic rocket launchers
  assert.strictEqual(fit('Perpetual Destruction', [x('R', 'Rocket Launcher', 'Solar', { rarity: 'Exotic' })]).score, 0); assert.ok(fit('Perpetual Destruction', [x('R', 'Rocket Launcher', 'Solar')]).score > 0);
  // Volatile Marksman: a slow Void weapon still works, only slightly worse than a fast one
  const vm = ty => { const q = fit('Volatile Marksman', [x('V', ty, 'Void')]).fit; return q.base + q.role + q.links; }, d = vm('Machine Gun') - vm('Fusion Rifle'); assert.ok(d > 0 && d <= 1, 'tiny difference: ' + d);
  // a perk nothing in the build has to do with is worth less than its tier
  const loose = { ...PHX, ph: { ...PHX.ph, artWeigh: { ...PHX.ph.artWeigh, loose: 0 } } }; assert.ok(fit('Gold from Lead', []).fit.base < fit('Gold from Lead', [], loose).fit.base);
  // the artifact is fitted to the build: perks the search adds give the weapons no credit, perks the user chose do
  const b0 = C.normBuild({ cls: 'titan', el: 'arc', role: '' }, FD), a = C.fillBuild(b0, FV, FD, PHX).b, only = { ...FD, artp: FD.artp.filter(z => String(z.h) !== String(a.artA)) }, b = C.fillBuild(b0, FV, only, PHX).b;
  assert.ok(a.art.length && a.artA !== b.artA); assert.deepStrictEqual(Object.values(a.w).map(q => q.id), Object.values(b.w).map(q => q.id), 'a different artifact never changes the weapons');
});
t('rounds: Unraveling Rounds also provide Unravel with a Strand weapon, Volatile Rounds Volatile with a Void one', () => {
  const w = el => ({ g: 'weapon', slot: 'kinetic', n: 'W', label: '', parts: [], it: { kind: 'weapon', name: 'W', type: 'Auto Rifle', element: el, ammo: 'primary', rarity: 'Legendary', perks: [] } });
  const S = D.sub.warlock.prism.s, b = C.normBuild({ cls: 'warlock', el: 'prism', sub: { super: S.super[0].h, melee: S.melee[0].h, grenade: S.grenade[0].h, classAbility: S.classAbility[0].h, aspects: S.aspects.slice(0, 2).map(a => a.h), fragments: [S.fragments.find(a => a.n === 'Facet of Bravery').h] } }, FD), P = C.buildPieces(b, FD, new Map(), true);
  const fit = (n, el) => C.fitScore({ g: 'artifact', slot: 'artifact', n }, [...P, w(el)], PHX, FD, '', 0, ''), ev = el => C.ixEval([...P, w(el)], PHX, FD, 'prism').fx.filter(f => f.ok && f.then).map(f => f.e.t);
  assert.ok(ev('Strand').includes('unravel') && !ev('Strand').includes('volatile') && ev('Void').includes('volatile') && !ev('Void').includes('unravel'));
  const ok = fit('Horde Shuttle', 'Strand'); assert.ok(ok.score > 5 && !ok.fit.note && ok.why.some(x => x.k === 'unravel' && x.other === 'Facet of Bravery'));
  const no = fit('Horde Shuttle', 'Solar'); assert.strictEqual(no.score, 0); assert.strictEqual(no.fit.note, 'needs a Strand weapon for Unraveling Rounds (Facet of Bravery)');
  assert.ok(!C.ixEval([...P, w('Solar')], PHX, FD, 'prism').inactive.some(f => f.then), 'the missing weapon is listed once');
});
t('element rules: debuff kills make pickups, buffs feed energy, and champion stuns follow the in-game keywords', () => {
  const S = D.sub.warlock.prism.s, id = (k, n) => S[k].find(a => a.n === n).h, w = el => ({ g: 'weapon', slot: 'kinetic', n: 'W', label: '', parts: [], it: { kind: 'weapon', name: 'W', type: 'Auto Rifle', element: el, ammo: 'primary', rarity: 'Legendary', perks: [] } });
  const mk = (aspects, fr = ['Facet of Bravery', 'Facet of Dawn']) => [...C.buildPieces(C.normBuild({ cls: 'warlock', el: 'prism', sub: { super: id('super', 'Song of Flame'), melee: id('melee', 'Penumbral Blast'), grenade: id('grenade', 'Vortex Grenade'), classAbility: S.classAbility[0].h, aspects: aspects.map(n => id('aspects', n)), fragments: fr.map(n => id('fragments', n)) } }, FD), FD, new Map(), true), w('Strand'), w('Void')];
  const got = P => { const ev = C.ixEval(P, PHX, FD, 'prism'); return { ev, t: new Set(ev.fx.filter(f => f.ok && /grants|applies|creates/.test(f.e.do)).map(f => f.e.t)), bk: C.buildBreakers(P, ev, PHX, FD) }; };
  const surge = got(mk(['Lightning Surge', 'Feed the Void'])), call = got(mk(["Weaver's Call", 'Feed the Void']));
  assert.ok(surge.t.has('unravel') && !surge.t.has('tangle'), 'no Tangles without a Strand ability or aspect'); assert.ok(call.t.has('tangle'));
  assert.ok(surge.ev.els.has('arc') && !call.ev.els.has('arc'), 'Amplified is reachable with an Arc aspect');
  const terms = b => new Set(surge.bk[b].map(x => x.term)); for (const t of ['radiant', 'volatilerounds', 'unravelingrounds']) assert.ok(surge.t.has(t) && !terms(1).has(t), t + ' is there but can\'t override an intrinsic breaker');
  assert.strictEqual(surge.bk[1].length, 0, 'no weapon with Shield Piercing: nothing stuns Barrier'); assert.ok(terms(3).has('shatter'), 'freezing leads to a shatter');
  assert.ok(!surge.ev.fx.some(f => f.build && f.ok && surge.bk[3].some(x => x.term === f.e.t && x.n === f.from)), 'Scorch alone is not an Unstoppable stun');
  // chains per element: Bolt Charge → melee energy, Devour → grenade energy, slow or freeze → Stasis Shards on Stasis only
  const one = (el, t) => C.ixEval([{ g: 'mod', slot: 'mods', n: 'X', label: '', parts: [] }], { t: PHX.t, p: { 'mod:x': [{ do: 'grants', t, q: 'q', s: 'bungie' }] }, ph: PHX.ph }, FD, el).fx.filter(f => f.lead && f.ok).map(f => f.e.t);
  assert.deepStrictEqual(one('arc', 'boltcharge'), ['meleeenergy']); assert.deepStrictEqual(one('void', 'devour'), ['grenadeenergy', 'healing']); assert.deepStrictEqual(one('solar', 'scorch'), ['ignition']);
  assert.ok(one('stasis', 'freeze').includes('stasisshard') && !one('prism', 'freeze').includes('stasisshard')); assert.deepStrictEqual(one('strand', 'sever'), ['tangle']); assert.deepStrictEqual(one('solar', 'sever'), []);
});
t('finish this build: a melee build gets what it lacks: a boss weapon, an exotic weapon, and an artifact for melee', () => {
  const S = D.sub.warlock.prism.s, h = (k, n) => S[k].find(a => a.n === n).h, xh = n => [...DP.ae.xh].find(([, v]) => v.n === n)[0];
  const b = C.normBuild({ cls: 'warlock', el: 'prism', role: '', size: '1', sub: { super: h('super', 'Song of Flame'), melee: h('melee', 'Penumbral Blast'), grenade: h('grenade', 'Vortex Grenade'), classAbility: h('classAbility', 'Healing Rift'),
    aspects: ['Lightning Surge', 'Feed the Void'].map(n => h('aspects', n)), fragments: ['Facet of Dominance', 'Facet of Bravery', 'Facet of Balance', 'Facet of Dawn', 'Facet of Courage'].map(n => h('fragments', n)) } }, FD);
  const heavy = (id, n, type, x) => ({ ...FV.find(i => i.name === 'P1'), id, hash: '88' + id, name: n, type, element: 'Void', rating: 80, perks: [], ...x });
  const V = [...FV.filter(i => i.kind === 'weapon' && i.name !== 'P1'), heavy('901', 'Gun', 'Machine Gun'), heavy('902', "Leviathan's Breath", 'Combat Bow', { rarity: 'Exotic', hash: xh("Leviathan's Breath") }), heavy('903', 'Heartshadow', 'Sword', { rarity: 'Exotic', hash: xh('Heartshadow') }), heavy('905', 'Truth', 'Rocket Launcher', { rarity: 'Exotic', hash: xh('Truth') }),
    { ...FV.find(i => i.kind === 'armor'), id: '904', hash: '88904', name: 'Claws of Ahamkara', type: 'Gauntlets', category: 'Gauntlets', equippable: 'Warlock', rarity: 'Exotic', perks: [] }]; b.a.arms = { id: '904', hash: '88904', name: 'Claws of Ahamkara' };
  const by = new Map(V.map(i => [i.id, i])), P = C.buildPieces(b, FD, by, true), F = C.buildFocus(P, PHX, FD, 'prism');
  assert.strictEqual(F.id, 'melee'); assert.ok(F.by[0] === 'Claws of Ahamkara' && F.by.includes('Lightning Surge') && F.out.has('jolt')); assert.strictEqual(C.buildFocus([], PHX, FD, 'prism'), null); assert.strictEqual(C.buildFocus(P.filter(p => p.g !== 'armor'), PHX, FD, 'prism'), null, 'no clear winner');
  // a Thundercrash build isn't a melee build because its exotic also mentions melee kills
  const T = D.sub.titan.arc.s, th = (k, n) => T[k].find(a => a.n === n).h, tb = C.normBuild({ cls: 'titan', el: 'arc', sub: { super: th('super', 'Thundercrash'), melee: T.melee[0].h, aspects: [th('aspects', 'Knockout')], fragments: [th('fragments', 'Spark of Frequency')] } }, FD);
  const TP = [...C.buildPieces(tb, FD, by, true), { g: 'armor', slot: 'chest', n: 'Cuirass of the Falling Star', label: '', parts: [], it: { kind: 'armor', name: 'Cuirass of the Falling Star', rarity: 'Exotic', perks: [], stats: {} } }]; assert.notStrictEqual(C.buildFocus(TP, PHX, FD, 'arc')?.id, 'melee');
  const dmg = x => C.fillGrade(C.normBuild({ ...b, w: x ? { power: { id: x.id, hash: x.hash, name: x.name } } : {} }, FD), FD, by, PHX).jobs.jobs.find(j => j.id === 'damage').state;
  assert.strictEqual(dmg(null), 'light', 'a Super alone is only part of the job'); assert.strictEqual(dmg(by.get('901')), 'light'); assert.strictEqual(dmg(by.get('903')), 'light', 'an exotic bad at bosses'); assert.strictEqual(dmg(by.get('902')), 'light', 'Leviathan’s Breath is rated for Hunters with Moebius Quiver'); assert.strictEqual(dmg(by.get('905')), 'have');
  const r = C.fillBuild(b, V, FD, PHX); assert.strictEqual(r.b.w.power.name, 'Truth'); assert.strictEqual(r.focus.id, 'melee');
  // an artifact perk that runs on the focus is worth more, one that needs teammates less when alone
  const ap = (n, ix, size) => C.fitScore({ g: 'artifact', slot: 'artifact', n }, P, ix, FD, '', 0, size).score; assert.ok(ap('Singularity Blade', { ...PHX, focus: F }) > ap('Singularity Blade', PHX)); assert.ok(ap('Shoulder to Shoulder', PHX, '1') < ap('Shoulder to Shoulder', PHX, ''));
  // a weak perk doesn't win just for naming the playstyle, and Lightning Surge makes any charged melee an Arc one
  const fx = { ...PHX, focus: F }; assert.ok(ap('Armorsmith', fx, '1') < ap('Void Infestation', fx, '1') + 1 && ap('Armorsmith', fx, '1') < ap('Singularity Blade', fx, '1')); assert.ok(ap('Tazer Tag', fx, '1') > 5);
  assert.strictEqual(C.fitScore({ g: 'artifact', slot: 'artifact', n: 'Tazer Tag' }, P.filter(p => p.n !== 'Lightning Surge'), fx, FD, '', 0, '1').score, 0, 'a Stasis melee alone is not Arc');
  // the same weapon keeps its full rating next to Moebius Quiver
  const lv = { g: 'weapon', slot: 'power', n: "Leviathan's Breath", label: '', parts: [], it: by.get('902') }, mq = { g: 'subclass', slot: 'super', n: 'Shadowshot: Moebius Quiver', label: '', parts: [], el: 'void' };
  const bare = C.fitScore(lv, [], PHX, FD, 'boss').fit, full = C.fitScore(lv, [mq], PHX, FD, 'boss').fit; assert.ok(bare.base + bare.role + 5 < full.base + full.role && /Moebius/.test(bare.note) && !full.note);
  // Limit Break only pays off buffs of the Super's own element
  const ev = C.ixEval([...P, { g: 'artifact', slot: 'artifact', n: 'Limit Break' }], PHX, FD, 'prism'); const on = ev.fx.filter(f => f.i === P.length && f.ok && f.e.do === 'uses').map(f => f.e.t); assert.ok(on.includes('radiant') && !on.includes('devour') && !on.includes('amplified'));
});
t('finish this build: a Super brings the exotic built for it, and gaps are reported', () => {
  const S = D.sub.titan.arc.s; const b = C.normBuild({ cls: 'titan', el: 'arc', role: 'boss', sub: { super: S.super.find(a => a.n === 'Thundercrash').h } }, FD);
  assert.strictEqual(C.fillBuild(b, FV, FD, PHX).b.a.chest.name, 'Cuirass of the Falling Star');
  const e = C.fillBuild(b, FV.filter(i => i.kind !== 'weapon'), FD, PHX); assert.deepStrictEqual(e.empty, ['w:kinetic', 'w:energy', 'w:power']);
  const none = C.fillBuild(b, [], FD, PHX); assert.strictEqual(none.empty.length, 8); assert.ok(none.b.sub.aspects.length === 2);
  const own = C.normBuild({ cls: 'titan', el: 'arc', role: 'boss', a: { head: fref('Helm of Saint-14') } }, FD); const o = C.fillBuild(own, FV, FD, PHX).b;
  assert.strictEqual(o.a.head.name, 'Helm of Saint-14'); assert.notStrictEqual(o.a.chest.name, 'Cuirass of the Falling Star', 'a chosen exotic is kept and no second one added');
});
t('build tips: loops, synergies and lessons from the build itself', () => {
  const s = D.sub.warlock.solar.s, x = (k, nm) => s[k].find(a => a.n === nm).h;
  const b = C.normBuild({ cls: 'warlock', el: 'solar', role: 'boss', sub: { super: x('super', 'Song of Flame'), classAbility: x('classAbility', 'Healing Rift'), melee: x('melee', 'Incinerator Snap'), grenade: x('grenade', 'Healing Grenade'), aspects: [x('aspects', 'Heat Rises'), x('aspects', 'Touch of Flame')], fragments: [x('fragments', 'Ember of Benevolence'), x('fragments', 'Ember of Torches'), x('fragments', 'Ember of Solace')] } }, D);
  const P = C.buildPieces(b, DP, new Map()), T = C.buildTips(P, C.ixEval(P, PHX, DP, 'solar'), PHX, DP, 'boss'), g = h => T.find(q => q.h === h)?.l || [];
  assert.ok(g('Gameplay loop').length && g('Gameplay loop').every(l => { const first = l.split(' →')[0]; return l.endsWith(`back to ${first}.`); }), 'every loop closes');
  assert.ok(!/Song of Flame/.test(g('Gameplay loop')[0]), 'a loop you can run without the Super comes first');
  assert.ok(g('Synergies').some(l => /^Keep Radiant up with Ember of Torches/.test(l) && /Ember of Solace/.test(l))); assert.ok(g('Boss damage').some(l => /final stand/.test(l)));
  for (const { l } of T) for (const t of l) { const m = t.match(/^Keep (.+) up with \1/); assert.ok(!m && !/undefined|null/.test(t), t); }
  assert.deepStrictEqual(C.buildTips([], C.ixEval([], PHX, DP, 'solar'), PHX, DP, ''), []);
  const n = C.tipNotes('My own words', T); assert.ok(n.startsWith('My own words\n\nGameplay loop\n- ') && n.length <= 1024); assert.strictEqual(C.tipNotes('x'.repeat(1024), T), 'x'.repeat(1024)); assert.strictEqual(C.tipNotes('', []), '');
});
t('stat plan: every purpose has targets for all six stats', () => { for (const r of ['', ...PHX.ph.purposes.map(p => p.id)]) for (const k of C.STAT_ORDER) { const x = PHX.ph.statPlan[r][k]; assert.ok(x[0] > 0 && x[0] <= 200 && x[1] > 0 && x[1] <= 1, r + k); } });
// premade builds (data/premade.json): own data, checked like any other table, and filled from what the vault has
const PRE = JSON.parse(fs.readFileSync(__dirname + '/../data/premade.json', 'utf8')), API_I = JSON.parse(fs.readFileSync(__dirname + '/../data/api-defs.json', 'utf8')).i;
const DPRE = { ...D, sock: JSON.parse(fs.readFileSync(__dirname + '/../data/sockets.json', 'utf8')), artp: JSON.parse(fs.readFileSync(__dirname + '/../data/interactions/artifacts.json', 'utf8')) };
const BUCKET = { 1498876634: 'Kinetic', 2465295065: 'Energy', 953998645: 'Power' };
const preItem = ([h, n], p, id) => { const d = API_I[h], w = d[1] === 'w'; return { id: String(id), hash: String(h), name: n, kind: w ? 'weapon' : 'armor', type: d[2], category: w ? BUCKET[d[5]] : d[2], rarity: d[3], equippable: w ? 'Any' : p.cls, tier: 3, rating: 50, perks: [], base: {}, stats: {} }; };
const preVault = p => [...Object.values(p.a), ...Object.values(p.w)].map((x, i) => preItem(x, p, 100 + i));
t('premade builds: complete, known and credited', () => {
  assert.strictEqual(new Set(PRE.b.map(p => p.id)).size, PRE.b.length); assert.strictEqual(new Set(PRE.b.map(p => p.n)).size, PRE.b.length, 'names are unique');
  for (const a of Object.values(PRE.by)) assert.ok(a.n && /^https:\/\/www\.youtube\.com\/@[\w.-]+$/.test(a.u));
  for (const c of ['titan', 'hunter', 'warlock']) for (const e of Object.keys(D.sub[c])) assert.ok(PRE.b.some(p => p.cls === c && p.el === e), `a premade for ${c} ${e}`);
  for (const p of PRE.b) {
    assert.ok(/^[\w-]{5,40}$/.test(p.id) && /^[\w-]{11}$/.test(p.v) && PRE.by[p.by], p.id); assert.ok(p.n.length <= 40 && p.t.length >= 30 && p.t.length <= 170, p.id + ' text');
    assert.ok(['', 'mech', 'boss', 'clear', 'surv'].includes(p.role) && ['', '3', '1'].includes(p.size), p.id);
    for (const [g, k] of [['w', 'w'], ['a', 'a']]) for (const x of Object.values(p[g])) assert.ok(API_I[x[0]]?.[1] === k && API_I[x[0]][0] === x[1], `${p.id} ${x[1]}`);
  }
});
t('premade builds: every one has an artifact its slots can hold, a reason for it, and swaps that fit', () => {
  for (const p of PRE.b) {
    const a = DPRE.artp.find(x => x.h === p.artA); assert.ok(a, p.id + ' artifact'); assert.ok(p.art.length >= 1 && p.art.length <= 7, p.id);
    assert.deepStrictEqual(C.artValid(p.art, a), p.art, p.id + ' perks fit'); assert.ok(p.aw.length >= 40 && p.aw.length <= 170 && /\.$/.test(p.aw), p.id + ' reason');
    for (const [x, y, when] of p.as || []) { const l = p.art.map(h => h === x ? y : h); assert.ok(p.art.includes(x) && !p.art.includes(y) && when, p.id); assert.deepStrictEqual(C.artValid(l, a), l, p.id + ' swap fits'); }
  }
  assert.ok(PRE.b.filter(p => p.art.length === 7).length >= 72, 'nearly all fill the 7 slots');
  const dawn = PRE.b.find(p => p.n === 'Dawn Chorus Beam'), a = DPRE.artp.find(x => x.h === dawn.artA); assert.strictEqual(a.n, 'Tablet of Ruin');
  assert.deepStrictEqual(dawn.art.map(h => a.p.find(x => x[0] === h)[1]).sort(), ['Elemental Siphon', 'Gold from Lead', 'Horde Shuttle', 'Particle Reconstruction', 'To Shreds', 'Unraveling Orbs', 'Vile Weave']);
});
t('premade builds: a full vault fills everything, an empty one the subclass, mods and artifact', () => {
  let placed = 0, asked = 0;
  for (const p of PRE.b) {
    const f = C.premadeFill(p, DPRE, preVault(p)); assert.strictEqual(f.missing.length, 0, p.id);
    for (const g of ['w', 'a']) for (const [s, x] of Object.entries(p[g])) assert.strictEqual(f.b[g][s]?.hash, String(x[0]), `${p.id} ${x[1]}`);
    const e = C.premadeFill(p, DPRE, []); assert.deepStrictEqual([e.b.w, e.b.a], [{}, {}]); assert.strictEqual(e.missing.length, Object.keys(p.w).length + Object.keys(p.a).length);
    for (const b of [f.b, e.b]) {
      const nb = C.normBuild(structuredClone({ cls: p.cls, el: p.el, ...b }), DPRE);
      for (const k of ['super', 'classAbility', 'movement', 'melee', 'grenade']) assert.strictEqual(nb.sub[k], p.sub[k], `${p.id} ${k}`);
      assert.deepStrictEqual([...nb.sub.aspects].sort(), [...p.sub.aspects].sort(), p.id); assert.deepStrictEqual([...nb.sub.fragments].sort(), [...p.sub.fragments].sort(), p.id + ' fragments');
      assert.deepStrictEqual([nb.artA, [...nb.art].sort()], [p.artA, [...p.art].sort()], p.id + ' artifact');
    }
    asked += p.mods.length; placed += Object.values(f.b.mods).flat().filter(Boolean).length; assert.ok(Object.values(e.b.mods).flat().some(Boolean) || !p.mods.length, p.id + ' mods without armor');
  }
  assert.ok(placed / asked > 0.75, `mods placed ${placed} of ${asked}`);
});
t('premade builds: another version of an item counts, another class or slot does not', () => {
  const p = PRE.b.find(x => x.w.energy?.[1] === 'Lotus-Eater (Adept)'), x = preItem(p.w.energy, p, 1), pick = l => C.premadePieces(p, C.premadeIndex(l)).find(y => y.g === 'w' && y.s === 'energy').it?.id;
  const old = { ...x, id: '2', hash: '5', name: 'Lotus-Eater', tier: 5 };
  assert.strictEqual(pick([old]), '2'); assert.strictEqual(pick([old, x]), '1', 'the same version first'); assert.strictEqual(pick([x, { ...x, id: '3', tier: 5 }]), '3', 'then the highest tier');
  assert.strictEqual(pick([{ ...x, category: 'Power' }]), undefined);
  const h = p.a.head && preItem(p.a.head, p, 9); if (h) assert.ok(!C.premadePieces(p, C.premadeIndex([{ ...h, equippable: p.cls === 'titan' ? 'Hunter' : 'Titan' }])).find(y => y.s === 'head').it);
});
t('premade builds: the closest owned weapon stands in for a missing one', () => {
  for (const p of PRE.b) for (const [h] of Object.values(p.w)) assert.ok(PRE.wi[h]?.length === 4 && PRE.wi[h].every(x => typeof x === 'string' && x), 'weapon info ' + h);
  const wi = { 9: ['Pulse Rifle', 'Arc', 'Micro-Missile Frame', 'Special'] }, x = { g: 'w', s: 'energy', h: 9, x: 0 };
  const w = (id, o) => ({ id, kind: 'weapon', name: id, category: 'Energy', type: 'Pulse Rifle', element: 'Arc', frame: 'Micro-Missile Frame', ammo: 'Special', rarity: 'Legendary', pve: 50, ...o });
  const pick = l => C.premadeNear(x, l, wi)?.it.id;
  assert.strictEqual(pick([w('a', { frame: 'Rapid-Fire Frame' }), w('b')]), 'b', 'same frame first'); assert.strictEqual(pick([w('a'), w('b', { pve: 90 })]), 'b', 'then the better PvE roll');
  assert.strictEqual(pick([w('a', { type: 'Shotgun', element: 'Void' })]), undefined, 'the same ammo alone is not close');
  assert.strictEqual(pick([w('a', { category: 'Power' }), w('b', { tag: 'junk' }), w('c', { rarity: 'Exotic' })]), undefined, 'other slot, junk and an extra exotic are out');
  assert.deepStrictEqual(C.weaponLike(wi[9], w('a', { element: 'Void' })).same, ['type', 'frame', 'ammo']);
});
t('stat plans: levels, ties and marks are read, junk is refused, and the order decides', () => {
  assert.deepStrictEqual(C.statPlan('W200 > S100+ = C70 > M50!').want.map(x => [x.k, x.t, x.up, x.cap, x.lv]), [['Weapons', 200, false, false, 0], ['Super', 100, true, false, 1], ['Class', 70, false, false, 1], ['Melee', 50, false, true, 2]]);
  for (const x of ['', null, 'X200', 'W', 'W0', '<b>']) assert.strictEqual(C.statPlan(x), null);
  const pl = C.statPlan('W200 > S100 > M50!'), v = o => pl.val(C.ARMOR3.map(k => o[k] || 0));
  assert.ok(v({ Weapons: 100 }) > v({ Super: 100 }) && v({ Super: 50 }) > v({ Melee: 50 }) && v({ Melee: 50 }) > v({ Health: 200 }), 'earlier stats count more, Health hardly');
  assert.ok(v({ Super: 100, Melee: 50 }) > v({ Super: 100, Melee: 90 }), 'past a hard stop points are wasted');
  assert.deepStrictEqual(C.fontStats({ mods: { head: ['Super Font', 'Super Font'], legs: ['Super Font', '-', null], arms: ['Grenade Font', 'Super Mod'] } }), { Super: 50, Grenade: 20 });
});
t('premade builds: every one has a stat plan, a loop and tips; none asks for Health', () => {
  for (const p of PRE.b) {
    const pl = C.statPlan(p.st); assert.ok(pl && p.st.split(/[>=]/).length === pl.want.length, p.id + ' plan'); assert.strictEqual(new Set(pl.want.map(x => x.k)).size, pl.want.length, p.id); assert.ok(!pl.want.some(x => x.k === 'Health'), p.id);
    assert.ok(p.loop.length >= 40 && p.loop.length <= 190 && p.tips.length >= 1 && p.tips.every(x => x.length >= 25 && x.length <= 150), p.id + ' loop and tips');
  }
});
// a vault with every premade piece at Tier 5 and rival armor: strong in what the plan wants first, or in Health
const fitVault = p => { const lead = C.statPlan(p.st).want.map(x => x.k), st = o => Object.fromEntries(C.ARMOR3.map(k => [k, o[k] || 0]));
  const own = Object.values(p.a).map((x, i) => ({ ...preItem(x, p, 100 + i), tier: 5, energy: 11, tuning: 'health', base: st({ Health: 30, [lead[1] || 'Class']: 20 }), stats: st({ Health: 30, [lead[1] || 'Class']: 20 }) }));
  const rival = Object.entries(API_I).filter(([, d]) => d[1] === 'a' && d[3] === 'Legendary' && ['titan', 'hunter', 'warlock'][d[6]] === p.cls).filter(([h]) => C.modLayout(h, DPRE, 5).filter(([, c]) => c === 's').length === 3); const out = [];
  for (const s of C.A_SLOTS) { const r = rival.find(([h, d]) => !Object.values(p.a).some(x => String(x[0]) === h) && C.armorSlot(preItem([h, d[0]], p, 1)) === s); if (r) { const b = st({ [lead[0]]: 30, [lead[1] || 'Super']: 25, [lead[2] || 'Class']: 20 }); out.push({ ...preItem([r[0], r[1][0]], p, 200 + out.length), tier: 5, energy: 11, tuning: lead[0].toLowerCase(), base: b, stats: { ...b } }); } }
  return [...own, ...out]; };
t('premade builds: armor, stat mods and tuning follow the stat plan; the exotic and the other mods stay', () => {
  for (const p of PRE.b.filter(x => Object.keys(x.a).length === 5)) {
    const v = fitVault(p), ids = new Map(v.map(i => [i.id, i])), f = C.premadeFill(p, DPRE, v), b = { cls: p.cls, el: p.el, ...f.b }, pl = C.statPlan(p.st), names = C.A_SLOTS.flatMap(s => b.mods[s] || []);
    for (const [s, x] of Object.entries(p.a)) if (x[2]) assert.strictEqual(b.a[s].hash, String(x[0]), p.id + ' exotic');
    assert.ok(Object.values(b.a).some(x => Number(x.id) >= 200), p.id + ' takes better armor'); assert.ok(!names.some(n => /Health Mod|\+Health/.test(n || '')), p.id + ' no Health mods');
    const plain = C.premadeFill({ ...p, st: '' }, DPRE, v), slot = m => C.A_SLOTS.flatMap(s => m[s] || []).filter(n => n && n !== '-' && !/^(Minor )?(Weapons|Health|Class|Grenade|Super|Melee) Mod$|^\+|^Balanced Tuning$| Forged$/.test(n)).sort();
    assert.deepStrictEqual(slot(b.mods), slot(plain.b.mods), p.id + ' keeps the slot mods');
    const val = x => { const s = C.buildStats({ cls: p.cls, el: p.el, ...x }, DPRE, ids).stats; return pl.val(C.ARMOR3.map(k => s[k].total)); };
    assert.ok(val(f.b) > val(plain.b), p.id + ' is closer to its targets');
    for (const s of C.A_SLOTS) { const it = ids.get(b.a[s].id), use = (b.mods[s] || []).reduce((t, n) => t + (n && n !== '-' ? C.modCost(n, s, DPRE) : 0), 0), was = (plain.b.mods[s] || []).filter(n => slot({ [s]: [n] }).length).reduce((t, n) => t + C.modCost(n, s, DPRE), 0); assert.ok(use <= Math.max(it.energy, was), `${p.id} ${s} energy ${use}`); }
    const again = C.premadeFit(structuredClone(b), p, DPRE, v); assert.ok(val(again) >= val(f.b) - 1e-6, p.id + ' fitting again never gets worse');
  }
});
t('premade builds: a set bonus stays while it costs 70 stat points or less in total, then fewer pieces are tried', () => {
  const setOf = h => D.as[h], p = { ...PRE.b.find(x => { const l = Object.values(x.a).filter(y => !y[2]); return x.cls === 'warlock' && l.length === 4 && new Set(l.map(y => setOf(y[0]))).size === 1 && setOf(l[0][0]) != null; }), st: 'W200 > S200 > C200' }, want = setOf(Object.values(p.a).find(y => !y[2])[0]);
  const lead = C.statPlan(p.st).want.map(x => x.k), base = n => Object.fromEntries(C.ARMOR3.map(k => [k, k === lead[0] ? 20 + Math.ceil(n / 2) : k === lead[1] ? 20 + Math.floor(n / 2) : 0]));
  const worn = gap => { const v = Object.values(p.a).map((x, i) => ({ ...preItem(x, p, 100 + i), energy: 10, base: base(0), stats: base(0) }));
    Object.entries(API_I).filter(([h, d]) => d[1] === 'a' && d[3] === 'Legendary' && d[6] === 2 && setOf(h) !== want && C.modLayout(h, DPRE, 3).filter(([, c]) => c === 's').length === 3).forEach(([h, d], i) => { const it = preItem([h, d[0]], p, 200 + i); if (C.armorSlot(it) && !v.some(y => y.id >= 200 && C.armorSlot(y) === C.armorSlot(it))) v.push({ ...it, energy: 10, base: base(gap), stats: base(gap) }); });
    const b = C.premadeFill(p, DPRE, v).b; return Object.values(b.a).filter(x => setOf(x.hash) === want).length; };
  assert.strictEqual(worn(0), 4); assert.strictEqual(worn(17), 4, '68 points: the set stays'); assert.strictEqual(worn(18), 2, '72 points: only the 2-piece bonus, which costs 36'); assert.strictEqual(worn(40), 0, 'even two pieces cost 80');
});
t('premade builds: armor that still needs its masterwork is used when it fits best, and named', () => {
  const p = PRE.b.find(x => x.id === 'wgzphzy'), s = Object.entries(p.a).find(([, x]) => !x[2]), it = (id, o) => ({ ...preItem(s[1], p, id), tier: 5, energy: 11, tuning: 'weapons', ...o }), st = (w, c) => ({ Weapons: w, Class: c, Super: 20, Health: 0, Grenade: 0, Melee: 0 });
  const raw = it(1, { base: st(30, 25), stats: st(30, 25), energy: 4 }), done = it(2, { base: st(15, 10), stats: { ...st(15, 10), Health: 5, Grenade: 5, Melee: 5 } });
  const up = C.armorUpgrade(raw, DPRE); assert.deepStrictEqual(up, { st: { Health: 5, Grenade: 5, Melee: 5 }, energy: [4, 11] }); assert.strictEqual(C.armorUpgrade(done, DPRE), null);
  assert.strictEqual(C.premadeFill(p, DPRE, [raw, done]).b.a[s[0]].id, '1', 'the better roll wins');
  assert.strictEqual(C.premadeFill(p, DPRE, [{ ...raw, base: done.base, stats: done.base }, done]).b.a[s[0]].id, '2', 'the same roll: the masterworked copy');
});
console.log(n, 'build tests passed');
