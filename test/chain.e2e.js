// Chain explorer (part of `npm run e2e`): opening it from a piece, both sides, info before adding, search, loops, undo,
// pinning, the chain as a build's gameplay loop, reload, hostile stored chains, every subclass. Desktop, narrow, phone.
const { chromium } = require('playwright'); const PB = require('./phone-builds'); const fs = require('fs'), path = require('path');
const root = path.join(__dirname, '..');
const exe = process.env.CHROME_PATH || ['C:/Program Files/Google/Chrome/Application/chrome.exe', 'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe'].find(p => fs.existsSync(p));
const url = 'file://' + path.join(root, 'dist/index.html').split(path.sep).join('/');
const fails = []; const check = (c, m) => { if (!c) fails.push(m); console.log(c ? '  ok  ' : '  FAIL', m); };
const store = (pg, k) => pg.evaluate(k => JSON.parse(localStorage.getItem('vs:' + k)), k);
async function open(b, opts, seed) {
  const ctx = await b.newContext(opts), pg = await ctx.newPage(), errs = []; pg.setDefaultTimeout(10000); pg.on('pageerror', e => errs.push(e.message)); pg.on('dialog', d => { errs.push('dialog'); d.dismiss(); });
  await pg.addInitScript(s => { if (!sessionStorage.getItem('seeded')) { sessionStorage.setItem('seeded', '1'); for (const [k, v] of Object.entries(s)) localStorage.setItem('vs:' + k, JSON.stringify(v)); } }, { subv: { cls: 'warlock', el: 'solar', tab: 'kit' }, ...seed });
  const start = async () => { await pg.goto(url); await pg.waitForTimeout(400); await pg.evaluate(() => { document.getElementById('intro')?.remove(); document.querySelector('#modal').classList.remove('open'); }); await pg.click('nav.views [data-view=subv]'); await pg.waitForTimeout(250); };
  await start(); return { ctx, pg, errs, start };
}
const SNAP = 'sub:incineratorsnap', SEAR = 'sub:emberofsearing';
async function flow(b, tag, opts) {
  const phone = tag === 'phone', { ctx, pg, errs, start } = await open(b, opts);
  const shot = async n => { if (process.env.VSHOT) await pg.screenshot({ path: path.join(process.env.VSHOT, `chain-${tag}-${n}.png`) }); };
  const tr = async () => (await store(pg, 'chain'))['warlock.solar'].tr.map(s => s.id).join('>'), side = async s => { if (await pg.isVisible(`[data-cs=${s}]`)) await pg.click(`[data-cs=${s}]`); };
  await pg.click('.sv-tile[title="Incinerator Snap"]'); await pg.click(phone ? '#modalBox [data-follow]' : '#svdet [data-follow]'); await pg.waitForSelector('.chx');
  check(await tr() === SNAP && await pg.isHidden('.sx-tabs'), tag + ': Follow the chain starts from the piece');
  const box = async s => pg.locator(s).boundingBox();
  if (tag === 'desktop') { const [c, o, i, d] = [await box('.ch-chain'), await box('.ch-out'), await box('.ch-in'), await box('.ch-draft')]; check(c.x < o.x && o.x < i.x && i.x < d.x, tag + ': chain, what it feeds, what feeds it, draft from left to right'); }
  else check(await pg.isVisible('.ch-out') && await pg.isHidden('.ch-in') && (await box('[data-cs=out]')).x < (await box('[data-cs=in]')).x, tag + ': one side at a time, what it feeds first');
  // search, then read about it before adding it
  await pg.fill('[data-cq=out]', 'searing'); await pg.waitForTimeout(300);
  const names = await pg.$$eval('[data-cl=out] .ch-go b', x => x.map(e => e.textContent)); check(names.length && names.every(n => n === 'Ember of Searing') && await pg.evaluate(() => document.activeElement.dataset.cq === 'out'), tag + ': search narrows the list and keeps the cursor');
  await pg.click('[data-cl=out] [data-ci]'); check(/Ember of Searing/.test(await pg.innerText('#modalBox')) && await tr() === SNAP, tag + ': (i) shows the piece without adding it');
  await pg.click('#svAct'); check(await tr() === SNAP + '>' + SEAR && /loop closed/i.test(await pg.innerText(phone ? '.ch-top' : '.ch-chain')), tag + ': Add after puts it in the chain and closes the loop'); await shot('loop');
  const ics = await pg.$$eval('#subv.chaining .spr', x => x.filter(e => e.getClientRects().length).map(e => { const a = e.getBoundingClientRect(), p = e.parentElement; return Math.abs(a.width - p.clientWidth) < 1 && Math.abs(a.height - p.clientHeight) < 1; }));
  check(ics.length > 2 && ics.every(Boolean), tag + `: every icon fills its frame (${ics.filter(Boolean).length} of ${ics.length})`);
  check(/closes the loop/.test(await pg.innerText('[data-cl=out] .ch-row.shut')), tag + ': the piece that closes it is marked');
  await pg.click('[data-cl=out] .ch-row.shut .ch-go'); check((await store(pg, 'chain'))['warlock.solar'].at === 0, tag + ': choosing a piece of the chain goes to it');
  // effects that don't come from the step before wait behind their own button; the loop filter
  await pg.click(`${phone ? '.ch-ring' : '.ch-steps'} [data-cat="1"]`); await pg.locator('[data-co=out]').check(); const only = await pg.$$eval('[data-cl=out] .ch-row', x => x.map(e => /loop/i.test(e.innerText))); check(only.length && only.every(Boolean), tag + ': the loop filter leaves only pieces that close it'); await pg.locator('[data-co=out]').uncheck();
  // backwards
  await side('in'); await shot('in'); await pg.fill('[data-cq=in]', 'celestial'); await pg.waitForTimeout(300); await pg.click('[data-cl=in] .ch-go'); check(await tr() === 'sub:celestialfire>' + SEAR, tag + ': what feeds it replaces the step before');
  await pg.click('#chUndo'); check(await tr() === SNAP + '>' + SEAR, tag + ': Undo brings it back');
  // fit in one build
  const count = () => pg.$$eval('[data-cl=out] h3 span', x => x.reduce((n, e) => n + +e.textContent, 0)); await side('out');
  if (phone) { await pg.click('#chFull'); await shot('full'); check(await pg.$$eval('#modalBox .ch-step', x => x.length) === 2 && /Scorch/.test(await pg.innerText('#modalBox')), tag + ': the full chain with names and links'); await pg.click('#modalBox [data-cat="1"]'); }
  const fit = await count(); await pg.locator('#chFit').uncheck(); const loose = await count(); check(loose > fit, tag + `: without the fit filter more pieces show (${fit} → ${loose})`); await pg.locator('#chFit').check(); check(await count() === fit, tag + ': and back');
  // pin all, reload
  await pg.click('[data-chpin] >> visible=true'); check((await store(pg, 'pins'))['warlock.solar'].join() === SNAP + ',' + SEAR && await pg.locator('[data-chpin] >> visible=true').isDisabled(), tag + ': Pin the whole chain');
  const m = await pg.evaluate(() => { const v = document.querySelector('#subv'), q = s => [...document.querySelectorAll(s)].filter(e => e.getClientRects().length); return { over: v.scrollWidth - v.clientWidth, small: q('#subv.chaining button').filter(e => e.getBoundingClientRect().height < 43.5 || e.getBoundingClientRect().width < 43.5).map(e => e.className + e.textContent).slice(0, 3) }; });
  check(m.over <= 0 && (!phone || !m.small.length), tag + ': nothing wider than the screen, targets big enough ' + JSON.stringify(m));
  if (phone) { await pg.evaluate(() => { document.querySelector('#subv').scrollTop = 1e6; }); await pg.waitForTimeout(500); const g = await pg.evaluate(() => { const v = document.querySelector('#subv').getBoundingClientRect(), r = document.querySelector('.ch-bar').getBoundingClientRect(), l = [...document.querySelectorAll('.ch-out .ch-row')].filter(e => e.getClientRects().length).pop().getBoundingClientRect(), bar = document.querySelector('.dbar'), d = bar.getBoundingClientRect(); return { pin: Math.round(r.top - v.top), clear: d.top - l.bottom, wide: bar.scrollWidth - bar.clientWidth, left: Math.round(bar.querySelector('.dbt b').getBoundingClientRect().left) }; }); check(Math.abs(g.pin) < 2 && g.clear >= 0 && g.wide <= 0 && g.left >= 12, tag + ': the chain stays on screen and the bar covers nothing ' + JSON.stringify(g)); await shot('scrolled'); }
  await start(); await pg.click('#svChainGo'); check(await pg.isVisible('.chx') && await tr() === SNAP + '>' + SEAR, tag + ': the chain survives a reload and opens from the draft bar');
  // to a build, with the chain as its gameplay loop
  await pg.click('#subv #svDraftGo >> visible=true').catch(() => pg.click('[data-cdgo]')); await pg.waitForSelector('#dLoop'); check(await pg.isChecked('#dLoop'), tag + ': a closed chain is offered as the gameplay loop'); await shot('send'); await pg.click('#dSend'); await pg.waitForTimeout(700);
  const bl = (await store(pg, 'builds')).list[0]; check(JSON.stringify(bl.loop) === JSON.stringify([{ n: 'Incinerator Snap', t: 'Scorch' }, { n: 'Ember of Searing', t: 'Melee energy' }]), tag + ': the build has it ' + JSON.stringify(bl.loop));
  await PB.nav(pg, 'subv'); await pg.waitForTimeout(200); await pg.click('#chBack'); check(await pg.isVisible('.sx-tabs') && await pg.isHidden('.chx').catch(() => true), tag + ': back to the subclass');
  check(!errs.length, tag + ': no page errors ' + errs.slice(0, 2).join(' | ')); await ctx.close();
}
async function keys(b) {
  const { ctx, pg, errs } = await open(b, { viewport: { width: 1600, height: 900 } }, { chain: { 'warlock.solar': { tr: [{ id: SNAP }], at: 0 }, 'titan.arc': { tr: [{ id: SNAP }], at: 0 } } });
  check(!await pg.$('#svChainGo'), 'keyboard: one step alone is not offered as a chain'); await pg.click('.sv-tile[title="Incinerator Snap"]'); await pg.click('#svdet [data-follow]');
  await pg.focus('[data-cq=out]'); await pg.keyboard.type('searing'); await pg.waitForTimeout(300); await pg.keyboard.press('Tab'); await pg.keyboard.press('Tab'); await pg.keyboard.press('Enter'); await pg.waitForTimeout(100);
  check(await pg.evaluate(() => document.activeElement.matches('.ch-step.on .ch-go') && /Searing/.test(document.activeElement.textContent)), 'keyboard: Enter adds a step and focus goes to it');
  // up to six steps
  await pg.click('.ch-steps [data-cat="0"]'); for (let i = 0; i < 7; i++) await pg.locator('[data-cl=in] .ch-go[aria-label^="Add before"]').first().click();
  const n = (await store(pg, 'chain'))['warlock.solar'].tr.length; check(n === 6 && /up to 6 steps/.test(await pg.innerText('#toast')), 'a chain holds six steps at most (' + n + ')'); check(!errs.length, 'keyboard: no page errors ' + errs.join('|')); await ctx.close();
}
async function every(b) {
  const { ctx, pg, errs } = await open(b, { viewport: { width: 1600, height: 900 } }); const bad = [];
  for (const c of ['warlock', 'titan', 'hunter']) for (const e of ['solar', 'arc', 'void', 'stasis', 'strand', 'prism']) {
    await pg.click(`#subv [data-cls=${c}]`); await pg.click(`#subv [data-el=${e}]`); await pg.$$eval('.sv-sec', x => { const s = x.find(y => /^melee/i.test(y.textContent)); s.querySelector('.sv-tile').click(); }); await pg.click('#svdet [data-follow]');
    const r = await pg.evaluate(() => ({ o: document.querySelectorAll('[data-cl=out] .ch-row').length, i: document.querySelectorAll('[data-cl=in] .ch-row').length, t: /undefined|null|NaN|\[object/.test(document.querySelector('.chx').innerText) })); if (!r.o || !r.i || r.t) bad.push(c + ' ' + e + JSON.stringify(r)); await pg.click('#chBack'); }
  check(!bad.length && !errs.length, 'all 18 subclasses open with both sides filled ' + bad.join(', ') + errs.join('|')); await ctx.close();
}
async function hostile(b) {
  const x = '<img src=x onerror=window.__x=1>';
  const { ctx, pg, errs } = await open(b, { viewport: { width: 1600, height: 900 } }, { chain: { 'warlock.solar': { tr: [{ id: SNAP, t: x }, { id: SEAR, t: 'scorch' }, { id: x, t: x }], at: x }, 'warlock.arc': { tr: x }, 'warlock.void': { tr: [{ id: '__proto__' }], at: 0 }, __proto__: 5 } });
  await pg.click('#svChainGo'); check(await pg.$$eval('.ch-step', l => l.length) === 2, 'hostile chain: only the real steps are kept'); await pg.fill('[data-cq=out]', x); await pg.waitForTimeout(300); await pg.click('#chBack');
  for (const e of ['arc', 'void']) { await pg.click(`#subv [data-el=${e}]`); check(!await pg.$('#svChainGo'), 'hostile chain: nothing to open on ' + e); }
  check(!await pg.evaluate(() => window.__x || document.querySelector('img[onerror]')) && !errs.length, 'hostile chain: nothing runs ' + errs.join('|')); await ctx.close();
}
(async () => {
  const b = await chromium.launch(exe ? { executablePath: exe } : {});
  await Promise.all([flow(b, 'desktop', { viewport: { width: 1600, height: 900 } }), flow(b, 'narrow', { viewport: { width: 1000, height: 768 } }), flow(b, 'phone', { viewport: { width: 375, height: 740 }, hasTouch: true, isMobile: true, deviceScaleFactor: 2 }), keys(b), every(b), hostile(b)]);
  await b.close(); console.log(fails.length ? `\n${fails.length} FAILED\n` + fails.join('\n') : '\nchain e2e: all ok'); process.exit(fails.length ? 1 : 0);
})().catch(e => { console.error(e); process.exit(1); });
