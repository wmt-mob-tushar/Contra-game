# Builds the Super Mario Bros. assets for the Android app from the emulator captures.
import json, sys, os, subprocess
from PIL import Image
SRC, DST = sys.argv[1], sys.argv[2]
P = json.load(open(f'{SRC}/palettes.json'))
def rgb(c): return (c & 255, (c >> 8) & 255, (c >> 16) & 255, 255)
NES = [rgb(c) for c in P['nes']]
SPR = [rgb(c) for c in P['spr']]
def pal(*idx): return [None] + [NES[i] for i in idx]
PALS = {
  'mario': pal(0x16, 0x27, 0x18), 'fire': pal(0x37, 0x27, 0x16),
  'g': [None] + SPR[5:8], 'r': [None] + SPR[9:12], 'b': [None] + SPR[13:16],
}
chr_sp = Image.open(f'{SRC}/sp_tiles.png').convert('L')
chr_bg = Image.open(f'{SRC}/bg_tiles.png').convert('L')
LV = {0: 0, 90: 1, 170: 2, 255: 3}
def tile(sheet, t, h=False, v=False):
    tx, ty = t % 16, t // 16
    return [[LV[sheet.getpixel((tx * 8 + (7 - x if h else x), ty * 8 + (7 - y if v else y)))] for x in range(8)] for y in range(8)]
def meta(rows, p, sheet=chr_sp, mirror=True):
    """rows of tile ids (or (id,'hv')); equal left/right tiles are mirrored like the NES game does."""
    w = max(len(r) for r in rows) * 8; h = len(rows) * 8
    im = Image.new('RGBA', (w, h), (0, 0, 0, 0))
    for r, row in enumerate(rows):
        for c, t in enumerate(row):
            fl = ''
            if isinstance(t, tuple): t, fl = t
            if t == 0xfc and sheet is chr_sp: continue
            hflip = 'h' in fl or (mirror and c == 1 and len(row) == 2 and row[0] == row[1])
            T = tile(sheet, t, hflip, 'v' in fl)
            for y in range(8):
                for x in range(8):
                    if T[y][x]: im.putpixel((c * 8 + x, r * 8 + y), p[T[y][x]])
    return im
def crop(im):
    bb = im.getbbox(); return im.crop(bb) if bb else im, bb
