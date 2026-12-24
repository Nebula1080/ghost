"""Build the single-page app from src/ + data/.

  python build.py                    -> dist/         (claude.ai artifact build; also opens straight from disk)
  python build.py --target hosted    -> dist-hosted/  (GitHub Pages build: strict CSP with script hashes)

Both inline src/core.js and data/defs.json into src/app.html, so the page is self-contained.
"""
import argparse, base64, hashlib, json, re, shutil
from pathlib import Path

root = Path(__file__).parent
ap = argparse.ArgumentParser()
ap.add_argument('--target', choices=['artifact', 'hosted'], default='artifact')
TARGET = ap.parse_args().target
OUT = root / ('dist' if TARGET == 'artifact' else 'dist-hosted')

s = (root / 'src/app.html').read_text(encoding='utf-8')
# db snapshots are frozen objects: clone everything read from the store before mutating
for a, b in [
    ("chunks.forEach(c => (c?.items || []).forEach(it => (it.kind === 'armor' ? a : w).push(it)));",
     "chunks.forEach(c => (c?.items || []).forEach(it => (it.kind === 'armor' ? a : w).push(structuredClone(it))));"),
    ("S.panes = panes?.list?.length ? panes.list : defaultPanes();",
     "S.panes = panes?.list?.length ? structuredClone(panes.list) : defaultPanes();"),
    ("S.edits = Object.fromEntries(edits.map(([id, d]) => [id, d]));",
     "S.edits = Object.fromEntries(edits.map(([id, d]) => [id, structuredClone(d)]));"),
]:
    assert a in s, 'build anchor missing: ' + a[:60]
    s = s.replace(a, b)
core = (root / 'src/core.js').read_text(encoding='utf-8').replace("if (typeof module !== 'undefined') module.exports = Core;", '')
assert '/*__CORE__*/' in s
assert '</script' not in core.lower(), 'core.js must not contain "</script"'
# an HTML comment opener/closer inside an inline script can be stripped by the host page pipeline, breaking the script
for bad in ('<!--', '-->'):
    assert bad not in core, f'core.js must not contain "{bad}" (write it as \\x3c!-- / --\\x3e)'
s = s.replace('/*__CORE__*/', core)
# QR encoder for "Send to another device" (src/vendor/qrcode.js: qrcode-generator, MIT), inlined like core
qr = (root / 'src/vendor/qrcode.js').read_text(encoding='utf-8')
assert '/*__QR__*/' in s
for bad in ('</script', '<!--', '-->'):
    assert bad not in qr.lower(), f'qrcode.js must not contain "{bad}"'
s = s.replace('/*__QR__*/', qr)

# ---- Ghost design: stylesheet, embedded fonts (OFL, data/fonts), art next to the page ----
assert '/*__GHOST_CSS__*/' in s and '/*__FONTS__*/' in s
ghost_css = (root / 'src/ghost.css').read_text(encoding='utf-8')
assert '</style' not in ghost_css.lower()
s = s.replace('/*__GHOST_CSS__*/', ghost_css)
fonts = []
for fam, f, wght in (('Hanken Grotesk', 'hanken-latin.woff2', '100 900'), ('Cinzel', 'cinzel-latin.woff2', '400 900')):
    fp = root / 'data/fonts' / f
    if fp.exists():
        b64 = base64.b64encode(fp.read_bytes()).decode()
        fonts.append(f'@font-face{{font-family:"{fam}";src:url(data:font/woff2;base64,{b64}) format("woff2");font-weight:{wght};font-style:normal;font-display:swap}}')
