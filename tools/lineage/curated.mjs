// Lineage entries for Ghost's own curated data: the synergy effects (data/interactions/pieces) and the keyword glossary,
// each quote highlighted in the source text it came from. Everything here comes from committed files, so an edit to a
// piece or a keyword doesn't need data/raw or a full rebuild:
//   node tools/lineage/curated.mjs          -> refresh these entries in data/lineage/
//   node tools/lineage/curated.mjs --check  -> only say whether they are up to date (check.mjs runs this in npm test)
// tools/build-lineage.mjs uses the same functions for a full build.
import fs from 'node:fs';
import path from 'node:path';
import { createRequire } from 'node:module';

const require = createRequire(import.meta.url);
const Core = require('../../src/core.js');
const IXC = require('../interactions/check.js');
const ROOT = path.join(import.meta.dirname, '..', '..');
const LD = path.join(ROOT, 'data/lineage');
const rd = f => JSON.parse(fs.readFileSync(f, 'utf8'));
const { flat } = IXC;

export const cut = (s, n = 500) => { s = String(s ?? '').replace(/\r/g, '').trim(); return s.length > n ? s.slice(0, n - 1) + '…' : s; };
export const shard = id => { let h = 0; for (const c of id) h = (h * 31 + c.charCodeAt(0)) >>> 0; return h % 64; };
export const shardFile = i => String(i).padStart(2, '0') + '.json';
export const maskOf = (entries, order) => [...new Set(entries.map(e => e.s))].reduce((m, s) => m | (1 << order.indexOf(s)), 0);

// curated pieces by id; ids read and left out on purpose go into `skipped`
export function loadPieces(skipped = new Set()) {
  const pieces = {}, dir = path.join(ROOT, 'data/interactions/pieces');
  for (const f of fs.readdirSync(dir).filter(f => f.endsWith('.json'))) for (const r of rd(path.join(dir, f))) if (r.id === '_skipped') { for (const id of r.ids || []) skipped.add(id); } else pieces[r.id] = r;
  return pieces;
}
// where quote q sits in text, compared like check.js (case, quotes, dashes, spaces)
export function findQuote(text, q) {
  const ft = []; let s = '';
  for (let i = 0; i < text.length; i++) { const c = flat(text[i]) || ' '; if (c === ' ' && s.endsWith(' ')) continue; s += c; ft.push(i); }
  const at = s.indexOf(flat(q)); if (at < 0) return null;
  return [ft[at], (ft[at + flat(q).length - 1] ?? text.length - 1) + 1];
}
// one entry per source text the piece's effects quote; onFail gets quotes that no longer match
export function pieceEntries(rec, p, onFail = () => {}) {
  const out = [], bySrc = {};
  for (const e of p?.fx || []) { if (!e.q) continue; const k = (e.s || 'bungie') + '|' + (e.perk || ''); (bySrc[k] ||= []).push(e); }
  for (const [k, list] of Object.entries(bySrc)) {
    const [s, perk] = k.split('|');
    const text = perk ? (rec.perks || []).find(x => x.n === perk)?.src?.[s] : rec.src?.[s];
    if (!text) { for (const e of list) onFail([rec.id, s, perk, cut(e.q, 200), 'source text missing']); continue; }
    const x = cut(text, 4000); const hl = [];
    for (const e of list) { const r = findQuote(x, e.q); if (r) hl.push(r); else onFail([rec.id, s, perk, cut(e.q, 200), 'quote not found']); }
    out.push({ s: 'ghost-curated', w: `${list.length} curated effect${list.length > 1 ? 's' : ''} from ${s}${perk ? ' (' + perk + ')' : ''}: ` + [...new Set(list.map(e => `${e.do} ${e.t}`))].slice(0, 8).join(', '), g: 'Builds, Interactions; Subclasses index', raw: { t: 'text', x, hl } });
  }
  return out;
}
export const isPieceEntry = e => e.s === 'ghost-curated' && / curated effects? from /.test(e.w);
// a glossary term: the text its definition comes from, and Ghost's own definition
export function termEntries(g, L) {
  let x = '', hl = [];
  const m = /^compendium:(.+)$/.exec(g.src || '');
  const full = m ? L.gsrc[m[1]] : L.src[g.src]?.src && Object.values(L.src[g.src].src).join('\n');
  if (full && g.q) { const r = findQuote(full, g.q); if (r) { const a = Math.max(0, r[0] - 400); x = full.slice(a, r[1] + 400); hl = [[r[0] - a, r[1] - a]]; } }
  return [
    { s: m && m[1] !== 'ingame' ? 'compendium' : 'ghost-curated', w: 'Keyword definition source', g: 'Builds and Subclasses keyword sheets', raw: x ? { t: 'text', x, hl } : { t: 'value', x: g.q || '' } },
    { s: 'ghost-curated', w: 'Ghost definition', g: 'Keyword sheets', raw: { t: 'value', x: g.def || '' } },
  ].filter(e => e.raw.x);
}
export const termSub = g => [g.kind, g.el].filter(Boolean).join(' · ');