sprites = {}  # name -> (image, ax, ay)
def add(name, im, ax=None, ay=None, keep=False):
    if not keep:
        full_h = im.height; full_w = im.width
        c, bb = crop(im)
        if bb is None: return
        # anchor: bottom-centre of the full metasprite box
        ax = (full_w // 2 - bb[0]) if ax is None else ax - bb[0]
        ay = (full_h - bb[1]) if ay is None else ay - bb[1]
        im = c
    else:
        ax = 0 if ax is None else ax; ay = 0 if ay is None else ay
    sprites[name] = (im, ax, ay)
BIG = {'walk0': [0, 1, 2, 3, 4, 5, 6, 7], 'walk1': list(range(8, 16)), 'walk2': list(range(16, 24)), 'skid': list(range(24, 32)), 'jump': list(range(32, 40)),
       'climb0': [8, 9, 0x28, 0x29, 0x2a, 0x2b, 0x5c, 0x5d], 'climb1': [8, 9, 10, 11, 12, 13, 0x5e, 0x5f], 'crouch': [0xfc, 0xfc, 8, 9, 0x58, 0x59, 0x5a, 0x5a],
       'fire': [8, 9, 0x28, 0x29, 0x2a, 0x2b, 0x0e, 0x0f], 'stand': [0, 1, 0x4c, 0x4d, 0x4a, 0x4a, 0x4b, 0x4b], 'grow': [0xfc, 0xfc, 0, 1, 0x4c, 0x4d, 0x4e, 0x4e]}
SMALL = {'walk0': [0x32, 0x33, 0x34, 0x35], 'walk1': [0x36, 0x37, 0x38, 0x39], 'walk2': [0x3a, 0x37, 0x3b, 0x3c], 'skid': [0x3d, 0x3e, 0x3f, 0x40], 'jump': [0x32, 0x41, 0x42, 0x43],
         'climb0': [0x32, 0x33, 0x90, 0x91], 'climb1': [0x3a, 0x37, 0x92, 0x93], 'dead': [0x9e, 0x9e, 0x9f, 0x9f], 'stand': [0x3a, 0x37, 0x4f, 0x4f]}
rows = lambda ts: [ts[i:i + 2] for i in range(0, len(ts), 2)]
MPALS = {'n': PALS['mario'], 'f': PALS['fire'], 's1': PALS['g'], 's2': PALS['r'], 's3': PALS['b']}
for pk, p in MPALS.items():
    for k, ts in BIG.items(): add(f'mb_{k}_{pk}', meta(rows(ts), p), 8, 32)
    for k, ts in SMALL.items():
        if pk == 'f': continue
        add(f'ms_{k}_{pk}', meta(rows(ts), p), 8, 16)
add('goomba', meta([[0x70, 0x71], [0x72, 0x73]], PALS['b']), 8, 16)
add('goomba_flat', meta([[0xef, 0xef]], PALS['b']), 8, 8)
add('koopa_0', meta([[0xfc, 0xa0], [0xa1, 0xa2], [0xa3, 0xa4]], PALS['g']), 8, 24)
add('koopa_1', meta([[0xfc, 0xa5], [0xa6, 0xa7], [0xa8, 0xa9]], PALS['g']), 8, 24)
add('shell', meta([[0x6c, 0x6c], [0x6d, 0x6d]], PALS['g']), 8, 16)
add('shell_wake', meta([[0x6e, 0x6e], [0x6d, 0x6d]], PALS['g']), 8, 16)
add('mushroom', meta([[0x76, 0x77], [0x78, 0x79]], PALS['r']), 8, 16)
add('oneup', meta([[0x76, 0x77], [0x78, 0x79]], PALS['g']), 8, 16)
for i, pk in enumerate(['mario', 'g', 'r', 'b']):
    add(f'flower_{i}', meta([[0xd6, 0xd6], [0xd9, 0xd9]], PALS[pk]), 8, 16)
    add(f'star_{i}', meta([[0x8d, 0x8d], [0xe4, 0xe4]], PALS[pk]), 8, 16)
for i, t in enumerate([0x60, 0x61, 0x62, 0x63]):
    add(f'coinspin_{i}', meta([[t], [(t, 'v')]], PALS['r'], mirror=False), 4, 16)
for i, t in enumerate([0x64, 0x65, 0x66, 0x67]): add(f'fireball_{i}', meta([[t]], PALS['r'], mirror=False), 4, 4)
add('fragment', meta([[0x84]], PALS['b'], mirror=False), 4, 4)
add('flag', meta([[0x7e, 0x7f], [(0x7e, 'v'), (0x7f, 'v')]], PALS['g'], mirror=False), 0, 0, keep=True)
SCORE = {'100': [0xf6, 0xfb], '200': [0xf7, 0xfb], '400': [0xf8, 0xfb], '500': [0xf9, 0xfb], '800': [0xfa, 0xfb], '1000': [0xf6, 0xfb, 0xfb], '2000': [0xf7, 0xfb, 0xfb],
         '4000': [0xf8, 0xfb, 0xfb], '5000': [0xf9, 0xfb, 0xfb], '8000': [0xfa, 0xfb, 0xfb], '1UP': [0xfd, 0xfe]}
for k, ts in SCORE.items(): add('score_' + k, meta([ts], PALS['r'], mirror=False), None, None)
# explosions straight from the captured clusters (pal 2)
M = {m['id']: m for m in json.load(open(f'{SRC}/spr/meta.json'))}
for i, cid in enumerate([60, 63, 65]):
    m = M[cid]; im = Image.new('RGBA', (m['w'], m['h']), (0, 0, 0, 0))
    for k, v in enumerate(m['idx']):
        if v: im.putpixel((k % m['w'], k // m['w']), rgb(m['pal'][v]))
    add(f'boom_{i}', im, m['w'] // 2, m['h'] // 2, keep=True)
# background metatiles (16x16) for interactive blocks
IMG = [rgb(c) for c in P['img']]
OW3 = [None, NES[0x27], NES[0x17], NES[0x0f]]
for i, c in enumerate([0x27, 0x17, 0x07]):
    p = [None, NES[c], NES[0x17], NES[0x0f]]
    add(f'qblock_{i}', meta([[0x53, 0x54], [0x55, 0x56]], p, chr_bg, False), 0, 0, keep=True)
    add(f'coin_{i}', meta([[0xa5, 0xa6], [0xa7, 0xa8]], p, chr_bg, False), 0, 0, keep=True)
add('used', meta([[0x57, 0x58], [0x59, 0x5a]], OW3, chr_bg, False), 0, 0, keep=True)
add('brick', meta([[0x45, 0x45], [0x47, 0x47]], [None, NES[0x36], NES[0x17], NES[0x0f]], chr_bg, False), 0, 0, keep=True)
add('bbrick', meta([[0x45, 0x45], [0x47, 0x47]], [None, NES[0x3c], NES[0x1c], NES[0x0f]], chr_bg, False), 0, 0, keep=True)
# HUD font from the background tiles (white), coin icon, title cursor, copyright
W = (252, 252, 252, 255)
chars = '0123456789ABCDEFGHIJKLMNOPQRSTUVWXYZ'
for i, ch in enumerate(chars): add('font_' + ch, meta([[i]], [None, W, W, W], chr_bg, False), 0, 0, keep=True)
add('font_-', meta([[0x28]], [None, W, W, W], chr_bg, False), 0, 0, keep=True)
add('font_x', meta([[0x29]], [None, W, W, W], chr_bg, False), 0, 0, keep=True)
add('font_!', meta([[0x2b]], [None, W, W, W], chr_bg, False), 0, 0, keep=True)
for i, c in enumerate([0x27, 0x17, 0x07]): add(f'hudcoin_{i}', meta([[0x2e]], [None, NES[c], NES[0x0f], NES[0x0f]], chr_bg, False), 0, 0, keep=True)
add('cursor', meta([[0xce]], [None, NES[0x0f], NES[0x16], NES[0x36]], chr_bg, False), 0, 0, keep=True)
# pack atlas (simple shelf packing)
items = sorted(sprites.items(), key=lambda kv: -kv[1][0].height)
AW = 512; x = y = sh = 0; place = {}
for name, (im, ax, ay) in items:
    if x + im.width > AW: x = 0; y += sh + 1; sh = 0
    place[name] = (x, y, im.width, im.height, ax, ay); x += im.width + 1; sh = max(sh, im.height)
atlas = Image.new('RGBA', (AW, y + sh + 1), (0, 0, 0, 0))
for name, (im, ax, ay) in items: atlas.paste(im, place[name][:2])
atlas.save(f'{DST}/atlas.png')
json.dump({k: dict(zip(['x', 'y', 'w', 'h', 'ax', 'ay'], v)) for k, v in place.items()}, open(f'{DST}/atlas.json', 'w'))
print('sprites', len(place), 'atlas', atlas.size)
# level: stitched background with interactive cells cleared to the sky colour
SKY = NES[0x22]
lv = json.load(open(f'{SRC}/w11.json')); bg = Image.open(f'{SRC}/w11_bg.png').convert('RGBA')
DYN = {0x51, 0x52, 0xc0, 0xc1, 0xc2, 0x57, 0x58, 0x60, 0x5f, 0x59, 0x5a, 0x5b, 0x5c, 0x5d, 0x5e}
def clear(img, cols, color, skip_cols=()):
    for c, col in enumerate(cols):
        if col is None: continue
        for r, v in enumerate(col):
            if v in DYN and c not in skip_cols:
                for yy in range(16):
                    for xx in range(16):
                        if c * 16 + xx < img.width: img.putpixel((c * 16 + xx, 32 + r * 16 + yy), color)
clear(bg, lv['cols'], SKY, skip_cols=(205,))
bg.save(f'{DST}/world11.png')
bo = json.load(open(f'{SRC}/bonus.json')); bimg = Image.open(f'{SRC}/bonus_bg.png').convert('RGBA')
clear(bimg, bo['cols'], NES[0x0f])
bimg.save(f'{DST}/bonus.png')
def snap(x): return round((x - 2) / 8) * 8
enemies = [{'t': 'goomba' if s['id'] == 6 else 'koopa', 'x': snap(s['x']), 'y': s['y'] + 24} for s in lv['spawns'] if s['id'] in (0, 6)]
cols = [c if c is not None else [0] * 13 for c in lv['cols']]
cols[205] = [v if v != 0x52 else 0 for v in cols[205]]
json.dump({'width': lv['width'], 'cols': cols, 'enemies': enemies, 'bonus': {'width': bo['width'], 'cols': bo['cols']},
           'flagCol': 198, 'castleDoorX': 204 * 16 + 8, 'warpCol': 57, 'exitCol': 163, 'startX': 40}, open(f'{DST}/level.json', 'w'))
# title: background only, HUD rows + 2P line + top score cleared (drawn live)
t = Image.open(f'{SRC}/title_bg.png').convert('RGBA')
def blank(tx0, ty0, tx1, ty1):
    for yy in range(ty0 * 8, ty1 * 8):
        for xx in range(tx0 * 8, tx1 * 8): t.putpixel((xx, yy), SKY)
blank(0, 2, 32, 4); blank(9, 18, 25, 19); blank(9, 20, 25, 21); blank(12, 23, 24, 24)
t.save(f'{DST}/title.png')
print('enemies', len(enemies))
