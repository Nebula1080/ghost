// UI regression tests for the Ghost design (part of `npm run e2e`):
//  - a perk description opens under the clicked perk and closes on a second click (also after switching perks
//    and after rapid clicks), leaving nothing visible behind
//  - Clean up cards open the item panel
//  - every view's backdrop and every subclass art file is at least 1920px wide
//  - the theme picker switches and remembers the theme; the motion toggle is remembered
const { chromium } = require('playwright'); const fs = require('fs'), path = require('path');
const root = path.join(__dirname, '..');
const exe = process.env.CHROME_PATH || ['C:/Program Files/Google/Chrome/Application/chrome.exe', 'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe'].find(p => fs.existsSync(p));
const fx = ['sample-weapons.csv', 'sample-armor.csv'].map(f => path.join(__dirname, 'fixtures', f));
const fails = []; const ok = m => console.log('  ok  ', m); const fail = m => { fails.push(m); console.log('  FAIL', m); };
(async () => {
  const b = await chromium.launch({ ...(exe ? { executablePath: exe } : {}) });
  const pg = await b.newPage({ viewport: { width: 1440, height: 900 }, colorScheme: 'dark' });
  const errs = []; pg.on('pageerror', e => errs.push(e.message));
  await pg.goto('file://' + path.join(root, 'dist/index.html').split(path.sep).join('/'));
  await pg.waitForTimeout(400);
  await pg.click('#bLoad'); await pg.setInputFiles('#file', fx); await pg.waitForTimeout(1000);
  // perk toggle
  await (await pg.$$('#panes .card'))[0].click(); await pg.waitForTimeout(700);
  const st = () => pg.evaluate(() => { const d = document.querySelector('#pdet'); return { hidden: !d || d.hidden, on: document.querySelectorAll('#drawer .dsk.on,#drawer .dintr.on').length, h: d ? Math.round(d.getBoundingClientRect().height) : 0 }; });
  const cells = await pg.$$('#drawer .dcol .dsk');
  if (cells.length < 2) fail('perk cells missing'); else {
    await cells[0].click(); await pg.waitForTimeout(300); let s = await st(); s.hidden ? fail('first click did not open') : ok('perk opens');
    await cells[0].click(); await pg.waitForTimeout(300); s = await st(); (s.hidden && !s.on && !s.h) ? ok('second click closes it completely') : fail('close ' + JSON.stringify(s));
    await cells[1].click(); await cells[0].click(); await cells[0].click(); await pg.waitForTimeout(300); s = await st(); s.hidden ? ok('switch then close') : fail('switch then close ' + JSON.stringify(s));
    for (let i = 0; i < 6; i++) await cells[1].click({ delay: 5 }); await pg.waitForTimeout(300); s = await st(); (s.hidden && !s.on) ? ok('rapid clicks settle closed') : fail('rapid ' + JSON.stringify(s));
  }
  await pg.keyboard.press('Escape'); await pg.waitForTimeout(400);
  // clean up card -> item panel
  await pg.click('nav.views [data-view=clean]'); await pg.waitForTimeout(600);
  const start = await pg.$('#clStart:not([disabled])'); if (start) { await start.click(); await pg.waitForTimeout(500); }
  const tile = await pg.$('#clean .tile .tn');
  if (!tile) fail('no clean up tiles'); else { await tile.click(); await pg.waitForTimeout(700); (await pg.$('#drawer.open')) ? ok('clean up card opens the item panel') : fail('clean up card did not open the item panel'); await pg.keyboard.press('Escape'); await pg.waitForTimeout(300); }
  // themes + motion persist
  await pg.click('nav.views [data-view=vault]'); await pg.waitForTimeout(300);
  await pg.click('.rail-foot [data-world=gilded]'); await pg.click('#bMotion'); await pg.reload(); await pg.waitForTimeout(600);
  const ui = await pg.evaluate(() => ({ t: document.documentElement.dataset.theme, m: document.documentElement.dataset.motion }));
  (ui.t === 'gilded' && ui.m === 'off') ? ok('theme and motion remembered') : fail('theme/motion ' + JSON.stringify(ui));
  // item rows: armor shows slot, archetype, total and tertiary; item icon is Bungie's (sprite), not a perk icon
  await pg.evaluate(() => { const q = document.querySelector('#panes .qin'); q.value = 'is:armor'; q.dispatchEvent(new Event('input')); }); await pg.waitForTimeout(600);
  const armor = await pg.evaluate(() => { const c = document.querySelector('#panes .pane .card'); return c ? c.querySelector('.sub').textContent : ''; });
  (/Total/.test(armor) && /Tertiary/.test(armor)) ? ok('armor row shows total and tertiary') : fail('armor row: ' + armor);
  const sprite = await pg.evaluate(() => !!document.querySelector('#panes .card .itm .ispr'));
  sprite ? ok('item icon comes from the bundled Bungie item sprites') : fail('item icon is not the Bungie item icon');
  // pane menu: clicking the drawn dots opens it
  await pg.click('#panes .pane .menu [data-act=menu] svg', { force: true }); await pg.waitForTimeout(150);
  (await pg.$('#panes .pane .menu.open')) ? ok('pane menu opens from its icon') : fail('pane menu did not open');
  // a newly opened item panel starts at the top with its dropdowns closed, even after scrolling the previous one
  await pg.evaluate(() => document.querySelectorAll('.menu.open').forEach(m => m.classList.remove('open')));
  const cards = await pg.$$('#panes .card');
  await cards[0].click(); await pg.waitForTimeout(700);
  await pg.evaluate(() => { const t = document.querySelector('#drawer details.tri'); if (t) t.open = true; const s = document.querySelector('#drawer .d-body'); if (s) s.scrollTop = 400; });
  await pg.waitForTimeout(200);
  await pg.evaluate(() => document.querySelector('#dClose').click()); await pg.waitForTimeout(400);
  await (await pg.$$('#panes .card'))[1].click(); await pg.waitForTimeout(700);
  const fresh = await pg.evaluate(() => ({ top: document.querySelector('#drawer .d-body')?.scrollTop ?? 0, tri: !!document.querySelector('#drawer details.tri[open]') }));
  fresh.top === 0 && !fresh.tri ? ok('a new item panel opens at the top with dropdowns closed') : fail('item panel kept the old scroll or dropdown ' + JSON.stringify(fresh));
  await pg.evaluate(() => document.querySelector('#dClose').click()); await pg.waitForTimeout(300);
  await b.close();
  // item panel with reduced motion (animations off): it must still be visible
  for (const rm of ['reduce', 'no-preference']) {
    const b2 = await chromium.launch({ ...(exe ? { executablePath: exe } : {}) });
    const p2 = await b2.newPage({ viewport: { width: 1440, height: 900 }, reducedMotion: rm });
    await p2.goto('file://' + path.join(root, 'dist/index.html').split(path.sep).join('/')); await p2.waitForTimeout(400);
    await p2.click('#bLoad'); await p2.setInputFiles('#file', fx); await p2.waitForTimeout(900);
    await (await p2.$$('#panes .card'))[0].click(); await p2.waitForTimeout(800);
    const v = await p2.evaluate(() => { const d = document.querySelector('#drawer'); const r = d.getBoundingClientRect(); const cs = getComputedStyle(d); return cs.visibility === 'visible' && cs.clipPath.startsWith('inset(0') && r.width > 300; });
    v ? ok(`item panel visible (${rm} motion)`) : fail(`item panel invisible (${rm} motion)`);
    await b2.close();
  }
  // phone: scrolling a list down collapses the header chrome, scrolling up restores it; the pane menu fits on screen
  {
    const b3 = await chromium.launch({ ...(exe ? { executablePath: exe } : {}) });
    const p3 = await b3.newPage({ viewport: { width: 390, height: 667 }, isMobile: true, hasTouch: true });
    const e3 = []; p3.on('pageerror', e => e3.push(e.message));
    await p3.goto('file://' + path.join(root, 'dist/index.html').split(path.sep).join('/')); await p3.waitForTimeout(400);
    await p3.evaluate(() => document.getElementById('intro')?.remove());
    await p3.setInputFiles('#file', fx); await p3.waitForTimeout(900);
    // phones: each search scrolls its own list, the header never changes size, search cards sit above it
    await p3.evaluate(() => { const p = document.querySelector('.pane:not([inert])'); window.__pb = p.querySelector('.pane-body'); const f = document.createElement('div'); f.style.height = '3000px'; window.__pb.appendChild(f); });
    const sc0 = await p3.evaluate(() => ({ list: window.__pb.scrollHeight > window.__pb.clientHeight + 1000, h: document.querySelector('header').offsetHeight, chip: Math.round(document.querySelector('#paneChips .pchip').getBoundingClientRect().height), room: window.__pb.clientHeight }));
    sc0.list && sc0.chip >= 44 && sc0.room > 667 * 0.5 ? ok(`phone: the list scrolls in ${sc0.room}px of 667px under full search cards`) : fail('phone: vault layout ' + JSON.stringify(sc0));
    await p3.evaluate(() => window.__pb.scrollBy(0, 600)); await p3.waitForTimeout(300);
    (await p3.evaluate(() => document.querySelector('header').offsetHeight)) === sc0.h && (await p3.evaluate(() => window.__pb.scrollTop)) > 500 ? ok('phone: the header stays the same while scrolling') : fail('phone: header or scroll');
    // side by side searches: nothing moves by itself; a swipe (real touch events) goes to the next one and back
    const x0 = () => p3.evaluate(() => document.querySelector('#panes').style.transform), a0 = await x0(); await p3.waitForTimeout(500); a0 === await x0() ? ok('phone: the searches stay still') : fail('phone: searches moved by themselves');
    const cdp = await p3.context().newCDPSession(p3), swipe = async (x, to) => { await cdp.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [{ x, y: 400 }] }); for (let i = 1; i <= 6; i++) await cdp.send('Input.dispatchTouchEvent', { type: 'touchMove', touchPoints: [{ x: x + (to - x) * i / 6, y: 400 }] }); await cdp.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] }); await p3.waitForTimeout(500); };
    const at = () => p3.evaluate(() => [...document.querySelectorAll('#panes .pane')].findIndex(x => !x.inert)); const i0 = await at(); await swipe(330, 60); const i1 = await at(); await swipe(60, 330); const i2 = await at();
    i1 === i0 + 1 && i2 === i0 ? ok('phone: a swipe goes to the next search and back') : fail('phone: swipe ' + [i0, i1, i2]);
    // the ⋯ of a search card opens its actions as a sheet that fits
    await p3.click('#paneChips .pmore'); await p3.waitForTimeout(300);
    const m = await p3.evaluate(() => { const b = document.querySelector('#modalBox'), r = b.getBoundingClientRect(); b.scrollTop = 1e5; return { n: b.querySelectorAll('[data-pa]').length, bottom: Math.round(innerHeight - r.bottom), last: [...b.querySelectorAll('[data-pa]')].pop().getBoundingClientRect().bottom <= innerHeight }; });
    m.n >= 6 && m.bottom === 0 && m.last ? ok('phone: a search’s actions open as a sheet') : fail('phone: search sheet ' + JSON.stringify(m)); await p3.keyboard.press('Escape'); await p3.waitForTimeout(200);
    // each search has its colour (card, matched text), and an item in several searches shows a dot per other search
    await p3.evaluate(() => localStorage.setItem('vs:panes', JSON.stringify([['Weapons', 'is:weapon rating>=1'], ['Legendary', 'is:weapon is:legendary']].map(([title, q], i) => ({ id: 'c' + i, title, q, sort: 'rating', dir: 'desc', group: '' })))));
    await p3.reload(); await p3.waitForTimeout(1500); await p3.evaluate(() => document.getElementById('intro')?.remove());
    const col = await p3.evaluate(() => { const c = document.querySelectorAll('.pcard'), row = document.querySelector('.pane .card.vrow:has(.others)'), dot = row?.querySelector('.others i'); return { a: getComputedStyle(c[0]).borderTopColor, b: getComputedStyle(c[1]).borderTopColor, dot: dot && getComputedStyle(dot).backgroundColor, w: dot?.offsetWidth, l: row?.querySelector('.others').getAttribute('aria-label'), hit: !!row?.querySelector('.rate.hit') }; });
    col.a !== col.b && col.dot === col.b && col.w >= 8 && col.l === 'Also in Legendary' && col.hit ? ok('phone: searches keep their colours and shared items show a dot') : fail('phone: search colours ' + JSON.stringify(col));
    // a match is lit like on a PC (tint and line), a matched perk shows its icon with only the name lit, and a match the row doesn't show gets its own chip
    const lit = await p3.evaluate(() => { const r = document.querySelector('.rate.hit'), c = document.querySelectorAll('.pane')[1].querySelector('.pwhy .hit'); return { bg: getComputedStyle(r).backgroundImage, line: getComputedStyle(r).boxShadow, chip: c?.textContent }; });
    /gradient/.test(lit.bg) && lit.line !== 'none' && lit.chip === 'Legendary' ? ok('phone: matches are lit with a tint and a line') : fail('phone: match highlight ' + JSON.stringify(lit));
    await p3.evaluate(() => { const q = document.querySelector('.pane .qin'); q.value = 'perk:frenzy'; q.dispatchEvent(new Event('input', { bubbles: true })); }); await p3.waitForTimeout(500);
    const bx = await p3.evaluate(() => { const c = document.querySelector('.pane .pwhy .pkh'); return c && { icon: !!c.querySelector('.ic'), b: getComputedStyle(c).borderTopWidth, name: getComputedStyle(c.querySelector('.hit')).backgroundImage, bg: getComputedStyle(c).backgroundColor, over: [...document.querySelector('.pane').querySelectorAll('.pwhy>span')].some(x => x.getBoundingClientRect().right > innerWidth) }; });
    bx?.icon && bx.b === '0px' && bx.bg === 'rgba(0, 0, 0, 0)' && /gradient/.test(bx.name) && !bx.over ? ok('phone: a matched perk shows its icon with only the name lit') : fail('phone: matched perk ' + JSON.stringify(bx));
    await p3.evaluate(() => { const q = document.querySelector('.pane .qin'); q.value = 'is:weapon rating>=1'; q.dispatchEvent(new Event('input', { bubbles: true })); }); await p3.waitForTimeout(500);
    await p3.locator('.pane .card.vrow:has(.others) .nm>span').first().click(); await p3.waitForTimeout(400); await p3.locator('.phalso [data-topane]').first().click(); await p3.waitForTimeout(400);
    (await p3.evaluate(() => document.querySelector('.pcard.on b').textContent)) === 'Legendary' && !(await p3.$('#drawer.open')) ? ok('phone: “Also in” in the item panel goes to that search') : fail('phone: “Also in” did not open the search');
    // item panel: tall single scroll area, tags pinned at the foot, pull down from the top closes it
    await p3.evaluate(() => document.querySelector('.pane:not([inert]) .card').click()); await p3.waitForTimeout(600);
    const dr = await p3.evaluate(() => { const r = document.querySelector('#drawer .mtags').getBoundingClientRect(); return { sc: document.querySelector('#drawer .d-scroll').clientHeight, vh: innerHeight, tags: r.bottom <= innerHeight + 1 && r.height > 40 }; });
    dr.sc > dr.vh * 0.6 && dr.tags ? ok(`phone: item panel scrolls in ${dr.sc}px of ${dr.vh}px, tag buttons at the foot`) : fail('phone: item panel ' + JSON.stringify(dr));
    const pulled = await p3.evaluate(() => new Promise(res => {
      const el = document.querySelector('#drawer .grab'), r = el.getBoundingClientRect(), x = r.left + 40, y = r.top + 8;
      const T = yy => new Touch({ identifier: 1, target: el, clientX: x, clientY: yy });
      el.dispatchEvent(new TouchEvent('touchstart', { touches: [T(y)], changedTouches: [T(y)], bubbles: true, cancelable: true }));
      let i = 0; const step = () => { i++; const yy = y + 20 * i; el.dispatchEvent(new TouchEvent('touchmove', { touches: [T(yy)], changedTouches: [T(yy)], bubbles: true, cancelable: true }));
        if (i < 10) setTimeout(step, 20); else { el.dispatchEvent(new TouchEvent('touchend', { touches: [], changedTouches: [T(yy)], bubbles: true, cancelable: true })); setTimeout(() => res(!document.querySelector('#drawer').classList.contains('open')), 400); } };
      setTimeout(step, 20);
    }));
    pulled ? ok('phone: pulling the item panel down closes it') : fail('phone: pulling the item panel down did not close it');
    // ⋯ menu: tapping a theme or the motion switch updates the menu's own copies
    await p3.click('#bMenu'); await p3.waitForTimeout(300);
    const mv = await p3.evaluate(() => {
      const m = document.querySelector('#modal'), pick = [...m.querySelectorAll('.wpick [data-world]')].find(b => b.getAttribute('aria-pressed') !== 'true');
      const want = pick.dataset.world; pick.click();
      const sel = m.querySelector('.wpick [aria-pressed=true]')?.dataset.world;
      const mt = m.querySelector('[data-motion-toggle]'), before = mt.textContent; mt.click();
      return { themeOk: sel === want, motionOk: mt.textContent !== before && mt.getAttribute('aria-pressed') === String(mt.textContent === 'Motion on') };
    });
    mv.themeOk && mv.motionOk ? ok('phone: ⋯ menu shows the chosen theme and motion setting') : fail('phone: ⋯ menu selection not shown ' + JSON.stringify(mv));
    await p3.evaluate(() => document.querySelector('#modal [data-close]')?.click());
    e3.length ? fail('phone page errors: ' + e3.join(' | ')) : ok('phone: no page errors');
    await b3.close();
  }
  // landscape phone (desktop layout, short screen): item panel, Subclasses and Compare keep real scroll space
  {
    const b4 = await chromium.launch({ ...(exe ? { executablePath: exe } : {}) });
    const p4 = await b4.newPage({ viewport: { width: 844, height: 340 }, hasTouch: true });
    const e4 = []; p4.on('pageerror', e => e4.push(e.message));
    await p4.goto('file://' + path.join(root, 'dist/index.html').split(path.sep).join('/')); await p4.waitForTimeout(400);
    await p4.evaluate(() => document.getElementById('intro')?.remove());
    await p4.setInputFiles('#file', fx); await p4.waitForTimeout(900);
    await p4.evaluate(() => document.querySelector('#panes .card').click()); await p4.waitForTimeout(700);
    const dh = await p4.evaluate(() => document.querySelector('#drawer .d-scroll').clientHeight);
    dh > 340 * 0.6 ? ok(`landscape: item panel scrolls in ${dh}px of 340px`) : fail(`landscape: item panel scroll area only ${dh}px`);
    const tri = await p4.evaluate(() => { const s = document.querySelector('#drawer .tri>summary'); return getComputedStyle(s, '::before').content === 'none' && parseFloat(getComputedStyle(s, '::after').width) < 20; });
    tri ? ok('Find & compare title shows a chevron, no rule line') : fail('Find & compare title still draws a rule line');
    await p4.evaluate(() => document.querySelector('#dClose').click()); await p4.waitForTimeout(300);
    await p4.evaluate(() => document.querySelector('nav.views [data-view=subv]').click()); await p4.waitForTimeout(700);
    const sv = await p4.evaluate(() => { const v = document.querySelector('#subv'); v.scrollTop = 300; return v.scrollTop; });
    sv > 200 ? ok('landscape: Subclasses scrolls as one page') : fail('landscape: Subclasses view does not scroll');
    e4.length ? fail('landscape page errors: ' + e4.join(' | ')) : ok('landscape: no page errors');
    await b4.close();
  }
  // art resolution (backdrops must be high resolution)
  const sizeOf = f => { const b = fs.readFileSync(f); if (b.toString('ascii', 12, 16) === 'VP8X') return 1 + b.readUIntLE(24, 3); if (b.toString('ascii', 12, 16) === 'VP8 ') return b.readUInt16LE(26) & 0x3fff; if (b.toString('ascii', 12, 16) === 'VP8L') return 1 + (b.readUInt32LE(21) & 0x3fff); return 0; };
  const small = fs.readdirSync(path.join(root, 'data/art')).filter(f => f.endsWith('.webp')).map(f => [f, sizeOf(path.join(root, 'data/art', f))]).filter(([, w]) => w < 1920);
  small.length ? fail('low-resolution art: ' + small.map(x => x.join(' ')).join(', ')) : ok('all backdrop and subclass art is at least 1920px wide');
  errs.length ? fail('page errors: ' + errs.join(' | ')) : ok('no page errors');
  console.log(fails.length ? `\nui e2e: ${fails.length} failure(s)` : '\nui e2e: all checks passed');
  process.exit(fails.length ? 1 : 0);
})();
