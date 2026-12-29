// Finish this build (part of `npm run e2e`): the bar under Purpose opens a sheet that searches, then lists every pick.
// Nothing changes until "Use these picks"; unticked picks stay out; chosen pieces stay; Undo restores the build.
const { chromium } = require('playwright'); const PB = require('./phone-builds'); const fs = require('fs'), path = require('path');
const root = path.join(__dirname, '..');
const exe = process.env.CHROME_PATH || ['C:/Program Files/Google/Chrome/Application/chrome.exe', 'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe'].find(p => fs.existsSync(p));
const fx = ['sample-weapons.csv', 'sample-armor.csv'].map(f => path.join(__dirname, 'fixtures', f));
const fails = []; const check = (c, m) => { if (!c) fails.push(m); console.log(c ? '  ok  ' : '  FAIL', m); };
async function flow(b, tag, opt) {
  const pg = await b.newPage(opt); const errs = []; pg.on('pageerror', e => errs.push(e.message));
  await pg.goto('file://' + path.join(root, 'dist/index.html').split(path.sep).join('/')); await pg.evaluate(() => document.getElementById('intro')?.remove());
  await pg.click('nav.views [data-view=builds]'); await pg.click('#bNew2');
  check(!await pg.$('#bFill'), tag + ': no bar without a vault');
  await pg.setInputFiles('#file', fx); await pg.waitForTimeout(1000); await pg.evaluate(() => document.querySelector('#modal').classList.remove('open'));
  await pg.evaluate(() => document.querySelector('nav.views [data-view=builds]').click()); await pg.waitForTimeout(300);
  await PB.setup(pg, { cls: 'titan', el: 'solar', role: 'boss' });
  await pg.click('#builds [data-sub=grenade]'); await pg.waitForTimeout(200);
  check(await pg.$$eval('#plist .bcd', x => x.length > 2 && x.every(e => /^Base recharge [\d.]+ s/.test(e.innerText))), tag + ': ability picker shows the base recharge'); await pg.click('#modalBox [data-close]');
  await pg.click('#builds [data-sub=super]'); await pg.waitForTimeout(200); await pg.locator('#plist .prow').first().click(); await pg.waitForTimeout(300);
  const state = async () => { await pg.waitForTimeout(450); return pg.evaluate(() => { const v = JSON.parse(localStorage.getItem(Object.keys(localStorage).find(k => k.endsWith('builds')))); const b = v.list.find(x => x.id === v.cur); return { sub: b.sub, w: b.w, a: b.a, art: b.art, n: b.sub.aspects.length }; }); };
  const s0 = await state(); await pg.click('#bFill'); await pg.waitForSelector('#fUse', { timeout: 30000 });
  check(JSON.stringify(await state()) === JSON.stringify(s0), tag + ': the review changes nothing');
  const keys = await pg.$$eval('[data-fk]', x => x.map(e => e.dataset.fk));
  check(!keys.includes('sub:super') && keys.includes('sub:melee') && keys.some(k => k.startsWith('w:')) && keys.includes('art'), tag + ': lists the open slots, not the chosen Super');
  const geo = await pg.evaluate(() => { const m = document.querySelector('#modalBox'); return { over: m.scrollWidth - m.clientWidth, btn: Math.min(...[...m.querySelectorAll('.gfoot .btn')].map(e => e.getBoundingClientRect().height)), row: Math.min(...[...m.querySelectorAll('.fpk')].map(e => e.getBoundingClientRect().height)) }; });
  check(geo.over <= 1 && geo.row >= 44 && (tag !== 'phone' || geo.btn >= 44), tag + ': no sideways overflow, rows and buttons big enough ' + JSON.stringify(geo));
  if (process.env.VSHOT) await pg.screenshot({ path: path.join(process.env.VSHOT, `finish-${tag}.png`) });
  const wk = keys.find(k => k.startsWith('w:')); await pg.locator(`[data-fk="${wk}"]`).uncheck(); await pg.click('#fUse'); await pg.waitForTimeout(400);
  const s1 = await state(); check(s1.sub.super === s0.sub.super && s1.n === 2 && s1.sub.melee && s1.art.length > 0, tag + ': fills the subclass and artifact, keeps the Super');
  // artifact picker: (i) opens a perk's full text and data, and closing it goes back to the same place; nothing is slotted
  { await pg.$eval('#bArt', e => e.click()); await pg.waitForSelector('.artpw .binfo'); const q = await pg.evaluate(() => { const m = document.querySelector('#modalBox'), i = [...m.querySelectorAll('[data-api]')], r = i.map(e => e.getBoundingClientRect()); return { n: i.length, perks: m.querySelectorAll('button.artp').length, w: Math.min(...r.map(x => x.width)), h: Math.min(...r.map(x => x.height)), over: m.scrollWidth - m.clientWidth }; });
    check(q.n === q.perks && q.n > 10 && q.w >= (tag === 'phone' ? 44 : 32) && q.h >= 44 && q.over <= 1, tag + ': every artifact perk has a big enough (i), no overflow ' + JSON.stringify(q));
    const last = pg.locator('[data-api]').last(), name = (await last.getAttribute('aria-label')).replace(/^Show | details$/g, ''); await last.scrollIntoViewIfNeeded(); const at = () => pg.$eval('#modalBox', m => Math.round(m.scrollTop)), y = await at();
    await last.focus(); await pg.keyboard.press('Enter'); await pg.waitForTimeout(150); const d = await pg.$eval('#modalBox', m => m.innerText);
    check(d.includes(name) && /bungie/i.test(d) && /in this build/i.test(d) && /Score \d/.test(d) && !await pg.$('.artpw'), tag + ': (i) shows the perk’s text and its data for this build'); if (process.env.VSHOT) await pg.screenshot({ path: path.join(process.env.VSHOT, `perkinfo-${tag}.png`) });
    await pg.keyboard.press('Escape'); await pg.waitForTimeout(150); check(!!await pg.$('.artpw') && Math.abs(await at() - y) <= 2 && await pg.evaluate(n => document.activeElement.getAttribute('aria-label') === `Show ${n} details`, name), tag + ': Escape goes back to the picker, same place and focus');
    if (process.env.VSHOT) await pg.screenshot({ path: path.join(process.env.VSHOT, `perks-${tag}.png`) });
    await last.click(); await pg.click('#modalBox [data-close]'); check(!!await pg.$('.artpw') && JSON.stringify((await state()).art) === JSON.stringify(s1.art), tag + ': Back to perks works, slots unchanged');
    await pg.click('.gfoot [data-close]'); check(!await pg.$('#modal.open'), tag + ': Done closes the picker'); }
  await PB.tab(pg, 'p'); check(await pg.$$eval('.btip li', x => x.length > 3), tag + ': Ghost writes tips in Notes'); check(await pg.$$eval('#bFight h4', x => !x.some(e => /team|tips/i.test(e.innerText))), tag + ': no team or tips in the boss box');
  await PB.tab(pg, 's'); check(await pg.evaluate(() => { const st = [...document.querySelectorAll('.bstat')], s = st[2], y = st[3].getBoundingClientRect().top; s.click(); const t = s.querySelector('.bstip').getBoundingClientRect(), n = st[3].getBoundingClientRect(); const okk = t.height > 40 && n.top >= t.bottom && n.top > y; s.click(); return okk; }), tag + ': stat details push the other stats down');
  check(!s1.w[wk.slice(2)], tag + ': an unticked weapon stays out');
  await PB.tab(pg, 'b'); await pg.locator('#bFillUndo').scrollIntoViewIfNeeded(); if (process.env.VSHOT) await pg.screenshot({ path: path.join(process.env.VSHOT, `finished-${tag}.png`) });
  await pg.click('#bFillUndo'); await pg.waitForTimeout(300);
  check(JSON.stringify(await state()) === JSON.stringify(s0) && !!await pg.$('#bFill'), tag + ': Undo puts the build back');
  if (process.env.VSHOT) { await pg.locator('#bFill').scrollIntoViewIfNeeded(); await pg.screenshot({ path: path.join(process.env.VSHOT, `bar-${tag}.png`) }); }
  check(!errs.length, tag + ': no page errors ' + errs.slice(0, 2).join(' | ')); await pg.close();
}
(async () => {
  const b = await chromium.launch({ ...(exe ? { executablePath: exe } : {}) });
  await Promise.all([flow(b, 'desktop', { viewport: { width: 1440, height: 900 } }), flow(b, 'phone', { viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true })]);
  await b.close(); console.log(fails.length ? `\nfinish e2e: ${fails.length} failure(s)` : '\nfinish e2e: all checks passed'); process.exit(fails.length ? 1 : 0);
})();