s = s.replace('/*__FONTS__*/', '\n'.join(fonts))
OUT.mkdir(exist_ok=True)
(OUT / 'art').mkdir(exist_ok=True)
art_files = sorted((root / 'data/art').glob('*.webp'))
for f in art_files: shutil.copyfile(f, OUT / 'art' / f.name)
print('art:', len(art_files), 'files')
# artifact build: Bungie item icons as bundled sprite sheets (tools/build-item-sprites.py), since bungie.net is blocked there
assert '/*__ISPR__*/null' in s
isp = root / 'data/item-sprites/index.json'
if TARGET == 'artifact' and isp.exists():
    ispr = json.loads(isp.read_text(encoding='utf-8'))
    (OUT / 'isprites').mkdir(exist_ok=True)
    for f in ispr['sheets']: shutil.copyfile(root / 'data/item-sprites' / f, OUT / 'isprites' / f)
    ispr_json = json.dumps(ispr, separators=(',', ':')); assert '<' not in ispr_json
    s = s.replace('/*__ISPR__*/null', ispr_json)
    print('item sprites:', len(ispr['sheets']), 'sheets,', len(ispr['i']), 'items')
# Bungie item icons / screenshots (hosted only: the claude.ai artifact's CSP blocks bungie.net)
assert '/*__ART__*/null' in s
ia = root / 'data/item-art.json'
if TARGET == 'hosted' and ia.exists():
    art_json = json.dumps(json.loads(ia.read_text(encoding='utf-8')), separators=(',', ':'))
    assert '<' not in art_json
    s = s.replace('/*__ART__*/null', art_json)

# ---- Bungie sign-in (hosted only; GHOST_PLAN A4/A5) ----
# src/bungie.js, the item table for API loads (tools/build-api-defs.mjs) and the public-client config. The key and
# client_id come from the BUNGIE_API_KEY / BUNGIE_CLIENT_ID env vars (GitHub Actions secrets) or the gitignored
# config/local.json; they are never printed. The artifact build never gets any of this.
def page_json(obj):
    j = json.dumps(obj, separators=(',', ':'), ensure_ascii=False).replace('</', '<\\/').replace('<!--', '<\\u0021--').replace('\u2028', '\\u2028').replace('\u2029', '\\u2029')
    assert '</' not in j and '<!--' not in j
    return j
assert '/*__BUNGIE__*/' in s and '/*__APIDEFS__*/null' in s and '/*__BUNGIECFG__*/null' in s
# Bungie's sockets (tools/build-api-defs.mjs): weapon perk columns and armor mod sockets, both targets
assert '/*__SOCK__*/null' in s and '/*__STATS__*/null' in s
# what each character stat does + ability cooldowns (tools/build-stats.mjs, Clarity Character Stats v2), both targets
stp = root / 'data/stats.json'
s = s.replace('/*__STATS__*/null', page_json(json.loads(stp.read_text(encoding='utf-8'))) if stp.exists() else 'null')
sk = root / 'data/sockets.json'
s = s.replace('/*__SOCK__*/null', page_json(json.loads(sk.read_text(encoding='utf-8'))) if sk.exists() else 'null')
# which weapons can roll each trait / origin / exotic perk, merged per weapon with its versions (tools/build-weapon-index.mjs)
assert '/*__WIX__*/null' in s
wx = root / 'data/weapon-index.json'
s = s.replace('/*__WIX__*/null', page_json(json.loads(wx.read_text(encoding='utf-8'))) if wx.exists() else 'null')
# premade builds players can start from (tools/build-premade.mjs)
assert '/*__PREM__*/null' in s
s = s.replace('/*__PREM__*/null', page_json(json.loads((root / 'data/premade.json').read_text(encoding='utf-8'))))
if TARGET == 'hosted':
    bj = (root / 'src/bungie.js').read_text(encoding='utf-8').replace("if (typeof module !== 'undefined') module.exports = Bungie;", '')
    assert '</script' not in bj.lower() and '<!--' not in bj and '-->' not in bj
    s = s.replace('/*__BUNGIE__*/', bj)
    apd = root / 'data/api-defs.json'
    if apd.exists():
        s = s.replace('/*__APIDEFS__*/null', page_json(json.loads(apd.read_text(encoding='utf-8'))))
    import os
    local = {}
    lp = root / 'config/local.json'
    if lp.exists():
        try: local = json.loads(lp.read_text(encoding='utf-8'))
        except ValueError: raise SystemExit('config/local.json is not valid JSON')
    key = os.environ.get('BUNGIE_API_KEY') or local.get('bungieApiKey') or ''
    client = str(os.environ.get('BUNGIE_CLIENT_ID') or local.get('bungieClientId') or '')
    if key and client:
        if not re.fullmatch(r'[0-9a-fA-F]{32}', key) or not re.fullmatch(r'\d{1,12}', client):
            raise SystemExit('Bungie API key or client_id has an unexpected format (values not shown)')
        s = s.replace('/*__BUNGIECFG__*/null', json.dumps({'key': key, 'client': client}))
        print(f'[{TARGET}] Bungie sign-in: configured')
    else:
        print(f'[{TARGET}] Bungie sign-in: not configured (no API key / client_id), the sign-in button stays hidden')
