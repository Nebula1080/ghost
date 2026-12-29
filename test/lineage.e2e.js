// Data Lineage in the browser (npm run e2e), against a fake bungie.net: only the owner's account on a PC gets the tool;
// everyone else sees no button, loads no data file and is sent back to the Vault. Then the tool itself.
const { chromium, devices } = require('playwright');
const http = require('http'), fs = require('fs'), path = require('path'), { execFileSync } = require('child_process');
const root = path.join(__dirname, '..');
const exe = process.env.CHROME_PATH || ['C:/Program Files/Google/Chrome/Application/chrome.exe', 'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe'].find(p => fs.existsSync(p));
const fails = []; const ok = (c, m, x = '') => { if (!c) fails.push(m); console.log(c ? '  ok  ' : '  FAIL', m, c ? '' : x); };
const OWNER = '7001122334', PORT = 8791, URL_ = `http://localhost:${PORT}/`, dir = path.join(root, 'dist-hosted');
const py = process.platform === 'win32' ? 'python' : 'python3';
const build = env => execFileSync(py, ['build.py', '--target', 'hosted'], { cwd: root, env: { ...process.env, ...env }, stdio: 'ignore' });
const types = { '.html': 'text/html', '.js': 'text/javascript', '.json': 'application/json', '.webp': 'image/webp', '.png': 'image/png', '.webmanifest': 'application/manifest+json' };
const srv = http.createServer((q, s) => { let p = decodeURIComponent(q.url.split('?')[0]); if (p.endsWith('/')) p += 'index.html'; const f = path.join(dir, p); if (!f.startsWith(dir) || !fs.existsSync(f)) { s.writeHead(404); return s.end(); } s.writeHead(200, { 'Content-Type': types[path.extname(f)] || 'application/octet-stream' }); s.end(fs.readFileSync(f)); });

async function session(b, { mid, hash = '', opts = {}, store, expires = 3600e3 }) {
  const cx = await b.newContext({ viewport: { width: 1440, height: 900 }, acceptDownloads: true, ...opts }), pg = await cx.newPage(), files = [], errs = [];
  pg.on('request', r => { if (r.url().includes('/lineage/')) files.push(r.url()); }); pg.on('pageerror', e => errs.push(e.message));
  await cx.route('https://www.bungie.net/**', r => r.fulfill({ status: 404, body: '' }));
  await pg.addInitScript(([mid, store, exp]) => { window.__csp = []; document.addEventListener('securitypolicyviolation', e => window.__csp.push(e.violatedDirective + ' ' + e.blockedURI));
    sessionStorage.setItem('ghost-intro', '1'); if (window.__seeded) return; window.__seeded = 1;
    if (mid && !sessionStorage.getItem('seeded')) { sessionStorage.setItem('seeded', '1'); sessionStorage.setItem('gh:oauth:token', JSON.stringify({ t: 'fake-token', exp: Date.now() + exp, mid })); }
    if (store && !localStorage.getItem('vs:lineage')) localStorage.setItem('vs:lineage', store); }, [mid, store, expires]);
  await pg.goto(URL_ + hash); await pg.waitForSelector('#boot', { state: 'detached' }); await pg.waitForTimeout(1500);
  return { cx, pg, files, errs };
}
const seen = pg => pg.evaluate(() => ({ btn: !!document.querySelector('#bLineage'), open: document.querySelector('#lineage').classList.contains('open'), text: document.querySelector('#lineage').textContent.length, hash: location.hash }));

