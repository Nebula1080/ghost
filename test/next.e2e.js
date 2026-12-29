// The Vault header (part of `npm run e2e`): the PvE / PvP / Both switch re-rates everything and is remembered, "Next" lists
// what waits and opens it; and on phones a finished build's sections fold, open from their heading or shortcut, and stay put
// while you edit.
const { chromium } = require('playwright'); const PB = require('./phone-builds'); const fs = require('fs'), path = require('path'), os = require('os');
const root = path.join(__dirname, '..');
const exe = process.env.CHROME_PATH || ['C:/Program Files/Google/Chrome/Application/chrome.exe', 'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe'].find(p => fs.existsSync(p));
const fx = ['sample-weapons.csv', 'sample-armor.csv'].map(f => path.join(__dirname, 'fixtures', f)), url = 'file://' + path.join(root, 'dist/index.html').split(path.sep).join('/');
// a second export of the same vault with one new drop
const W = fs.readFileSync(fx[0], 'utf8').trimEnd().split('\n'), w2 = path.join(fs.mkdtempSync(path.join(os.tmpdir(), 'ghost-next-')), 'destiny-weapon.csv');
fs.writeFileSync(w2, [...W, W.find(l => l.startsWith('Funnelweb')).replace(/^Funnelweb,(\d+),"?(\d+)"?/, (m, h) => `Funnelweb,${h},6917529999000999`)].join('\n') + '\n');
const PRE = JSON.parse(fs.readFileSync(path.join(root, 'data/premade.json'), 'utf8')).b.find(q => q.cls === 'warlock' && q.art.length === 7 && q.sub.aspects.length === 2 && Object.keys(q.sub).length === 7);
const fails = []; const is = (c, m, got) => { if (!c) fails.push(m); console.log(c ? '  ok  ' : '  FAIL', m, c ? '' : JSON.stringify(got)); };
(async () => {
  const b = await chromium.launch({ ...(exe ? { executablePath: exe } : {}) });
  for (const [tag, width, height] of [['pc', 1440, 900], ['phone', 390, 844]]) {
    const p = await b.newPage({ viewport: { width, height } }), errs = []; p.on('pageerror', e => errs.push(e.message));
    const start = async () => { await p.waitForSelector('#boot', { state: 'detached' }); await p.evaluate(() => document.getElementById('intro')?.remove()); };
    // phones: the rating switch is in a search's Filter and sort sheet, what waits is at the top of the side menu
    const ph = tag === 'phone', NX = ph ? '.nextl' : '#vnext', shut = async () => { for (let i = 0; i < 3 && await p.$('#modal.open'); i++) { await p.keyboard.press('Escape'); await p.waitForTimeout(150); } };
    const menu = async () => { if (ph) { await shut(); await p.click('#bMenu'); await p.waitForTimeout(250); } }, sheet = async () => { if (ph) { await shut(); await p.locator('.pane:not([inert]) .qfil').first().click(); await p.waitForTimeout(200); } }, RM = ph ? '#modalBox' : '#vscene';
    await p.goto(url); await start(); await menu(); is(await p.evaluate(() => document.querySelector('.vmode').hidden && !document.querySelector('#vnext').innerText.trim() && !document.querySelector('.nextl')), tag + ': an empty vault shows neither');
    await p.setInputFiles('#file', fx); await p.waitForSelector('#panes .card'); await p.waitForTimeout(800); await p.evaluate(() => document.querySelector('#modal').classList.remove('open'));
    const scores = () => p.$$eval('#panes .pane:first-child .card .rate', x => x.map(e => { const m = e.title.match(/(\d+)\/100 · PvE (\d+|–) · PvP (\d+|–)/); return m && [m[2], m[3], m[1]]; }).filter(Boolean)), on = async () => { await sheet(); const r = await p.evaluate(q => [...document.querySelectorAll(q + ' [data-rmode][aria-pressed=true]')].map(x => x.dataset.rmode).join(), RM); if (ph) await shut(); return r; };
    is(await on() === 'both', tag + ': starts on Both', await on()); await p.fill('#panes .qin', 'is:weapon'); await p.waitForTimeout(500);
    for (const [m, i] of [['pve', 0], ['pvp', 1]]) { await sheet(); await p.click(`${RM} [data-rmode=${m}]`); if (ph) await shut(); await p.waitForTimeout(400); const s = await scores(); is(await on() === m && s.length > 3 && s.every(x => x[2] === x[i]), `${tag}: ${m} makes that score the rating`, s.slice(0, 3)); }
    await p.reload(); await start(); await p.waitForSelector('#panes .card'); is(await on() === 'pvp', tag + ': remembered after a reload', await on());
    await sheet(); await p.click(`${RM} [data-rmode=both]`);
    const geo = ph ? await p.evaluate(() => ({ over: document.documentElement.scrollWidth - innerWidth, h: document.querySelector('#modalBox [data-rmode]').getBoundingClientRect().height })) : await p.evaluate(() => { const r = document.querySelector('.vmode .seg').getBoundingClientRect(), c = document.querySelector('#vscene .credit').getBoundingClientRect(); return { over: document.documentElement.scrollWidth - innerWidth, hit: r.left < c.right && r.right > c.left && r.top < c.bottom && r.bottom > c.top, h: document.querySelector('.vmode button').getBoundingClientRect().height }; });
    is(geo.over <= 1 && !geo.hit && (tag === 'pc' || geo.h >= 44), tag + ': the switch fits and covers nothing', geo);
    if (ph) await shut();
    // next steps
    await p.setInputFiles('#file', w2); await p.waitForTimeout(900); await p.evaluate(() => { document.querySelector('#modal').classList.remove('open'); document.querySelector('#panes .card').click(); }); await p.waitForTimeout(600);
    await p.evaluate(() => { const t = [...document.querySelectorAll('#drawer [data-tag]')].find(x => !x.classList.contains('on') && ['keep', 'favorite'].includes(x.dataset.tag)); t.click(); }); await p.keyboard.press('Escape'); await p.waitForTimeout(900);
    await menu(); const next = await p.$$eval(NX + ' [data-next]', x => x.map(e => e.dataset.next)); is(next[0] === 'new' && next.includes('send'), tag + ': new drops and unsent tags are listed', next);
    // only new items that wait are worth a reminder: a month-old vault isn't
    const age = async (days, vault) => { await p.evaluate(([d, v]) => { const ago = Date.now() - d * 864e5; for (const k of Object.keys(localStorage)) { if (k.endsWith('seen')) { const s = JSON.parse(localStorage[k]); s.at = ago; for (const id in s.t) s.t[id] = ago; localStorage[k] = JSON.stringify(s); } if (v && k === 'vs:profiles') { const r = JSON.parse(localStorage[k]); r.list.forEach(x => { x.updated = new Date(ago).toISOString(); }); localStorage[k] = JSON.stringify(r); } } }, [days, vault]); await p.reload(); await start(); await p.waitForSelector('#panes .card'); await p.waitForTimeout(600); await menu(); return (await p.$(NX)) ? p.innerText(NX) : ''; };
    const t6 = await age(6), t8 = await age(8); is(/1 new drop to judge/.test(t6) && !/week/.test(t6), tag + ': a new drop is listed, no reminder before a week', t6); is(/1 new drop to judge, waiting over a week/.test(t8), tag + ': after a week it says so', t8);
    await p.click(NX + ' [data-next=send]'); is(await p.evaluate(() => document.querySelector('#modal').classList.contains('open') && /not yet in DIM/.test(document.querySelector('#modalBox').innerText)), tag + ': unsent tags open the list'); await p.keyboard.press('Escape'); await p.waitForTimeout(300);
    const n0 = await p.$$eval('#panes .pane', x => x.length); for (let i = 0; i < 2; i++) { await menu(); await p.click(NX + ' [data-next=new]'); await p.waitForTimeout(400); } is(await p.$$eval('#panes .qin', x => x.filter(e => e.value === 'is:new tag:none').length) === 1 && await p.$$eval('#panes .pane', x => x.length) === n0 + 1, tag + ': new drops open one pane, once');
    await menu(); const cl = await p.$(NX + ' [data-next^="clean:"]'); if (cl) { await cl.click(); is(await p.evaluate(() => !!document.querySelector('#clean .tile')), tag + ': groups open Clean up');  }
    // judged by opening it: nothing new is left, however old the vault is
    await p.evaluate(() => document.querySelector('nav.views [data-view=vault]').click()); await p.waitForTimeout(400); await p.evaluate(() => [...document.querySelectorAll('.pane')].at(-1).querySelector('.card').click()); await p.waitForTimeout(500); await p.keyboard.press('Escape');
    const old = await age(30, true); is(!/new drop|week|days old/.test(old), tag + ': a month-old vault without new items gets no reminder', old);
    // folding: a PC never folds a build; a phone shows it on one board
    await shut();
    await p.evaluate(() => document.querySelector('nav.views [data-view=builds]').click()); await p.waitForTimeout(300); await p.evaluate(() => document.querySelector('#bNew2').click()); await p.waitForTimeout(400);
    await p.evaluate(() => document.querySelector('#bPrem').click()); await p.click('[data-pcls=warlock]'); await p.click(`[data-pel=${PRE.el}]`); await p.evaluate(id => document.querySelector(`[data-prem="${id}"]`).click(), PRE.id); await p.waitForTimeout(600);
    const folded = () => p.$$eval('#builds .folded', x => x.map(e => e.id)); const f = await folded();
    if (tag === 'pc') is(!f.length && !await p.$('.bfold'), 'pc: nothing folds', f);
    else {
      is(await p.evaluate(() => document.querySelectorAll('#bSub .phst1:not(.none)').length > 6 && document.querySelectorAll('[data-artinfo]').length > 0 && document.querySelector('#bPreUndo').offsetHeight > 20), 'phone: the premade is on the board, with Undo at the top');
      await PB.setup(p, { cls: 'titan' }); is(await p.evaluate(() => /Titan/.test(document.querySelector('#bSetup').textContent)), 'phone: the setup sheet changes the class');
      is(await p.evaluate(() => document.documentElement.scrollWidth <= innerWidth + 1), 'phone: no sideways overflow');
    }
    is(!errs.length, tag + ': no page errors', errs.slice(0, 2)); await p.close();
  }
  await b.close(); console.log(fails.length ? `FAILED: ${fails.length}` : 'next.e2e passed'); if (fails.length) process.exit(1);
})().catch(e => { console.error(e); process.exit(1); });
