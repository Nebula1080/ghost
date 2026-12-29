// Checks the data source registry (data/sources.json) and the Data Lineage output (data/lineage/). Run by npm test.
//   - every source is complete: name, author, kind, status, credit, what it supplies; links are https
//   - every source id a build tool asks for exists; every tool and output it names exists
//   - every committed data/*.json is produced by some registered source (no unaccounted data)
//   - data/lineage matches the registry and data/defs.json (else: rebuild with tools/build-lineage.mjs)
//   - the curated effects and keywords in it match data/interactions (else: node tools/lineage/curated.mjs)
//   - lineage records are plain data of the expected shapes (the page renders them as text)
import fs from 'node:fs';
import path from 'node:path';
import { refresh } from './curated.mjs';

const ROOT = path.join(import.meta.dirname, '..', '..');
const rd = f => JSON.parse(fs.readFileSync(path.join(ROOT, f), 'utf8'));
const errors = [];
const err = m => errors.push(m);

const REG = rd('data/sources.json').sources;
const KINDS = new Set(['api', 'runtime', 'repo', 'sheet', 'code', 'curated', 'art', 'site']);
const STATUS = new Set(['used', 'registered', 'runtime', 'reference', 'retired']);
for (const [id, s] of Object.entries(REG)) {
  const w = `source ${id}:`;
  if (!/^[a-z0-9-]{2,40}$/.test(id)) err(`${w} bad id`);
  for (const k of ['n', 'by', 'credit', 'license', 'refresh']) if (typeof s[k] !== 'string' || !s[k].trim()) err(`${w} missing ${k}`);
  if (!KINDS.has(s.kind)) err(`${w} unknown kind ${s.kind}`);
  if (!STATUS.has(s.status)) err(`${w} unknown status ${s.status}`);
  if (!Array.isArray(s.supplies) || !s.supplies.length) err(`${w} must say what it supplies`);
  for (const k of ['url', 'home', 'origin']) if (s[k] && !/^https:\/\/[^\s"'<>]+$/.test(s[k])) err(`${w} ${k} must be an https link`);
  if (!s.url && s.status !== 'runtime') err(`${w} needs a url`);
  if (s.sheet && !/^[A-Za-z0-9_-]{20,80}$/.test(s.sheet)) err(`${w} bad sheet id`);
  if (s.kind === 'sheet' && !(s.tabs && Array.isArray(s.tabs.used) && Array.isArray(s.tabs.unused))) err(`${w} sheets list their used and unused tabs`);
  if (s.tabUse) for (const tb of [...s.tabs.used, ...s.tabs.unused]) if (typeof s.tabUse[tb] !== 'string') err(`${w} tabUse must describe tab ${tb}`);
  for (const f of [...(s.tools || []), ...(s.out || [])]) if (!fs.existsSync(path.join(ROOT, f))) err(`${w} ${f} does not exist`);
  if (s.status === 'used' && !(s.out || []).length) err(`${w} a used source names the data it produces`);
  if (s.snap && (typeof s.snap !== 'object' || Object.values(s.snap).some(v => !['string', 'number'].includes(typeof v)))) err(`${w} snap holds short facts only`);
}

// source ids the build tools ask for
const toolFiles = [];
const walk = d => { for (const e of fs.readdirSync(path.join(ROOT, d), { withFileTypes: true })) { const p = path.join(d, e.name); if (e.isDirectory()) walk(p); else if (/\.(mjs|js)$/.test(e.name)) toolFiles.push(p); } };
walk('tools');
for (const f of toolFiles) for (const m of fs.readFileSync(path.join(ROOT, f), 'utf8').matchAll(/\b(?:source|stamp)\('([^']+)'/g)) if (m[1] !== 'id' && !REG[m[1]]) err(`${f} asks for unknown source ${m[1]}`);

// every committed data/*.json belongs to a source (or is the registry itself)
const outs = new Set(Object.values(REG).flatMap(s => s.out || []));
for (const f of fs.readdirSync(path.join(ROOT, 'data')).filter(f => f.endsWith('.json'))) {
  const p = 'data/' + f;
  if (p !== 'data/sources.json' && !outs.has(p)) err(`${p} is not listed as any source's output in data/sources.json`);
}

// lineage output
const LD = path.join(ROOT, 'data/lineage');
if (!fs.existsSync(path.join(LD, 'index.json'))) err('data/lineage/index.json missing: run node tools/build-lineage.mjs');
else {
  const ix = rd('data/lineage/index.json');
  const defs = rd('data/defs.json');
  if (ix.v !== defs.v) err(`data/lineage was built for manifest ${ix.v}, defs.json is ${defs.v}: rebuild it`);
  if (JSON.stringify(ix.srcOrder) !== JSON.stringify(Object.keys(REG))) err('data/lineage was built with a different source list: rebuild it');
  const ids = new Set();
  const maxMask = 2 ** ix.srcOrder.length;
  for (const r of ix.t) {
    if (!Array.isArray(r) || r.length !== 5 || typeof r[0] !== 'string' || typeof r[1] !== 'string' || typeof r[2] !== 'string' || typeof r[3] !== 'string' || !Number.isInteger(r[4]) || r[4] < 0 || r[4] >= maxMask) { err('bad index row ' + JSON.stringify(r).slice(0, 80)); continue; }
    if (ids.has(r[0])) err('duplicate thing ' + r[0]); ids.add(r[0]);
  }
  const shard = id => { let h = 0; for (const c of id) h = (h * 31 + c.charCodeAt(0)) >>> 0; return String(h % 64).padStart(2, '0'); };
  const str = (x, n) => typeof x === 'string' && x.length <= n;
  let seen = 0;
  for (let i = 0; i < 64; i++) {
    const f = path.join(LD, 'd', String(i).padStart(2, '0') + '.json');
    if (!fs.existsSync(f)) { err('missing shard ' + f); continue; }
    for (const [id, d] of Object.entries(JSON.parse(fs.readFileSync(f, 'utf8')))) {
      seen++;
      if (!ids.has(id) || shard(id) !== String(i).padStart(2, '0')) err(`thing ${id} in the wrong shard or not in the index`);
      for (const e of d.s || []) {
        const w = `${id} ${e.s}:`;
        if (!REG[e.s]) err(`${w} unknown source`);
        if (!str(e.w, 600) || !str(e.g, 200)) err(`${w} bad labels`);
        const r = e.raw || {};
        if (r.t === 'text') { if (!str(r.x, 5000) || !Array.isArray(r.hl) || r.hl.some(h => !Number.isInteger(h[0]) || !Number.isInteger(h[1]) || h[0] < 0 || h[1] > r.x.length || h[0] >= h[1])) err(`${w} bad text highlight`); }
        else if (r.t === 'sheet') { if (!str(r.tab, 80) || !Array.isArray(r.rows) || r.rows.some(([n, cells]) => !Number.isInteger(n) || cells.some(([c, x]) => !Number.isInteger(c) || !str(x, 800))) || !Array.isArray(r.hl)) err(`${w} bad sheet rows`); }
        else if (r.t === 'lines') { if (!Number.isInteger(r.n) || !Array.isArray(r.b) || r.b.some(b => !Number.isInteger(b[0]) || !str(b[1], 300) || !Number.isInteger(b[2]) || !str(b[3], 300))) err(`${w} bad lines`); }
        else if (r.t === 'value') { if (!str(r.x, 2000)) err(`${w} bad value`); }
        else err(`${w} unknown raw type ${r.t}`);
      }
    }
  }
  if (seen !== ids.size) err(`index lists ${ids.size} things, shards hold ${seen}`);
  const h = rd('data/lineage/health.json');
  const CATS = new Set(['old', 'basic', 'expected', 'gap']);
  for (const [k, g] of Object.entries(h.gaps || {})) if (!Array.isArray(g.ids) || g.ids.some(id => !ids.has(id)) || g.n !== g.ids.length || !Array.isArray(g.cat) || g.cat.length !== g.n || g.cat.some(c => !CATS.has(c))) err('health gap ' + k + ' lists unknown things or categories');
  const stale = refresh(); if (stale.length) err(`${stale.length} curated lineage entries are out of date (${stale.slice(0, 8).join(', ')}): run node tools/lineage/curated.mjs`);
  let size = 0; const walkSize = d => { for (const e of fs.readdirSync(d, { withFileTypes: true })) { const p = path.join(d, e.name); if (e.isDirectory()) walkSize(p); else size += fs.statSync(p).size; } };
  walkSize(LD);
  if (size > 20 * 1024 * 1024) err(`data/lineage is ${(size / 1048576).toFixed(1)} MB (cap 20 MB)`);
}

for (const e of errors) console.log('ERROR', e);
console.log(errors.length ? `${errors.length} lineage error(s)` : `lineage OK: ${Object.keys(REG).length} sources`);
process.exit(errors.length ? 1 : 0);
