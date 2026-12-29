// Builds data/lineage/: the data behind the owner-only Data Lineage tool (hosted site, PC only).
//   node --max-old-space-size=6000 tools/build-lineage.mjs   (needs data/raw from build-defs / build-ratings / build-stats)
// For every "thing" (weapon, armor piece, perk, mod, intrinsic, catalyst, subclass option, set bonus, artifact perk,
// keyword) it records which sources Ghost uses and, for each, the source's own text around what Ghost took:
//   index.json   { v, built, src, kinds, t: [[id, name, kind, sub, srcMask]] }     (search list)
//   d/NN.json    { id: { n, kind, sub, h: [hashes], s: [entry] } }                 (details, 64 shards by id)
//   health.json  { gaps, quotes, curated }                                         (Health tab)
// entry = { s: sourceId, w: what it supplies, g: where Ghost shows it, raw }
//   raw.t 'text'  { x: text, hl: [[from, to]] }              highlighted = the parts Ghost uses
//   raw.t 'sheet' { tab, rows: [[rowNo, [[col, text]]]], hl: [[rowNo, col]] }
//   raw.t 'lines' { file, n: total lines for it, b: [[lineNo, note, count, firstLine]] }
//   raw.t 'value' { x }                                       (derived values: rating defaults, cooldowns)
// All text is plain text (the page escapes it); nothing here is HTML.
import fs from 'node:fs';
import path from 'node:path';
import { createRequire } from 'node:module';
import { parseSheetHtml } from './compendium-html.mjs';

const require = createRequire(import.meta.url);
const Core = require('../src/core.js');
const IXC = require('./interactions/check.js');
const ROOT = path.join(import.meta.dirname, '..');
const RAW = path.join(ROOT, 'data/raw');
const OUT = path.join(ROOT, 'data/lineage');
const readJson = f => JSON.parse(fs.readFileSync(path.join(ROOT, f), 'utf8'));
const raw = f => JSON.parse(fs.readFileSync(path.join(RAW, f), 'utf8'));
const norm = Core.norm;
const cut = (s, n = 500) => { s = String(s ?? '').replace(/\r/g, '').trim(); return s.length > n ? s.slice(0, n - 1) + '…' : s; };

const REG = readJson('data/sources.json').sources;
const D = readJson('data/defs.json');
const API = readJson('data/api-defs.json');
const RT = readJson('data/ratings.json');
const ST = readJson('data/stats.json');
const WIX = readJson('data/weapon-index.json');
const ARTS = readJson('data/interactions/artifacts.json');
const items = raw('items.json');
const clarity = raw('clarity.json');

// ---------- things ----------
const T = new Map(); // id -> { n, kind, sub, h:Set, s:[] }
function thing(id, n, kind, sub = '') {
  let t = T.get(id);
  if (!t) T.set(id, t = { id, n, kind, sub, h: new Set(), s: [] });
  return t;
}
const has = (t, s) => t.s.some(e => e.s === s);
const add = (t, e) => { if (e && e.raw) t.s.push(e); };
const wholeText = x => { x = cut(x, 2000); return x ? { t: 'text', x, hl: [[0, x.length]] } : null; };

const CLASS = ['Titan', 'Hunter', 'Warlock', 'Any class'];
const PLUG_KIND = { i: 'intrinsic', r: 'armor archetype', b: 'barrel', m: 'magazine', t: 'trait', o: 'origin trait', w: 'weapon mod', k: 'masterwork', c: 'catalyst', a: 'armor mod' };
const plugName = h => items[h]?.displayProperties?.name || API.p[h]?.[0] || '';

