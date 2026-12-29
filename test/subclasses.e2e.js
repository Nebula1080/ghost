// Subclasses on phones (part of `npm run e2e`): every section stays as wide as the screen (no sideways drift), its last row
// clears the bottom tab bar, all six section tabs are visible, switching keeps the header away, and Keywords' pinned bar
// opens the list, picks a keyword and shows its results right below.
const { chromium } = require('playwright'); const fs = require('fs'), path = require('path');
const root = path.join(__dirname, '..');
const exe = process.env.CHROME_PATH || ['C:/Program Files/Google/Chrome/Application/chrome.exe', 'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe'].find(p => fs.existsSync(p));
const fails = []; const check = (c, m) => { if (!c) fails.push(m); console.log(c ? '  ok  ' : '  FAIL', m); };
const TABS = ['kit', 'kw', 'ex', 'wp', 'arm', 'art'];
async function flow(b, width) {
  const tag = width + 'px', pg = await b.newPage({ viewport: { width, height: 720 }, isMobile: true, hasTouch: true }); const errs = []; pg.on('pageerror', e => errs.push(e.message));
  const shot = async n => { if (process.env.VSHOT) await pg.screenshot({ path: path.join(process.env.VSHOT, `sub-${width}-${n}.png`) }); };
  await pg.goto('file://' + path.join(root, 'dist/index.html').split(path.sep).join('/')); await pg.evaluate(() => { document.getElementById('intro')?.remove(); document.querySelector('#modal').classList.remove('open'); });
  await pg.click('nav.views [data-view=subv]'); await pg.waitForTimeout(300); await shot('kit');
  const tabs = await pg.$$eval('[data-svtab]', x => x.map(e => { const r = e.getBoundingClientRect(); return [r.left, r.right, r.height, e.scrollWidth - e.clientWidth]; }));
  check(tabs.length === 6 && tabs.every(t => t[0] >= 0 && t[1] <= width + 0.5 && t[2] >= 42 && t[3] <= 0), tag + ': all six sections fit in the tab bar');
  const els = await pg.$$eval('.sv-els .tab', x => x.map(e => { const r = e.getBoundingClientRect(); return r.left >= 0 && r.right <= innerWidth + 0.5 && r.height >= 44 && !!e.getAttribute('aria-label'); }));
  check(els.length === 6 && els.every(Boolean), tag + ': all six subclasses fit and are named');
  for (const t of TABS) {
    await pg.click(`[data-svtab=${t}]`); await pg.waitForTimeout(150);
    await pg.evaluate(() => { document.querySelector('#subv').scrollTop = 1e6; }); await pg.waitForTimeout(650); await pg.evaluate(() => { document.querySelector('#subv').scrollTop = 1e6; }); await pg.waitForTimeout(100);
    const m = await pg.evaluate(() => { const v = document.querySelector('#subv'); v.scrollLeft = 200; const nav = document.querySelector('nav.views').getBoundingClientRect().top;
      const last = Math.max(...[...v.querySelectorAll('.sv-tile,.sx-row,.sx-more')].map(e => e.getBoundingClientRect().bottom)), pin = document.querySelector('.sx-tabs').getBoundingClientRect().top - v.getBoundingClientRect().top;
      return { over: v.scrollWidth - v.clientWidth, left: v.scrollLeft, gap: Math.round(nav - last), pin: Math.round(pin) }; });
    check(m.over <= 0 && m.left === 0, `${tag} ${t}: no sideways scroll ${JSON.stringify(m)}`); check(m.gap >= 8 && m.gap < 80, `${tag} ${t}: the last row clears the bottom bar`); check(m.pin === 0, `${tag} ${t}: tabs stay pinned`);
  }
  // the detail sheet opens on a tap only: not when coming back to Kit, however it was closed
  const sheet = () => pg.evaluate(() => document.querySelector('#modal').classList.contains('open')), tile = '.sv-tile[title="Daybreak"]';
  await pg.click('[data-svtab=kit]'); await pg.tap(tile); check(await sheet(), tag + ': a tap opens the details'); await pg.keyboard.press('Escape'); if (await sheet()) await pg.touchscreen.tap(width / 2, 12);
  check(!await sheet(), tag + ': the sheet closes'); await pg.click('[data-svtab=kw]'); await pg.click('[data-svtab=kit]'); await pg.waitForTimeout(200); check(!await sheet(), tag + ': coming back to Kit opens nothing');
  await pg.tap(tile); check(await sheet(), tag + ': one tap opens the same piece again'); await pg.click('#modalBox [data-close]'); await pg.click('[data-svtab=kw]'); await pg.click('[data-svtab=kit]'); check(!await sheet(), tag + ': nor after Close');
  const top = () => pg.evaluate(() => { const v = document.querySelector('#subv').getBoundingClientRect(), r = s => { const e = document.querySelector(s); return e && e.offsetParent ? Math.round(e.getBoundingClientRect().top - v.top) : null; }; return { tabs: r('.sx-tabs'), bar: r('.sx-kwbar'), main: r('.sx-main'), aside: r('.sx-aside') }; });
  await pg.click('[data-svtab=kw]'); await pg.waitForTimeout(300); let p = await top();
  check(p.tabs === 0 && p.main !== null && p.main < 120 && p.aside === null, tag + ': switching keeps the header away and shows results at once ' + JSON.stringify(p)); await shot('kw');
  await pg.click('#svKwPick'); await pg.waitForTimeout(200); p = await top(); check(p.aside !== null && p.main === null, tag + ': the keyword button opens the list'); await shot('kwlist');
  const c = pg.locator('.sx-aside [data-kw]:not(.on)').first(), name = await c.evaluate(e => e.childNodes[1].textContent); await c.click(); await pg.waitForTimeout(200); p = await top();
  check((await pg.innerText('#svKwPick')).trim() === name && p.main < 120 && p.aside === null, tag + ': picking one closes the list and shows its results');
  await pg.click('.sx-kwbar [data-role=pay]'); check(await pg.$eval('.sx-kwbar [data-role=pay]', e => e.getAttribute('aria-selected')) === 'true' && await pg.$$eval('.sx-col.on', x => x.length) === 1, tag + ': the role buttons switch the results');
  check(!errs.length, tag + ': no page errors ' + errs.slice(0, 2).join(' | ')); await pg.close();
}
(async () => {
  const b = await chromium.launch({ ...(exe ? { executablePath: exe } : {}) });
  try { await Promise.all([320, 375, 430].map(w => flow(b, w))); } finally { await b.close(); }
  console.log(fails.length ? `\nsubclasses e2e: ${fails.length} failure(s)` : '\nsubclasses e2e: all checks passed'); process.exit(fails.length ? 1 : 0);
})().catch(e => { console.error(e); process.exit(1); });
