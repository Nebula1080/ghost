// Builds data/aegis.json: every cell of the 28 tabs of Aegis's "Destiny 2: Endgame Analysis" that Ghost uses,
// matched to the game (weapon hashes, exotic armor / perk / fragment / aspect / set bonus / artifact perk names).
//   node tools/build-aegis.mjs            reuse the cached pages in data/raw/aegis/html/
//   node tools/build-aegis.mjs --refresh  download the tabs again (about 1 s apart)
// Source: the sheet's public htmlview page per tab (keeps line breaks inside cells, which the gviz CSV drops:
// recommended perks are listed one per line). Used with Aegis's approval; credit "Aegis's Endgame Analysis".
// Everything here is untrusted text: kept as plain strings (length-capped), validated again by Core.prepAegis
// in the page and always rendered with esc().
import fs from 'node:fs';
import path from 'node:path';
import { createRequire } from 'node:module';
import { parseSheetHtml } from './compendium-html.mjs';
import { source, stamp } from './lineage/registry.mjs';

const require = createRequire(import.meta.url);
const Core = require('../src/core.js');
const root = path.join(import.meta.dirname, '..');
const RAW = path.join(root, 'data/raw/aegis/html');
const OUT = path.join(root, 'data/aegis.json');
const refresh = process.argv.includes('--refresh');
fs.mkdirSync(RAW, { recursive: true });
const SRC = source('aegis-endgame');
const norm = Core.norm;
const readJson = f => JSON.parse(fs.readFileSync(path.join(root, f), 'utf8'));
const api = readJson('data/api-defs.json');
const defs = readJson('data/defs.json');

// weapon tabs -> Bungie weapon type (same map as build-ratings.mjs)
export const WEAPON_TABS = { Autos: 'Auto Rifle', Bows: 'Combat Bow', HCs: 'Hand Cannon', Pulses: 'Pulse Rifle', Scouts: 'Scout Rifle', Sidearms: 'Sidearm', SMGs: 'Submachine Gun',
  BGLs: 'Grenade Launcher', Fusions: 'Fusion Rifle', Glaives: 'Glaive', Shotguns: 'Shotgun', Snipers: 'Sniper Rifle', 'Rocket Sidearms': 'Sidearm', Traces: 'Trace Rifle',
  HGLs: 'Grenade Launcher', LFRs: 'Linear Fusion Rifle', LMGs: 'Machine Gun', Rockets: 'Rocket Launcher', Swords: 'Sword' };
const OTHER_TABS = ['Archetypes', 'Exotic Weapons', 'Perks', 'Origin Traits', 'Set Bonuses', 'Artifact Mods', 'Fragments', 'Aspects', 'Exotic Armor'];
const TABS = [...Object.keys(WEAPON_TABS), ...OTHER_TABS];

async function page(name, gid) {
  const p = path.join(RAW, gid + '.html');
  if (!refresh && fs.existsSync(p)) return fs.readFileSync(p, 'utf8');
  const res = await fetch(`https://docs.google.com/spreadsheets/d/${SRC.sheet}/htmlview/sheet?headers=false&gid=${gid}`, { headers: { 'User-Agent': 'ghost-aegis/1.0' } });
  if (!res.ok) throw new Error(`${res.status} for tab ${name}`);
  const t = await res.text();
  if (t.length > 8 * 1024 * 1024) throw new Error('tab too large: ' + name);
  fs.writeFileSync(p, t);
  console.log('downloaded', name, t.length, 'bytes');
  await new Promise(r => setTimeout(r, 1000));
  return t;
}

// tab list (name -> gid) from the sheet's htmlview index, cached by build-ratings.mjs
const viewFile = path.join(root, 'data/raw/aegis/htmlview.html');
if (!fs.existsSync(viewFile) || refresh) {
  const res = await fetch(`https://docs.google.com/spreadsheets/d/${SRC.sheet}/htmlview`); if (!res.ok) throw new Error('htmlview ' + res.status);
  fs.writeFileSync(viewFile, await res.text());
}
const gids = Object.fromEntries([...fs.readFileSync(viewFile, 'utf8').matchAll(/\{name: "([^"]{1,80})", pageUrl: "[^"]*", gid: "(\d{1,12})"/g)].map(m => [m[1].replace(/\\u0026/g, '&'), m[2]]));