// weapons + armor (grouped by name; armor also by class)
for (const [h, r] of Object.entries(API.i)) {
  const [n, k, type, rarity] = r; if (!n) continue;
  if (k === 'w') { const t = thing('w:' + norm(n), n, rarity === 'Exotic' ? 'exotic weapon' : 'weapon', type); t.h.add(+h); }
  else if (k === 'a') { const c = CLASS[r[6]] || ''; const t = thing('a:' + norm(n) + ':' + (r[6] ?? ''), n, rarity === 'Exotic' ? 'exotic armor' : 'armor', [c, type].filter(Boolean).join(' · ')); t.h.add(+h); }
}
// plugs (perks, mods, intrinsics, masterworks, catalysts, archetypes)
for (const tbl of [D.pi, D.pw || {}, D.pa || {}]) for (const [k, v] of Object.entries(tbl)) {
  const n = plugName(v[3]) || k; const kind = PLUG_KIND[v[1]] || 'plug';
  const t = thing('p:' + k + ':' + v[1], n, kind); if (v[3]) t.h.add(v[3]);
  if (!has(t, 'bungie-manifest') && v[2]) add(t, { s: 'bungie-manifest', w: 'Description', g: 'Perk text (Bungie)', raw: wholeText(v[2]) });
}
const plugKeys = new Set([...T.keys()].filter(id => id.startsWith('p:')).map(id => id.split(':')[1]));
for (const [k, c] of Object.entries(D.cata || {})) if (!plugKeys.has(k)) {
  const t = thing('p:' + k + ':c', Object.values(items).find(x => norm(x.displayProperties?.name) === k)?.displayProperties.name || k, 'catalyst');
  add(t, { s: 'bungie-manifest', w: 'Catalyst perks and stats', g: 'Item panel, catalyst', raw: wholeText(c.d + (c.st?.length ? '\nStats: ' + c.st.map(x => x.join(' +')).join(', ') : '')) });
}
// subclass options
const SEC = { super: 'super', classAbility: 'class ability', movement: 'jump', melee: 'melee', grenade: 'grenade', aspects: 'aspect', fragments: 'fragment', transcendence: 'transcendence' };
for (const [cls, els] of Object.entries(D.sub)) for (const [el, sc] of Object.entries(els)) for (const [sec, list] of Object.entries(sc.s)) for (const a of list) {
  const t = thing('s:' + norm(a.n), a.n, SEC[sec] || sec, el === 'prism' ? 'prismatic' : el); t.h.add(a.h);
  t.cls = [...new Set([...(t.cls || []), cls])];
  if (!has(t, 'bungie-manifest')) add(t, { s: 'bungie-manifest', w: 'Description' + (a.st ? ' and stat bonus' : ''), g: 'Subclasses viewer, Builds', raw: wholeText(a.d + (a.st ? '\nStats: ' + Object.entries(a.st).map(([s, v]) => `${s} ${v > 0 ? '+' : ''}${v}`).join(', ') : '')) });
}
for (const t of T.values()) if (t.cls) { t.sub = [t.sub, t.cls.length === 3 ? 'all classes' : t.cls.join(', ')].join(' · '); delete t.cls; }
// set bonuses
for (const s of D.sets) for (const p of s.p) {
  const t = thing('b:' + norm(p.n), p.n, 'set bonus', `${s.n} · ${p.c}-piece`);
  if (!has(t, 'bungie-manifest')) add(t, { s: 'bungie-manifest', w: 'Set bonus text', g: 'Item panel, Builds', raw: wholeText(p.d) });
}
// artifact perks
for (const a of ARTS) for (const [h, n, tier, d] of a.p) {
  const t = thing('r:' + norm(n), n, 'artifact perk', `${a.n} · tier ${tier}`); t.h.add(h);
  if (!has(t, 'bungie-manifest')) add(t, { s: 'bungie-manifest', w: 'Artifact perk text', g: 'Builds, artifact board', raw: wholeText(d) });
}

// item descriptions (weapons and armor): Bungie's flavor / exotic text, plus the weapon's breaker
for (const [id, t] of T) {
  if (!/^[wa]:/.test(id)) continue;
  const h = [...t.h].find(x => items[x]?.displayProperties?.description) ?? [...t.h][0];
  const d = items[h]?.displayProperties?.description || items[h]?.flavorText || '';
  const br = id[0] === 'w' ? D.wb?.[h] : null;
  const x = [d, br ? `Breaker: ${Core.BREAKER_NAMES?.[br] || br} (from the intrinsic's sandbox perk)` : ''].filter(Boolean).join('\n');
  add(t, { s: 'bungie-manifest', w: br ? 'Description and breaker' : 'Description', g: 'Item panel', raw: wholeText(x) });
}

// lookups from names to things
const byName = new Map(); // norm(name) -> [things]
for (const t of T.values()) { const k = norm(t.n); if (!byName.has(k)) byName.set(k, []); byName.get(k).push(t); }
const named = (k, pred = () => true) => (byName.get(k) || []).filter(pred);
const isPlugLike = t => !/weapon|armor/.test(t.kind) || /archetype|mod/.test(t.kind);

// ---------- Clarity ----------
const clLines = e => (e.descriptions?.en || []).map(l => (l.classNames || []).includes('spacer') ? '' : (l.linesContent || []).map(c => c.text || '').join(''));
// Clarity text as Ghost reads it: every line; spacers become blank lines and aren't highlighted
function clRaw(e) {
  const lines = clLines(e); const x = cut(lines.join('\n'), 3000);
  const hl = []; let at = 0;
  for (const l of lines) { if (l.trim() && at < x.length) hl.push([at, Math.min(at + l.length, x.length)]); at += l.length + 1; }
  return { t: 'text', x, hl };
}
const clByName = new Map();
for (const e of Object.values(clarity).sort((a, b) => /Enhanced/.test(a.type) - /Enhanced/.test(b.type))) {
  const k = norm(e.name); const o = clByName.get(k) || {};
  if (!o.base) o.base = e; else if (/Enhanced/.test(e.type) && !o.enh) o.enh = e;
  clByName.set(k, o);
}
for (const [k, o] of clByName) {
  if (!D.cl[k]) continue;
  for (const t of named(k, isPlugLike)) {
    for (const [e, label] of [[o.base, 'Tested description'], [o.enh, 'Enhanced version']]) if (e) add(t, { s: 'clarity', w: label + ` (${e.type})`, g: 'Perk details, Clarity block', raw: clRaw(e) });
  }
}