else:
    s = s.replace('/*__BUNGIE__*/', '').replace('/*__BUNGIECFG__*/null', 'null').replace('/*__APIDEFS__*/null', 'null')

# ---- Fashion tab (hosted only: it needs bungie.net). The 3D page is its own document with its own CSP, shown in a
# frame, so the main page's script-src stays hashes of its own scripts. three.js (src/vendor/three, MIT) is inlined there.
assert '/*__FASHION__*/null' in s
fsd = root / 'data/fashion'
if TARGET == 'hosted' and (fsd / 'index.json').exists():
    def exports(js):    # a minified ES module's code and its export list as an object literal
        m = re.search(r'export\{([^}]*)\};?\s*$', js); assert m
        return js[:m.start()], ','.join((lambda p: f'{p[1]}:{p[0]}' if len(p) == 2 else p[0])(re.split(r'\s+as\s+', x.strip())) for x in m[1].split(','))
    names = lambda lst: ','.join(':'.join(re.split(r'\s+as\s+', x.strip())) for x in lst.split(',') if x.strip())
    T = root / 'src/vendor/three'
    core3, core_out = exports((T / 'three.core.min.js').read_text(encoding='utf-8'))
    main3 = re.sub(r'export\{[^}]*\}from"\./three\.core\.min\.js";?', '', (T / 'three.module.min.js').read_text(encoding='utf-8'))
    main3, main_out = exports(main3)
    main3, n1 = re.subn(r'import\{([^}]*)\}from"\./three\.core\.min\.js";?', lambda m: 'const{' + names(m[1]) + '}=THREE_CORE;', main3)
    orbit, n2 = re.subn(r"import\s*\{([^}]*)\}\s*from\s*'three';", lambda m: 'const{' + names(m[1]) + '}=THREE;', (T / 'OrbitControls.js').read_text(encoding='utf-8'))
    orbit, n3 = re.subn(r'export\s*\{\s*OrbitControls\s*\};?\s*$', 'return OrbitControls;', orbit)
    assert (n1, n2, n3) == (1, 1, 1), 'three.js module layout changed'
    view = ("'use strict';\naddEventListener('error',e=>parent.postMessage({t:'fail',why:String(e.message||'').slice(0,200)},location.origin));\n"
            f"const THREE_CORE=(()=>{{{core3}\nreturn{{{core_out}}}}})();\nconst THREE={{...THREE_CORE,...(()=>{{{main3}\nreturn{{{main_out}}}}})()}};\n"
            f"const OrbitControls=(()=>{{{orbit}\n}})();\n" + (root / 'src/fashion/reader.js').read_text(encoding='utf-8') + (root / 'src/fashion/viewer.js').read_text(encoding='utf-8'))
    for bad in ('</script', '<!--', '-->'): assert bad not in view.lower(), 'fashion view must not contain ' + bad
    assert not re.search(r'^(import|export)\b', view, flags=re.M), 'a module statement is left in the fashion view'
    page = (root / 'src/fashion/view.html').read_text(encoding='utf-8'); assert '/*__VIEW__*/' in page
    page = page.replace('/*__VIEW__*/', view)
    sha = lambda x: "'sha256-%s'" % base64.b64encode(hashlib.sha256(x.encode('utf-8')).digest()).decode()
    vcsp = '; '.join(["default-src 'none'", 'script-src ' + sha(view), "connect-src 'self' https://www.bungie.net", "img-src 'self' data: blob:",
                      'style-src ' + sha(re.search(r'<style>(.*?)</style>', page, flags=re.S)[1]), "base-uri 'none'", "form-action 'none'", "object-src 'none'"])
    page = page.replace('<meta charset="utf-8">\n', f'<meta charset="utf-8">\n<meta http-equiv="Content-Security-Policy" content="{vcsp}">\n<meta name="referrer" content="no-referrer">\n', 1)
    (OUT / 'fashion').mkdir(exist_ok=True)
    fv = hashlib.sha1(page.encode('utf-8'))
    for n in ('index.json', 'icons.bin', 'color-shift.png'): fv.update((fsd / n).read_bytes()); shutil.copyfile(fsd / n, OUT / 'fashion' / n)
    (OUT / 'fashion/view.html').write_text(page, encoding='utf-8', newline='\n')
    s = s.replace('/*__FASHION__*/null', json.dumps(fv.hexdigest()[:10]))
    print(f'[{TARGET}] fashion: 3D page {len(page) // 1024} KB, index {(fsd / "index.json").stat().st_size // 1024} KB (loaded when the tab opens)')