const cap = (s, n = 600) => String(s || '').replace(/\r/g, '').replace(/[ \t]+/g, ' ').trim().slice(0, n);
const lines = s => cap(s, 800).split('\n').map(x => x.trim()).filter(Boolean);
const tierOf = v => { const t = String(v || '').trim().toUpperCase(); return Core.TIER_SCORE[t] != null ? t : ''; };
const missing = {};
const miss = (k, n) => { (missing[k] = missing[k] || []).push(n); };

// rows of a tab as objects keyed by the header row (the row holding Tier plus a name column)
async function table(name) {
  if (!gids[name]) throw new Error('tab not found: ' + name);
  const rows = parseSheetHtml(await page(name, gids[name])).map(r => { const o = []; for (const c of r) { o.push(c.text); for (let i = 1; i < c.colspan; i++) o.push(''); } return o; });
  const ne = rows.filter(r => r.some(Boolean));
  const hi = name === 'Archetypes' ? ne.findIndex(r => r.includes('Weapon') && r.includes('Frame'))
    : ne.findIndex(r => r.includes('Tier') && r.some(x => /^(Name|Mod|Set)$/.test(x)));
  if (hi < 0) throw new Error('no header row in ' + name);
  const H = ne[hi].map(h => h.replace(/\s*\n\s*/g, ' ').trim());
  const tierCol = H.lastIndexOf('Tier');
  const key = {}; // the tab's KEY columns after the table: tier letter or symbol -> meaning
  const out = [];
  for (const r of ne.slice(hi + 1)) {
    const k = r.slice(H.length).map(x => x.trim()).filter(Boolean);
    if (k.length >= 2 && k[0].length <= 3 && !key[k[0]]) key[k[0]] = cap(k[1], 160);
    const o = {}; H.forEach((h, i) => { if (h && h !== '🖼️' && h !== 'Icon' && r[i]) o[h === '' ? '_' + i : h] = r[i]; });
    if (name === 'Archetypes') { if (!o.Weapon || !o.Frame) continue; o.Tier = r[tierCol]; o._reload = r[H.indexOf('base Reload') + 1] || ''; }
    else { o.Tier = r[tierCol]; if (!o.Name && !o.Mod && !o.Set) continue; }
    out.push(o);
  }
  return { H, rows: out, key };
}

// game names to match against
const perkNames = new Set([...Object.keys(defs.pi), ...Object.keys(defs.pw || {}), ...Object.keys(defs.pa || {})]);
const subNames = new Set(); for (const c of Object.values(defs.sub)) for (const e of Object.values(c)) for (const arr of Object.values(e.s)) for (const p of (Array.isArray(arr) ? arr : [])) if (p?.n) subNames.add(norm(p.n));
const bonusNames = new Set(); for (const s of defs.sets) for (const p of s.p) bonusNames.add(norm(p.n));
const artNames = new Set(); for (const a of readJson('data/interactions/artifacts.json')) for (const p of a.p) artNames.add(norm(p[1]));
const armorNames = new Set(); for (const r of Object.values(api.i)) if (r[1] === 'a' && /exotic/i.test(r[3])) armorNames.add(norm(r[0]));
const byName = new Map(); for (const [h, r] of Object.entries(api.i)) if (r[1] === 'w') { const k = norm(r[0]); if (!byName.has(k)) byName.set(k, []); byName.get(k).push(h); }

const AE = { v: defs.v, tabs: TABS, keys: {}, w: [], wh: {}, x: [], xh: {}, xa: {}, p: {}, arch: { cols: [], rows: [] }, sb: {}, fr: {}, asp: {}, am: {} };
const perkList = s => lines(s).filter(n => !/^(none|n\/a|-|\?)$/i.test(n)).filter(n => { if (!perkNames.has(norm(n))) miss('perk', n); return true; }).slice(0, 8);

// weapon tabs: tier, rank, notes, recommended roll, season, source, reserves, upgrade column, tab-specific stats
let wRows = 0;
for (const [tab, type] of Object.entries(WEAPON_TABS)) {
  const { rows, key } = await table(tab); if (Object.keys(key).length) AE.keys[tab] = key;
  const ti = TABS.indexOf(tab);
  for (const o of rows) {
    const tier = tierOf(o.Tier); const [first, ...rest] = lines(o.Name); if (!tier || !first) continue;
    const extra = {}; for (const k of ['Shield', 'Charge', 'Impact', 'Stun']) if (o[k]) extra[k] = cap(o[k], 40);
    const rec = { b: perkList(o.Barrel), m: perkList(o.Mag), mw: lines(o.MW).slice(0, 4), p1: perkList(o['Perk 1']), p2: perkList(o['Perk 2']), o: perkList(o['Origin Trait']) };
    const row = { n: cap(first, 80), v: cap(rest.join(' '), 80), tab: ti, t: tier, r: +o['#'] || 0, of: rows.length, s: cap(o.Season, 10), el: cap(o.Energy, 20), f: cap(o.Frame, 40), src: cap(o.Source, 60), am: cap(o.Ammo, 10), up: cap(o['⬆️'], 10), rec, note: cap(o.Notes, 600), x: extra };
    const i = AE.w.push(row) - 1; wRows++;
    let hashes = byName.get(norm(first)) || []; const typed = hashes.filter(h => api.i[h][2] === type); if (typed.length) hashes = typed;
    hashes = hashes.filter(h => !/exotic/i.test(api.i[h][3]));
    if (!hashes.length) miss('weapon', first);
    for (const h of hashes) if (AE.wh[h] == null || (row.v === '' && AE.w[AE.wh[h]].v !== '')) AE.wh[h] = i;
  }
}