// ---------- Destiny Data Compendium ----------
const TAB_FILES = ['weapon-perks', 'exotic-weapons', 'exotic-class', 'exotic-armors', 'armor-perks', 'armor-mods', 'artifact-perks', 'arc', 'solar', 'void', 'stasis', 'strand', 'prismatic', 'class-abilities', 'game-mechanics'];
const TAB_LABEL = { 'weapon-perks': 'Weapon Perks', 'exotic-weapons': 'Exotic Weapons', 'exotic-class': 'Exotic Class Items', 'exotic-armors': 'Exotic Armor', 'armor-perks': 'Armor Set Bonuses', 'armor-mods': 'Armor Mods', 'artifact-perks': 'Artifact Perks', arc: 'Arc', solar: 'Solar', void: 'Void', stasis: 'Stasis', strand: 'Strand', prismatic: 'Prismatic', 'class-abilities': 'Class Abilities', 'game-mechanics': 'Game Mechanics' };
const sheets = {}; const cellAt = new Map(); // html -> [[tab, r, c]]
for (const tab of TAB_FILES) {
  const f = path.join(RAW, 'compendium-html', tab + '.html'); if (!fs.existsSync(f)) continue;
  const rows = parseSheetHtml(fs.readFileSync(f, 'utf8')); sheets[tab] = rows;
  rows.forEach((r, ri) => r.forEach((c, ci) => { if (!c.html) return; if (!cellAt.has(c.html)) cellAt.set(c.html, []); cellAt.get(c.html).push([tab, ri, ci]); }));
}
const cleanName = s => String(s).split('\n')[0].replace(/^↑\s*/, '').replace(/\s*\[[^\]]*energy[^\]]*\]\s*$/i, '').trim();
function sheetRaw(tab, r, hlCells, before = 1, after = 1) {
  const rows = sheets[tab]; const out = [];
  for (let i = Math.max(0, r - before); i <= Math.min(rows.length - 1, r + after); i++) {
    const cells = rows[i].map((c, ci) => [ci, cut(c.text, 700)]).filter(([, x]) => x);
    if (cells.length) out.push([i + 1, cells]);
  }
  return { t: 'sheet', tab: TAB_LABEL[tab] || tab, rows: out, hl: hlCells.map(([ri, ci]) => [ri + 1, ci]) };
}
function locate(html, k, label) {
  let hits = cellAt.get(html) || [];
  if (!hits.length) for (const [h, l] of cellAt) if (h.includes(html)) { hits = l; break; }
  if (!hits.length) return null;
  const pref = hits.find(([tab]) => label && label.startsWith(TAB_LABEL[tab])) || hits[0];
  const [tab, r, c] = pref; const rows = sheets[tab];
  const hl = [[r, c]];
  // the name cell: same row, else the row below (exotic armor perk names) or above
  for (const rr of [r, r + 1, r - 1]) { const ci = (rows[rr] || []).findIndex(x => x.text && norm(cleanName(x.text)) === k); if (ci >= 0) { hl.push([rr, ci]); break; } }
  return sheetRaw(tab, r, hl);
}
const dcEntry = (k, label, html, what) => { const rw = locate(html, k, label); return rw && { s: 'compendium', w: what, g: label ? `Compendium block (${label})` : 'Compendium block', raw: rw }; };
for (const [k, v] of Object.entries(D.dc)) {
  // element versions of armor mods: locate the family's own cell; Ghost swapped "Mod-Element Matching" for the element
  const html = v.f ? D.dc[v.f]?.h : (v.h || D.dcx?.[v.x]); if (!html) continue;
  const what = v.f ? `Notes from the ${v.s.split(' · ')[1]?.split(',')[0] || 'family'} entry${v.el ? `, with "Mod-Element Matching" read as ${v.el}` : ''}` : v.x ? 'Exotic weapon notes (shared)' : 'Notes';
  for (const t of named(k, isPlugLike)) add(t, v.f ? (e => e && { ...e, raw: { ...e.raw, hl: e.raw.hl.slice(0, 1) } })(dcEntry(v.f, v.s, html, what)) : dcEntry(k, v.s, html, what));
}
for (const [k, html] of Object.entries(D.dcx || {})) for (const t of named(k, t => t.kind === 'exotic weapon')) add(t, dcEntry(k, 'Exotic Weapons', html, 'Exotic weapon notes'));
for (const [k, v] of Object.entries(D.dc)) if (v.h) for (const t of named(k, t => t.kind === 'exotic armor')) add(t, dcEntry(k, v.s, v.h, 'Exotic armor notes'));

