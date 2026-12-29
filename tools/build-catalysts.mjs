// Exotic catalysts and the triumph that tracks each one -> data/catalysts.json (committed; inlined by build.py as VS_CATR).
// Run: node tools/build-catalysts.mjs [--refresh]   (needs data/defs.json; only downloads Bungie's record table)
//
// Bungie's profile says which catalyst is inserted in a weapon (sockets), but not whether the player has found one that
// isn't inserted. The catalyst's own triumph does: while its state is "obscured" the game hides the objective and shows
// where the catalyst comes from (stateInfo.obscuredDescription), i.e. it isn't obtained yet. Core.apiToItems reads it.
// Shape: { v: manifest version, r: { weaponHash: [recordHash, how to get it] } }
import fs from 'node:fs';
import path from 'node:path';
import { source, today } from './lineage/registry.mjs';

const ROOT = path.join(import.meta.dirname, '..'), RAW = path.join(ROOT, 'data/raw');
const B = source('bungie-manifest').origin, REFRESH = process.argv.includes('--refresh');
const defs = JSON.parse(fs.readFileSync(path.join(ROOT, 'data/defs.json'), 'utf8'));
const api = JSON.parse(fs.readFileSync(path.join(ROOT, 'data/api-defs.json'), 'utf8'));
const norm = s => String(s || '').toLowerCase().replace(/[^\p{L}\p{N}]/gu, '');

fs.mkdirSync(RAW, { recursive: true });
async function cached(file, url) {
  const f = path.join(RAW, file);
  if (!REFRESH && fs.existsSync(f)) return JSON.parse(fs.readFileSync(f, 'utf8'));
  const res = await fetch(url, { headers: { 'User-Agent': 'vault-sorter-defs/1.0' } });
  if (!res.ok) throw new Error(`${url}: ${res.status}`);
  const t = await res.text(); fs.writeFileSync(f, t); return JSON.parse(t);
}
const manifest = (await cached('manifest.json', B + '/Platform/Destiny2/Manifest/')).Response;
if (manifest.version !== defs.v) throw new Error(`the manifest is ${manifest.version}, data/defs.json is ${defs.v}: run npm run defs first`);
const records = await cached('records.json', B + manifest.jsonWorldComponentContentPaths.en.DestinyRecordDefinition);

const byName = new Map();
for (const r of Object.values(records)) if (r.recordTypeName === 'Exotic Catalysts' && r.displayProperties?.name) {
  const k = norm(r.displayProperties.name);
  if (byName.has(k)) throw new Error('two catalyst triumphs are called ' + r.displayProperties.name);
  byName.set(k, r);
}
const ALIAS = { 'Whisper of the Worm': 'whispercatalyst' };
const out = {}, missing = [];
for (const [hash, cat] of Object.entries(defs.wc)) {
  const w = api.i[hash]?.[0] || '';
  // the triumph is called after the catalyst, the weapon's catalyst ("Dead Messenger Catalyst" for Turnabout) or just
  // the weapon (Turncoat, One Thousand Voices); only catalyst triumphs are in byName
  const r = byName.get(norm(cat)) || byName.get(norm(w + ' Catalyst')) || byName.get(norm(w)) || byName.get(ALIAS[w]);
  if (r) out[hash] = [r.hash, String(r.stateInfo?.obscuredDescription || '').trim().slice(0, 300)]; else missing.push(`${w} (${cat})`);
}
fs.writeFileSync(path.join(ROOT, 'data/catalysts.json'), JSON.stringify({ v: defs.v, built: today(), r: out }) + '\n');
console.log(`catalyst triumphs: ${Object.keys(out).length} of ${Object.keys(defs.wc).length} weapons`, missing.length ? '· no triumph: ' + missing.join(', ') : '');
