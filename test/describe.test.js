// Generate a build (src/describe.js): what Ghost reads from a description, weapon ranges, and the builds it makes from a vault
const C = require('../src/core.js'), G = require('../src/describe.js'), fs = require('fs'), path = require('path'), assert = require('assert');
const R = path.join(__dirname, '../data/'), J = f => JSON.parse(fs.readFileSync(R + f, 'utf8'));
const D = { ...J('defs.json'), sock: J('sockets.json'), artp: J('interactions/artifacts.json') }; D.ae = C.prepAegis(J('aegis.json'));
const X = { t: {}, p: {}, m: {}, ph: J('interactions/philosophy.json') };
for (const f of ['glossary.json', ...fs.readdirSync(R + 'interactions/glossary').map(f => 'glossary/' + f)]) for (const [k, v] of Object.entries(J('interactions/' + f).terms)) X.t[k] ??= v;
for (const f of fs.readdirSync(R + 'interactions/pieces')) for (const r of J('interactions/pieces/' + f)) if (r.fx) X.p[r.id] = r.fx;
for (const f of fs.readdirSync(R + 'interactions/src')) if (f !== 'glossary-sources.json') for (const r of J('interactions/src/' + f)) X.m[r.id] = [r.n, r.kind, [].concat(r.cls || []), r.subclasses || []];
const ix = C.liveIx(X, D), read = G.makeReader(G.lexicon(ix));
let n = 0; const t = (name, f) => { f(); n++; console.log('ok', name); };
// a chip as text: "-" = leave it out, "+" = high priority, "~" = low priority
const chips = s => read(s).chips.map(c => (c.neg ? '-' : '') + c.k + ':' + c.id + (c.p > 1 ? '+' : c.p ? '~' : '')).join(' ');
const says = o => { for (const [s, want] of Object.entries(o)) { assert.strictEqual(chips(s), want, s); assert.deepStrictEqual(read(s).unk, [], s + ': words not understood'); } };

t('the words the user set', () => says({
  'range play': 'range:long', 'high survivability': 'theme:tanky+', 'ability regen': 'theme:regen', 'well lock': 'cls:warlock el:solar must:sub:wellofradiance', 'burst damage': 'dmg:burst', alive: 'theme:tanky', 'stay alive': 'theme:tanky',
  spiderman: 'theme:grapple', tarzan: 'theme:grapple', 'grapple melee': 'theme:grapple', palpatine: 'cls:warlock must:sub:stormtrance', bugs: 'theme:threadling', 'melee focused': 'theme:melee', 'full melee': 'theme:fullmelee',
  GLs: 'wtype:Grenade Launcher', lasers: 'wtype:Trace Rifle', 'laser beams': 'wtype:Trace Rifle', pulses: 'wtype:Pulse Rifle', shotties: 'wtype:Shotgun', shotty: 'wtype:Shotgun' }));
t('"output" means nothing by itself: only the word before it counts', () => {
  says({ 'high dps output': 'dmg:total+', 'high burst output': 'dmg:burst+', 'high super output': 'theme:super+', 'high ability output': 'theme:regen+', 'high ability spam': 'theme:regen+', 'high grenade output': 'theme:grenade+', 'low healing output': 'theme:heal~', 'jolt output': 'theme:jolt', 'high output grenades': 'theme:grenade+', output: '', 'high output': '', 'maximum output': '' });
  for (const [s, w] of [['output', true], ['high output', true], ['high grenade output', false], ['wibble output', false], ['high output melee', false]]) assert.strictEqual(read(s).what, w, s);
  for (const k of ['grenade', 'burst', 'super', 'melee', 'healing', 'ability', 'threadling']) assert.strictEqual(chips(k + ' output'), chips(k), k);
});
t('"abilities" leaves the Super out', () => { const c = read('ability regen').chips[0]; assert.ok(c.t.grenadeenergy && c.t.meleeenergy && c.t.classenergy && !c.t.superenergy); });
t('amounts: high, low, and one thing over another', () => says({
  'most grenades': 'theme:grenade+', 'max burst for bosses': 'dmg:burst+ role:boss', 'minimum grenades': 'theme:grenade~', 'less focus on melee': 'theme:melee~', 'not too much focus on melee': 'theme:melee~', 'low survivability': 'theme:tanky~', 'survivability maxed': 'theme:tanky+',
  'survivability over damage': 'theme:tanky+ dmg:total~', 'damage instead of healing': 'dmg:total+ -theme:heal', 'high super and ability output': 'theme:super+ theme:regen+', 'never stops healing': 'theme:heal+', 'low cooldowns': 'theme:regen', 'take less damage but still hit hard': 'theme:tanky dmg:total', 'tanky with a bit of healing': 'theme:tanky theme:heal~' }));