// ---------- Aegis's Endgame Analysis ----------
const aeTabs = (() => {
  const f = path.join(RAW, 'aegis/htmlview.html'); if (!fs.existsSync(f)) return [];
  return [...fs.readFileSync(f, 'utf8').matchAll(/\{name: "([^"]{1,80})", pageUrl: "[^"]*", gid: "(\d{1,12})"/g)].map(m => ({ name: m[1].replace(/\\u0026/g, '&'), gid: m[2] }));
})();
const aeSheet = {};
for (const t of aeTabs) { const f = path.join(RAW, `aegis/${t.gid}.csv`); if (fs.existsSync(f)) aeSheet[t.name] = Core.parseCSV(fs.readFileSync(f, 'utf8')); }
function aeRaw(tab, pred, notes = true) {
  const rows = aeSheet[tab]; if (!rows?.length) return null;
  const i = rows.findIndex(pred); if (i < 0) return null;
  const head = Object.keys(rows[0]);
  const used = new Set(['Name', 'Tier', notes && head.find(k => /notes|usage/i.test(k))].filter(Boolean));
  const out = [[1, head.map((h, ci) => [ci, cut(h, 60)]).filter(([, x]) => x).slice(0, 14)]];
  for (let j = Math.max(0, i - 1); j <= Math.min(rows.length - 1, i + 1); j++) out.push([j + 2, head.map((h, ci) => [ci, cut(rows[j][h], 300)]).filter(([, x]) => x).slice(0, 14)]);
  return { t: 'sheet', tab, rows: out, hl: head.map((h, ci) => used.has(h) ? [i + 2, ci] : null).filter(Boolean) };
}
for (const [h, v] of Object.entries(RT.ae.w)) {
  const tab = RT.ae.tabs[v[1]]; const n = API.i[h]?.[0]; if (!n) continue;
  const t = T.get('w:' + norm(n)); if (!t || has(t, 'aegis-endgame')) continue;
  const rw = aeRaw(tab, r => norm(String(r.Name || '').split('\n')[0]) === norm(n)) || { t: 'value', x: `Tier ${v[0]} (${tab})` };
  add(t, { s: 'aegis-endgame', w: `PvE weapon tier ${v[0]}`, g: 'Item panel, Rating (25% of PvE)', raw: rw });
}
for (const tab of ['Perks', 'Origin Traits']) for (const r of aeSheet[tab] || []) {
  const n = String(r.Name || '').split('\n')[0].trim(); const k = norm(n); if (!n || !r.Tier) continue;
  for (const t of named(k, t => /barrel|magazine|trait|origin/.test(t.kind))) if (!has(t, 'aegis-endgame')) add(t, { s: 'aegis-endgame', w: `PvE perk tier ${String(r.Tier).trim()}`, g: 'Perk ratings (default PvE tier)', raw: aeRaw(tab, x => x === r, false) });
}