// Exotic Weapons: tier, ammo type, tags, description, Roam / DPS / Chall / Speed marks, usage
{
  const { rows, key } = await table('Exotic Weapons'); AE.keys['Exotic Weapons'] = key;
  for (const o of rows) {
    const tier = tierOf(o.Tier); const n = lines(o.Name)[0]; if (!tier || !n) continue;
    const i = AE.x.push({ n: cap(n, 80), t: tier, s: cap(o.Season, 10), am: cap(o.Ammo, 10), ty: cap(o.Type, 20), tags: lines(o.Tags).slice(0, 4), d: cap(o.Description), roam: cap(o.Roam, 2), dps: cap(o.DPS, 2), chall: cap(o.Chall, 2), speed: cap(o.Speed, 2), u: cap(o.Usage) }) - 1;
    const hashes = (byName.get(norm(n)) || []).filter(h => /exotic/i.test(api.i[h][3]));
    if (!hashes.length) miss('exotic', n);
    for (const h of hashes) AE.xh[h] = i;
  }
}

// Exotic Armor: tier, class, description, usage and the DPS / Offense / Defense / Utility marks (no order inside a tier)
{
  const { rows, key } = await table('Exotic Armor'); AE.keys['Exotic Armor'] = key;
  for (const o of rows) {
    const t = tierOf(o.Tier); const n = lines(o.Name)[0]; if (!t || !n) continue;
    if (!armorNames.has(norm(n))) miss('exotic armor', n);
    AE.xa[norm(n)] = { n: cap(n, 80), t, s: cap(o.Season, 10), cls: cap(o.Class, 2), d: cap(o.Description), dps: cap(o.DPS, 2), off: cap(o.Offense, 2), def: cap(o.Defense, 2), uti: cap(o.Utility, 2), u: cap(o.Usage) };
  }
}

// Perks + Origin Traits
for (const tab of ['Perks', 'Origin Traits']) {
  const { rows, key } = await table(tab); AE.keys[tab] = key;
  for (const o of rows) {
    const tier = tierOf(o.Tier); const n = lines(o.Name)[0]; if (!tier || !n) continue;
    const k = norm(n); if (!perkNames.has(k)) miss('perk', n);
    AE.p[k] = { n: cap(n, 80), k: tab === 'Perks' ? 'p' : 'o', t: tier, r: +o['#'] || 0, of: rows.length, s: cap(o.Season, 10), tags: lines(o.Tags).slice(0, 4), tr: cap(o.Trigger), ef: cap(o.Effect), en: cap(o.Enhancement), d: cap(o.Description), u: cap(o.Usage), nw: cap(o['Notable Weapons'], 300) };
  }
}

// Archetypes: every column per weapon type + frame (numbers kept as text, as Aegis wrote them)
{
  const { H, rows, key } = await table('Archetypes'); AE.keys.Archetypes = key;
  const skip = new Set(['', 'Icon', 'Weapon', 'Frame', 'Notes', 'Tier', 'Stun']);
  AE.arch.cols = H.map((h, i) => [h, i]).filter(([h]) => !skip.has(h)).map(([h]) => h);
  AE.arch.cols.push('unlabelled (beside base Reload)');
  for (const o of rows) {
    const t = tierOf(o.Tier);
    AE.arch.rows.push({ w: cap(o.Weapon, 40), f: lines(o.Frame).map(x => cap(x, 40)).slice(0, 3), t, note: cap(o.Notes), v: AE.arch.cols.map(c => c === 'unlabelled (beside base Reload)' ? cap(o._reload, 20) : cap(o[c], 20)) });
  }
}

