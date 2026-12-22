// Clean up + search additions (2026-11-28, part of `npm run e2e`): plain "crafted" finds crafted weapons, search
// suggestions complete the typed word, items new since the previous vault load are marked and filterable, and Clean up
// offers Favorite and "Always keep crafted weapons".
const { chromium } = require('playwright'); const fs = require('fs'), path = require('path'), os = require('os');
const root = path.join(__dirname, '..');
const exe = process.env.CHROME_PATH || ['C:/Program Files/Google/Chrome/Application/chrome.exe', 'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe'].find(p => fs.existsSync(p));
const fx = ['sample-weapons.csv', 'sample-armor.csv'].map(f => path.join(__dirname, 'fixtures', f));
const fails = []; const ok = m => console.log('  ok  ', m); const fail = m => { fails.push(m); console.log('  FAIL', m); };
// a second export of the same vault with one new drop (a copy of Funnelweb with a new instance id)
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'ghost-new-'));
const w = fs.readFileSync(fx[0], 'utf8').trimEnd().split('\n'); const fw = w.find(l => l.startsWith('Funnelweb'));
const w2 = path.join(tmp, 'destiny-weapon.csv'); fs.writeFileSync(w2, [...w, fw.replace(/^Funnelweb,(\d+),"?(\d+)"?/, (m, h) => `Funnelweb,${h},6917529999000999`)].join('\n') + '\n');
(async () => {
  const b = await chromium.launch({ ...(exe ? { executablePath: exe } : {}) });
  const pg = await b.newPage({ viewport: { width: 1440, height: 900 }, colorScheme: 'dark' });
  const errs = []; pg.on('pageerror', e => errs.push(e.message));
  try {
    await pg.goto('file://' + path.join(root, 'dist/index.html').split(path.sep).join('/')); await pg.waitForTimeout(400);
    await pg.evaluate(() => document.getElementById('intro')?.remove());
    await pg.click('#bLoad'); await pg.setInputFiles('#file', fx); await pg.waitForTimeout(1000);
    await pg.evaluate(() => document.querySelector('#modal [data-close]')?.click());
    const count = async q => { await pg.fill('#panes .pane .qin', q); await pg.waitForTimeout(500); return pg.evaluate(() => document.querySelectorAll('#panes .pane:first-child .card').length); };
    const [a, c] = [await count('is:crafted'), await count('crafted')];
    const both = await pg.evaluate(() => [...document.querySelectorAll('#panes .pane:first-child .card .nm')].map(x => x.textContent));
    a === 1 && c >= 1 && both.includes('Funnelweb') ? ok('plain "crafted" finds the crafted weapon (plus perks that mention crafting)') : fail(`crafted ${c} vs is:crafted ${a}: ${both}`);
    // suggestions
    await pg.fill('#panes .pane .qin', ''); await pg.click('#panes .pane .qin'); await pg.keyboard.type('craf'); await pg.waitForTimeout(200);
    const sg = await pg.evaluate(() => { const s = document.querySelector('#sugg'); return s && !s.hidden ? [...s.querySelectorAll('.sgi code')].map(x => x.textContent) : []; });
    sg.includes('is:crafted') && sg.length <= 3 ? ok('typing shows up to three suggestions: ' + sg.join(', ')) : fail('suggestions ' + JSON.stringify(sg));
    await pg.keyboard.press('Tab'); await pg.waitForTimeout(400);
    (await pg.inputValue('#panes .pane .qin')) === 'is:crafted ' ? ok('Tab completes the word') : fail('after Tab: ' + JSON.stringify(await pg.inputValue('#panes .pane .qin')));
    await pg.fill('#panes .pane .qin', 'perk:'); await pg.dispatchEvent('#panes .pane .qin', 'input'); await pg.waitForTimeout(200);
    const pv = await pg.evaluate(() => [...document.querySelectorAll('#sugg:not([hidden]) .sgi code')].map(x => x.textContent));
    pv.length && pv.every(x => x.startsWith('perk:')) ? ok('after a key it suggests values from the vault: ' + pv.join(', ')) : fail('perk values ' + JSON.stringify(pv));
    await pg.keyboard.press('Escape');
    // a term Ghost doesn't have is named, and its fix is one tap; brackets group
    await count('(is:kineticc or is:crafted)'); const iss = await pg.evaluate(() => document.querySelector('.qissue')?.textContent || '');
    /is:kineticc/.test(iss) && /Use is:kinetic/.test(iss) ? ok('an unknown filter is named with a fix') : fail('unknown filter: ' + iss);
    await pg.click('.qissue [data-fix]'); await pg.waitForTimeout(500);
    (await pg.inputValue('#panes .pane .qin')) === '(is:kinetic or is:crafted)' && !(await pg.$('.qissue')) ? ok('the fix replaces just that term') : fail('after the fix: ' + await pg.inputValue('#panes .pane .qin'));
    await count('<img src=x onerror=1>:"><b>x'); (await pg.$('.qissue b, .qissue img')) ? fail('search text became markup') : ok('search text in the message is escaped');
    // new items: the first load is the baseline, the second load's extra copy is new
    (await count('is:new')) === 0 ? ok('first vault load marks nothing new') : fail('new items on the first load');
    await pg.click('#bLoad'); await pg.setInputFiles('#file', [w2, fx[1]]); await pg.waitForTimeout(1200);
    await pg.evaluate(() => [...document.querySelectorAll('#modal button')].find(x => /^(Load|Replace|Update|Use|Continue)/.test(x.textContent.trim()))?.click());
    await pg.evaluate(() => document.querySelector('#modal [data-close]')?.click()); await pg.waitForTimeout(500);
    const nn = await count('is:new'); const badge = await pg.evaluate(() => document.querySelectorAll('#panes .pane:first-child .card .newb').length);
    nn === 1 && badge === 1 ? ok('the new drop is found by is:new and marked New') : fail(`is:new ${nn}, badges ${badge}`);
    // Clean up: Favorite, keep crafted, only groups with new items
    await pg.click('nav.views [data-view=clean]'); await pg.waitForTimeout(500);
    const setup = await pg.evaluate(() => ({ crafted: !!document.querySelector('#clean [data-opt=protectCrafted]'), onlyNew: document.querySelector('#clean [data-opt=onlyNew]')?.disabled === false }));
    setup.crafted && setup.onlyNew ? ok('setup offers "Always keep crafted weapons" and "Only groups with new items"') : fail('setup ' + JSON.stringify(setup));
    await pg.check('#clean [data-opt=onlyNew]'); await pg.waitForTimeout(400);
    await pg.uncheck('#clean [data-opt=onlyNeeded]'); await pg.waitForTimeout(400);
    await pg.check('#clean [data-opt=protectCrafted]'); await pg.waitForTimeout(400);
    await pg.evaluate(() => document.querySelector('#clStart')?.click()); await pg.waitForTimeout(600);
    const g = await pg.evaluate(() => ({ names: [...document.querySelectorAll('#clean .tile')].map(t => t.querySelector('.tn')?.textContent.trim()), fav: document.querySelectorAll('#clean .tile [data-dec=favorite]').length, crafted: [...document.querySelectorAll('#clean .tile')].map(t => t.className) }));
    g.names.length && g.names.every(n => /Funnelweb/.test(n)) ? ok('only the group with the new drop is shown') : fail('groups shown ' + JSON.stringify(g.names));
    g.fav === g.names.length ? ok('every card has a Favorite button') : fail('favorite buttons ' + g.fav);
    g.crafted.every(c => /\bkeep\b/.test(c)) ? ok('crafted weapons are kept by the rule') : fail('crafted tiles ' + JSON.stringify(g.crafted));
    await pg.evaluate(() => document.querySelector('#clean .tile [data-dec=favorite]').click()); await pg.waitForTimeout(400);
    await pg.evaluate(() => document.querySelector('#clReview')?.click()); await pg.waitForTimeout(500);
    const h = await pg.evaluate(() => document.querySelector('#clean .band h1')?.textContent || '');
    /1 favorite/.test(h) ? ok('review counts the favorite: ' + h) : fail('review header ' + h);
    await pg.evaluate(() => document.querySelector('#clApply')?.click()); await pg.waitForTimeout(400);
    const tags = await pg.evaluate(() => JSON.parse(localStorage.getItem('vs:edits') || '{}'));
    Object.values(tags).some(e => e.tag === 'favorite') ? ok('applying tags it favorite for DIM') : fail('edits ' + JSON.stringify(tags));
    // changes not yet in DIM: the header count opens a list with Revert and In DIM per change
    await pg.click('nav.views [data-view=vault]'); await pg.waitForTimeout(300);
    await pg.evaluate(() => document.querySelector('#modal [data-close]')?.click());
    const before = await pg.evaluate(() => Object.keys(JSON.parse(localStorage.getItem('vs:edits') || '{}')).length);
    await pg.evaluate(() => document.querySelector('#pending').click()); await pg.waitForTimeout(300);
    const rows = await pg.evaluate(() => document.querySelectorAll('#modal.open .prow2').length);
    rows === before && rows > 0 ? ok(`clicking the pending count lists ${rows} change(s)`) : fail(`pending rows ${rows} vs edits ${before}`);
    const pid = await pg.evaluate(() => { const r = document.querySelector('#modal.open .prow2'); r.querySelector('[data-pa=done]').click(); return r.dataset.pid; }); await pg.waitForTimeout(300);
    const st = await pg.evaluate(id => ({ edits: Object.keys(JSON.parse(localStorage.getItem('vs:edits') || '{}')), rows: document.querySelectorAll('#modal.open .prow2').length, h: document.querySelector('#pending').textContent }), pid);
    !st.edits.includes(pid) && st.rows === rows - 1 ? ok('In DIM clears that change from the list: ' + (st.h || 'nothing pending')) : fail('after In DIM ' + JSON.stringify(st));
    // opening a new item's panel clears its New mark
    await pg.evaluate(() => document.querySelector('#modal [data-close]')?.click());
    (await count('is:new')) === 1 || fail('expected the new drop before opening it');
    await pg.click('#panes .pane:first-child .card'); await pg.waitForTimeout(500);
    await pg.evaluate(() => document.querySelector('#dClose')?.click()); await pg.waitForTimeout(300);
    const seen = await pg.evaluate(() => JSON.parse(localStorage.getItem(Object.keys(localStorage).find(k => /seen$/.test(k))) || '{}').newIds || []);
    (await count('is:new')) === 0 && !seen.length ? ok('opening its panel clears New (and it stays cleared)') : fail('still new after opening: ' + JSON.stringify(seen));
  } catch (e) { fail('script: ' + e.message); }
  errs.length ? fail('page errors: ' + errs.join(' | ')) : ok('no page errors');
  await b.close(); fs.rmSync(tmp, { recursive: true, force: true });
  console.log(fails.length ? `cleanup e2e: ${fails.length} FAILED` : 'cleanup e2e: all checks passed');
  process.exit(fails.length ? 1 : 0);
})();
