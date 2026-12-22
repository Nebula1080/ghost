// Has any source Ghost is built from changed since the last refresh? Compares each one with tools/lineage/baseline.json.
//   node tools/check-sources.mjs                 look online and list what changed (exit 0 either way)
//   node tools/check-sources.mjs --save          record what this build used, from the downloads in data/raw/ (run after a refresh)
//   node tools/check-sources.mjs --report f.md   also write the report for the monthly GitHub issue (.github/workflows/data-check.yml);
//                                                the file is only written when something changed or couldn't be read
// Sheets are compared by their cell text, tab by tab, so a colour change doesn't count. Nothing from a source is printed:
// the report holds only Ghost's own names for sources and tabs, versions made of safe characters, and counts.
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { source, today } from './lineage/registry.mjs';
import { parseSheetHtml } from './compendium-html.mjs';

const ROOT = path.join(import.meta.dirname, '..'), RAW = path.join(ROOT, 'data/raw'), FILE = path.join(ROOT, 'tools/lineage/baseline.json');
const UA = { 'User-Agent': 'ghost-data-check/1.0' }, sha = s => crypto.createHash('sha256').update(s).digest('hex').slice(0, 16);
const safe = v => String(v).replace(/[^\w.:-]/g, '').slice(0, 60), wait = ms => new Promise(r => setTimeout(r, ms));
export const sheetPrint = html => { const rows = parseSheetHtml(html).map(r => r.map(c => c.text.trim()).join('\t').trimEnd()).filter(Boolean); if (rows.length < 3) throw new Error('empty tab'); return { h: sha(rows.join('\n')), rows: rows.length }; };
async function get(url) {
  for (let i = 0; ; i++) {
    const r = await fetch(url, { headers: UA, signal: AbortSignal.timeout(60000) }).catch(e => ({ ok: false, status: e.name }));
    if (r.ok) return r.text(); if (i >= 2) throw new Error('answered ' + r.status); await wait(2000 * (i + 1));
  }
}
const sheetUrl = (id, gid) => `https://docs.google.com/spreadsheets/d/${id}/htmlview/sheet?headers=false&gid=${gid}`;
const raw = f => fs.readFileSync(path.join(RAW, f), 'utf8');
const plain = t => ({ h: sha(t.replace(/\r/g, '').trim()) });

// one entry per source: its parts, each with where to look online and which download the build used
export function parts(gids) {
  const defs = fs.readFileSync(path.join(ROOT, 'tools/build-defs.mjs'), 'utf8'), tabs = [...defs.slice(defs.indexOf('const TABS = {'), defs.indexOf('};', defs.indexOf('const TABS = {'))).matchAll(/'?([a-z-]+)'?: (\d+)/g)];
  const cs = source('clarity-stats');
  return {
    'bungie-manifest': { '': { url: source('bungie-manifest').url, file: 'manifest.json', print: t => ({ h: safe(JSON.parse(t).Response.version) }) } },
    clarity: { '': { url: source('clarity').url, file: 'clarity.json', print: t => ({ h: sha(JSON.stringify(JSON.parse(t))) }) } },
    // only the files Ghost reads: the project's own editor changes far more often than its numbers
    'clarity-stats': Object.fromEntries(['weapons', 'health', 'class', 'grenade', 'super', 'melee'].map(n => [n, { url: `https://raw.githubusercontent.com/${cs.repo}/HEAD/sources/stats/${n}.json`, file: `clarity-stats/sources_stats_${n}.json`, print: t => ({ h: sha(JSON.stringify(JSON.parse(t))) }) }])),
    'dim-wishlist': { '': { url: source('dim-wishlist').url, file: 'wishlist/voltron.txt', print: plain } },
    compendium: Object.fromEntries(tabs.map(m => [m[1], { url: sheetUrl(source('compendium').sheet, m[2]), file: `compendium-html/${m[1]}.html`, print: sheetPrint }])),
    'aegis-endgame': Object.fromEntries(source('aegis-endgame').tabs.used.filter(n => gids[n]).map(n => [n, { url: sheetUrl(source('aegis-endgame').sheet, gids[n]), file: `aegis/html/${gids[n]}.html`, print: sheetPrint }])),
  };
}
// what changed, as {source, part, from, to} rows, plus the parts that couldn't be read
export function compare(base, now) {
  const changed = [], failed = [];
  for (const [id, ps] of Object.entries(now)) for (const [p, v] of Object.entries(ps)) { const b = base[id]?.[p]; if (v.error) failed.push({ id, p, why: v.error }); else if (!b || b.h !== v.h) changed.push({ id, p, from: b, to: v }); }
  return { changed, failed };
}
export function report({ changed, failed }, names, date) {
  const by = l => Object.entries(l.reduce((m, x) => { (m[x.id] ??= []).push(x); return m; }, {}));
  const line = ([id, l]) => `- **${names(id)}**${l[0].p ? `: ${l.map(x => x.p + (x.from?.rows != null && x.to?.rows != null && x.from.rows !== x.to.rows ? ` (${x.to.rows - x.from.rows > 0 ? '+' : ''}${x.to.rows - x.from.rows} rows)` : '')).join(', ')}` : id === 'bungie-manifest' ? `: new game version ${l[0].to.h}` : ''}`;
  return [changed.length ? `These sources have changed since Ghost’s data was last refreshed (${date}):` : 'Nothing has changed, but some sources couldn’t be read.', '', ...by(changed).map(line), ...(failed.length ? ['', 'Couldn’t be read this time:', ...by(failed).map(([id, l]) => `- ${names(id)}${l[0].p ? `: ${l.map(x => x.p).join(', ')}` : ''}`)] : []),
    '', 'To update, ask Claude to “refresh Ghost’s data”. The curated notes that quote a changed source are checked at the same time.'].join('\n');
}