srv.listen(PORT, async () => {
  build({ BUNGIE_API_KEY: 'cd'.repeat(16), BUNGIE_CLIENT_ID: '424242', GHOST_OWNER_ID: OWNER });
  const b = await chromium.launch({ ...(exe ? { executablePath: exe } : {}) });
  try {
    const page = fs.readFileSync(path.join(dir, 'index.html'), 'utf8');
    ok(page.includes('VS_OWNER = {') && !page.includes(OWNER), 'the page holds a hash of the owner id, never the id');
    const hidden = async (name, o) => { const s = await session(b, { hash: '#lineage', ...o }), v = await seen(s.pg); ok(!v.btn && !v.open && !v.text && !s.files.length && !v.hash, name, JSON.stringify([v, s.files])); await s.cx.close(); };
    await hidden('signed out: no button, no data loaded, back to the Vault', {});
    await hidden('someone else signed in: the same', { mid: '7001122335' });
    await hidden('expired sign-in: the same', { mid: OWNER, expires: -1000 });
    const { defaultBrowserType, ...phone } = devices['iPhone 13']; await hidden('the owner on a phone: the same', { mid: OWNER, opts: phone });
    const { defaultBrowserType: _, ...tablet } = devices['iPad Pro 11 landscape']; await hidden('the owner on a wide touch screen: the same', { mid: OWNER, opts: tablet });

    const evil = JSON.stringify({ c: [{ id: 'evil1', t: 'w:hardlight', n: '<img src=x onerror=window.__x=1>', src: 'clarity', w: '<b>w', do: 'other', q: '<script>window.__x=1</script>', x: '"><img src=x onerror=window.__x=1>', at: '2026-12-01' }], r: { links: { clarity: 'javascript:window.__x=1' }, want: [] } });
    const { cx, pg, files, errs } = await session(b, { mid: OWNER, store: evil });
    ok((await seen(pg)).btn && !files.length, 'the owner on a PC gets the button; nothing loads before it is pressed');
    await pg.click('#bLineage'); await pg.waitForSelector('.ln-row');
    ok(files.length === 2, 'opening loads the search list and the health report only', files.join());
    await pg.fill('#lnQ', 'hard light'); await pg.waitForTimeout(400); await pg.click('.ln-row >> nth=0'); await pg.waitForSelector('.ln-h');
    const d = await pg.evaluate(() => ({ h: document.querySelector('.ln-h').textContent, src: [...document.querySelectorAll('.ln-det .ln-src>h4')].map(x => x.textContent).join(' | '), marks: document.querySelectorAll('.ln-det mark').length, hash: location.hash, heads: [...document.querySelectorAll('.ln-det h3,.ln-det h4')].map(x => x.textContent).join(' | ') }));
    ok(/Hard Light/.test(d.h) && /manifest/.test(d.src) && /Clarity/.test(d.src) && /Compendium/.test(d.src) && d.marks > 5 && d.hash === '#lineage=w%3Ahardlight', 'one thing shows its sources with the used parts marked', JSON.stringify(d));
    ok(/What Ghost shows/.test(d.heads) && /Perk columns/.test(d.heads) && /In builds/.test(d.heads) && /Used in/.test(d.heads), 'and what Ghost shows, its game data, builds links and where it is used', d.heads);
    // comment on selected text only
    await pg.evaluate(() => { const m = document.querySelector('.ln-det .ln-e .ln-raw mark'), r = document.createRange(); r.setStart(m.firstChild, 0); r.setEnd(m.firstChild, 8); getSelection().removeAllRanges(); getSelection().addRange(r); });
    await pg.click('.ln-det [data-comment] >> nth=0'); const quote = await pg.textContent('.ln-form blockquote').catch(() => '');
    ok(quote.length > 3 && await pg.inputValue('.ln-form select') === 'remove', 'Comment picks up the selected text', quote);
    await pg.fill('.ln-form textarea', 'Drop this line'); await pg.click('.ln-form .primary');
    ok(/Drop this line/.test(await pg.textContent('.ln-det .ln-cs >> nth=0')), 'the comment shows under its entry');
    // links to other things, then the tabs
    await pg.click('.ln-dl [data-lid^="k:"]'); await pg.waitForFunction(() => /keyword/.test(document.querySelector('.ln-h p')?.textContent)); ok(true, 'a keyword opens from the piece that makes it');
    await pg.click('[data-ltab=sources]'); ok(await pg.locator('[data-src]').count() >= 15, 'Sources lists every source');
    await pg.fill('[data-src=clarity] [data-link]', 'http://not-secure.example'); await pg.press('[data-src=clarity] [data-link]', 'Tab');
    await pg.fill('[data-src=compendium] [data-link]', 'https://docs.example/new'); await pg.press('[data-src=compendium] [data-link]', 'Tab'); await pg.check('[data-src=clarity] [data-want]');
    await pg.click('[data-ltab=health]'); ok(/still matches/.test(await pg.textContent('#lnBody')) && await pg.locator('#lnBody details').count() >= 5, 'Health lists quotes and missing data');
    await pg.click('[data-ltab=comments]'); const [dl] = await Promise.all([pg.waitForEvent('download'), pg.click('[data-exp]')]); const j = JSON.parse(fs.readFileSync(await dl.path(), 'utf8'));
    ok(j.comments.some(c => c.comment === 'Drop this line' && c.selected && c.source && c.entry) && JSON.stringify(j.refresh.map(r => [r.source, r.newLink])) === '[["clarity",null],["compendium","https://docs.example/new"]]', 'the export holds the comment and the refresh request, and no bad link', JSON.stringify(j.refresh));
    await pg.reload(); await pg.waitForSelector('#lineage.open'); await pg.waitForSelector('[data-ltab=comments]'); await pg.click('[data-ltab=comments]');
    ok(/Drop this line/.test(await pg.textContent('#lnBody')), 'comments survive a reload, and the address reopens the page');
    ok(await pg.evaluate(() => window.__x === undefined && !window.__csp.length) && !errs.length, 'hostile stored comments are inert, no CSP violations, no page errors', errs.join());
    // one thing of every kind opens
    const kinds = [...new Map(JSON.parse(fs.readFileSync(path.join(root, 'data/lineage/index.json'), 'utf8')).t.map(t => [t[2], t])).values()], bad = [];
    for (const [id, n, kind] of kinds) { await pg.evaluate(h => { location.hash = h; }, '#lineage=' + encodeURIComponent(id)); await pg.waitForFunction(x => document.querySelector('.ln-h h2')?.textContent === x, n, { timeout: 4000 }).catch(() => bad.push(kind)); if (!await pg.locator('.ln-shown').count()) bad.push(kind); }
    ok(kinds.length > 20 && !bad.length && !errs.length, `one thing of each of the ${kinds.length} kinds opens`, bad.concat(errs).join());
    // sign-out takes it away at once
    await pg.evaluate(() => { sessionStorage.removeItem('gh:oauth:token'); document.dispatchEvent(new Event('visibilitychange')); }); await pg.waitForTimeout(400);
    const out = await seen(pg); ok(!out.btn && !out.open && !out.text && !out.hash, 'when the sign-in ends the page closes and the button goes', JSON.stringify(out));
    await cx.close();
  } catch (e) { fails.push(e.message); console.log('  FAIL', e.message); }
  await b.close(); srv.close();
  build({ BUNGIE_API_KEY: '', BUNGIE_CLIENT_ID: '', GHOST_OWNER_ID: '' }); // leave the plain hosted build behind
  console.log(fails.length ? `lineage e2e: ${fails.length} FAILED` : 'lineage e2e: all passed'); process.exit(fails.length ? 1 : 0);
});
