// Visual integrity test (part of `npm run e2e`): walks every view, sheet and panel on desktop and phone and fails on
//  - open boxes: an element that draws three of its four borders
//  - missing lines: a box whose style draws a border on a side but the rendered pixels show no line there
//    (collapsed table borders, overlaps, a neighbour painting over it)
//  - clipped boxes: a bordered box cut off by an ancestor that hides overflow (not a scroll area)
//  - stretched controls: a bordered row of buttons whose box runs far past its buttons
//  - horizontal overflow of the page
// Elements marked data-vok="reason" are allowed an intentional open side.
const { chromium } = require('playwright'); const PB = require('./phone-builds'); const fs = require('fs'), path = require('path'), zlib = require('zlib');
const root = path.join(__dirname, '..');
const exe = process.env.CHROME_PATH || ['C:/Program Files/Google/Chrome/Application/chrome.exe', 'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe'].find(p => fs.existsSync(p));
const fx = ['sample-weapons.csv', 'sample-armor.csv'].map(f => path.join(__dirname, 'fixtures', f));
const fails = []; const ok = m => console.log('  ok  ', m); const fail = m => { fails.push(m); console.log('  FAIL', m); };

// minimal PNG decoder for Chrome screenshots (8-bit RGB / RGBA, not interlaced)
function png(buf) {
  let o = 8, w = 0, h = 0, ct = 0; const idat = [];
  while (o < buf.length) { const n = buf.readUInt32BE(o), t = buf.toString('ascii', o + 4, o + 8), d = buf.subarray(o + 8, o + 8 + n);
    if (t === 'IHDR') { w = d.readUInt32BE(0); h = d.readUInt32BE(4); ct = d[9]; } else if (t === 'IDAT') idat.push(d); o += 12 + n; }
  const bpp = ct === 6 ? 4 : 3, raw = zlib.inflateSync(Buffer.concat(idat)), px = Buffer.alloc(w * h * bpp), st = w * bpp;
  for (let y = 0; y < h; y++) { const f = raw[y * (st + 1)], s = y * (st + 1) + 1;
    for (let x = 0; x < st; x++) { const a = x >= bpp ? px[y * st + x - bpp] : 0, b = y ? px[(y - 1) * st + x] : 0, c = x >= bpp && y ? px[(y - 1) * st + x - bpp] : 0; let v = raw[s + x];
      if (f === 1) v += a; else if (f === 2) v += b; else if (f === 3) v += (a + b) >> 1; else if (f === 4) { const p = a + b - c, pa = Math.abs(p - a), pb = Math.abs(p - b), pc = Math.abs(p - c); v += pa <= pb && pa <= pc ? a : pb <= pc ? b : c; }
      px[y * st + x] = v & 255; } }
  return { w, h, at: (x, y) => { x = Math.max(0, Math.min(w - 1, Math.round(x))); y = Math.max(0, Math.min(h - 1, Math.round(y))); const i = (y * w + x) * bpp; return [px[i], px[i + 1], px[i + 2]]; } };
}
const lum = c => 0.2126 * c[0] + 0.7152 * c[1] + 0.0722 * c[2];