t('leaving things out', () => says({
  'no bows': '-wtype:Combat Bow', 'no GLs or lasers': '-wtype:Grenade Launcher -wtype:Trace Rifle', 'no close range weapons': '-range:close', 'I don’t want to use swords or shotguns': '-wtype:Sword -wtype:Shotgun', 'without Gjallarhorn': '-must:xw:gjallarhorn',
  'solar without Well of Radiance': 'el:solar -must:sub:wellofradiance', 'freeze everything in a raid, no swords': 'theme:freeze content:raid -wtype:Sword' }));
t('ranges, content, teams, names and typos', () => says({
  'close range': 'range:close', 'mid range pulse rifles': 'range:mid wtype:Pulse Rifle', 'hang back and snipe bosses': 'range:long role:boss', 'up close': 'range:close', 'from afar': 'range:long', 'long range scout rifle build for grandmasters': 'range:long wtype:Scout Rifle content:pinnacle',
  'unkillable solo in a dungeon': 'theme:tanky size:1 content:dungeon', 'bubble titan for raids': 'cls:titan el:void must:sub:wardofdawn content:raid', 'gally and izanagi boss dps': 'must:xw:gjallarhorn must:xw:izanagisburden role:boss', 'invisible hunter who revives teammates': 'theme:invis cls:hunter theme:healteam',
  'keep my team alive': 'theme:healteam', 'overload champions with arc': 'champ:Disruption el:arc', 'strand warlock that suspends everything and stuns champions': 'el:strand cls:warlock theme:suspend champ:any', 'brain off build for farming': 'theme:simple role:clear', survivabilty: 'theme:tanky', grenaides: 'theme:grenade',
  'chain explosions for clearing big groups of ads': 'theme:explode role:clear', 'crucible hand cannon build': 'pvp:pvp wtype:Hand Cannon', 'never run out of ammo': 'theme:ammo', 'freeze everything so they can’t fight back': 'theme:freeze theme:control' }));
t('words Ghost doesn’t know are named, and odd input is harmless', () => {
  assert.deepStrictEqual(read('turrets with wibble').unk, ['wibble']);
  for (const s of ['', '   ', '<img src=x onerror=alert(1)>', '__proto__ constructor toString', '💥'.repeat(80), 'a '.repeat(5000), 'high '.repeat(300), 'no no no', 'over', 'output output']) { const r = read(s); assert.ok(Array.isArray(r.chips) && Array.isArray(r.unk)); }
});

t('weapon ranges from Aegis’s falloff distances', () => {
  const r = G.ranges(D.ae), w = (type, frame = '') => ({ type, frame, name: type });
  for (const [type, b] of Object.entries({ 'Scout Rifle': 'long', 'Machine Gun': 'long', 'Sniper Rifle': 'long', 'Linear Fusion Rifle': 'long', 'Combat Bow': 'long', 'Auto Rifle': 'mid', 'Hand Cannon': 'mid', 'Pulse Rifle': 'mid', 'Trace Rifle': 'mid', Shotgun: 'close', Sidearm: 'close', 'Submachine Gun': 'close', 'Fusion Rifle': 'close', Glaive: 'close', Sword: 'close', 'Rocket Launcher': 'any', 'Grenade Launcher': 'any' })) assert.strictEqual(r.band(w(type)), b, type);
  assert.ok(r.metres(w('Auto Rifle', 'High-Impact Frame')) > r.metres(w('Auto Rifle', 'Rapid-Fire Frame')) + 5, 'per frame, not per type');
  assert.ok(r.fit('long', w('Scout Rifle')) > r.fit('long', w('Pulse Rifle')) && r.fit('long', w('Pulse Rifle')) > r.fit('long', w('Shotgun')) && r.fit('close', w('Shotgun')) > r.fit('close', w('Scout Rifle')));
});

// ---- builds, from a small made-up vault: every legendary weapon type once or twice, a few exotics, Warlock armor
const API = J('api-defs.json').i, W = J('weapon-index.json').w; let id = 1000; const items = [], want = ['Gjallarhorn', 'Izanagi\'s Burden', 'Sunshot', 'Osteo Striga'], per = {};
for (const w of W) { const ex = want.includes(w[0]); if (!ex && (per[w[1]] = (per[w[1]] || 0) + 1) > 2) continue; const a = Object.entries(API).find(([, d]) => d[0] === w[0] && d[1] === 'w'); if (!a || !ex && a[1][3] !== 'Legendary') { if (!ex) per[w[1]]--; continue; }
  items.push({ id: String(id++), hash: a[0], name: w[0], kind: 'weapon', type: w[1], ammo: w[2], element: w[3], category: { 1498876634: 'KineticSlot', 2465295065: 'Energy', 953998645: 'Power' }[a[1][5]], rarity: a[1][3], frame: '', perks: [], stats: {}, rating: 60, pve: 60, breaker: 'Stagger' }); }
