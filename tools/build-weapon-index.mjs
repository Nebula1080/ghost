// Builds data/weapon-index.json: which weapons can roll each weapon trait / origin trait / exotic perk, with one
// entry per weapon (all its copies merged) and the versions of it you can still get. Used by the Subclasses index
// (weapon perk sheet). Reads the manifest tables build-defs.mjs caches in data/raw (items.json, plugsets.json,
// damage.json); no API key needed.
//   node tools/build-weapon-index.mjs
// Output:
//   v: manifest version
//   w: [[name, type, ammo 1-3, element, rarity 'x'|'l', now, old, hash]]   one row per weapon (name without its version
//        suffix + weapon type). now / old = version letters of copies you can / can't get any more:
//        (hash = the newest copy you can get, for its icon). R random rolls, C crafted (has a pattern), A Adept, T Timelost, H Harrowed, B Baroque, V other named version
//   p: { perkName: [kind, [weapon index…], [weapon index…]] }   kind: l legendary random-roll perk, o origin trait,
//        x exotic weapon perk, c exotic catalyst perk, f fixed perk of one legendary weapon. First list = weapons with a copy you can still
//        get that rolls it; second = weapons that roll it only on copies you can't get any more.
// "Can still get" is a rule, not Bungie data (Bungie has no such flag): per weapon and version, only the copy from
// the newest release (traitIds releases.vNNN.*) counts; older copies of it were replaced by a reissue. Copies with a
// crafting pattern always count. data/weapon-overrides.json can force a weapon in or out ({out: [name…], in: [name…]}).
import fs from 'node:fs';
import path from 'node:path';

const ROOT = path.join(import.meta.dirname, '..');
const RAW = path.join(ROOT, 'data', 'raw');
const read = f => JSON.parse(fs.readFileSync(path.join(RAW, f), 'utf8'));
const manifest = read('manifest.json');
const items = read('items.json');
const plugsets = read('plugsets.json');
const damage = read('damage.json');
const ovFile = path.join(ROOT, 'data', 'weapon-overrides.json');
const OV = fs.existsSync(ovFile) ? JSON.parse(fs.readFileSync(ovFile, 'utf8')) : { out: [], in: [] };

const EL = { 1: 'kinetic', 2: 'arc', 3: 'solar', 4: 'void', 6: 'stasis', 7: 'strand' };
const elOf = d => EL[damage[d.defaultDamageTypeHash]?.enumValue] || 'kinetic';
const SUFFIX = { Adept: 'A', Timelost: 'T', Harrowed: 'H', Baroque: 'B' };
const PERK_CAT = 4241085061;   // WEAPON PERKS socket category (barrel, magazine, traits, origin)
const TRAIT_CATS = new Set(['frames', 'origins']);   // plug categories of traits and origin traits

const releaseOf = d => Math.max(0, ...(d.traitIds || []).map(t => +(/^releases\.v(\d+)/.exec(t)?.[1] || 0)));
const plugName = h => items[h]?.displayProperties?.name || '';
const plugCat = h => items[h]?.plug?.plugCategoryIdentifier || '';

// every weapon copy: base name + version letter, and the trait plugs each perk socket can roll
const copies = [];
for (const [h, d] of Object.entries(items)) {
  if (d.itemType !== 3 || d.redacted || d.blacklisted) continue;
  const n = d.displayProperties?.name; const rar = d.inventory?.tierTypeName;
  if (!n || !d.sockets || (rar !== 'Legendary' && rar !== 'Exotic')) continue;
  if (!(d.itemCategoryHashes || []).includes(1)) continue;   // real weapons only (not ornaments / dummies)
  const m = /^(.*?) \(([^)]+)\)$/.exec(n);
  const base = m ? m[1] : n, ver = m ? (SUFFIX[m[2]] || 'V') : '';
  const idx = new Set((d.sockets.socketCategories || []).filter(c => c.socketCategoryHash === PERK_CAT).flatMap(c => c.socketIndexes || []));
  const perks = new Map();   // name -> 'r' random | 'f' fixed
  d.sockets.socketEntries.forEach((e, i) => {
    if (!idx.has(i) && rar !== 'Exotic') return;
    const add = (ph, how) => { const pn = plugName(ph), c = plugCat(ph); if (!pn || !TRAIT_CATS.has(c) && !(rar === 'Exotic' && c === 'intrinsics')) return;
      const k = c === 'origins' ? 'o' : how; if (!perks.has(pn) || perks.get(pn) === 'f') perks.set(pn, k); };
    for (const p of plugsets[e.randomizedPlugSetHash]?.reusablePlugItems || []) if (p.currentlyCanRoll) add(p.plugItemHash, 'r');
    for (const p of plugsets[e.reusablePlugSetHash]?.reusablePlugItems || []) add(p.plugItemHash, 'f');
    for (const p of e.reusablePlugItems || []) add(p.plugItemHash, 'f');
    if (e.singleInitialItemHash) add(e.singleInitialItemHash, 'f');
  });
  copies.push({ h, base, ver, type: d.itemTypeDisplayName || '', ammo: d.equippingBlock?.ammoType || 0, el: elOf(d), rar: rar === 'Exotic' ? 'x' : 'l',
    rel: releaseOf(d), craft: !!d.inventory?.recipeItemHash, perks });
}