// in the page: every visible bordered box in view, with the checks that need the DOM
function scan() {
  const out = { open: [], clip: [], stretch: [], boxes: [], over: document.documentElement.scrollWidth - innerWidth };
  const vis = c => { const m = c.match(/[\d.]+/g); return m && (m.length < 4 || +m[3] > 0.05); };
  const name = e => (e.id ? '#' + e.id : e.tagName.toLowerCase()) + (typeof e.className === 'string' && e.className.trim() ? '.' + e.className.trim().split(/\s+/).slice(0, 2).join('.') : '') + (e.innerText ? ' "' + e.innerText.trim().slice(0, 24).replace(/\s+/g, ' ') + '"' : '');
  const where = e => { const p = []; for (let x = e.parentElement; x && p.length < 2; x = x.parentElement) if (x.id) p.push('#' + x.id); return p.reverse().join(' ') + ' ' + name(e); };
  for (const e of document.querySelectorAll('body *')) {
    const r = e.getBoundingClientRect(); if (r.width < 8 || r.height < 8 || r.bottom < 0 || r.top > innerHeight || r.right < 0 || r.left > innerWidth) continue;
    const cs = getComputedStyle(e); if (cs.visibility === 'hidden' || +cs.opacity === 0) continue;
    if (e.closest('[data-vok],svg,#tip,#intro,.sr')) continue;
    let faded = false; for (let a = e.parentElement; a; a = a.parentElement) { const m = getComputedStyle(a); if ((m.maskImage && m.maskImage !== 'none') || (m.webkitMaskImage && m.webkitMaskImage !== 'none')) { faded = true; break; } }
    // hidden behind a fixed overlay (modal, item panel): the element on top at its centre must be it or inside it
    const top = document.elementFromPoint(Math.min(innerWidth - 1, Math.max(0, r.left + r.width / 2)), Math.min(innerHeight - 1, Math.max(0, r.top + r.height / 2)));
    if (!top || !(e === top || e.contains(top) || top.contains(e))) continue;
    const S = ['Top', 'Right', 'Bottom', 'Left'].map(s => parseFloat(cs['border' + s + 'Width']) > 0 && !/none|hidden/.test(cs['border' + s + 'Style']) && vis(cs['border' + s + 'Color']));
    const n = S.filter(Boolean).length, cell = /^T[DH]$/.test(e.tagName) && getComputedStyle(e.closest('table')).borderCollapse === 'collapse';
    // three sides drawn is an open box, unless the missing side sits on a bordered parent's edge (a segment in a control)
    if (n === 3 && !cell && cs.display !== 'inline') { const i = S.indexOf(false), p = e.parentElement, pc = p && getComputedStyle(p), q = p && p.getBoundingClientRect(), side = ['Top', 'Right', 'Bottom', 'Left'][i];
      const flush = p && parseFloat(pc['border' + side + 'Width']) > 0 && vis(pc['border' + side + 'Color']) && Math.abs([r.top - q.top, q.right - r.right, q.bottom - r.bottom, r.left - q.left][i] - parseFloat(pc['border' + side + 'Width'])) < 1.5;
      if (!flush) out.open.push(where(e) + ' (no ' + side.toLowerCase() + ' border)'); }
    if (cell && !n) { const row = e.parentElement, i = [...row.children].indexOf(e), nx = row.children[i + 1], dn = row.parentElement.rows?.[row.sectionRowIndex + 1]?.children[i] || row.closest('table').tBodies[0]?.rows[0]?.children[i];
      const drawn = x => x && ['Top', 'Left'].some(s => parseFloat(getComputedStyle(x)['border' + s + 'Width']) > 0 && vis(getComputedStyle(x)['border' + s + 'Color']));
      if (drawn(nx) && dn && dn !== e && drawn(dn)) out.open.push(where(e) + ' (open corner cell)'); }
    if ((n === 4 || (cell && n)) && cs.display !== 'inline') {
      // sample points per drawn side, kept only where the box itself is what the page shows just inside that edge
      const bw = ['Top', 'Right', 'Bottom', 'Left'].map(s => parseFloat(cs['border' + s + 'Width'])), pts = [[], [], [], []];
      for (let i = 0; i < 4; i++) if (S[i] && !faded && cs['border' + ['Top', 'Right', 'Bottom', 'Left'][i] + 'Style'] === 'solid') for (let k = 1; k <= 5; k++) { const h = i % 2 === 0, x = h ? r.left + r.width * k / 6 : (i === 1 ? r.right - bw[i] / 2 : r.left + bw[i] / 2), y = h ? (i === 0 ? r.top + bw[i] / 2 : r.bottom - bw[i] / 2) : r.top + r.height * k / 6;
        const ix = x + (i === 1 ? -bw[i] - 3 : i === 3 ? bw[i] + 3 : 0), iy = y + (i === 0 ? bw[i] + 3 : i === 2 ? -bw[i] - 3 : 0);
        if (x < 1 || y < 1 || x > innerWidth - 2 || y > innerHeight - 2) continue; const at = document.elementFromPoint(ix, iy), on = document.elementFromPoint(x, y);
        if (at && (at === e || e.contains(at)) && on && (on === e || e.contains(on) || on.contains(e))) pts[i].push([x, y, ix, iy, x + (i === 1 ? 4 : i === 3 ? -4 : 0), y + (i === 0 ? -4 : i === 2 ? 4 : 0)]); }
      out.boxes.push({ w: where(e), pts, cell });
      // the Cut Edge Rule: a box cut sideways by anything, or cut at the top / bottom by a scroll area, needs that edge to be
      // a drawn line of the cutting box (a frame) or a fade (mask); a list that runs on under a fixed bar is fine
      for (let a = e.parentElement; a && a !== document.body; a = a.parentElement) { const ac = getComputedStyle(a); if (ac.overflowX === 'visible' && ac.overflowY === 'visible') continue;
        const q = a.getBoundingClientRect(), fade = ac.maskImage !== 'none' || ac.webkitMaskImage && ac.webkitMaskImage !== 'none', line = s => parseFloat(ac['border' + s + 'Width']) > 0 && vis(ac['border' + s + 'Color']);
        const cutX = !/x|both/.test(ac.scrollSnapType) && ((r.left < q.left - 1 && !line('Left')) || (r.right > q.right + 1 && !line('Right'))), scrollY = /auto|scroll/.test(ac.overflowY);
        const cutY = scrollY && q.height < 0.6 * innerHeight && ((r.top < q.top - 1 && !line('Top')) || (r.bottom > q.bottom + 1 && !line('Bottom')));
        if ((cutX || cutY) && !fade) { out.clip.push(where(e) + ' cut by ' + name(a)); break; }
        if (r.left < q.left - 1 || r.right > q.right + 1 || r.top < q.top - 1 || r.bottom > q.bottom + 1) break; }
      if (/flex/.test(cs.display) && e.querySelectorAll(':scope>button').length >= 2) { let lo = 1e9, hi = -1e9; for (const c of e.children) { const k = c.getBoundingClientRect(); lo = Math.min(lo, k.left); hi = Math.max(hi, k.right); }
        if (hi - lo < 0.75 * (r.width - 4)) out.stretch.push(where(e) + ` (buttons ${Math.round(hi - lo)} of ${Math.round(r.width)}px)`); }
    }
  }
  return out;
}

