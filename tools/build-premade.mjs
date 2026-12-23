// Builds data/premade.json: the premade builds players can start from in the Builds view.
//   node tools/build-premade.mjs <folder>
// The folder (kept outside the repo) holds one JSON per build, dim/<id>.json (the creator's shared DIM loadout),
// authors.json {videoId: {n, u}} and the playlists' video ids (playlists.json). Names, purposes and the one-line
// descriptions are Ghost's own (tools/premade/names.json: id -> [name, purpose, team size, text]); the choices are the creators'.
// Row: {id, n, cls, el, role, size, t, by, v: video id, d: date, sub: {slot: hash…}, w: {slot: [hash, name, exotic]},
//       a: the same, mods: [hash…], artA, art: [hash…], aw: why those perks, as: [[out, in, when]] perk swaps, st: stat plan (Core.statPlan), loop, tips: [text]}. A slot the
// creator left out is simply missing. Stat plans, loops and tips come from studying each video (what is said and what is
// shown on screen) and are written in Ghost's words in tools/premade/plans.json: id -> [plan, loop, tips]. Artifacts are the
// same: tools/premade/artifacts.json, id -> [artifact, perks, why, swaps: [out, in, "when …"]], from the shared loadout
// where it has them, else from what the video says and shows.
import fs from 'node:fs';
import path from 'node:path';
import { createRequire } from 'node:module';
import { stamp } from './lineage/registry.mjs';

const ROOT = path.join(import.meta.dirname, '..'), DIR = process.argv[2];
if (!DIR) { console.error('usage: node tools/build-premade.mjs <folder>'); process.exit(1); }
const Core = createRequire(import.meta.url)('../src/core.js');
const rd = f => JSON.parse(fs.readFileSync(f, 'utf8')), data = f => rd(path.join(ROOT, 'data', f));
const NAMES = rd(path.join(ROOT, 'tools/premade/names.json')), PLANS = rd(path.join(ROOT, 'tools/premade/plans.json')), ARTS = rd(path.join(ROOT, 'tools/premade/artifacts.json')), AUTH = rd(path.join(DIR, 'authors.json'));
const VIDS = new Set(Object.values(rd(path.join(DIR, 'playlists.json'))).flat());
const D = data('defs.json'), API = data('api-defs.json'), ART = data('interactions/artifacts.json');
D.sock = data('sockets.json'); D.artp = ART;
const W_SLOT = { 1498876634: 'kinetic', 2465295065: 'energy', 953998645: 'power' };
const same = (a, b) => Core.norm(a) === Core.norm(b);
const modHash = new Map();
for (const l of [...Object.values(D.am), ...Object.values(D.sock.m || {})]) for (const m of l) if (!modHash.has(Core.norm(m[0]))) modHash.set(Core.norm(m[0]), m[3]);
const by = {}, b = [], warn = [];
for (const f of fs.readdirSync(DIR).filter(f => f.endsWith('.json') && !['authors.json', 'playlists.json'].includes(f)).sort()) {
  const r = rd(path.join(DIR, f)); if (!VIDS.has(r.video)) continue;
  const id = r.dim || r.video, nm = NAMES[id]; if (!nm) { warn.push(`${id}: no name in tools/premade/names.json`); continue; }
  const sc = D.sub[r.cls][r.el], find = (k, n) => sc.s[k]?.find(a => same(a.n, n || ''))?.h;
  const sub = { aspects: r.sub.aspects.map(n => find('aspects', n)).filter(Boolean), fragments: r.sub.fragments.map(n => find('fragments', n)).filter(Boolean) };
  for (const k of ['super', 'classAbility', 'movement', 'melee', 'grenade']) { const h = find(k, r.sub[k]); if (h) sub[k] = h; else if (r.sub[k]) warn.push(`${id}: ${k} ${r.sub[k]} not found`); }
  const supers = Core.subList(sc, 'super'); if (!sub.super && supers.length === 1) sub.super = supers[0].h;
  const o = { id, n: nm[0], cls: r.cls, el: r.el, role: nm[1], size: nm[2], t: nm[3], by: '', v: r.video, d: r.date, sub, w: {}, a: {}, mods: [], artA: 0, art: [] };
  const pl = PLANS[id]; if (pl && Core.statPlan(pl[0])) Object.assign(o, { st: pl[0], loop: pl[1], tips: pl[2] }); else warn.push(`${id}: no stat plan in tools/premade/plans.json`);
  const au = AUTH[r.video]; o.by = au.n.toLowerCase().replace(/[^a-z0-9]/g, ''); by[o.by] = { n: au.n, u: au.u };
  const dimF = path.join(DIR, 'dim', `${r.id}.json`), lo = fs.existsSync(dimF) ? rd(dimF).loadout : null;
  const hashes = lo ? lo.equipped.map(e => String(e.hash)) : [...r.weapons, ...r.armor].map(x => Object.entries(API.i).filter(([, d]) => d[0] === x.n).pop()?.[0]).filter(Boolean);
  for (const h of hashes) {
    const d = API.i[h]; if (!d || !'wa'.includes(d[1])) continue;
    const s = d[1] === 'w' ? W_SLOT[d[5]] : Core.armorSlot({ kind: 'armor', type: d[2] });
    if (!s) { warn.push(`${id}: no slot for ${d[0]}`); continue; }
    o[d[1]][s] = [Number(h), d[0], d[3] === 'Exotic' ? 1 : 0];
  }
  o.mods = lo ? (lo.parameters?.mods || []).map(Number) : r.mods.map(n => modHash.get(Core.norm(n))).filter(Boolean);
  // artifact: only a set the artifact can hold, and swaps that keep it that way
  const [an, perks, why, swaps = []] = ARTS[id] || [], art = ART.find(a => a.n === an), ph = n => art?.p.find(p => p[1] === n)?.[0];
  if (!art) warn.push(`${id}: no artifact in tools/premade/artifacts.json`);
  else {
    const fits = l => l.every(Boolean) && Core.artValid(l, art).length === l.length, l = perks.map(ph);
    if (!fits(l)) throw new Error(`${id}: ${art.n} can't hold ${perks.join(', ')}`);
    for (const [out, into] of swaps) if (!perks.includes(out) || !fits(perks.map(n => ph(n === out ? into : n)))) throw new Error(`${id}: ${into} can't replace ${out}`);
    Object.assign(o, { artA: art.h, art: l, aw: why, ...(swaps.length ? { as: swaps.map(([x, y, t]) => [ph(x), ph(y), t]) } : {}) });
  }
  b.push(o);
}
for (const id of Object.keys(NAMES)) if (!b.some(x => x.id === id)) warn.push(`${id}: named but not built`);
fs.writeFileSync(path.join(ROOT, 'data/premade.json'), '{"by":' + JSON.stringify(by) + ',"b":[\n' + b.map(x => JSON.stringify(x)).join(',\n') + '\n]}\n');
stamp('creator-builds', { builds: b.length, fetched: new Date().toISOString().slice(0, 10) });
console.log(`${b.length} builds`, by); for (const w of warn) console.log('  ' + w);
await import('./premade/weapons.mjs');
