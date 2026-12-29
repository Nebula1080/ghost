// Pins (part of `npm run e2e`): + on Subclasses, the draft bar and sheet, sending to a new and an existing build, the
// Wanted list and its pickers, reload, hostile stored drafts. Desktop and phone (44px targets, no sideways scroll).
const { chromium } = require('playwright'); const fs = require('fs'), path = require('path');
const root = path.join(__dirname, '..');
const exe = process.env.CHROME_PATH || ['C:/Program Files/Google/Chrome/Application/chrome.exe', 'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe'].find(p => fs.existsSync(p));
const fx = ['sample-weapons.csv', 'sample-armor.csv'].map(f => path.join(__dirname, 'fixtures', f));
const url = 'file://' + path.join(root, 'dist/index.html').split(path.sep).join('/');
const fails = []; const check = (c, m) => { if (!c) fails.push(m); console.log(c ? '  ok  ' : '  FAIL', m); };
const store = (pg, k) => pg.evaluate(k => JSON.parse(localStorage.getItem('vs:' + k)), k);
async function flow(b, tag, opts) {
  const phone = tag === 'phone', ctx = await b.newContext(opts), pg = await ctx.newPage(), errs = []; pg.setDefaultTimeout(10000); pg.on('pageerror', e => errs.push(e.message)); pg.on('dialog', d => { errs.push('dialog'); d.dismiss(); });
  const shot = async n => { if (process.env.VSHOT) await pg.screenshot({ path: path.join(process.env.VSHOT, `pins-${tag}-${n}.png`) }); };
  const view = async v => { await pg.click(`nav.views [data-view=${v}]`); await pg.waitForTimeout(300); }, tab = async t => { await pg.click(`[data-svtab=${t}]`); await pg.waitForTimeout(150); };
  const start = async () => { await pg.goto(url); await pg.waitForTimeout(400); await pg.evaluate(() => document.getElementById('intro')?.remove()); };
  // a piece found through the tab's search, pinned from its row or (kit on a phone) its sheet
  const pin = async (t, name) => {
    await tab(t); await pg.fill('#svq', name); await pg.waitForTimeout(350);
    if (t !== 'kit') return pg.click(`.sx-pin[data-pn="${name}"] >> visible=true`);
    if (!phone) { await pg.hover(`.sv-tile[title="${name}"]`); return pg.click(`.sv-tile[title="${name}"] .sx-pin`); }
    await pg.click(`.sv-tile[title="${name}"]`); await pg.click('#modalBox [data-pin]'); await pg.click('#modalBox [data-close]');
  };
  await start(); await pg.setInputFiles('#file', fx); await pg.waitForTimeout(900); await pg.evaluate(() => document.querySelector('#modal').classList.remove('open'));
  await view('subv'); await pg.click('#subv [data-cls=warlock]'); await pg.click('#subv [data-el=solar]');
  check(await pg.$$eval('.dbar', x => x.length) === 0, tag + ': no draft bar without pins');
  for (const n of ['Incinerator Snap', 'Touch of Flame', 'Ember of Searing']) await pin('kit', n);
  await pin('ex', "Eriana's Vow"); await pin('wp', 'Demolitionist'); await pin('arm', 'Elemental Charge');
  check((await pg.innerText('.dbar')).includes('6 pins') && (await store(pg, 'pins'))['warlock.solar'].length === 6, tag + ': six pins in the draft and saved');
  await pg.click('.sx-pin[data-pn="Elemental Charge"] >> visible=true'); check((await pg.innerText('.dbar')).includes('5 pins'), tag + ': the same button takes a pin out');
  await pg.click('.sx-pin[data-pn="Elemental Charge"] >> visible=true'); await shot('draftbar');
  const m = await pg.evaluate(() => { const v = document.querySelector('#subv'); v.scrollTop = 1e6; const bar = document.querySelector('.dbar').getBoundingClientRect(), last = Math.max(...[...v.querySelectorAll('.sx-row')].map(e => e.getBoundingClientRect().bottom)), nav = document.querySelector('nav.views').getBoundingClientRect(), pins = [...v.querySelectorAll('.sx-pin')].filter(e => e.offsetParent).map(e => e.getBoundingClientRect().width);
    return { over: v.scrollWidth - v.clientWidth, clear: bar.top - last, nav: nav.top - bar.bottom, end: innerHeight - bar.bottom, w: Math.min(...pins) }; });
  check(m.over <= 0 && m.clear >= 0 && (phone ? Math.abs(m.nav) < 2 && m.w >= 44 : m.end < 2), tag + ': the bar covers nothing and sits right ' + JSON.stringify(m));
  await pg.click('#subv [data-el=arc]'); await pg.waitForTimeout(150); check(!await pg.$('.dbar'), tag + ': each subclass has its own draft'); await pg.click('#subv [data-el=solar]');
  // reload keeps it
  await start(); await view('subv'); check((await pg.innerText('.dbar')).includes('6 pins'), tag + ': the draft survives a reload');
  // new build
  await pg.click('#svDraftGo'); await pg.waitForSelector('.dpins'); await shot('sheet');
  const rows = await pg.$$eval('.dpin', x => x.map(e => e.className.replace(/.*to-/, '') + ' ' + e.querySelector('b').textContent).sort());
  check(rows.join('|') === "put Ember of Searing|put Eriana's Vow|put Incinerator Snap|put Touch of Flame|want Demolitionist|want Elemental Charge", tag + ': the sheet says where each pin goes ' + rows.join('|'));
  await pg.click('#dSend'); await pg.waitForTimeout(700);
  let bl = (await store(pg, 'builds')).list; check(bl.length === 1 && bl[0].sub.melee && bl[0].sub.aspects.length === 1 && bl[0].sub.fragments.length === 1 && bl[0].w.energy?.name === "Eriana's Vow" && bl[0].want.length === 2, tag + ': a new build has the pieces and the Wanted list');
  check(!(await store(pg, 'pins'))['warlock.solar'] && await pg.$('#builds.open #bWant') && /Demolitionist[\s\S]*Elemental Charge|Elemental Charge[\s\S]*Demolitionist/.test(await pg.innerText('#bWant')), tag + ': the draft is empty and Builds shows Wanted'); await shot('wanted');
  if (phone) { const g = await pg.evaluate(() => ({ over: document.querySelector('#builds').scrollWidth - innerWidth, h: Math.min(...[...document.querySelectorAll('#bWant button')].map(e => e.getBoundingClientRect().height)) })); check(g.over <= 0 && g.h >= 44, 'phone: Wanted fits and has 44px buttons ' + JSON.stringify(g)); }
  // the slot's own picker lists the wanted weapon first
  await pg.$eval('[data-w=energy]', e => e.click()); await pg.waitForSelector('#plist'); let first = await pg.$eval('#plist .prow[data-s]', e => e.innerText);
  const elsewhere = !/Wanted: Demolitionist/.test(first); await pg.click('#modal [data-close]');
  if (elsewhere) { await pg.$eval('[data-w=kinetic]', e => e.click()); await pg.waitForSelector('#plist'); first = await pg.$eval('#plist .prow[data-s]', e => e.innerText); await pg.click('#modal [data-close]'); }
  check(/Action Item/.test(first) && /Wanted: Demolitionist/.test(first), tag + ': the weapon picker puts the wanted perk first');
  // choose from the list: goes into its own slot
  const go = n => pg.locator('#bWant .dpin', { hasText: n }).locator('[data-wgo]');
  await go('Demolitionist').click(); await pg.waitForSelector('#plist'); await shot('choose'); await pg.click('#plist .prow[data-s]'); await pg.waitForTimeout(300);
  bl = (await store(pg, 'builds')).list; await pg.waitForTimeout(300); bl = (await store(pg, 'builds')).list;
  check(Object.values(bl[0].w).some(r => r.name === 'Action Item') && !/Demolitionist/.test(await pg.$eval('#bWant', e => e.innerText).catch(() => '')), tag + ': choosing the weapon settles the pin');
  check(/Choose legs|Choose/.test(await go('Elemental Charge').innerText()), tag + ': a mod without armor asks for the armor');
  await pg.locator('#bWant .dpin', { hasText: 'Elemental Charge' }).locator('[data-wx]').click(); await pg.waitForTimeout(500); check(!await pg.$('#bWant') && !(await store(pg, 'builds')).list[0].want.includes('mod:elementalcharge'), tag + ': × takes a pin off and the empty list goes away');
  // existing build: a taken slot only changes when ticked
  await view('subv'); await pin('kit', 'Celestial Fire'); await pg.click('#svDraftGo'); await pg.waitForSelector('.dpins');
  const melee = bl[0].sub.melee; check(await pg.$eval('#dTo', e => e.value) === bl[0].id && /Incinerator Snap has the slot/.test(await pg.innerText('.dpin')), tag + ': the open build is offered and nothing is replaced unasked');
  await pg.click('[data-dsw]'); check(/Replaces Incinerator Snap/.test(await pg.innerText('.dpin')), tag + ': ticking Replace says so'); await pg.click('#dSend'); await pg.waitForTimeout(700);
  bl = (await store(pg, 'builds')).list; check(bl.length === 1 && bl[0].sub.melee && bl[0].sub.melee !== melee, tag + ': it replaced the melee in the same build');
  check(!errs.length, tag + ': no page errors ' + errs.slice(0, 2).join(' | ')); await ctx.close();
}
// Finish this build: wanted pieces are picked first and say so; what can't be had stays on the list
async function finish(b) {
  const ctx = await b.newContext({ viewport: { width: 1280, height: 900 } }), pg = await ctx.newPage(), errs = []; pg.setDefaultTimeout(30000); pg.on('pageerror', e => errs.push(e.message));
  await pg.addInitScript(() => { if (!localStorage.getItem('vs:builds')) localStorage.setItem('vs:builds', JSON.stringify({ list: [{ id: 'f1', name: 'Wanted first', cls: 'warlock', el: 'solar', want: ['sub:incineratorsnap', 'sub:emberofsearing', 'wp:demolitionist', 'xw:gjallarhorn'] }], cur: 'f1' })); });
  await pg.goto(url); await pg.waitForTimeout(400); await pg.evaluate(() => document.getElementById('intro')?.remove()); await pg.setInputFiles('#file', fx); await pg.waitForTimeout(900); await pg.evaluate(() => document.querySelector('#modal').classList.remove('open'));
  await pg.click('nav.views [data-view=builds]'); await pg.waitForTimeout(300); if (!await pg.isVisible('#bFill')) await pg.locator('[data-lb=f1][data-lact=edit]').first().click(); await pg.waitForSelector('#bFill');
  check(/Wanted list first/.test(await pg.innerText('.bfill:not(.bprem)')), 'finish: the bar says the Wanted list comes first'); await pg.click('#bFill'); await pg.waitForSelector('#fUse');
  if (process.env.VSHOT) await pg.screenshot({ path: path.join(process.env.VSHOT, 'pins-finish.png') });
  const rows = (await pg.$$eval('.fpk', x => x.map(e => e.innerText.replace(/\n/g, ' | ')))).filter(r => /On your Wanted list/.test(r));
  check(['Incinerator Snap', 'Ember of Searing', 'On your Wanted list: Demolitionist'].every(n => rows.some(r => r.includes(n))), 'finish: wanted picks are named ' + rows.length); check(/Still on your Wanted list: Gjallarhorn/.test(await pg.innerText('.fwarn')), 'finish: what the vault lacks is said');
  await pg.click('#fUse'); await pg.waitForTimeout(600); check(await pg.$$eval('#bWant .dpin', x => x.length) === 1 && /Gjallarhorn/.test(await pg.innerText('#bWant')) && !errs.length, 'finish: only the missing exotic is still wanted ' + errs.join('|')); await ctx.close();
}
async function hostile(b) {
  const ctx = await b.newContext({ viewport: { width: 1200, height: 800 } }), pg = await ctx.newPage(), errs = []; pg.on('pageerror', e => errs.push(e.message));
  await pg.addInitScript(() => { const x = '<img src=x onerror=window.__x=1>'; localStorage.setItem('vs:subv', '{"cls":"warlock","el":"solar","tab":"kit"}'); localStorage.setItem('vs:pins', JSON.stringify({ 'warlock.solar': [x, 'sub:' + x, 5, null, '__proto__', 'sub:hellion', 'sub:hammerstrike'], [x]: [x], __proto__: ['sub:hellion'], 'titan.solar': x }));
    localStorage.setItem('vs:builds', JSON.stringify({ list: [{ id: 'a1', name: x, cls: 'warlock', el: 'solar', want: [x, 'xw:' + x, { a: 1 }, 'constructor', 'wp:incandescent', 'wp:incandescent'] }, { id: 'a2', want: x }], cur: 'a1' })); });
  await pg.goto(url); await pg.waitForTimeout(500); await pg.evaluate(() => document.getElementById('intro')?.remove());
  await pg.click('nav.views [data-view=subv]'); await pg.waitForTimeout(300); check((await pg.innerText('.dbar')).includes('1 pin'), 'hostile draft: only the real pin of this subclass is kept');
  await pg.click('#svDraftGo'); await pg.waitForTimeout(200); await pg.click('#modal [data-close]'); await pg.click('nav.views [data-view=builds]'); await pg.waitForTimeout(400); await pg.locator('[data-lb=a1][data-lact=edit]').first().click(); await pg.waitForTimeout(300);
  check(await pg.$$eval('#bWant .dpin', x => x.length) === 1 && !await pg.evaluate(() => window.__x || document.querySelector('img[onerror]')) && !errs.length, 'hostile Wanted list: one real pin, nothing runs ' + errs.join('|')); await ctx.close();
}
(async () => {
  const b = await chromium.launch({ ...(exe ? { executablePath: exe } : {}) });
  try { await Promise.all([flow(b, 'desktop', { viewport: { width: 1440, height: 900 } }), flow(b, 'phone', { viewport: { width: 375, height: 740 }, isMobile: true, hasTouch: true }), finish(b), hostile(b)]); } finally { await b.close(); }
  console.log(fails.length ? `\npins e2e: ${fails.length} failure(s)` : '\npins e2e: all checks passed'); process.exit(fails.length ? 1 : 0);
})().catch(e => { console.error(e); process.exit(1); });