async function check(pg, label) {
  await pg.waitForTimeout(350);
  const shot = await pg.screenshot({ type: 'png' }); if (process.env.VSHOT) fs.writeFileSync(path.join(process.env.VSHOT, label.replace(/\W+/g, '-') + '.png'), shot);
  const d = await pg.evaluate(scan), img = png(shot), dpr = img.w / (await pg.evaluate(() => innerWidth));
  const miss = [];
  for (const b of d.boxes) for (let i = 0; i < 4; i++) { const P = b.pts[i]; if (P.length < 3) continue; let hit = 0;
    // the edge line differs from the box just inside it or from the page just outside it
    for (const [x, y, ix, iy, ox, oy] of P) { const edge = Math.max(...(b.cell ? [-1.5, -1, -0.5, 0, 0.5, 1, 1.5] : [-0.5, 0, 0.5]).map(j => lum(img.at((x + (i % 2 ? j : 0)) * dpr, (y + (i % 2 ? 0 : j)) * dpr)))), inn = lum(img.at(ix * dpr, iy * dpr)), outv = lum(img.at(ox * dpr, oy * dpr));
      if (Math.abs(edge - inn) > 5 || Math.abs(edge - outv) > 5) hit++; }
    if (hit / P.length < 0.4) miss.push(b.w + ' (' + ['top', 'right', 'bottom', 'left'][i] + ' line not drawn)'); }
  const all = [...d.open.map(x => 'open box: ' + x), ...miss.map(x => 'missing line: ' + x), ...d.clip.map(x => 'clipped: ' + x), ...d.stretch.map(x => 'stretched: ' + x), ...(d.over > 0 ? ['page overflows by ' + d.over + 'px'] : [])];
  const uniq = [...new Set(all)];
  uniq.length ? fail(label + '\n      ' + uniq.slice(0, 25).join('\n      ') + (uniq.length > 25 ? `\n      … ${uniq.length - 25} more` : '')) : ok(label + ` (${d.boxes.length} boxes)`);
}