// data/aegis.json (tools/build-aegis.mjs): every column of the 28 tabs, shown in description panels and the item panel
const AEJ = fs.existsSync(path.join(ROOT, 'data/aegis.json')) ? JSON.parse(fs.readFileSync(path.join(ROOT, 'data/aegis.json'), 'utf8')) : null;
if (AEJ) {
  const val = pairs => ({ t: 'value', x: cut(pairs.filter(([, v]) => v && (!Array.isArray(v) || v.length)).map(([l, v]) => `${l}: ${Array.isArray(v) ? v.join(', ') : v}`).join('\n'), 2000) });
  const G = 'Description panels (Builds, Subclasses, item panel, Perk ratings)';
  const tabOf = { fr: 'Fragments', asp: 'Aspects', sb: 'Set Bonuses' };
  const kindOf = { fr: 'fragment', asp: 'aspect', sb: 'set bonus' };
  for (const key of ['fr', 'asp', 'sb']) for (const [k, r] of Object.entries(AEJ[key])) for (const t of named(k, t => t.kind === kindOf[key]))
    add(t, { s: 'aegis-endgame', w: `Tier ${r.t}, trigger, effect and notes (${tabOf[key]} tab)`, g: G + ', tier badge in Builds pickers and the Subclasses index', raw: val([['Tab', tabOf[key]], ['Tier', r.t], ['Rank', r.r ? `#${r.r} of ${r.of}` : ''], ['Subclass', r.sc], ['Class', r.cls], ['Fragment slots', r.fs], ['Set', r.set], ['Pieces', r.pcs], ['Tags', r.tags], ['Trigger', r.tr], ['Effect', r.ef], ['Stats', r.st], ['Usage', r.u], ['Notes', r.d]]) });
  for (const [k, list] of Object.entries(AEJ.am)) for (const t of named(k, t => t.kind === 'artifact perk')) for (const r of list)
    add(t, { s: 'aegis-endgame', w: `Tier ${r.t}, trigger, effect and notes (Artifact Mods tab)`, g: G + ', tier badge on the artifact board', raw: val([['Tab', 'Artifact Mods'], ['Artifact', r.art], ['Column', r.col], ['Tier', r.t], ['Tags', r.tags], ['Trigger', r.tr], ['Effect', r.ef], ['Notes', r.d]]) });
  for (const [k, r] of Object.entries(AEJ.p)) for (const t of named(k, t => /barrel|magazine|trait|origin/.test(t.kind)))
    add(t, { s: 'aegis-endgame', w: 'Trigger, effect, enhancement and notes', g: G, raw: val([['Tab', r.k === 'o' ? 'Origin Traits' : 'Perks'], ['Rank', r.r ? `#${r.r} of ${r.of}` : ''], ['Tags', r.tags], ['Trigger', r.tr], ['Effect', r.ef], ['Enhanced', r.en], ['Notes', r.d], ['Usage', r.u], ['Notable weapons', r.nw]]) });
  for (const [k, r] of Object.entries(AEJ.xa || {})) for (const t of named(k, t => t.kind === 'exotic armor')) add(t, { s: 'aegis-endgame', w: `Tier ${r.t}, DPS / Offense / Defense / Utility marks, usage (Exotic Armor tab)`, g: 'Item panel and Subclasses index; strength in Builds armor pickers', raw: val([['Tab', 'Exotic Armor'], ['Tier', r.t], ['DPS', r.dps], ['Offense', r.off], ['Defense', r.def], ['Utility', r.uti], ['Description', r.d], ['Usage', r.u]]) });
  const aeSeen = new Set();
  // collectively: how many of his weapon rows recommend each perk
  const recBy = new Map();
  for (const w of AEJ.w) for (const [col, list] of Object.entries(w.rec)) for (const p of list) { const k = norm(p); if (!recBy.has(k)) recBy.set(k, []); recBy.get(k).push(`${w.n} (${AEJ.tabs[w.tab]}, Tier ${w.t})`); }
  for (const [k, ws] of recBy) for (const t of named(k, t => /barrel|magazine|trait|origin|masterwork/.test(t.kind)))
    add(t, { s: 'aegis-endgame', w: `Recommended on ${ws.length} weapon${ws.length === 1 ? '' : 's'} in his weapon tabs`, g: 'Item panel, Aegis’s recommended perks', raw: val([['Recommended on', ws.slice(0, 40)]]) });
  for (const [h, i] of Object.entries(AEJ.wh)) { const r = AEJ.w[i]; const n = API.i[h]?.[0]; const t = n && T.get('w:' + norm(n)); if (!t || aeSeen.has('r' + t.id)) continue; aeSeen.add('r' + t.id);
    add(t, { s: 'aegis-endgame', w: 'Recommended roll, rank, season, source, reserves', g: 'Item panel, Aegis section', raw: val([['Tab', AEJ.tabs[r.tab]], ['Version', r.v], ['Rank', `#${r.r} of ${r.of}`], ['Barrel', r.rec.b], ['Magazine', r.rec.m], ['Masterwork', r.rec.mw], ['Trait 1', r.rec.p1], ['Trait 2', r.rec.p2], ['Origin', r.rec.o], ['Season', r.s], ['Source', r.src], ['Reserves', r.am], ['Upgradable (tiers 1-5, enhanced perks)', r.up]]) }); }
  for (const [h, i] of Object.entries(AEJ.xh)) { const r = AEJ.x[i]; const n = API.i[h]?.[0]; const t = n && T.get('w:' + norm(n)); if (!t || aeSeen.has('x' + t.id)) continue; aeSeen.add('x' + t.id);
    add(t, { s: 'aegis-endgame', w: 'Roam / DPS / Challenge / Speed marks, tags, description', g: 'Item panel, Aegis section; weapon pickers', raw: val([['Tab', 'Exotic Weapons'], ['Roam', r.roam], ['DPS', r.dps], ['Challenge', r.chall], ['Speed', r.speed], ['Tags', r.tags], ['Description', r.d], ['Usage', r.u], ['Ammo type', r.ty], ['Reserves', r.am]]) }); }
}

// ---------- DIM wish list ----------
const WL = new Map(); // hash -> {n, b:[[line, note, count, first]]}
{
  const f = path.join(RAW, 'wishlist/voltron.txt');
  if (fs.existsSync(f)) {
    const lines = fs.readFileSync(f, 'utf8').split('\n'); let note = '';
    let prev = null;
    lines.forEach((l, i) => {
      if (l.startsWith('//notes:')) { note = l.slice(8).trim(); prev = null; return; }
      const m = /^dimwishlist:item=(-?\d+)/.exec(l); if (!m) { if (!l.trim()) prev = null; return; }
      const h = m[1].replace('-', ''); let o = WL.get(h); if (!o) WL.set(h, o = { n: 0, b: [] });
      o.n++;
      if (prev && prev.h === h && prev.note === note) { prev.row[2]++; return; }
      const row = [i + 1, cut(note, 240), 1, cut(l, 240)];
      if (o.b.length < 12) o.b.push(row);
      prev = { h, note, row };
    });
  }
}
for (const h of Object.keys(RT.wl.w)) {
  const n = API.i[h]?.[0]; if (!n) continue; const t = T.get('w:' + norm(n)); if (!t || has(t, 'dim-wishlist')) continue;
  const o = WL.get(h); const rolls = RT.wl.w[h].length;
  add(t, { s: 'dim-wishlist', w: `${rolls} curated rolls`, g: 'Item panel, Rating (25%)', raw: o ? { t: 'lines', file: 'voltron.txt', n: o.n, b: o.b } : { t: 'value', x: `${rolls} rolls` } });
}

