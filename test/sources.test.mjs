// tools/check-sources.mjs: which sources changed, and that its report carries nothing from the sources themselves
import assert from 'node:assert';
import fs from 'node:fs';
import { compare, parts, report, sheetPrint } from '../tools/check-sources.mjs';
const B = JSON.parse(fs.readFileSync(new URL('../tools/lineage/baseline.json', import.meta.url), 'utf8'));
const now = parts(B.gids);
for (const [id, ps] of Object.entries(now)) assert.deepStrictEqual(Object.keys(ps).sort(), Object.keys(B.src[id]).sort(), id + ': baseline has every part (run tools/check-sources.mjs --save)');
for (const ps of Object.values(now)) for (const x of Object.values(ps)) assert.ok(/^https:\/\/(www\.bungie\.net|raw\.githubusercontent\.com|docs\.google\.com)\//.test(x.url), x.url);
const html = (rows, css = 'color:#fff') => `<style>.ritz .waffle .s1{${css}}</style><tbody>${rows.map(r => `<tr>${r.map(c => `<td class="s1">${c}</td>`).join('')}</tr>`).join('')}</tbody>`;
const R = [['Name', 'Tier'], ['Auto', 'A'], ['Bow', 'B']];
assert.strictEqual(sheetPrint(html(R)).h, sheetPrint(html(R, 'color:#f00')).h, 'a colour change is not a data change');
assert.notStrictEqual(sheetPrint(html(R)).h, sheetPrint(html([...R.slice(0, 2), ['Bow', 'S']])).h); assert.throws(() => sheetPrint('<html>Sorry</html>'), /empty/, 'an error page is not data');
const r = compare({ a: { x: { h: '1', rows: 5 }, y: { h: '1' } }, b: { '': { h: '1' } } }, { a: { x: { h: '2', rows: 8 }, y: { h: '1' } }, b: { '': { error: 'answered 500' } } });
assert.deepStrictEqual([r.changed.map(x => x.p), r.failed.map(x => x.id)], [['x'], ['b']]);
const t = report(r, id => 'Source ' + id, '2026-12-22'); assert.ok(t.includes('**Source a**: x (+3 rows)') && t.includes('Source b') && !t.includes('answered'));
console.log('source check tests passed');