// Set Bonuses, Fragments, Aspects, Artifact Mods
{
  const { rows, key } = await table('Set Bonuses'); AE.keys['Set Bonuses'] = key;
  for (const o of rows) { const t = tierOf(o.Tier); const n = lines(o.Bonus)[0]; if (!t || !n) continue; if (!bonusNames.has(norm(n))) miss('set bonus', n);
    AE.sb[norm(n)] = { n: cap(n, 80), set: lines(o.Set).map(x => cap(x, 60)).slice(0, 2), pcs: +o.Pcs || 0, t, r: +o['#'] || 0, of: rows.length, s: cap(o.Season, 10), tags: lines(o.Tags).slice(0, 4), tr: cap(o.Trigger), ef: cap(o.Effect), d: cap(o.Description) }; }
}
{
  const { rows, key } = await table('Fragments'); AE.keys.Fragments = key;
  for (const o of rows) { const t = tierOf(o.Tier); const n = lines(o.Name)[0]; if (!t || !n) continue; if (!subNames.has(norm(n))) miss('fragment', n);
    AE.fr[norm(n)] = { n: cap(n, 80), sc: cap(o.Subclass, 20), t, r: +o['#'] || 0, of: rows.length, tags: lines(o.Tags).slice(0, 4), tr: cap(o.Trigger), ef: cap(o.Effect), st: cap(o.Stats, 80), u: cap(o.Usage) }; }
}
{
  const { rows, key } = await table('Aspects'); AE.keys.Aspects = key;
  for (const o of rows) { const t = tierOf(o.Tier); const n = lines(o.Name)[0]; if (!t || !n) continue; if (!subNames.has(norm(n))) miss('aspect', n);
    AE.asp[norm(n)] = { n: cap(n, 80), sc: cap(o.Subclass, 20), cls: cap(o.Class, 4), fs: cap(o.Fragments, 10), t, r: +o['#'] || 0, of: rows.length, tr: cap(o.Trigger), ef: cap(o.Effect), u: cap(o.Usage) }; }
}
{
  const { rows, key } = await table('Artifact Mods'); AE.keys['Artifact Mods'] = key; // two Tier columns: the artifact column (I-III), then Aegis's tier
  for (const o of rows) { const t = tierOf(o.Tier); const n = lines(o.Mod)[0]; if (!t || !n) continue; if (!artNames.has(norm(n))) miss('artifact perk', n);
    const k = norm(n); const e = { n: cap(n, 80), art: cap(o.Artifact, 60), col: '', t, tags: lines(o.Tags).slice(0, 4), tr: cap(o.Trigger), ef: cap(o.Effect), d: cap(o.Description) };
    (AE.am[k] = AE.am[k] || []).push(e); }
}

// artifact column (I / II / III) sits under the first "Tier" header; read it straight from the rows
{
  const raw = parseSheetHtml(fs.readFileSync(path.join(RAW, gids['Artifact Mods'] + '.html'), 'utf8')).map(r => { const o = []; for (const c of r) { o.push(c.text); for (let i = 1; i < c.colspan; i++) o.push(''); } return o; });
  const hi = raw.findIndex(r => r.includes('Mod') && r.includes('Tier')); const H = raw[hi];
  const ci = H.indexOf('Mod'), ai = H.indexOf('Artifact'), ti = H.indexOf('Tier');
  for (const r of raw.slice(hi + 1)) { const n = (r[ci] || '').split('\n')[0].trim(); const list = AE.am[norm(n)]; if (!list) continue; const e = list.find(x => x.art === cap(r[ai], 60) && !x.col); if (e) e.col = cap(r[ti], 4); }
}

for (const [k, v] of Object.entries(missing)) console.log('unmatched', k, v.length, [...new Set(v)].slice(0, 10).join(', '));
fs.writeFileSync(OUT, JSON.stringify(AE));
const counts = { weaponRows: wRows, weaponHashes: Object.keys(AE.wh).length, exotics: AE.x.length, exoticArmor: Object.keys(AE.xa).length, perks: Object.keys(AE.p).length, archetypes: AE.arch.rows.length, setBonuses: Object.keys(AE.sb).length, fragments: Object.keys(AE.fr).length, aspects: Object.keys(AE.asp).length, artifactPerks: Object.keys(AE.am).length };
console.log('aegis.json', (fs.statSync(OUT).size / 1024).toFixed(0), 'KB', JSON.stringify(counts));
stamp('aegis-endgame', { ...SRC.snap, tabsRead: TABS.length, ...counts, unmatched: Object.values(missing).reduce((a, v) => a + new Set(v).size, 0) });