// ---------- rating defaults (derived from the wish list and Aegis) ----------
for (const [k, r] of Object.entries(RT.pk)) {
  for (const t of named(k, t => /barrel|magazine|trait|origin|archetype/.test(t.kind))) {
    if (r[5] && !/^Aegis/.test(r[5])) add(t, { s: 'dim-wishlist', w: `Default PvE tier ${r[3] || '-'}`, g: 'Perk ratings (default)', raw: { t: 'value', x: r[5] } });
    if (r[6]) add(t, { s: 'dim-wishlist', w: `Default PvP tier ${r[4] || '-'}`, g: 'Perk ratings (default)', raw: { t: 'value', x: r[6] } });
  }
}

// ---------- Clarity Character Stats (cooldowns) ----------
for (const st of Object.values(ST.stats)) for (const [h, v] of Object.entries({ ...(st.ab || {}), ...(st.sup || {}) })) {
  for (const t of named(norm(v[0]), t => t.id.startsWith('s:') && !has(t, 'clarity-stats'))) add(t, { s: 'clarity-stats', w: 'Base cooldown', g: 'Builds, Stats panel', raw: { t: 'value', x: `Base cooldown ${v[1]} s` + (v[2] != null ? ` · chunk scalar ${v[2]}` : '') + (v[3] != null ? ` · ${v[3]}` : '') } });
}
for (const [k, v] of Object.entries(ST.ddc || {})) for (const t of named(k, t => !has(t, 'clarity-stats'))) if (/grenade|melee|class ability|super|jump/.test(t.kind)) add(t, { s: 'compendium', w: 'Base cooldown (fallback)', g: 'Builds, Stats panel', raw: { t: 'value', x: `Base cooldown ${v[0]} s` + (v[1] ? ` · chunk scalar ${v[1]}` : '') } });

// ---------- Ghost's curated interactions (quotes highlighted in the source text they came from) ----------
const L = IXC.load(); const flat = IXC.flat;
const pieces = {}; const skipped = new Set(); // skipped = read and left out on purpose (weapon handling, plain stats…)
for (const f of fs.readdirSync(path.join(ROOT, 'data/interactions/pieces')).filter(f => f.endsWith('.json'))) for (const r of readJson('data/interactions/pieces/' + f)) if (r.id === '_skipped') { for (const id of r.ids || []) skipped.add(id); } else pieces[r.id] = r;
function findQuote(text, q) { // index in text of quote q, compared like check.js (case, quotes, dashes, spaces)
  const ft = []; let s = '';
  for (let i = 0; i < text.length; i++) { const c = flat(text[i]) || ' '; if (c === ' ' && s.endsWith(' ')) continue; s += c; ft.push(i); }
  const at = s.indexOf(flat(q)); if (at < 0) return null;
  return [ft[at], (ft[at + flat(q).length - 1] ?? text.length - 1) + 1];
}
const pieceFor = new Map(); // thing -> packet id
const byHash = new Map(); for (const t of T.values()) for (const h of t.h) if (!byHash.has(h)) byHash.set(h, t);
for (const rec of Object.values(L.src)) {
  const tt = (rec.hashes || []).map(h => byHash.get(h)).filter(Boolean);
  if (!tt.length) tt.push(...named(norm(rec.n)));
  for (const t of tt) if (!pieceFor.has(t)) pieceFor.set(t, rec.id);
}
// exotic weapons and armor: their exotic perks' own text (Bungie from the packet, Clarity by perk name)
for (const [t, id] of pieceFor) {
  if (!/exotic/.test(t.kind)) continue;
  for (const pk of L.src[id].perks || []) {
    if (pk.src?.bungie) add(t, { s: 'bungie-manifest', w: `Exotic perk: ${pk.n}`, g: 'Item panel, exotic perk', raw: wholeText(pk.src.bungie) });
    const o = clByName.get(norm(pk.n));
    if (o?.base) add(t, { s: 'clarity', w: `Exotic perk: ${pk.n} (${o.base.type})`, g: 'Item panel, Clarity block', raw: clRaw(o.base) });
  }
}
const quoteFail = [];
for (const [t, id] of pieceFor) {
  const rec = L.src[id]; const p = pieces[id];
  if (!p) { t.curated = skipped.has(id) ? 'skipped' : 'pending'; continue; }
  t.curated = 'done';
  const bySrc = {};
  for (const e of p.fx || []) { if (!e.q) continue; const k = (e.s || 'bungie') + '|' + (e.perk || ''); (bySrc[k] ||= []).push(e); }
  for (const [k, list] of Object.entries(bySrc)) {
    const [s, perk] = k.split('|');
    const text = perk ? (rec.perks || []).find(x => x.n === perk)?.src?.[s] : rec.src?.[s];
    if (!text) { for (const e of list) quoteFail.push([id, s, perk, cut(e.q, 200), 'source text missing']); continue; }
    const x = cut(text, 4000); const hl = [];
    for (const e of list) { const r = findQuote(x, e.q); if (r) hl.push(r); else quoteFail.push([id, s, perk, cut(e.q, 200), 'quote not found']); }
    add(t, { s: 'ghost-curated', w: `${list.length} curated effect${list.length > 1 ? 's' : ''} from ${s}${perk ? ' (' + perk + ')' : ''}: ` + [...new Set(list.map(e => `${e.do} ${e.t}`))].slice(0, 8).join(', '), g: 'Builds, Interactions; Subclasses index', raw: { t: 'text', x, hl } });
  }
}
// keywords: Ghost's glossary terms, with the quote highlighted in its Compendium tab or piece text
for (const [id, g] of Object.entries(L.terms)) {
  const t = thing('k:' + id, g.l || id, 'keyword', [g.kind, g.el].filter(Boolean).join(' · '));
  t.curated = 'done';
  let x = '', hl = [];
  const m = /^compendium:(.+)$/.exec(g.src || '');
  const full = m ? L.gsrc[m[1]] : L.src[g.src]?.src && Object.values(L.src[g.src].src).join('\n');
  if (full && g.q) { const r = findQuote(full, g.q); if (r) { const a = Math.max(0, r[0] - 400); x = full.slice(a, r[1] + 400); hl = [[r[0] - a, r[1] - a]]; } }
  add(t, { s: m ? 'compendium' : 'ghost-curated', w: 'Keyword definition source', g: 'Builds and Subclasses keyword sheets', raw: x ? { t: 'text', x, hl } : { t: 'value', x: g.q || '' } });
  add(t, { s: 'ghost-curated', w: 'Ghost definition', g: 'Keyword sheets', raw: { t: 'value', x: g.def || '' } });
}

