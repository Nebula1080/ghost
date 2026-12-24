"""Build the Fashion tab's data (hosted build only) from Bungie's manifest.

  python tools/build-fashion.py            -> data/fashion/index.json + data/fashion/icons.bin
  python tools/build-fashion.py --refresh  downloads a fresh gear database first

index.json: every shader, armor ornament and armor piece that has a 3D model, with the names of its model files on
bungie.net. icons.bin: a 10x10 RGB thumbnail (300 bytes) of each icon, used to recognise icons in a screenshot.
Needs data/raw/items.json (npm run defs) and Pillow. Downloads are cached in data/raw/.
"""
import argparse, io, json, re, sqlite3, time, urllib.request, zipfile
from concurrent.futures import ThreadPoolExecutor
from pathlib import Path
from PIL import Image

root = Path(__file__).parent.parent
raw, out = root / 'data/raw', root / 'data/fashion'
ap = argparse.ArgumentParser(); ap.add_argument('--refresh', action='store_true'); REFRESH = ap.parse_args().refresh
BASE = 'https://www.bungie.net'
SLOTS = ['head', 'arms', 'chest', 'legs', 'class', 'shader']
BUCKET = {3448274439: 0, 3551918588: 1, 14239492: 2, 20886954: 3, 1585787867: 4}
CHANNELS = ['662199250', '1367384683', '218592586']       # armor dye slots 0, 1, 2
HEX = re.compile(r'^[0-9a-f]{32}$')

def get(path):
    for n in range(4):
        try: return urllib.request.urlopen(urllib.request.Request(BASE + path, headers={'User-Agent': 'Mozilla/5.0'}), timeout=60).read()
        except Exception:
            if n == 3: raise
            time.sleep(1 + n)

gear = raw / 'gear.db'
if REFRESH or not gear.exists():
    m = json.loads(get('/Platform/Destiny2/Manifest/'))['Response']
    z = zipfile.ZipFile(io.BytesIO(get(m['mobileGearAssetDataBases'][-1]['path'])))
    gear.write_bytes(z.read(z.namelist()[0]))
db = sqlite3.connect(gear)
assets = {i & 0xffffffff: j for i, j in db.execute('select id, json from DestinyGearAssetsDefinition')}
items = json.loads((raw / 'items.json').read_text(encoding='utf-8')); items = items.get('Response', items)

def stem(name, ext):
    assert name.endswith(ext) and HEX.match(name[:-len(ext)]), name
    return name[:-len(ext)]
def where(i):
    cat = (i.get('plug') or {}).get('plugCategoryIdentifier', '')
    if cat == 'shader': return 5
    if 'armor_skins' in cat:
        for n, s in enumerate(SLOTS[:5]):
            if re.search(s + r'\d*$', cat): return n
    if i.get('itemType') == 2: return BUCKET.get((i.get('inventory') or {}).get('bucketTypeHash'))
def klass(i):
    cat = (i.get('plug') or {}).get('plugCategoryIdentifier', '')
    for n, c in enumerate(('titan', 'hunter', 'warlock')):
        if c in cat: return n
    return i.get('classType', 3)

tex, geo, gears, icons = {}, {}, {}, {}
num = lambda d, k: d.setdefault(k, len(d))
rows, seen, skipped = [], {}, 0
for i in sorted(items.values(), key=lambda i: (0 if i.get('plug') else 1, -i.get('index', 0))):   # ornaments first, newest first
    p = i['displayProperties']; slot = where(i)
    if slot is None or not p.get('name') or not p.get('icon'): continue
    a = assets.get(i['hash'])
    try:
        a = json.loads(a); c = a['content'][0]
        names = [stem(a['gear'][0], '.js'), [stem(g, '.tgxm') for g in c.get('geometry', [])], [stem(t, '.tgxm.bin') for t in c['textures']]]
        icon = re.match(r'^/common/destiny2_content/icons/([0-9a-f]{32})\.(jpg|png)$', p['icon'])
        if not icon or (slot < 5 and not names[1]): raise KeyError
    except (TypeError, KeyError, IndexError): skipped += 1; continue
    tb = i.get('translationBlock') or {}
    dye = lambda q: {str(d['channelHash']): d['dyeHash'] for d in tb.get(q) or []}
    default, custom, locked = dye('defaultDyes'), dye('customDyes'), dye('lockedDyes')
    row = lambda *maps: [next((m[ch] for m in maps if ch in m), 0) for ch in CHANNELS]
    body = lambda k: (c.get(k) or {}).get('geometry')
    key = (p['name'], slot, klass(i), icon[0], tuple(names[1]))
    if key in seen: continue
    # exotic ornaments only fit one exotic; the item's own text names it
    fits = re.search(r'change the appearance of (?:the )?(.{3,60}?)\.(?:\s|$)', p.get('description', '')) if slot < 5 and i.get('plug') else None
    seen[key] = 1
    g = list(range(len(names[1])))
    rows.append([i['hash'], p['name'], num(icons, icon[1] + ('' if icon[2] == 'jpg' else '!')), slot, klass(i), 1 if i.get('plug') else 0, num(gears, names[0]),
                 [num(geo, x) for x in names[1]], [num(tex, x) for x in names[2]], body('male_index_set') if body('male_index_set') not in (None, g) else 0,
                 body('female_index_set') if body('female_index_set') not in (None, g) else 0, row(locked) if any(row(locked)) else 0, row(custom, default) if any(row(custom, default)) else 0]
                + ([fits[1]] if fits else []))
assert len(rows) > 5000, 'too few items: is data/raw/items.json complete?'

cache = raw / 'fashion-icons'; cache.mkdir(parents=True, exist_ok=True)
def thumb(k):
    name = k[:32] + ('.png' if k.endswith('!') else '.jpg'); f = cache / name
    if not f.exists(): f.write_bytes(get('/common/destiny2_content/icons/' + name))
    im = Image.open(f).convert('RGB'); w, h = im.size
    return im.crop((round(w * .0625), round(h * .0625), round(w * .9375), round(h * .9375))).resize((10, 10), Image.BOX).tobytes()
with ThreadPoolExecutor(12) as pool: thumbs = list(pool.map(thumb, icons))

out.mkdir(exist_ok=True)
data = {'v': 1, 'tex': ''.join(tex), 'geo': ''.join(geo), 'gear': ''.join(gears), 'icons': list(icons), 'items': rows}
(out / 'index.json').write_text(json.dumps(data, separators=(',', ':'), ensure_ascii=False), encoding='utf-8', newline='\n')
(out / 'icons.bin').write_bytes(b''.join(thumbs))
print(len(rows), 'items,', len(icons), 'icons,', len(tex), 'textures,', skipped, 'without a 3D model;', *(f'{f.name} {f.stat().st_size // 1024} KB' for f in out.iterdir()))
print('exotic ornaments:', sum(len(r) > 13 for r in rows), '; e.g.', [(r[1], r[13]) for r in rows if len(r) > 13][:4])
