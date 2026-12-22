// Adds `wi` to data/premade.json: what each weapon in the premade builds is ({hash: [type, element, frame, ammo]}), so
// Ghost can suggest the closest weapon a player owns when they don't have the original. Needs data/raw/items.json.
//   node tools/premade/weapons.mjs   (tools/build-premade.mjs runs it too)
import fs from 'node:fs';
import path from 'node:path';
const ROOT = path.join(import.meta.dirname, '..', '..'), FILE = path.join(ROOT, 'data/premade.json');
const EL = { 1: 'Kinetic', 2: 'Arc', 3: 'Solar', 4: 'Void', 6: 'Stasis', 7: 'Strand' }, AM = { 1: 'Primary', 2: 'Special', 3: 'Heavy' };
const P = JSON.parse(fs.readFileSync(FILE, 'utf8')), I = JSON.parse(fs.readFileSync(path.join(ROOT, 'data/raw/items.json'), 'utf8'));
const wi = {};
for (const b of P.b) for (const [h] of Object.values(b.w)) {
  const it = I[h]; if (!it) { console.log('no item data for', h); continue; }
  const frame = (it.sockets?.socketEntries || []).map(e => I[e.singleInitialItemHash]).find(p => p?.plug?.plugCategoryIdentifier === 'intrinsics');
  wi[h] = [it.itemTypeDisplayName || '', EL[it.defaultDamageType] || '', frame?.displayProperties?.name || '', AM[it.equippingBlock?.ammoType] || ''];
}
fs.writeFileSync(FILE, '{"by":' + JSON.stringify(P.by) + ',"wi":' + JSON.stringify(wi) + ',"b":[\n' + P.b.map(x => JSON.stringify(x)).join(',\n') + '\n]}\n');
console.log(Object.keys(wi).length, 'premade weapons described');