// ---------- weapon index: which weapons roll each perk ----------
for (const [k, list] of Object.entries(WIX.p || {})) for (const t of named(k, t => /barrel|magazine|trait|origin/.test(t.kind))) t.rolls = Array.isArray(list?.[1]) ? list[1].length : 0;

// ---------- output ----------
const SRC = Object.keys(REG);
const mask = t => [...new Set(t.s.map(e => e.s))].reduce((m, s) => m | (1 << SRC.indexOf(s)), 0);
const ids = [...T.keys()].sort((a, b) => T.get(a).n.localeCompare(T.get(b).n));
const shard = id => { let h = 0; for (const c of id) h = (h * 31 + c.charCodeAt(0)) >>> 0; return h % 64; };
fs.rmSync(OUT, { recursive: true, force: true }); fs.mkdirSync(path.join(OUT, 'd'), { recursive: true });
const shards = Array.from({ length: 64 }, () => ({}));
for (const id of ids) { const t = T.get(id); shards[shard(id)][id] = { n: t.n, kind: t.kind, sub: t.sub, h: [...t.h].slice(0, 40), ...(t.curated ? { cur: t.curated } : {}), ...(t.rolls ? { rolls: t.rolls } : {}), s: t.s }; }
shards.forEach((s, i) => fs.writeFileSync(path.join(OUT, 'd', String(i).padStart(2, '0') + '.json'), JSON.stringify(s)));
const index = {
  v: D.v, built: new Date().toISOString().slice(0, 10),
  src: Object.fromEntries(SRC.map(id => { const r = REG[id]; return [id, { n: r.n, by: r.by, kind: r.kind, status: r.status, url: r.url, license: r.license, credit: r.credit, supplies: r.supplies, ...(r.tabs ? { tabs: r.tabs } : {}), ...(r.tabUse ? { tabUse: r.tabUse } : {}), ...(r.planned ? { planned: r.planned } : {}), refresh: r.refresh, snap: r.snap || {} }]; })), srcOrder: SRC,
  t: ids.map(id => { const t = T.get(id); return [id, t.n, t.kind, t.sub, mask(t)]; }),
};
fs.writeFileSync(path.join(OUT, 'index.json'), JSON.stringify(index));

