"""Strand versions of the shared ability icons. Bungie's Strand subclasses reuse the blue Stasis icons for class
abilities and jumps (no green version exists in the manifest), so tools/build-defs.mjs names them "strand~<file>" and
the sprite tools draw them here: the same white symbol on the background of Bungie's own Strand ability icons."""
from PIL import Image

PREFIX = 'strand~'
# background of Bungie's Strand grenade icons from top to bottom (height, colour); it doesn't change sideways
BG = [(0, (9, 11, 10)), (.25, (10, 20, 12)), (.5, (15, 44, 22)), (.75, (24, 87, 44)), (1, (31, 120, 56))]
FLOOR = 40   # the Stasis background's red channel stays under this, so red above it is the white symbol

def base(tail):
    return tail[len(PREFIX):] if tail.startswith(PREFIX) else tail

def finish(im, tail):
    """The icon to put in the sheet: unchanged, or its Strand version when the name asks for one."""
    if not tail.startswith(PREFIX): return im
    im = im.convert('RGBA'); w, h = im.size; r, _, _, a = im.split()
    top = max(r.getextrema()[1], FLOOR + 1)
    sym = r.point([max(0, min(255, round((v - FLOOR) * 255 / (top - FLOOR)))) for v in range(256)])
    bg = Image.new('RGB', (1, h))
    for y in range(h):
        f = y / max(1, h - 1); k = next(k for k in range(1, len(BG)) if f <= BG[k][0]); (f0, c0), (f1, c1) = BG[k - 1], BG[k]
        bg.putpixel((0, y), tuple(round(p + (q - p) * (f - f0) / (f1 - f0)) for p, q in zip(c0, c1)))
    out = Image.composite(Image.new('RGB', (w, h), 'white'), bg.resize((w, h)), sym).convert('RGBA'); out.putalpha(a)
    return out
