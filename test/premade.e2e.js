// Premade builds (part of `npm run e2e`): the row under the class and subclass choice opens a sheet with that class and
// subclass's premades; choosing one fills what the vault has, leaves the rest open, credits the creator, and can be undone.
const { chromium } = require('playwright'); const PB = require('./phone-builds'); const fs = require('fs'), os = require('os'), path = require('path');
const root = path.join(__dirname, '..'), rd = f => JSON.parse(fs.readFileSync(path.join(root, 'data', f), 'utf8'));
const exe = process.env.CHROME_PATH || ['C:/Program Files/Google/Chrome/Application/chrome.exe', 'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe'].find(p => fs.existsSync(p));
const PRE = rd('premade.json'), API = rd('api-defs.json').i, CLS = ['Titan', 'Hunter', 'Warlock'];
const fails = []; const check = (c, m) => { if (!c) fails.push(m); console.log(c ? '  ok  ' : '  FAIL', m); };
// a small vault made from one premade: everything it uses except one weapon and one armor piece
const P = PRE.b.find(p => p.cls === 'hunter' && p.el === 'solar' && Object.keys(p.w).length === 3 && Object.keys(p.a).length === 5);
const LIST = PRE.b.filter(p => p.cls === P.cls && p.el === P.el), noW = P.w.kinetic, noA = Object.entries(P.a).find(([, x]) => !x[2]);
const B = { 1498876634: 'KineticSlot', 2465295065: 'Energy', 953998645: 'Power' }; let id = 6917529990000000001n;
const line = ([h, n]) => { const d = API[h]; return [`"${n}"`, h, `"${id++}"`, d[3], 5, d[2], d[1] === 'w' ? 'Any' : CLS[d[6]], d[1] === 'w' ? B[d[5]] : d[2], 550, 'Vault'].join(','); };
const HEAD = 'Name,Hash,Id,Rarity,Tier,Type,Equippable,Category,Power,Owner', dir = fs.mkdtempSync(path.join(os.tmpdir(), 'ghost-pre-'));
fs.writeFileSync(path.join(dir, 'w.csv'), [HEAD + ',Element,Ammo,Impact', ...Object.values(P.w).filter(x => x !== noW).map(x => line(x) + ',Solar,Special,50')].join('\n'));
fs.writeFileSync(path.join(dir, 'a.csv'), [HEAD + ',Weapons,Health,Class,Grenade,Super,Melee,Total', ...Object.values(P.a).filter(x => x !== noA[1]).map(x => line(x) + ',30,25,20,5,5,5,90')].join('\n'));
async function flow(b, tag, opt) {
  const cx = await b.newContext(opt), pg = await cx.newPage(); const errs = []; pg.on('pageerror', e => errs.push(e.message));
  await pg.goto('file://' + path.join(root, 'dist/index.html').split(path.sep).join('/')); await pg.evaluate(() => document.getElementById('intro')?.remove());
  await pg.setInputFiles('#file', ['w.csv', 'a.csv'].map(f => path.join(dir, f))); await pg.waitForTimeout(800); await pg.evaluate(() => document.querySelector('#modal').classList.remove('open'));
  await pg.click('nav.views [data-view=builds]'); await pg.click('#bNew2');
  const state = async () => { await pg.waitForTimeout(450); return pg.evaluate(() => { const v = JSON.parse(localStorage.getItem(Object.keys(localStorage).find(k => k.endsWith('builds')))); const { updated, ...x } = v.list.find(x => x.id === v.cur); return x; }); };
  const s0 = await state(); check(await pg.evaluate(() => !!document.querySelector('.bld-main>.bprem:first-child, .phm>.phset+.bprem')), tag + ': a new build offers premades first');
  if (process.env.VSHOT) { await pg.locator('.bprem').scrollIntoViewIfNeeded(); await pg.screenshot({ path: path.join(process.env.VSHOT, `premade-row-${tag}.png`) }); }
  await pg.click('#bPrem'); await pg.click(`[data-pcls=${P.cls}]`); await pg.click(`[data-pel=${P.el}]`); const ids = await pg.$$eval('[data-prem]', x => x.map(e => e.dataset.prem));
  check([...ids].sort().join() === LIST.map(p => p.id).sort().join(), tag + ': the sheet lists exactly those'); check(ids[0] === P.id, tag + ': the one you own the most of comes first');
  const card = pg.locator('.prem').first(), txt = await card.innerText();
  check(/Stats .*\d/.test(txt) && txt.includes(P.n) && txt.includes(PRE.by[P.by].n) && txt.includes('Not in your vault'), tag + ': card names the build, its creator and what is missing');
  check(await pg.$$eval('.prem a', x => x.every(a => /^https:\/\/www\.youtube\.com\/watch\?v=[\w-]{11}$/.test(a.href) && a.rel.includes('noopener'))), tag + ': every card links the video');
  const geo = await pg.evaluate(() => { const m = document.querySelector('#modalBox'); return { over: m.scrollWidth - m.clientWidth, btn: Math.min(...[...m.querySelectorAll('[data-prem]')].map(e => e.getBoundingClientRect().height)) }; });
  check(geo.over <= 1 && (tag !== 'phone' || geo.btn >= 44), tag + ': no sideways overflow, buttons big enough ' + JSON.stringify(geo));
  if (process.env.VSHOT) await pg.screenshot({ path: path.join(process.env.VSHOT, `premade-sheet-${tag}.png`) });
  check(JSON.stringify(await state()) === JSON.stringify(s0), tag + ': looking changes nothing');
  await pg.click(`[data-prem="${P.id}"]`); const s1 = await state();
  check(s1.cls === P.cls && s1.el === P.el && s1.name === P.n && s1.role === P.role && s1.pre === P.id && s1.sub.super === P.sub.super && s1.art.length === P.art.length, tag + ': subclass, artifact, purpose and name are filled');
  check(Object.keys(s1.w).length === 2 && Object.keys(s1.a).length === 4 && !s1.w.kinetic && !s1.a[noA[0]], tag + ': owned gear is in, the missing two slots stay open');
  const row = tag === 'phone' ? await pg.evaluate(() => document.querySelector('.phm').innerText + [...document.querySelectorAll('.phm [aria-label]')].map(x => x.getAttribute('aria-label')).join()) + (await PB.tab(pg, 'p'), await pg.innerText('.phcred')) : await pg.innerText('.bprem'); check(row.includes(noW[1]) && row.includes(noA[1][1]) && row.includes(PRE.by[P.by].n), tag + ': the row names the open pieces and the creator');
  check(await pg.evaluate(() => document.documentElement.scrollWidth <= innerWidth + 1), tag + ': the page has no sideways overflow');
  if (process.env.VSHOT) { await pg.locator('.bprem').scrollIntoViewIfNeeded(); await pg.waitForTimeout(3000); await pg.screenshot({ path: path.join(process.env.VSHOT, `premade-used-${tag}.png`) }); }
  const plan = async () => pg.evaluate(() => { document.querySelectorAll('#builds .bld-side details:not([open])').forEach(x => x.open = true); return document.querySelector('.bplan:not(.bartw)').textContent; });
  await PB.tab(pg, 's'); const pl = await plan(); check(['Weapons', 'Super', 'Class', 'Grenade', 'Melee'].some(k => pl.includes(k)) && / of \d+/.test(pl) && !pl.includes('Health') && !await pg.$('#bPlanFit'), tag + ': the Stats panel shows the targets and what is reached');
  await PB.tab(pg, 'p'); check(await pg.evaluate(t => document.querySelector('.btips').textContent.includes(t), P.loop) && await pg.evaluate(t => document.querySelector('.btips').textContent.includes(t), P.tips[0]), tag + ': Notes explain how to play it');
  check(await pg.evaluate(t => document.querySelector('.bartw')?.textContent.includes(t), P.aw) && !await pg.$('#bPreArt'), tag + ': the Artifact section says why these perks');
  // a build made from a premade before it had stat targets: one button fits it, and Undo takes it back
  await pg.evaluate(() => { const k = Object.keys(localStorage).find(k => k.endsWith('builds')), v = JSON.parse(localStorage.getItem(k)), b = v.list.find(x => x.id === v.cur); for (const s in b.mods) b.mods[s] = ['Health Mod']; b.artA = 0; b.art = []; localStorage.setItem(k, JSON.stringify(v)); });
  const ls = await pg.evaluate(() => ({ ...localStorage })), cx2 = await b.newContext(opt); await cx2.addInitScript(o => { for (const k in o) localStorage.setItem(k, o[k]); }, ls);   // its own storage: open windows share builds
  const pg2 = await cx2.newPage(); pg2.on('pageerror', e => errs.push(e.message)); await pg2.goto(pg.url()); await pg2.evaluate(() => document.getElementById('intro')?.remove()); await pg2.waitForTimeout(600); await pg2.click('nav.views [data-view=builds]'); if (tag !== 'phone') await pg2.click('#builds .lrow'); await PB.edit(pg2); await PB.tab(pg2, 's'); await pg2.waitForSelector('.bplan', { state: 'attached' });
  const mods = () => pg2.evaluate(() => { const v = JSON.parse(localStorage.getItem(Object.keys(localStorage).find(k => k.endsWith('builds')))); return JSON.stringify(v.list.find(x => x.id === v.cur).mods); }); const m0 = await mods();
  await pg2.evaluate(() => document.querySelector('#bPlanFit').click()); await pg2.waitForTimeout(500); const m1 = await mods(); check(m0.includes('Health Mod') && !m1.includes('Health Mod') && / Mod"/.test(m1), tag + ': "Fit my armor" swaps the Health mods for wanted stats');
  await PB.tab(pg2, 'b'); await pg2.evaluate(() => document.querySelector('#bPreUndo').click()); await pg2.waitForTimeout(500); check((await mods()).split('Health Mod').length === 6, tag + ': and Undo takes it back');
  const art = q => q.evaluate(() => { const v = JSON.parse(localStorage.getItem(Object.keys(localStorage).find(k => k.endsWith('builds')))), b = v.list.find(x => x.id === v.cur); return [b.artA, [...b.art].sort()].join(); });
  await PB.tab(pg2, 'p'); await pg2.evaluate(() => document.querySelector('#bPreArt').click()); await pg2.waitForTimeout(500); check(await art(pg2) === [P.artA, [...P.art].sort()].join(), tag + ': "Use this artifact" adds the premade\'s artifact');
  await PB.tab(pg2, 'b'); await pg2.evaluate(() => document.querySelector('#bPreUndo').click()); await pg2.waitForTimeout(500); check(await art(pg2) === '0,', tag + ': and Undo takes that back'); await cx2.close();
  await PB.tab(pg, 'b'); await pg.click('#bPreUndo'); check(JSON.stringify(await state()) === JSON.stringify(s0), tag + ': Undo puts the build back');
  await PB.setup(pg, { cls: 'titan', el: 'arc' }); await pg.click('#bPrem');
  check((await pg.innerText('.gsh h2')).toLowerCase().includes('titan') && await pg.$$eval('[data-prem]', x => x.length) === PRE.b.filter(p => p.cls === 'titan' && p.el === 'arc').length, tag + ': the menu starts at the build\'s class and subclass');
  const Q = PRE.b.find(p => p.cls === 'titan' && p.el === 'arc' && p.as), [out, into] = Q.as[0]; await pg.click(`[data-prem="${Q.id}"]`); await pg.waitForTimeout(500);
  const swap = async () => { await pg.evaluate(() => document.querySelector('[data-asw="0"]').click()); await pg.waitForTimeout(500); return art(pg); };
  await PB.tab(pg, 'p');
  if (process.env.VSHOT) { await pg.locator('.bartw').scrollIntoViewIfNeeded(); await pg.waitForTimeout(3000); await pg.screenshot({ path: path.join(process.env.VSHOT, `premade-artifact-${tag}.png`) }); }
  const w1 = await swap(), w2 = await swap(); check(w1.includes(into) && !w1.includes(out) && w2 === [Q.artA, [...Q.art].sort()].join(), tag + ': a perk swap goes in and back');
  check(await pg.evaluate(() => document.documentElement.scrollWidth <= innerWidth + 1) && (tag !== 'phone' || await pg.evaluate(() => [...document.querySelectorAll('.bartw .btn')].every(x => x.getBoundingClientRect().height >= 44))), tag + ': the Artifact section fits');
  check(!errs.length, tag + ': no page errors ' + errs.slice(0, 2).join(' | ')); await cx.close();
}
(async () => {
  const b = await chromium.launch({ ...(exe ? { executablePath: exe } : {}) });
  try { await Promise.all([flow(b, 'desktop', { viewport: { width: 1440, height: 900 } }), flow(b, 'phone', { viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true })]); }
  finally { await b.close(); fs.rmSync(dir, { recursive: true, force: true }); }
  console.log(fails.length ? `\npremade e2e: ${fails.length} failure(s)` : '\npremade e2e: all checks passed'); process.exit(fails.length ? 1 : 0);
})().catch(e => { console.error(e); process.exit(1); });