# curated build interactions (data/interactions, see its README): glossary terms + per-piece effects, plus the ids
# of pieces not curated yet. Both targets get them.
assert '/*__IX__*/null' in s
ixd = root / 'data/interactions'
if (ixd / 'glossary.json').exists():
    ix = {'t': {}, 'p': {}, 'pending': [], 'skip': []}
    gfiles = [ixd / 'glossary.json'] + sorted((ixd / 'glossary').glob('*.json')) if (ixd / 'glossary').exists() else [ixd / 'glossary.json']
    for f in gfiles:
        for tid, t in json.loads(f.read_text(encoding='utf-8')).get('terms', {}).items():
            ix['t'].setdefault(tid, {k: t[k] for k in ('l', 'kind', 'el', 'def', 'dr', 'isa', 'nat', 'also', 'pick', 'brk', 'q', 'src') if t.get(k) is not None})
    done = set()
    for f in sorted((ixd / 'pieces').glob('*.json')) if (ixd / 'pieces').exists() else []:
        for r in json.loads(f.read_text(encoding='utf-8')):
            if r.get('id') == '_skipped': done.update(r.get('ids', [])); ix['skip'] += r.get('ids', []); continue
            ix['p'][r['id']] = r.get('fx', []); done.add(r['id'])
    # m: what each piece is, for the Subclasses index: id -> [name, kind, classes, subclass elements, first item / plug hash]
    ix['m'] = {}
    for f in sorted((ixd / 'src').glob('*.json')):
        if f.name == 'glossary-sources.json': continue
        recs = json.loads(f.read_text(encoding='utf-8'))
        ix['pending'] += [r['id'] for r in recs if r['id'] not in done]
        for r in recs:
            cls = r.get('cls') if isinstance(r.get('cls'), list) else ([r['cls']] if r.get('cls') else [])
            ix['m'][r['id']] = [r.get('n', ''), r.get('kind', ''), cls, r.get('subclasses') or [], (r.get('hashes') or [0])[0]]
            # exotic weapons / armor: their exotic perks (name, role, Bungie's text) so the Subclasses sheet can say what the item does
            if r.get('kind') in ('exoticArmor', 'exoticWeapon') and r.get('perks'):
                ix['m'][r['id']].append([[str(x.get('n', ''))[:80], str(x.get('role', ''))[:20], str((x.get('src') or {}).get('bungie') or '')[:900]] for x in r['perks'][:6] if x.get('n')])
    # artifacts for the build maker (tools/interactions/sources.mjs): [{h, n, d, i, p: [[hash, name, tier, text, icon]]}]
    af = ixd / 'artifacts.json'
    if af.exists(): ix['art'] = json.loads(af.read_text(encoding='utf-8'))
    # champion stuns from pieces whose text says so (data/interactions/breakers.json, checked by check.js)
    bf = ixd / 'breakers.json'
    if bf.exists(): ix['bk'] = [{k: r[k] for k in ('id', 'b', 'q', 'on', 'need') if k in r} for r in json.loads(bf.read_text(encoding='utf-8'))]
    # build-crafting judgement: purposes, strengths, copy rules (data/interactions/philosophy.json, checked by check.js)
    pf = ixd / 'philosophy.json'
    if pf.exists():
        ph = json.loads(pf.read_text(encoding='utf-8')); ph.pop('_comment', None)
        ix['ph'] = {**ph, 'mods': [{k: v for k, v in m.items() if k not in ('q', 'src')} for m in ph['mods']]}
    s = s.replace('/*__IX__*/null', page_json(ix))
    print(f'[{TARGET}] interactions: {len(ix["p"])} curated pieces, {len(ix["t"])} terms, {len(ix["pending"])} pending')