// health: things with no source text beyond Bungie's, and quotes that no longer match their source
const gap = (pred, why) => ({ why, ids: ids.filter(id => pred(T.get(id), id)) });
const perkish = t => /barrel|magazine|trait|origin/.test(t.kind);
const health = {
  built: index.built,
  gaps: {
    noClarity: gap(t => (perkish(t) || /intrinsic|aspect|fragment|grenade|melee|super|class ability|exotic/.test(t.kind)) && !has(t, 'clarity'), 'No Clarity text'),
    noCompendium: gap(t => (perkish(t) || /exotic|set bonus|artifact perk|armor mod/.test(t.kind)) && !has(t, 'compendium'), 'No Data Compendium text'),
    noRating: gap(t => perkish(t) && RT.pk[norm(t.n)] && !(RT.pk[norm(t.n)][3] || RT.pk[norm(t.n)][4]), 'Weapons roll it, but too few curated weapons for a default rating'),
    notCurated: gap(t => t.curated === 'pending', 'Has a source packet, not curated yet'),
    noCuration: gap((t, id) => /exotic|aspect|fragment|super|grenade|melee|class ability|set bonus|artifact perk/.test(t.kind) && !t.curated && !id.startsWith('k:'), 'No source packet (never offered for curation)'),
    weaponNoRating: gap(t => (t.kind === 'weapon' || t.kind === 'exotic weapon') && !has(t, 'dim-wishlist') && !has(t, 'aegis-endgame'), 'Weapon with no wish list rolls and no Aegis tier'),
  },
  skipped: gap(t => t.curated === 'skipped', 'Read and left out on purpose: nothing in it creates or pays off a keyword'),
  quotes: quoteFail,
  check: (() => { const r = IXC.check(); return { errors: r.errors.slice(0, 500), warnings: r.warnings.slice(0, 200), covered: r.covered, total: r.total }; })(),
};
// Each gap entry gets a category, so real gaps stand apart from things that are old or never need that source:
//   old       no current weapon or armor can hold it (retired perks, old raid armor intrinsics, seasonal mods),
//             or a fixed-roll legendary (pre-random-roll gear)
//   basic     white / green / blue gear
//   expected  the source doesn't cover this kind (Clarity and the Compendium skip plain barrels / magazines;
//             tuning and stat mods are numbers only; Clarity keeps ability numbers in Character Stats)
//   gap       a current thing that should have the data
const live = new Set();
{
  const plugsets = raw('plugsets.json');
  for (const d of Object.values(items)) {
    if (d.itemType !== 3 && d.itemType !== 2) continue;
    for (const se of d.sockets?.socketEntries || []) {
      if (se.singleInitialItemHash) live.add(se.singleInitialItemHash);
      for (const p of se.reusablePlugItems || []) live.add(p.plugItemHash);
      for (const k of ['randomizedPlugSetHash', 'reusablePlugSetHash']) for (const p of plugsets[se[k]]?.reusablePlugItems || []) live.add(p.plugItemHash);
    }
  }
}
function category(g, t, id) {
  const hs = [...t.h];
  if (id.startsWith('p:') && hs.length && !hs.some(h => live.has(h))) return 'old';
  if (id.startsWith('w:') || id.startsWith('a:')) {
    const r = API.i[hs[0]]?.[3] || '';
    if (/^(Common|Uncommon|Rare)$/.test(r)) return 'basic';
    const rand = hs.some(h => (items[h]?.sockets?.socketEntries || []).some(se => se.randomizedPlugSetHash));
    if (t.kind === 'weapon' && !rand) return 'old';
  }
  if (/^Empty |^Base (Barrel|Magazine|Frame|Grip|Battery|Launch Tube)$|Tracker$/.test(t.n)) return 'expected';
  if ((g === 'noClarity' || g === 'noCompendium') && /barrel|magazine/.test(t.kind)) return 'expected';
  if (g === 'noCompendium' && t.kind === 'armor mod' && /^[+-]|Tuning|Balanced|^Minor | Mod$| Forged$|Artifice/.test(t.n)) return 'expected';
  if (g === 'noClarity' && /grenade|melee|super/.test(t.kind)) return 'expected';
  // scopes, sights and grips: Bungie's text is only stat changes ("• Increases range"), so there is no effect to rate
  if (g === 'noRating' && /barrel|magazine/.test(t.kind)) { const d = (D.pw?.[norm(t.n)] || D.pi[norm(t.n)])?.[2] || ''; const b = d.split('•').slice(1).map(x => x.trim()).filter(Boolean);
    if (b.length && b.every(x => /^(slightly |greatly )?(increases|decreases|controls) /i.test(x))) return 'expected'; }
  return 'gap';
}
for (const [k, g] of Object.entries(health.gaps)) {
  g.n = g.ids.length;
  g.cat = g.ids.map(id => category(k, T.get(id), id));
  g.open = g.cat.filter(c => c === 'gap').length; // old / basic / expected are accepted as empty (owner decision 2026-12-03)
  g.by = {};
  g.ids.forEach((id, i) => { const kk = T.get(id).kind + '|' + g.cat[i]; g.by[kk] = (g.by[kk] || 0) + 1; });
}
fs.writeFileSync(path.join(OUT, 'health.json'), JSON.stringify(health));
const size = d => fs.readdirSync(d, { withFileTypes: true }).reduce((a, e) => a + (e.isDirectory() ? size(path.join(d, e.name)) : fs.statSync(path.join(d, e.name)).size), 0);
const kinds = {}; for (const t of T.values()) kinds[t.kind] = (kinds[t.kind] || 0) + 1;
console.log(`lineage: ${ids.length} things`, JSON.stringify(kinds));
console.log('gaps', Object.fromEntries(Object.entries(health.gaps).map(([k, g]) => [k, g.n])), 'quote mismatches', quoteFail.length, 'check errors', health.check.errors.length);
console.log(`data/lineage ${(size(OUT) / 1024 / 1024).toFixed(1)} MB (index ${(fs.statSync(path.join(OUT, 'index.json')).size / 1024).toFixed(0)} KB)`);