async function main() {
  const args = process.argv.slice(2), base = fs.existsSync(FILE) ? JSON.parse(fs.readFileSync(FILE, 'utf8')) : null;
  if (args.includes('--save')) {
    const view = raw('aegis/htmlview.html'), gids = Object.fromEntries([...view.matchAll(/\{name: "([^"]{1,80})", pageUrl: "[^"]*", gid: "(\d{1,12})"/g)].map(m => [m[1].replace(/\\u0026/g, '&'), m[2]]));
    const src = {}; for (const [id, ps] of Object.entries(parts(gids))) { src[id] = {}; for (const [p, x] of Object.entries(ps)) src[id][p] = x.print(fs.existsSync(path.join(RAW, x.file)) ? raw(x.file) : await get(x.url)); } // a tab only read as CSV has no saved page
    fs.writeFileSync(FILE, JSON.stringify({ date: source('bungie-manifest').snap.fetched || today(), gids: Object.fromEntries(Object.keys(src['aegis-endgame']).map(n => [n, gids[n]])), src }, null, 1) + '\n');
    console.log('saved', Object.values(src).reduce((n, x) => n + Object.keys(x).length, 0), 'fingerprints'); return;
  }
  if (!base) throw new Error('no tools/lineage/baseline.json: run with --save after a refresh');
  const now = {}, jobs = []; for (const [id, ps] of Object.entries(parts(base.gids))) { now[id] = {}; for (const [p, x] of Object.entries(ps)) jobs.push([id, p, x]); }
  // polite: two at a time with a pause; Google answers a whole sheet's tabs in about half a minute this way
  await Promise.all([0, 1].map(async () => { for (let j; (j = jobs.shift());) { const [id, p, x] = j; try { now[id][p] = x.print(await get(x.url)); } catch (e) { now[id][p] = { error: safe(e.message) || 'error' }; } await wait(300); } }));
  const r = compare(base.src, now), names = id => source(id).n; const text = report(r, names, base.date);
  console.log(r.changed.length || r.failed.length ? text : 'No source has changed since ' + base.date + '.');
  const i = args.indexOf('--report'); if (i >= 0 && (r.changed.length || r.failed.length)) { fs.writeFileSync(args[i + 1], text + '\n'); fs.writeFileSync(args[i + 1] + '.changed', String(r.changed.length)); }
}
if (process.argv[1] && path.resolve(process.argv[1]) === import.meta.filename) await main();
