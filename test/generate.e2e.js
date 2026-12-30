// Generate a build (part of `npm run e2e`): describe it, see what Ghost understood, get builds from the vault, open one.
// Nothing is saved before a result is opened; closing the sheet stops the search; hostile text stays text.
const { chromium } = require('playwright'); const fs = require('fs'), path = require('path');
const root = path.join(__dirname, '..');
const exe = process.env.CHROME_PATH || ['C:/Program Files/Google/Chrome/Application/chrome.exe', 'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe'].find(p => fs.existsSync(p));
const fx = ['sample-weapons.csv', 'sample-armor.csv'].map(f => path.join(__dirname, 'fixtures', f));
const ASK = 'Titan up close, no swords <img src=x onerror=window.__x=1>';
const fails = []; const check = (c, m) => { if (!c) fails.push(m); console.log(c ? '  ok  ' : '  FAIL', m); };
async function flow(b, tag, opt) {
  const phone = tag !== 'desktop', pg = await b.newPage(opt); const errs = []; pg.on('pageerror', e => errs.push(e.message));
  await pg.goto('file://' + path.join(root, 'dist/index.html').split(path.sep).join('/')); await pg.evaluate(() => document.getElementById('intro')?.remove());
  const wait = n => pg.waitForTimeout(n), builds = () => pg.evaluate(() => JSON.parse(localStorage.getItem(Object.keys(localStorage).find(k => k.endsWith('builds'))) || '{"list":[]}').list);
  const open = async () => { if (phone) { await pg.click('#hMore'); await pg.click('#modalBox [data-pm=gen]'); } else await pg.click('#bGen'); await wait(150); };
  await pg.click('nav.views [data-view=builds]'); await open(); check(!await pg.$('#gText'), tag + ': asks for a vault first'); await pg.evaluate(() => document.querySelector('#modal').classList.remove('open'));
  await pg.setInputFiles('#file', fx); await wait(1000); await pg.evaluate(() => { document.querySelector('#modal').classList.remove('open'); document.querySelector('nav.views [data-view=builds]').click(); }); await wait(300);
  await pg.click('#bGen2'); await wait(150); check(await pg.$eval('#gGo', x => x.disabled), tag + ': nothing typed, nothing to generate');
  const und = () => pg.$$eval('#gUnd .gnc', l => l.map(e => e.innerText.replace(/\s+/g, ' ').trim())), warn = () => pg.$eval('#gWarn', e => e.innerText);
  await pg.fill('#gText', 'Turrets with high survivability in a raid, no swords and wibble'); let u = await und();
  check(['Built around Turrets', 'Built around, high priority Hard to kill', 'Content Raid', 'Leave out Swords'].every(x => u.includes(x)) && u.some(x => /^Purpose, from Raid/.test(x)), tag + ': shows what it understood ' + JSON.stringify(u));
  check(/Not understood, so not used: “wibble”/.test(await warn()), tag + ': names the word it doesn’t know');
  const geo = await pg.evaluate(() => { const m = document.querySelector('#modalBox'); return { over: m.scrollWidth - m.clientWidth, min: Math.min(...[...m.querySelectorAll('.gnc button,.gno button,.gfoot .btn')].map(e => e.getBoundingClientRect().height)) }; });
  check(geo.over <= 1 && (!phone || geo.min >= 44), tag + ': no sideways overflow, targets big enough ' + JSON.stringify(geo));
  await pg.click('[data-goff="theme:tanky"]'); u = await und(); check(!u.some(x => /Hard to kill/.test(x)) && u.some(x => /Turrets/.test(x)), tag + ': × takes one thing away');
  await pg.click('[data-gct=dungeon]'); check((await und()).includes('Content Dungeon') && !(await und()).includes('Content Raid'), tag + ': a choice below wins over the text');
  await pg.click('[data-gct=dungeon]'); check((await und()).includes('Content Raid'), tag + ': tapping it again goes back to the text');
  await pg.fill('#gText', 'high output'); check(/Output of what/.test(await warn()) && await pg.$eval('#gGo', x => x.disabled), tag + ': output alone means nothing');
  await pg.fill('#gText', 'crucible hand cannons'); check(/PvP/.test(await warn()) && await pg.$eval('#gGo', x => x.disabled), tag + ': says it can’t do PvP');
  await pg.fill('#gText', '<img src=x onerror=window.__x=1> turrets'); await wait(100); check(!await pg.$('#modalBox img[src=x]') && !await pg.evaluate(() => window.__x), tag + ': typed markup stays text');
  if (process.env.VSHOT) await pg.screenshot({ path: path.join(process.env.VSHOT, `generate-${tag}.png`) });
  // closing stops the search
  const n0 = (await builds()).length; await pg.click('#gGo'); await wait(250); await pg.click('#gStop'); await wait(150); check(!!await pg.$('#gText') && /onerror/.test(await pg.$eval('#gText', x => x.value)), tag + ': Back returns to the text'); await wait(600); check(!!await pg.$('#gText'), tag + ': and the search stays stopped');
  await pg.fill('#gText', ASK); await pg.press('#gText', 'Enter'); await pg.waitForSelector('[data-guse], .gnbs, #modalBox .empty', { timeout: 60000 });
  const cards = await pg.$$eval('.gnb', l => l.map(e => e.innerText)); check(cards.length > 0 && cards.length <= 3 && cards.every(x => /What it covers/i.test(x)), tag + `: ${cards.length} results`); check(!cards.some(x => /\bSword\b/.test(x)), tag + ': no swords in them');
  check((await pg.$eval('#modalBox', e => e.innerText)).includes(ASK) && !await pg.$('#modalBox img[src=x]') && !await pg.evaluate(() => window.__x), tag + ': the text stays text on the results too');
  check((await builds()).length === n0, tag + ': nothing saved yet'); check(await pg.evaluate(() => { const m = document.querySelector('#modalBox'); return m.scrollWidth - m.clientWidth <= 1; }), tag + ': results don’t overflow');
  if (process.env.VSHOT) await pg.screenshot({ path: path.join(process.env.VSHOT, `generated-${tag}.png`) });
  await pg.click('#gBack'); check(!!await pg.$('#gLast'), tag + ': the last results can be opened again'); await pg.click('#gLast');
  await pg.locator('[data-guse]').first().click(); await wait(700); const l = await builds(), nb = l[l.length - 1];
  check(l.length === n0 + 1 && nb.cls === 'titan' && !!nb.sub.super && nb.sub.aspects.length === 2 && Object.keys(nb.w).length > 0 && nb.notes === 'Generated from: ' + ASK, tag + ': the opened build is saved, with its description');
  check(!await pg.$('#modal.open') && await pg.evaluate(() => /close range/i.test(document.body.innerText)), tag + ': and opens in the build maker');
  check(!errs.length, tag + ': no page errors ' + errs.slice(0, 2).join(' | ')); await pg.close();
}
(async () => {
  const b = await chromium.launch({ ...(exe ? { executablePath: exe } : {}) });
  await Promise.all([flow(b, 'desktop', { viewport: { width: 1440, height: 900 } }), flow(b, 'phone', { viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true }), flow(b, 'small phone', { viewport: { width: 320, height: 640 }, isMobile: true, hasTouch: true })]);
  await b.close(); console.log(fails.length ? `\ngenerate e2e: ${fails.length} failure(s)` : '\ngenerate e2e: all checks passed'); process.exit(fails.length ? 1 : 0);
})();
