// Loading, keyboard, screen readers and phone build shortcuts (2026-12-22, part of `npm run e2e`): the page says it is still
// loading while its script arrives, items open and close with the keyboard and focus comes back, pop-up messages reach a
// live region, perk names never break inside a word, Clean up and Compare explain an empty page, and a build's sections can
// be jumped to on phones.
const { chromium } = require('playwright'); const fs = require('fs'), path = require('path'), http = require('http');
const root = path.join(__dirname, '..');
const exe = process.env.CHROME_PATH || ['C:/Program Files/Google/Chrome/Application/chrome.exe', 'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe'].find(p => fs.existsSync(p));
const fx = ['sample-weapons.csv', 'sample-armor.csv'].map(f => path.join(__dirname, 'fixtures', f));
const url = 'file://' + path.join(root, 'dist/index.html').split(path.sep).join('/');
const fails = []; const ok = m => console.log('  ok  ', m); const fail = m => { fails.push(m); console.log('  FAIL', m); }; const is = (c, m, got) => c ? ok(m) : fail(`${m} (${JSON.stringify(got)})`);
(async () => {
  const b = await chromium.launch({ ...(exe ? { executablePath: exe } : {}) }); const errs = [];
  const open = async (w, h, u = url) => { const p = await b.newPage({ viewport: { width: w, height: h } }); p.on('pageerror', e => errs.push(e.message)); await p.goto(u, { waitUntil: 'commit' }); return p; };
  const load = async p => { await p.waitForSelector('#boot', { state: 'detached' }); await p.evaluate(() => document.getElementById('intro')?.remove()); await p.setInputFiles('#file', fx); await p.waitForSelector('.card', { state: 'attached' }); await p.waitForTimeout(500); await p.evaluate(() => document.querySelector('#modal.open [data-close]')?.click()); };
  const view = (p, v) => p.evaluate(x => document.querySelector(`nav.views [data-view=${x}]`).click(), v);
  try {
    // a slow connection: the markup is there, the script isn't yet
    const html = fs.readFileSync(path.join(root, 'dist/index.html')), cut = html.indexOf('window.VS_DEFS'); let go; const gate = new Promise(r => { go = r; });
    const srv = http.createServer(async (q, r) => { if (q.url !== '/') { r.writeHead(404); return r.end(); } r.writeHead(200, { 'content-type': 'text/html; charset=utf-8' }); r.write(html.subarray(0, cut)); await gate; r.end(html.subarray(cut)); });
    await new Promise(r => srv.listen(0, '127.0.0.1', r));
    const s = await open(390, 844, `http://127.0.0.1:${srv.address().port}/`); await s.waitForSelector('#boot'); await s.waitForTimeout(1200);
    const bt = await s.evaluate(() => { const e = document.querySelector('#boot'), r = e.getBoundingClientRect(); return { o: getComputedStyle(e).opacity, l: r.left, r: r.right, t: e.textContent }; });
    is(bt.o === '1' && bt.l >= 0 && bt.r <= 390 && /Loading/.test(bt.t), 'slow connection: a loading message shows until the script arrives', bt);
    go(); await s.waitForSelector('#boot', { state: 'detached', timeout: 20000 }); ok('slow connection: it goes away once buttons work'); await s.close(); srv.close();

    const p = await open(1440, 900); await load(p);
    // perk names
    const br = await p.evaluate(() => { const out = []; for (const n of document.querySelectorAll('.sk.stk .nm2')) { const t = n.firstChild; for (const m of t.data.matchAll(/[^\s-]+/g)) { const r = document.createRange(); r.setStart(t, m.index); r.setEnd(t, m.index + m[0].length); if (new Set([...r.getClientRects()].map(x => Math.round(x.top))).size > 1) out.push(m[0]); } } return [document.querySelectorAll('.sk.stk .nm2').length, out]; });
    is(br[0] > 5 && !br[1].length, 'perk names on cards never break inside a word', br);
    // keyboard: open an item, focus moves in, Esc brings it back
    await p.focus('.card .nm[data-kb]'); const id = await p.evaluate(() => document.activeElement.closest('.card').dataset.id);
    await p.keyboard.press('Enter'); await p.waitForTimeout(400);
    let f = await p.evaluate(() => ({ open: document.querySelector('#drawer').classList.contains('open'), at: document.activeElement.id, l: document.querySelector('#drawer').getAttribute('aria-label') }));
    is(f.open && f.at === 'drawer' && /details$/.test(f.l), 'Enter on an item name opens its panel and moves focus there', f);
    await p.focus('#drawer .dsk[data-kb], #drawer .dintr[data-kb]'); await p.keyboard.press('Space'); await p.waitForTimeout(300);
    is(await p.evaluate(() => !!document.querySelector('#drawer .pdet')), 'Space on a perk opens its description', 0);
    await p.keyboard.press('Escape'); await p.waitForTimeout(400);
    f = await p.evaluate(() => [document.querySelector('#drawer').classList.contains('open'), document.activeElement.closest('.card')?.dataset.id]);
    is(!f[0] && f[1] === id, 'Esc closes it and focus returns to the item', f);
    // a sheet keeps Tab inside and gives focus back
    await p.focus('#bHelp'); await p.keyboard.press('Enter'); await p.waitForTimeout(200); let inside = true; for (let i = 0; i < 40; i++) { await p.keyboard.press(i % 9 ? 'Tab' : 'Shift+Tab'); inside = inside && await p.evaluate(() => document.querySelector('#modalBox').contains(document.activeElement)); }
    await p.keyboard.press('Escape'); f = await p.evaluate(() => document.activeElement.id); is(inside && f === 'bHelp', 'a sheet keeps Tab inside and returns focus when closed', [inside, f]);
    // messages
    await view(p, 'compare'); await p.waitForTimeout(200); await p.click('#cmpStart'); is(await p.evaluate(() => !document.querySelector('.view.open')), 'empty Compare has a button to the vault', 0);
    await view(p, 'clean'); await p.waitForTimeout(300); await p.evaluate(() => { const c = document.querySelector('#clKeep'); c.value = 20; c.dispatchEvent(new Event('change')); }); await p.waitForTimeout(200);
    let w = await p.evaluate(() => [document.querySelector('.cl-why')?.textContent, document.querySelector('#clStart').disabled]); is(/No group has more than 20/.test(w[0]) && w[1], 'Clean up says why there is nothing to review', w);
    await p.click('#clAll'); is(await p.evaluate(() => !document.querySelector('#clStart').disabled && !document.querySelector('.cl-why')), '"Show the groups anyway" lets you start', 0);
    await p.evaluate(() => document.querySelector('[data-opt=onlyNeeded]').click()); await p.fill('#clFilter', 'zzzznothing'); await p.waitForTimeout(700); w = await p.evaluate(() => document.querySelector('.cl-why')?.textContent); is(/Nothing matches your search/.test(w), 'Clean up blames the search when it matches nothing', w);
    await p.close();

    // protected by tags: a vault where every weapon is tagged keep
    const k = await open(1440, 900); await k.waitForSelector('#boot', { state: 'detached' }); await k.evaluate(() => document.getElementById('intro')?.remove());
    const rows = fs.readFileSync(fx[0], 'utf8').trimEnd().split('\n'); const kept = [rows[0], ...rows.slice(1).flatMap((l, i) => [0, 1].map(j => l.replace(/^("[^"]*"|[^,]*),(\d+),("?)(\d+)("?),[^,]*,/, (m, n, h) => `${n},${h},69175290001${String(i * 2 + j).padStart(8, '0')},keep,`)))].join('\n');
    await k.setInputFiles('#file', { name: 'destiny-weapon.csv', mimeType: 'text/csv', buffer: Buffer.from(kept) }); await k.waitForSelector('.card', { state: 'attached' }); await k.evaluate(() => document.querySelector('#modal.open [data-close]')?.click()); await view(k, 'clean'); await k.waitForTimeout(400);
    w = await k.evaluate(() => document.querySelector('.cl-why')?.textContent); is(/Your rules protect everything/.test(w) && /tagged favorite or keep/.test(w), 'Clean up names keep tags as the reason', w);
    await k.evaluate(() => { const c = document.querySelector('#clClear') || document.querySelector('[data-view=vault]'); c.click(); }); await k.close();

    // phone build
    const m = await open(390, 844); await load(m); await view(m, 'builds'); await m.waitForTimeout(300); await m.click('#bNew2'); await m.waitForTimeout(500);
    const mk = await m.evaluate(() => !!document.querySelector('.bjump')); if (!mk) { await m.evaluate(() => document.querySelector('#modal.open .btn.primary, #modal.open [data-cls]')?.click()); await m.waitForTimeout(400); }
    for (const [j, l] of [['bArm', 'Armor'], ['bStats', 'Stats'], ['bSub', 'Subclass']]) {
      await m.click(`.bjump [data-jump=${j}]`); await m.waitForTimeout(900);
      const r = await m.evaluate(x => { const n = document.querySelector('.bjump').getBoundingClientRect(), s = document.querySelector('#' + x).getBoundingClientRect(), v = document.querySelector('#builds'); return { bar: Math.round(n.top - v.getBoundingClientRect().top), top: Math.round(s.top - n.bottom), end: v.scrollTop + v.clientHeight >= v.scrollHeight - 2, on: document.querySelector('.bjump [aria-current]')?.textContent, h: n.height, wide: v.scrollWidth > v.clientWidth }; }, j);
      is(Math.abs(r.bar) <= 1 && (r.end || (r.top >= 0 && r.top < 40)) && r.on === l && r.h >= 44 && !r.wide, `phone build: "${l}" jumps to its section and is marked`, r);
    }
    is(await m.evaluate(() => { const t = document.querySelector('#say'); return t.getAttribute('aria-live') === 'polite'; }), 'messages have a live region', 0);
    await m.evaluate(() => document.querySelector('#bDup').click()); await m.waitForTimeout(250); w = await m.evaluate(() => [document.querySelector('#toast').textContent, document.querySelector('#say').textContent]); is(w[0] && w[0] === w[1], 'a pop-up message is announced', w);
    await m.close();
  } catch (e) { fail(e.message); }
  errs.length ? fail('page errors: ' + errs.join(' | ')) : ok('no page errors'); await b.close();
  console.log(fails.length ? `\naccess e2e: ${fails.length} failure(s)` : '\naccess e2e: all checks passed'); process.exit(fails.length ? 1 : 0);
})();