// Bring the shards, the search list and the health report in step with data/interactions. Returns the ids that changed.
export function refresh({ write = false } = {}) {
  const skipped = new Set(), L = IXC.load(), pieces = loadPieces(skipped), index = rd(path.join(LD, 'index.json')), health = rd(path.join(LD, 'health.json'));
  const shards = Array.from({ length: 64 }, (_, i) => rd(path.join(LD, 'd', shardFile(i))));
  const at = id => shards[shard(id)][id];
  const byHash = new Map(), byName = new Map();
  for (const [id] of index.t) { const t = at(id); for (const h of t.h) if (!byHash.has(h)) byHash.set(h, id); const k = Core.norm(t.n); if (!byName.has(k)) byName.set(k, []); byName.get(k).push(id); }
  const changed = new Set(), quotes = [], seen = new Set();
  const same = (a, b) => JSON.stringify(a) === JSON.stringify(b);
  for (const rec of Object.values(L.src)) {
    let ids = (rec.hashes || []).map(h => byHash.get(h)).filter(Boolean);
    // keywords share names with pieces ("Blade Focus"), but only the piece itself carries its effects
    if (!ids.length) ids = (byName.get(Core.norm(rec.n)) || []).filter(id => !id.startsWith('k:'));
    for (const id of new Set(ids)) {
      if (seen.has(id)) continue; seen.add(id);
      const t = at(id), p = pieces[rec.id], want = pieceEntries(rec, p, q => quotes.push(q));
      if (!same(t.s.filter(isPieceEntry), want)) { t.s = [...t.s.filter(e => !isPieceEntry(e)), ...want]; changed.add(id); }
      const cur = p ? 'done' : skipped.has(rec.id) ? 'skipped' : 'pending';
      if (t.cur !== cur) { t.cur = cur; changed.add(id); }
    }
  }
  for (const [tid, g] of Object.entries(L.terms)) {
    const id = 'k:' + tid, want = { n: g.l || tid, kind: 'keyword', sub: termSub(g), h: [], cur: 'done', s: termEntries(g, L) };
    if (!same(at(id), want)) { shards[shard(id)][id] = want; changed.add(id); }
  }
  for (const [id] of index.t) if (id.startsWith('k:') && !L.terms[id.slice(2)]) { delete shards[shard(id)][id]; changed.add(id); }
  const rows = new Map(index.t.map(r => [r[0], r]));
  for (const id of changed) { const t = at(id); if (t) rows.set(id, [id, t.n, t.kind, t.sub, maskOf(t.s, index.srcOrder)]); else rows.delete(id); }
  const drop = new Set(index.t.map(r => r[0]).filter(id => /^(done|skipped)$/.test(at(id)?.cur)));
  for (const k of ['notCurated', 'noCuration']) {
    const g = health.gaps[k]; if (!g || !g.ids.some(id => drop.has(id))) continue;
    const keep = g.ids.map((id, i) => [id, g.cat[i]]).filter(([id]) => !drop.has(id));
    g.ids = keep.map(x => x[0]); g.cat = keep.map(x => x[1]); g.n = keep.length; g.open = g.cat.filter(c => c === 'gap').length;
    g.by = {}; for (const [id, c] of keep) { const kk = at(id).kind + '|' + c; g.by[kk] = (g.by[kk] || 0) + 1; }
  }
  const skip = [...rows.keys()].filter(id => at(id)?.cur === 'skipped');
  if (!same([...(health.skipped?.ids || [])].sort(), [...skip].sort())) { health.skipped = { ...health.skipped, why: health.skipped?.why || 'Read and left out on purpose: nothing in it creates or pays off a keyword', ids: skip, n: skip.length }; changed.add('(skipped)'); }
  if (!same(health.quotes, quotes)) { health.quotes = quotes; changed.add('(quotes)'); }
  if (write && changed.size) {
    const r = IXC.check(); health.check = { errors: r.errors.slice(0, 500), warnings: r.warnings.slice(0, 200), covered: r.covered, total: r.total };
    index.t = [...rows.values()].sort((a, b) => a[1].localeCompare(b[1]));
    index.curated = health.curated = new Date().toISOString().slice(0, 10);
    shards.forEach((s, i) => fs.writeFileSync(path.join(LD, 'd', shardFile(i)), JSON.stringify(s)));
    fs.writeFileSync(path.join(LD, 'index.json'), JSON.stringify(index));
    fs.writeFileSync(path.join(LD, 'health.json'), JSON.stringify(health));
  }
  return [...changed];
}

if (process.argv[1] && path.resolve(process.argv[1]) === import.meta.filename) {
  const check = process.argv.includes('--check'), ch = refresh({ write: !check });
  console.log(ch.length ? `lineage: ${ch.length} curated entr${ch.length === 1 ? 'y' : 'ies'} ${check ? 'out of date' : 'refreshed'}: ${ch.slice(0, 30).join(', ')}` : 'lineage: curated entries are up to date');
  if (check && ch.length) process.exit(1);
}