async function walk(b, tag, vp, opt) {
  const pg = await b.newPage({ viewport: vp, colorScheme: 'dark', ...opt }); const errs = []; pg.on('pageerror', e => errs.push(e.message));
  await pg.goto('file://' + path.join(root, 'dist/index.html').split(path.sep).join('/')); await pg.evaluate(() => document.getElementById('intro')?.remove());
  await pg.setInputFiles('#file', fx); await pg.waitForTimeout(1200);
  const phone = vp.width <= 760, esc = async () => { await pg.keyboard.press('Escape'); await pg.waitForTimeout(300); };
  const click = async s => { const e = pg.locator(s).first(); if (await e.count() && await e.isVisible()) { await e.click(); await pg.waitForTimeout(400); return true; } return false; };
  await check(pg, tag + ' vault');
  await (await pg.$$('#panes .card'))[0].click(); await pg.waitForTimeout(800); await check(pg, tag + ' item panel');
  await esc();
  if (phone) { await click('#bMenu'); await check(pg, tag + ' menu'); await esc(); }
  else { for (const [s, l] of [['#bProf', 'profiles'], ['#bAbout', 'about'], ['#bHelp', 'help'], ['#bLoad', 'load dialog'], ['#bExport', 'export']]) if (await click(s)) { await check(pg, tag + ' ' + l); await esc(); } }
  await click('nav.views [data-view=clean]'); await check(pg, tag + ' clean up setup');
  if (await click('#clStart:not([disabled])')) await check(pg, tag + ' clean up groups');
  await click('nav.views [data-view=compare]'); await check(pg, tag + ' compare');
  await click('nav.views [data-view=subv]'); await pg.waitForTimeout(400);
  for (const t of ['kit', 'kw', 'ex', 'wp', 'arm', 'art']) if (await click(`#subv [data-svtab=${t}]`)) { await pg.waitForTimeout(400); await check(pg, tag + ' subclasses ' + t); }
  await click('nav.views [data-view=builds]'); await check(pg, tag + ' builds list');
  await click('#bNew2'); if (phone) { await click('#bSetup'); await check(pg, tag + ' build setup'); await esc(); } await PB.setup(pg, { cls: 'titan', el: 'solar' }); await check(pg, tag + ' new build');
  await click('#builds [data-sub=super]'); await check(pg, tag + ' super picker'); await pg.locator('#plist .prow').first().click(); await pg.waitForTimeout(300);
  for (const s of ['grenade', 'melee', 'classAbility']) if (await click(`#builds [data-sub=${s}]`)) { await pg.locator('#plist .prow').first().click(); await pg.waitForTimeout(300); }
  if (await click('#builds [data-w=energy]')) { await check(pg, tag + ' weapon picker'); const q = pg.locator('#modal input[type=search], #modal input').first(); if (await q.count()) { await q.fill('shotgun'); await check(pg, tag + ' weapon picker search');
      // a weapon type typed as plain words means that type, also when it belongs to another slot
      const shown = async t => { await q.fill(t); await pg.waitForTimeout(250); return pg.$$eval('#plist .prow:not([hidden]) b', x => x.map(e => e.innerText)); };
      const smg = await shown('submachine gun'), lfr = await shown('linear fusion rifles');
      smg.length === 1 && /Funnelweb/.test(smg[0]) && !lfr.length ? ok(tag + ' picker reads weapon types') : fail(tag + ' picker types ' + JSON.stringify([smg, lfr]));  await q.fill(''); await pg.waitForTimeout(250); } await pg.locator('#plist .prow').first().click(); await pg.waitForTimeout(400); }
  await PB.setup(pg, { role: 'boss' }); await check(pg, tag + ' build with purpose');
  if (phone) { for (const [q, l] of [['[data-open^="w|"]', 'weapon in a build'], ['[data-sec=a]', 'section menu'], ['#hMore', 'build menu']]) if (await click('#builds ' + q) || await click(q)) { await pg.waitForTimeout(400); await check(pg, tag + ' ' + l); await esc(); } else fail(tag + ' ' + l + ' did not open');
    await PB.tab(pg, 's'); await check(pg, tag + ' build stats'); await PB.tab(pg, 'p'); }
  if (await pg.$('#bJobs:not([open])')) await click('#bJobs>summary'); await pg.locator('#bRole').scrollIntoViewIfNeeded().catch(() => {}); await check(pg, tag + ' boss grid and jobs');
  if (phone) { await check(pg, tag + ' how it plays'); await PB.tab(pg, 'b'); }
  if (await click('#bFill')) { await pg.waitForSelector('#fUse', { timeout: 30000 }); await check(pg, tag + ' finish build sheet'); await esc(); }
  if (await click('#bArt')) { await check(pg, tag + ' artifact sheet'); await esc(); }
  if (await click('#bOpt, #builds button:has-text("Find armor")')) { await check(pg, tag + ' armor finder'); await esc(); }
  if (await click('#bSynBtn')) { await check(pg, tag + ' synergies'); await esc(); }
  if (phone) { await click('#bMenu'); await check(pg, tag + ' builds as cards'); await click('#bMenu'); await click('#mRatings'); } else await click('#bRatings'); await check(pg, tag + ' perk ratings');
  errs.length ? fail(tag + ' page errors: ' + errs.slice(0, 3).join(' | ')) : ok(tag + ' no page errors');
  await pg.close();
}

(async () => {
  const b = await chromium.launch({ ...(exe ? { executablePath: exe } : {}) });
  await Promise.all([walk(b, 'desktop', { width: 1440, height: 900 }, {}), walk(b, 'phone', { width: 390, height: 844 }, { isMobile: true, hasTouch: true })]);
  await b.close();
  console.log(fails.length ? `\n${fails.length} visual check(s) failed` : '\nall visual checks passed'); process.exit(fails.length ? 1 : 0);
})();