else:
    s = s.replace('/*__IX__*/null', 'null')

# Ghost's weapon ratings: DIM wish list, Aegis's Endgame Analysis, default perk / combo tiers
# (tools/build-ratings.mjs; validated again in the page by Core.prepGhostRatings). Both targets get them.
assert '/*__RATE__*/null' in s
rate_path = root / 'data/ratings.json'
if rate_path.exists():
    s = s.replace('/*__RATE__*/null', page_json(json.loads(rate_path.read_text(encoding='utf-8'))))
    print(f'[{TARGET}] ratings: {rate_path.stat().st_size // 1024} KB')
else:
    s = s.replace('/*__RATE__*/null', 'null')
    print('warning: data/ratings.json missing; run node tools/build-ratings.mjs')
# Aegis's Endgame Analysis, all 27 tabs Ghost reads (tools/build-aegis.mjs; validated in the page by Core.prepAegis).
assert '/*__AE__*/null' in s
ae_path = root / 'data/aegis.json'
s = s.replace('/*__AE__*/null', page_json(json.loads(ae_path.read_text(encoding='utf-8'))) if ae_path.exists() else 'null')

# reference data (icons, breakers, Clarity + Data Compendium); run tools/build-defs.mjs to refresh
OUT.mkdir(exist_ok=True)
defs_path = root / 'data/defs.json'
assert '/*__DEFS__*/null' in s
if defs_path.exists():
    d = json.loads(defs_path.read_text(encoding='utf-8'))
    # icons come from the sprite sheet (tools/fetch-icons.mjs + tools/build-sprite.py), never from bungie.net:
    # replace every icon path with its index in the sheet and ship the sheet next to the page.
    # Prefers the WebP sheet (Pillow); falls back to the PNG from tools/build-sprite.ps1.
    # In CI (no data/raw cache) the committed data/sprite-index.json stands in for data/raw/icons/list.json.
    # tools/append-sprite.py grows the committed index (and sheet) without the cache, so the longer list wins
    lsts = [p for p in [root / 'data/raw/icons/list.json', root / 'data/sprite-index.json'] if p.exists()]
    lst = max(lsts, key=lambda p: len(json.loads(p.read_text(encoding='utf-8')))) if lsts else None
    spr = next((p for p in [root / 'data/sprite.webp', root / 'data/sprite.png'] if p.exists()), None)
    if lst and spr:
        tails = json.loads(lst.read_text(encoding='utf-8'))
        if lst.name == 'list.json':  # keep the CI copy in step with the local cache
            (root / 'data/sprite-index.json').write_text(json.dumps(tails, separators=(',', ':')), encoding='utf-8', newline='\n')
        idx = {t: i for i, t in enumerate(tails)}
        ix = lambda t: idx.get(t, -1) if t else -1
        for m in ('pi', 'pw', 'pa'):
            for p in d.get(m, {}).values(): p[0] = ix(p[0])
        for st in d['sets']:
            for p in st['p']: p['i'] = ix(p.get('i'))
        for c in d['sub'].values():
            for e in c.values():
                e['i'] = ix(e.get('i'))
                for lst2 in e['s'].values():
                    for a in lst2: a['i'] = ix(a.get('i'))
        fname = 'icons' + spr.suffix
        d['spr'] = {'n': len(idx), 'c': 48, 'r': -(-len(idx) // 48), 'f': fname}
        # artifact + artifact perk icons (data/interactions/artifacts.json keeps Bungie paths): tail -> sprite cell
        afp = root / 'data/interactions/artifacts.json'
        if afp.exists():
            at = [t for a in json.loads(afp.read_text(encoding='utf-8')) for t in [a.get('i')] + [p[4] for p in a.get('p', []) if len(p) > 4]]
            d['ai'] = {t.rsplit('/', 1)[-1]: idx[t.rsplit('/', 1)[-1]] for t in at if isinstance(t, str) and t.rsplit('/', 1)[-1] in idx}
        for old in OUT.glob('icons.*'):
            if old.name != fname: old.unlink()
        shutil.copyfile(spr, OUT / fname)
        print('sprite:', fname, spr.stat().st_size, 'bytes')
    else:
        print('warning: no sprite sheet; run node tools/fetch-icons.mjs and python tools/build-sprite.py')
    # JSON inside <script>: "</" and "<!--" are the only sequences that can end the script or switch the parser
    # into its escaped state, so neither may appear in the data (both escapes stay valid JSON/JS strings)
    defs = json.dumps(d, separators=(',', ':'), ensure_ascii=False).replace('</', '<\\/').replace('<!--', '<\\u0021--').replace('\u2028', '\\u2028').replace('\u2029', '\\u2029')
    assert '</' not in defs and '<!--' not in defs
    s = s.replace('/*__DEFS__*/null', defs)
else:
    print('warning: data/defs.json missing; building without icons/reference data')

# ---- hosted target: strict Content Security Policy (GitHub Pages can't send headers, so it's a <meta>) ----
if TARGET == 'hosted':
    # no third-party stylesheets/fonts at runtime (CSP font-src 'self' data:, and no requests to Google)
    s = re.sub(r'\s*<link rel="preconnect" href="https://fonts\.googleapis\.com">', '', s)
    s = re.sub(r'\s*<link href="https://fonts\.googleapis\.com/[^"]*" rel="stylesheet">', '', s)
    assert 'fonts.googleapis' not in s and 'fonts.gstatic' not in s
    scripts = re.findall(r'<script>(.*?)</script>', s, flags=re.S)
    assert scripts and len(scripts) == s.count('<script'), 'every script must be a plain inline <script> (no src, no attributes)'
    assert not re.search(r'<[^>]+\son[a-z]+\s*=', s.split('<script>')[0]), 'inline event handler attribute in the page markup'
    hashes = ' '.join("'sha256-%s'" % base64.b64encode(hashlib.sha256(x.encode('utf-8')).digest()).decode() for x in scripts)
    csp = '; '.join([
        "default-src 'none'",
        f"script-src {hashes}",
        "connect-src 'self' https://www.bungie.net",
        "img-src 'self' data: https://www.bungie.net",
        # 'unsafe-inline' for styles only: the UI sets hundreds of style="" attributes (rarity / element / pane
        # colours as CSS variables, bar widths) and adds <style> blocks for the sprite and Compendium classes.
        # Style hashes can't cover style attributes. Every value placed in them is a number, a constant, a
        # validated #hex colour or Core.sanitizeCss output, never raw user or API text.
        "style-src 'self' 'unsafe-inline'",
        "font-src 'self' data:",
        "frame-src 'self'",    # the Fashion tab's 3D page (fashion/view.html), which has its own CSP
        "manifest-src 'self'",
        "worker-src 'self'",
        "base-uri 'none'",
        "form-action 'none'",
        "object-src 'none'",
    ])
    meta = f'<meta http-equiv="Content-Security-Policy" content="{csp}">\n<meta name="referrer" content="no-referrer">\n'
    assert s.count('<meta charset="utf-8">') == 1
    s = s.replace('<meta charset="utf-8">\n', '<meta charset="utf-8">\n' + meta, 1)
    (OUT / 'csp.txt').write_text(csp + '\n', encoding='utf-8', newline='\n')
    print('CSP:', len(scripts), 'script hashes')

(OUT / 'index.html').write_text(s, encoding='utf-8', newline='\n')

# ---- installable web app (hosted copies): manifest, home-screen icons, offline service worker ----
for n in ('icon-192.png', 'icon-512.png'):
    if (root / 'data' / n).exists(): shutil.copyfile(root / 'data' / n, OUT / n)
sprite_name = next((f.name for f in OUT.glob('icons.*')), None)
(OUT / 'manifest.webmanifest').write_text(json.dumps({
    'name': 'Ghost', 'short_name': 'Ghost', 'start_url': './', 'scope': './', 'display': 'standalone',
    'background_color': '#170f1c', 'theme_color': '#170f1c', 'orientation': 'any',
    'icons': [{'src': 'icon-192.png', 'sizes': '192x192', 'type': 'image/png'}, {'src': 'icon-512.png', 'sizes': '512x512', 'type': 'image/png', 'purpose': 'any maskable'}],
}, indent=1), encoding='utf-8', newline='\n')
version = hashlib.sha1(s.encode('utf-8')).hexdigest()[:10]
assets = ['./', 'index.html', 'manifest.webmanifest', 'icon-192.png', 'icon-512.png'] + ([sprite_name] if sprite_name else []) + ['art/' + f.name for f in art_files]
# Security (GHOST_PLAN): cache only this build's own static files. Never cache bungie.net, API calls,
# anything with an Authorization header, or any URL not in ASSETS. Old caches are deleted on activate.
(OUT / 'sw.js').write_text(f'''// Offline cache for hosted copies. The version changes with every build, so updates replace the cache.
const CACHE = 'ghost-{version}';
const ASSETS = {json.dumps(assets)};
const SCOPE = new URL('./', self.registration.scope).pathname;
const PATHS = new Set(ASSETS.map(a => SCOPE + (a === './' ? '' : a)));
// install bypasses the HTTP cache (GitHub Pages sends max-age=600), so a new worker never stores the old page
self.addEventListener('install', e => {{ e.waitUntil(caches.open(CACHE).then(c => c.addAll(ASSETS.map(a => new Request(a, {{ cache: 'reload' }})))).then(() => self.skipWaiting())); }});
self.addEventListener('activate', e => {{ e.waitUntil(caches.keys().then(ks => Promise.all(ks.filter(k => k !== CACHE).map(k => caches.delete(k)))).then(() => self.clients.claim())); }});
const PAGE = new Set([SCOPE, SCOPE + 'index.html']);
// this build's static files only. The page itself is network-first (revalidated, so a deploy shows on the next
// open); the cache answers only offline. Art, icons and the manifest are cache-first, refreshed in the background.
self.addEventListener('fetch', e => {{
  const r = e.request, u = new URL(r.url);
  if (r.method !== 'GET' || u.origin !== location.origin || !PATHS.has(u.pathname) || r.headers.has('Authorization')) return;
  e.respondWith(caches.open(CACHE).then(async c => {{
    const hit = await c.match(r, {{ ignoreSearch: true }});
    if (PAGE.has(u.pathname)) {{
      try {{ const res = await fetch(u.pathname, {{ cache: 'no-cache', credentials: 'same-origin' }}); if (res.ok && res.type === 'basic') c.put(r, res.clone()); return res; }}
      catch {{ return hit || Response.error(); }}
    }}
    const net = fetch(r).then(res => {{ if (res.ok && res.type === 'basic') c.put(r, res.clone()); return res; }}).catch(() => hit);
    return hit || net;
  }}));
}});
''', encoding='utf-8', newline='\n')
print(f'[{TARGET}] wrote PWA files (sw version {version})')
print(f'[{TARGET}] wrote {OUT.name}/index.html', len(s.encode('utf-8')), 'bytes')