// exotic catalyst perks: Bungie keeps them off the weapon's sockets. The catalyst plug ("Verglas Curve Catalyst") and
// its trait item ("Shiver Quiver") share a sandbox perk, so pair them through it and add the trait to that exotic as
// kind 'c'. Without this the trait rolls on nothing and looks like a legendary perk.
const catOf = new Map();   // sandbox perk hash -> exotic weapon base name
for (const d of Object.values(items)) {
  const n = d.displayProperties?.name || '', c = d.plug?.plugCategoryIdentifier || '';
  if (!/ Catalyst$/.test(n) || /^Empty /.test(n) || !(c === 'catalysts' || /masterwork/.test(c))) continue;
  for (const p of d.perks || []) if (!catOf.has(p.perkHash)) catOf.set(p.perkHash, n.replace(/ Catalyst$/, ''));
}
const catPerks = new Map();   // exotic base name -> Set of catalyst trait names
for (const d of Object.values(items)) {
  const n = d.displayProperties?.name, pc = d.plug?.plugCategoryIdentifier;
  if (!n || !(TRAIT_CATS.has(pc) || pc === 'intrinsics')) continue;
  for (const p of d.perks || []) { const w = catOf.get(p.perkHash); if (w) { if (!catPerks.has(w)) catPerks.set(w, new Set()); catPerks.get(w).add(n); } }
}
// catalyst names can drop part of the weapon's ("Huckleberry Catalyst" for The Huckleberry, "Acrius" for Legend of Acrius)
const xBases = [...new Set(copies.filter(c => c.rar === 'x').map(c => c.base))];
const catW = w => xBases.includes(w) ? w : xBases.filter(b => b.includes(w)).sort((a, b) => a.length - b.length)[0];
const catPerkOf = new Map();   // exotic base name -> Set of catalyst trait names
for (const [w, ns] of catPerks) { const b = catW(w); if (!b) { console.log('catalyst with no exotic of that name:', w); continue; } if (!catPerkOf.has(b)) catPerkOf.set(b, new Set()); ns.forEach(n => catPerkOf.get(b).add(n)); }
for (const c of copies) if (c.rar === 'x') for (const pn of catPerkOf.get(c.base) || []) if (!c.perks.has(pn)) c.perks.set(pn, 'c');

// group copies into weapons (base name + type); newest release per version = current
const W = new Map();
for (const c of copies) { const k = c.base + '|' + c.type; if (!W.has(k)) W.set(k, []); W.get(k).push(c); }
const out = { v: manifest.Response.version, w: [], p: {} };
const P = new Map();   // perk -> {kind set, now Set, old Set}
for (const [, cs] of [...W].sort((a, b) => a[0].localeCompare(b[0]))) {
  const first = cs[0]; const wi = out.w.length;
  const newest = {}; for (const c of cs) newest[c.ver] = Math.max(newest[c.ver] ?? 0, c.rel);
  const forced = OV.out?.includes(first.base) ? 'out' : OV.in?.includes(first.base) ? 'in' : '';
  const now = new Set(), old = new Set();
  for (const c of cs) {
    c.current = forced === 'out' ? false : forced === 'in' || c.craft || c.rel === newest[c.ver];
    const letters = c.ver ? [c.ver] : [c.craft ? 'C' : 'R'];
    for (const l of letters) (c.current ? now : old).add(l);
  }
  for (const l of now) old.delete(l);
  const ord = s => [...s].sort((a, b) => 'RCATHBV'.indexOf(a) - 'RCATHBV'.indexOf(b)).join('');
  const pick = cs.filter(c => c.current).sort((a, b) => b.rel - a.rel || (a.ver ? 1 : 0) - (b.ver ? 1 : 0))[0] || cs[0];
  out.w.push([first.base, first.type, first.ammo, first.el, first.rar, ord(now), ord(old), +pick.h]);
  for (const c of cs) for (const [pn, k] of c.perks) {
    if (!P.has(pn)) P.set(pn, { k: new Set(), now: new Set(), old: new Set() });
    const e = P.get(pn); e.k.add(k === 'c' ? 'c' : first.rar === 'x' ? 'x' : k); (c.current ? e.now : e.old).add(wi);
  }
}
for (const [pn, e] of [...P].sort((a, b) => a[0].localeCompare(b[0]))) {
  for (const i of e.now) e.old.delete(i);
  const kind = e.k.has('o') ? 'o' : e.k.has('r') ? 'l' : e.k.has('x') && !e.k.has('f') ? 'x' : e.k.has('c') && e.k.size === 1 ? 'c' : e.k.has('c') ? 'x' : 'f';
  out.p[pn] = [kind, [...e.now].sort((a, b) => a - b), [...e.old].sort((a, b) => a - b)];
}
fs.writeFileSync(path.join(ROOT, 'data', 'weapon-index.json'), JSON.stringify(out));
const kinds = {}; for (const v of Object.values(out.p)) kinds[v[0]] = (kinds[v[0]] || 0) + 1;
console.log(`weapon-index: ${out.w.length} weapons (${copies.length} copies), ${Object.keys(out.p).length} perks ${JSON.stringify(kinds)}, ${(fs.statSync(path.join(ROOT, 'data', 'weapon-index.json')).size / 1024).toFixed(0)} KB`);