const K = ['Weapons', 'Health', 'Class', 'Grenade', 'Super', 'Melee'], seen = {};
for (const [h, d] of Object.entries(API)) { if (d[1] !== 'a') continue; const xo = d[3] === 'Exotic' && ['Sunbracers', 'Verity\'s Brow', 'Boots of the Assembler', 'Getaway Artist', 'Osmiomancy Gloves'].includes(d[0]), lg = d[3] === 'Legendary' && D.as?.[h] != null && (seen[d[2]] = (seen[d[2]] || 0) + 1) <= 2; if (!xo && !lg) continue;
  const st = Object.fromEntries(K.map((k, i) => [k, 5 + (id * (i + 3)) % 25])); items.push({ id: String(id++), hash: h, name: d[0], kind: 'armor', type: d[2], category: d[2], rarity: d[3], equippable: 'Warlock', tier: 5, energy: 11, perks: [], base: { ...st }, stats: { ...st } }); }
const byId = new Map(items.map(i => [i.id, i])), make = s => { const g = G.generate(read(s).chips, items, D, ix); let r, last = 0; do { r = g.next(); if (!r.done) { assert.ok(r.value.done >= last - 1e-9 && r.value.done <= r.value.total, 'progress only goes up'); last = r.value.done; } } while (!r.done); return r.value; };
const guns = b => C.W_SLOTS.map(s => byId.get(b.w[s]?.id)).filter(Boolean);
t('classes: from the vault, from the pieces named, or as said', () => {
  const cls = s => [...new Set(G.candidates(read(s).chips, items, D, ix).map(d => d.c))].join();
  assert.strictEqual(cls('turrets'), 'warlock'); assert.strictEqual(cls('titan'), 'titan'); assert.strictEqual(cls('celestial nighthawk'), 'hunter'); assert.strictEqual(cls('bubble titan, no void'), 'titan');
  assert.deepStrictEqual(G.candidates(read('hunter with Well of Radiance').chips.filter(c => c.id !== 'warlock'), items, D, ix), [], 'nothing fits: no candidates');
});
t('three different builds that do what was asked', () => {
  const r = make('turrets, no swords'); assert.strictEqual(r.res.length, 3); assert.strictEqual(new Set(r.res.map(x => JSON.stringify([x.b.el, x.b.w, x.b.a]))).size, 3, 'no two the same');
  for (const x of r.res) { assert.ok(x.serve.find(s => s[0] === 'Turrets')[1].length, 'has a turret'); assert.ok(!guns(x.b).some(i => i.type === 'Sword')); assert.ok(guns(x.b).length === 3 && x.b.sub.super && x.b.sub.aspects.length === 2); }
});
t('named pieces are in, and what the vault lacks is said', () => {
  const r = make('well lock with gally and thunderlord'); assert.ok(r.res.length); for (const x of r.res) { assert.strictEqual(x.b.cls + x.b.el, 'warlocksolar'); assert.ok(C.pinHas(x.b, 'sub:wellofradiance', D, byId)); assert.ok(guns(x.b).some(i => i.name === 'Gjallarhorn')); assert.ok(x.b.want.includes('xw:thunderlord')); }
  assert.deepStrictEqual(r.lost, ['Thunderlord']);
});
t('range and weapon types steer the weapons; burst makes it a boss build', () => {
  const R = G.ranges(D.ae), far = make('void warlock from long range').res[0], near = make('void warlock up close').res[0], score = (b, k) => guns(b).reduce((n, i) => n + R.fit(k, i), 0);
  assert.ok(score(far.b, 'long') > score(near.b, 'long') && score(near.b, 'close') > score(far.b, 'close')); assert.ok(!guns(far.b).some(i => R.band(i) === 'close'));
  assert.ok(guns(make('void warlock with lasers').res[0].b).some(i => i.type === 'Trace Rifle')); assert.strictEqual(make('solar warlock with max burst').role, 'boss');
});
t('Finish this build scores as before: without a description nothing is added', () => {
  const b = make('solar warlock').res[0].b, a = C.fillGrade(b, D, byId, ix).v; assert.strictEqual(C.fillGrade(b, D, byId, { ...ix, extra: () => 0 }).v, a); assert.strictEqual(C.fillGrade(b, D, byId, { ...ix, extra: () => 5 }).v, a + 5);
});
console.log(`\n${n} describe tests passed`);
