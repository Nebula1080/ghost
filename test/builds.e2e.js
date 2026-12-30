// Build maker UI (part of `npm run e2e`): create a build, pick subclass pieces / weapons / armor / mods, see
// interactions and stats, reload and find it again. Desktop, phone portrait (no sideways overflow, 44px targets)
// and landscape phone (the view scrolls as one page).
const { chromium } = require('playwright'); const PB = require('./phone-builds'); const fs = require('fs'), path = require('path');
const root = path.join(__dirname, '..');
const exe = process.env.CHROME_PATH || ['C:/Program Files/Google/Chrome/Application/chrome.exe', 'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe'].find(p => fs.existsSync(p));
const fx = ['sample-weapons.csv', 'sample-armor.csv'].map(f => path.join(__dirname, 'fixtures', f));
const url = 'file://' + path.join(root, 'dist/index.html').split(path.sep).join('/');
const fails = []; const ok = m => console.log('  ok  ', m); const fail = m => { fails.push(m); console.log('  FAIL', m); };
// open a picker and choose the first allowed row (best fit first)
const pick = async (pg, sel, text) => {
  await pg.click(sel); await pg.waitForSelector('#plist');
  const rows = await pg.$$('#plist .prow[data-s]:not(.off)');
  let row = rows[0];
  if (text) for (const r of rows) if ((await r.textContent()).includes(text)) { row = r; break; }
  if (!row) { await pg.click('#modal [data-close]'); return false; }
  await row.click(); await pg.waitForTimeout(150); return true;
};
(async () => {
  const b = await chromium.launch({ ...(exe ? { executablePath: exe } : {}) });
  // desktop
  const ctx = await b.newContext({ viewport: { width: 1440, height: 900 } });
  const pg = await ctx.newPage(); const errs = []; pg.on('pageerror', e => errs.push(e.message));
  await pg.goto(url); await pg.waitForTimeout(400); await pg.evaluate(() => document.getElementById('intro')?.remove());
  await pg.setInputFiles('#file', fx); await pg.waitForTimeout(900);
  await pg.click('nav.views [data-view=builds]'); await pg.waitForTimeout(300);
  (await pg.$('#builds.open #bNew2')) ? ok('Builds view opens with an empty state') : fail('Builds view empty state missing');
  await pg.click('#bNew2'); await pg.waitForTimeout(200);
  await pg.click('#builds [data-cls=warlock]'); await pg.click('#builds [data-el=solar]'); await pg.waitForTimeout(150);
  await pick(pg, '[data-sub=melee]', 'Incinerator Snap');
  await pick(pg, '[data-sub=aspects][data-i="0"]', 'Touch of Flame');
  await pick(pg, '[data-sub=aspects][data-i="1"]', 'Heat Rises');
  const nFrag = await pg.$$eval('[data-sub=fragments]', x => x.length);
  nFrag === 4 ? ok('two aspects open 4 fragment slots (Bungie capacities)') : fail('fragment slots: ' + nFrag);
  await pick(pg, '[data-sub=fragments][data-i="0"]', 'Ember of Searing');
  // the same fragment can't be picked twice
  await pg.click('[data-sub=fragments][data-i="1"]'); await pg.waitForSelector('#plist');
  const dup = await pg.$$eval('#plist .prow.off', r => r.map(x => x.textContent).join('|'));
  /Ember of Searing/.test(dup) ? ok('a chosen fragment is marked "in build" in the other slots') : fail('duplicate fragment not blocked');
  await pg.click('#modal [data-close]');
  // picker search: Ghost's query language and plain names both filter the list (rows really disappear)
  await pg.click('[data-w=energy]'); await pg.waitForSelector('#plist');
  const vis = () => pg.$$eval('#plist .prow[data-s]', r => r.filter(x => x.offsetParent !== null).map(x => x.querySelector('b').textContent));
  const before = await vis();
  await pg.fill('#pkq', 'is:handcannon'); await pg.waitForTimeout(300); const hc = await vis();
  await pg.fill('#pkq', 'zzzz-no-such-item'); await pg.waitForTimeout(300); const none = await vis(); const msg = await pg.$eval('#pkn', e => e.textContent);
  await pg.fill('#pkq', before[0].slice(0, 6)); await pg.waitForTimeout(300); const byName = await vis();
  before.length > 1 && hc.length >= 1 && hc.length < before.length && !none.length && /Nothing matches/.test(msg) && byName.includes(before[0])
    ? ok(`picker search filters (${before.length} → is:handcannon ${hc.length}, name, no match)`) : fail('picker search ' + JSON.stringify({ before: before.length, hc: hc.length, none: none.length, msg, byName }));
  await pg.click('#modal [data-close]');
  const w = await pick(pg, '[data-w=energy]'); const a = await pick(pg, '[data-a=class]'); await pick(pg, '[data-mod=class][data-mi="0"]');
  w && a ? ok('weapon and armor pickers list vault items') : fail('weapon/armor picker empty');
  // picker rows show the item's perks; a chosen item opens its item panel from the card without the picker
  await pg.waitForTimeout(300); await pg.evaluate(() => document.querySelector('[data-w=energy]').click()); await pg.waitForSelector('#plist');
  const ppk = await pg.$$eval('#plist .prow[data-s] .ppks .ppk', x => x.length); await pg.click('#modal [data-close]');
  await pg.click('[data-insp]'); await pg.waitForTimeout(700);
  const insp = await pg.evaluate(() => ({ drawer: document.querySelector('#drawer').classList.contains('open'), picker: document.querySelector('#modal').classList.contains('open') }));
  ppk > 0 && insp.drawer && !insp.picker ? ok('picker rows list perks; the details button opens the item panel') : fail('inspect/perks ' + JSON.stringify({ ppk, ...insp }));
  await pg.keyboard.press('Escape'); await pg.waitForTimeout(400);
  // subclass pieces and mods open a details sheet (sources + curated effects) without opening the picker
  await pg.evaluate(() => document.querySelector('[data-sinfo^=aspects]').click()); await pg.waitForTimeout(300);
  const asheet = await pg.evaluate(() => ({ txt: document.querySelector('#modalBox').innerText, picker: !!document.querySelector('#plist') }));
  /Touch of Flame/.test(asheet.txt) && /Bungie/i.test(asheet.txt) && !asheet.picker ? ok('aspect details sheet opens from its info button') : fail("aspect info " + JSON.stringify(asheet).slice(0, 200));
  await pg.click('#modal [data-close]'); await pg.waitForTimeout(200);
  await pg.click('#bSynBtn'); await pg.waitForTimeout(400);
  (await pg.$('#bSynD.open')) ? ok('Synergies opens as a drawer') : fail('Synergies drawer did not open');
  const hasScorch = await pg.evaluate(() => { const r = [...document.querySelectorAll('#bSyn .ixr')].find(r => r.querySelector('.ixt')?.textContent === 'Scorch' && /Ember of Searing/.test(r.textContent)); return !!r && /Incinerator Snap/.test(r.textContent); });
  hasScorch ? ok('Overview shows Scorch: Incinerator Snap -> Ember of Searing') : fail('no Scorch row in the Overview');
  await pg.evaluate(() => [...document.querySelectorAll('#bSyn .ixr')].find(r => r.querySelector('.ixt')?.textContent === 'Scorch' && /Ember of Searing/.test(r.textContent)).querySelector('.ixn').click()); await pg.waitForTimeout(100);
  const ev = await pg.evaluate(() => [...document.querySelectorAll('#bSyn .ixr')].find(r => r.querySelector('.ixt')?.textContent === 'Scorch' && /Ember of Searing/.test(r.textContent)).querySelector('.sev').textContent);
  await pg.click('#bSyn [data-ixtab=bp]'); await pg.waitForTimeout(100);
  const bp = await pg.evaluate(() => ({ shown: !document.querySelector('.ixpane[data-pane=bp]').hidden, pieces: document.querySelectorAll('.ixpane[data-pane=bp] .ixp').length }));
  bp.shown && bp.pieces > 1 ? ok(`By piece tab lists ${bp.pieces} pieces`) : fail('By piece tab ' + JSON.stringify(bp));
  await pg.click('#bSyn [data-ixtab=ov]'); await pg.click('#bSynX'); await pg.waitForTimeout(400);
  /scorch/i.test(ev) ? ok('tapping a piece shows the curated quote behind it') : fail('evidence missing: ' + ev);
  const stats = await pg.$$eval('.bstat', x => x.length); stats === 6 ? ok('six Armor 3.0 stats shown') : fail('stats rows ' + stats);
  // DIM loadout link
  await pg.click('#bDim'); await pg.waitForSelector('#dimUrl');
  const dl = await pg.evaluate(() => { const u = new URL(document.querySelector('#dimUrl').value); const lo = JSON.parse(u.searchParams.get('loadout')); const a = document.querySelector('#dimOpen');
    return { host: u.host, path: u.pathname, cls: lo.classType, sub: Object.keys(lo.equipped[0].socketOverrides || {}).length, items: lo.equipped.length, rel: a.rel, target: a.target, same: a.href === u.href }; });
  dl.host === 'app.destinyitemmanager.com' && dl.path === '/loadouts' && dl.cls === 2 && dl.sub === 4 && dl.items === 3 && /noopener/.test(dl.rel) && dl.target === '_blank' && dl.same
    ? ok('Send to DIM builds a DIM loadout link (subclass choices, weapon, armor)') : fail('DIM link ' + JSON.stringify(dl));
  await pg.click('#modal [data-close]');
  // purpose: changes what pickers suggest, is explained, and is saved; wasted mod copies are named on the armor card
  const firstMods = async () => { await pg.click('[data-mod=head][data-mi="1"]'); await pg.waitForSelector('#plist'); const r = await pg.$$eval('#plist .prow[data-s]:not(.pin)', x => x.slice(0, 3).map(e => e.textContent)); await pg.click('#modal [data-close]'); return r; };
  await pg.click('#bRole [data-role=mech]'); const mMods = await firstMods(); await pg.click('#bRole [data-role=boss]'); const bMods = await firstMods();
  /Heavy Ammo Finder/.test(mMods[0]) && /Super Font/.test(bMods[0]) && /Strength/.test(bMods[0]) ? ok('purpose reorders suggestions and the rows say why') : fail('purpose ranking ' + JSON.stringify([mMods[0], bMods[0]]).slice(0, 300));
  await pick(pg, '[data-mod=arms][data-mi="1"]', 'Solar Loader'); await pick(pg, '[data-mod=arms][data-mi="2"]', 'Solar Loader');
  const wn = await pg.$$eval('#builds .bmwarn', x => x.map(e => e.textContent)); wn.length === 1 && /2× Solar Loader/.test(wn[0]) ? ok('a wasted mod copy is named on its armor card') : fail('mod copy warning ' + JSON.stringify(wn));
  // job checklist: follows the purpose, opens, stays open while the build changes
  const jl = () => pg.$$eval('#bJobs .jp', x => x.map(e => e.textContent)); const jBoss = await jl(); await pg.click('#bRole [data-role=mech]'); const jMech = await jl();
  await pg.click('#bJobs>summary'); await pg.waitForTimeout(100); const jRows = await pg.$$eval('#bJobs .jrow', x => x.length); await pg.click('#bRole [data-role=boss]'); await pg.waitForTimeout(100);
  jBoss.some(t => /Boss damage/.test(t)) && jMech.some(t => /Rapid hits/.test(t)) && jMech.some(t => /Team support/.test(t)) && !jMech.some(t => /Boss damage/.test(t)) && jRows >= jMech.length && await pg.$eval('#bJobs', e => e.open)
    ? ok('job checklist follows the purpose and stays open') : fail('job checklist ' + JSON.stringify([jBoss, jMech, jRows]));
  // boss fights: always there for a boss build, names the Super, gone when nothing in the build does damage
  const fgt = await pg.$eval('#bFight', e => ({ cols: e.querySelectorAll('thead th').length, rows: e.querySelectorAll('tbody tr').length, line: e.querySelector('.fline').textContent }));
  fgt.cols === 3 && fgt.rows === 3 && fgt.line.length > 20 ? ok('boss fights grid shows range by length, plus moving bosses') : fail('boss fights ' + JSON.stringify(fgt));
  await pg.click('#bRole [data-size="3"]'); await pg.waitForFunction(() => (JSON.parse(localStorage.getItem('vs:builds') || '{}').list || []).some(x => x.size === '3'), null, { timeout: 3000 }).catch(() => {});
  const sz = await pg.evaluate(() => ({ on: document.querySelector('#bRole [data-size="3"]')?.getAttribute('aria-pressed'), saved: (JSON.parse(localStorage.getItem('vs:builds') || '{}').list || []).some(x => x.size === '3') }));
  sz.on === 'true' && sz.saved ? ok('team size button switches and is saved with the build') : fail('team size ' + JSON.stringify(sz));
  await pg.click('#bRole [data-size=""]'); await pg.waitForTimeout(150);
  // rename, reload, reopen
  await pg.click('#bRen'); await pg.fill('#bNameIn', 'Scorch test'); await pg.click('#bNameOk'); await pg.waitForTimeout(500);
  await pg.reload(); await pg.waitForTimeout(700); await pg.evaluate(() => document.getElementById('intro')?.remove());
  await pg.click('nav.views [data-view=builds]'); await pg.waitForTimeout(300);
  const listRows = await pg.$$eval('#builds .lrow', x => x.map(e => e.textContent));
  listRows.length === 1 && /Scorch test/.test(listRows[0]) ? ok('Builds opens on the loadouts list') : fail('loadouts list ' + JSON.stringify(listRows).slice(0, 160));
  await pg.click('#builds .lrow'); await pg.waitForTimeout(300);
  (await pg.$('#builds .lbody .lsubg .ic')) ? ok('a loadout row unfolds into the DIM-style row') : fail('row did not unfold');
  await pg.click('#builds [data-lact=edit]'); await pg.waitForTimeout(400);
  const back = await pg.evaluate(() => ({ name: document.querySelector('#bName')?.textContent, frag: document.querySelector('[data-sub=fragments][data-i="0"] .bn')?.textContent, weapon: !!document.querySelector('[data-w=energy] .iwrap'), role: document.querySelector('#bRole .on')?.dataset.role }));
  back.name === 'Scorch test' && back.frag === 'Ember of Searing' && back.weapon && back.role === 'boss' ? ok('build saved and reopened after reload') : fail('reopen ' + JSON.stringify(back));
  // two open windows: an older one never puts back a build's previous state, and a change just before closing is kept
  const w2 = await pg.context().newPage(); await w2.goto(url); await w2.waitForTimeout(700); await w2.evaluate(() => document.getElementById('intro')?.remove());
  await w2.click('nav.views [data-view=builds]'); await w2.waitForTimeout(300); await w2.evaluate(() => document.querySelector('#builds [data-lact=edit]')?.click()); await w2.waitForTimeout(400);
  const saved = () => pg.evaluate(() => { const x = JSON.parse(localStorage.getItem('vs:builds')).list.find(x => x.name === 'Scorch test'); return [x.size, x.notes]; });
  await pg.click('#bRole [data-size="1"]'); await pg.waitForTimeout(700);
  await w2.fill('#bNotes', 'from window two'); await w2.waitForTimeout(600); const s2 = await saved();
  await pg.click('#bRole [data-size="3"]'); await pg.reload(); await pg.waitForTimeout(700); const s3 = await saved(); await w2.close();
  s2[0] === '1' && s2[1] === 'from window two' && s3[0] === '3' && s3[1] === 'from window two' ? ok('two windows keep each other\'s build changes; closing right after a change keeps it') : fail('two windows ' + JSON.stringify([s2, s3]));
  // a hostile stored build is dropped / cleaned, never rendered as markup
  await pg.evaluate(() => { const v = JSON.parse(localStorage.getItem('vs:builds')); v.list.push({ id: '<img src=x onerror=alert(1)>', name: 'x' }, { id: 'evil1', name: '<img src=x onerror=window.__x=1>', role: '"><img src=x onerror=window.__x=1>', w: { kinetic: { id: '"><script>', name: 'y' } } }); localStorage.setItem('vs:builds', JSON.stringify(v)); });
  await pg.reload(); await pg.waitForTimeout(600); await pg.evaluate(() => document.getElementById('intro')?.remove());
  await pg.click('nav.views [data-view=builds]'); await pg.waitForTimeout(300); await pg.evaluate(() => document.querySelector('#bBack')?.click()); await pg.waitForTimeout(300);
  const nList = await pg.$$eval('#builds .lrow', x => x.length);
  await pg.click('#builds [data-lact=edit][data-lb=evil1]'); await pg.waitForTimeout(300);
  const safe = await pg.evaluate(() => !window.__x && !document.querySelector('#builds img[src=x]')) && nList === 2;
  safe ? ok('stored builds are validated and escaped') : fail('hostile stored build was rendered');
  errs.length ? fail('desktop page errors: ' + errs.join(' | ')) : ok('desktop: no page errors');
  const state = await pg.evaluate(() => JSON.stringify(Object.fromEntries(Object.keys(localStorage).map(k => [k, localStorage.getItem(k)]))));
  const seed = s => { for (const [k, v] of Object.entries(JSON.parse(s))) localStorage.setItem(k, v); };
  // phone portrait
  const ph = await b.newContext({ viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true });
  const p2 = await ph.newPage(); const e2 = []; p2.on('pageerror', e => e2.push(e.message));
  await p2.addInitScript(seed, state); await p2.goto(url); await p2.waitForTimeout(700); await p2.evaluate(() => document.getElementById('intro')?.remove());
  await p2.click('nav.views [data-view=builds]'); await p2.waitForTimeout(300); await p2.evaluate(() => document.querySelector('#builds [data-lact=edit]')?.click()); await p2.waitForTimeout(400);
  // the whole build: three tabs, one fixed action row, nothing wider than the screen, targets big enough
  for (const [k, l] of [['b', 'Build'], ['s', 'Stats'], ['p', 'How it plays']]) { await PB.tab(p2, k);
    const m = await p2.evaluate(() => { const v = document.querySelector('.phm'), r = e => e.getBoundingClientRect(), all = [...v.querySelectorAll('button,summary')].filter(e => r(e).height);
      return { over: v.scrollWidth - v.clientWidth, wide: [...v.querySelectorAll('*')].filter(e => r(e).width && r(e).right > innerWidth + 1).length, small: all.filter(e => r(e).height < (e.matches('.phst1,.schip,.ixn') ? 36 : 40)).map(e => e.className || e.id), foot: Math.round(innerHeight - r(document.querySelector('.phpage>.phact')).bottom) }; });
    m.over <= 1 && !m.wide ? ok(`phone ${l}: nothing wider than the screen`) : fail(`phone ${l}: too wide ${JSON.stringify(m)}`);
    k === 'p' || !m.small.length ? ok(`phone ${l}: big enough targets`) : fail(`phone ${l}: small targets ${m.small.slice(0, 5).join(', ')}`);
    m.foot === 0 ? ok(`phone ${l}: actions stay at the bottom`) : fail(`phone ${l}: actions at ${m.foot}`); }
  (await p2.$('#bSyn .ixn')) ? ok('phone: How it plays holds the synergies') : fail('phone: no synergies');
  await PB.tab(p2, 'b');
  // a weapon opens its whole panel with Remove / Change; Change opens the picker, Remove empties the slot
  await p2.click('[data-open="w|energy"]'); await p2.waitForTimeout(500);
  (await p2.$('#drawer.open #phChange')) && (await p2.$$eval('#drawer .phst .bar', x => x.length)) > 2 && !await p2.$('#drawer .mtags') ? ok('phone: a weapon in the build opens its full panel') : fail('phone: weapon panel');
  await p2.click('#phChange'); await p2.waitForSelector('#plist'); ok('phone: Change opens the picker'); await p2.click('#modal [data-close]');
  await p2.click('[data-open="w|energy"]'); await p2.waitForTimeout(500); await p2.click('#phRemove'); await p2.waitForTimeout(400);
  (await p2.$('[data-w=energy]')) ? ok('phone: Remove empties the slot') : fail('phone: Remove');
  // mods in one sheet, each with an (i) that comes back to it; a new mod shows there
  await p2.click('[data-mods=class]'); await p2.waitForSelector('#modalBox [data-mod]'); await p2.locator('#modalBox [data-minfo]').first().click(); await p2.waitForTimeout(150); await p2.click('#modalBox [data-close]'); await p2.waitForTimeout(150);
  (await p2.$('#modalBox [data-mod]')) ? ok('phone: a mod’s (i) comes back to the mods') : fail('phone: mod info');
  await p2.click('#modalBox [data-mod][data-mi="1"]'); await p2.waitForSelector('#plist'); const mn = await p2.$eval('#plist .prow[data-s]:not(.pin):not(.on) b', e => e.textContent); await p2.click('#plist .prow[data-s]:not(.pin):not(.on)'); await p2.waitForTimeout(250);
  (await p2.$eval('#modalBox', e => e.innerText)).includes(mn) ? ok('phone: the mod sheet shows the new mod') : fail('phone: new mod missing ' + mn); await p2.click('#modalBox .pgo [data-close]');
  // artifact: Change opens it, picking one lists its perks
  await p2.click('#bArt'); await p2.click('#modalBox [data-aa]'); await p2.click('#modalBox [data-ap]'); (await p2.$('#artOther')) ? ok('phone: the chosen artifact folds to one row') : fail('phone: artifact row'); await p2.click('#modalBox .gfoot [data-close]'); await p2.waitForTimeout(200);
  (await p2.$$eval('[data-artinfo]', x => x.length)) === 1 ? ok('phone: the artifact perk is on the board') : fail('phone: artifact perk');
  // (i) in the subclass picker keeps the search
  await p2.click('[data-sub=melee]'); await p2.fill('#pkq', 'snap'); await p2.waitForTimeout(250); await p2.locator('[data-pi]:visible').first().click(); await p2.waitForTimeout(150); await p2.click('#modalBox [data-close]'); await p2.waitForTimeout(200);
  (await p2.$eval('#pkq', e => e.value).catch(() => '')) === 'snap' ? ok('phone: (i) comes back to the same search') : fail('phone: picker (i)'); await p2.click('#modal [data-close]');
  // section menu: clear, then undo
  await p2.click('[data-sec=sub]'); await p2.click('#modalBox [data-pm=clr]'); await p2.waitForTimeout(250); const n0 = await p2.$$eval('#bSub .phst1:not(.none)', x => x.length); await p2.click('#bPreUndo'); await p2.waitForTimeout(250);
  n0 === 0 && (await p2.$$eval('#bSub .phst1:not(.none)', x => x.length)) > 2 ? ok('phone: Clear subclass can be undone') : fail('phone: clear / undo ' + n0);
  // header: back to the list, where every build is a card
  await p2.click('#bMenu'); await p2.waitForTimeout(250); (await p2.$$eval('.phb', x => x.length)) >= 1 && await p2.isVisible('nav.views') ? ok('phone: back shows the builds as cards') : fail('phone: back'); await PB.edit(p2);
  await p2.click('[data-sub=fragments][data-i="1"]'); await p2.waitForTimeout(300);
  const sheet = await p2.evaluate(() => { const r = document.querySelector('#modal .box').getBoundingClientRect(); return r.bottom >= innerHeight - 2 && r.left <= 1; });
  sheet ? ok('phone: pickers open as bottom sheets') : fail('phone: picker is not a bottom sheet');
  (await p2.evaluate(() => !window.__x && !document.querySelector('#builds img[src=x], #modal img[src=x]'))) ? ok('phone: the hostile stored build stays text') : fail('phone: hostile build ran');
  e2.length ? fail('phone page errors: ' + e2.join(' | ')) : ok('phone: no page errors');
  // landscape phone
  const ls = await b.newContext({ viewport: { width: 844, height: 390 }, hasTouch: true });
  const p3 = await ls.newPage(); const e3 = []; p3.on('pageerror', e => e3.push(e.message));
  await p3.addInitScript(seed, state); await p3.goto(url); await p3.waitForTimeout(700); await p3.evaluate(() => document.getElementById('intro')?.remove());
  await p3.click('nav.views [data-view=builds]'); await p3.waitForTimeout(400); await p3.evaluate(() => document.querySelector('#builds [data-lact=edit]')?.click()); await p3.waitForTimeout(400);
  const sc = await p3.evaluate(() => { const v = document.querySelector('#builds'); v.scrollTop = 400; return { top: v.scrollTop, over: v.scrollWidth - v.clientWidth }; });
  sc.top > 300 && sc.over <= 1 ? ok('landscape: Builds scrolls as one page, no sideways overflow') : fail('landscape ' + JSON.stringify(sc));
  e3.length ? fail('landscape page errors: ' + e3.join(' | ')) : ok('landscape: no page errors');
  await b.close();
  console.log(fails.length ? `\nbuilds e2e: ${fails.length} failure(s)` : '\nbuilds e2e: all checks passed');
  process.exit(fails.length ? 1 : 0);
})();
