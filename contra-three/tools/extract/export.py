# Builds the game asset pack (map, collision, object states, sprite atlas, font)
# from the emulator captures in ../out. Output: contra-three/public/assets.
import json, os, sys
from PIL import Image, ImageDraw
from collections import deque

OUT = '/tmp/claude-1000/-home-wmt-tushar-WMT-WorkSpace-Demo/a87ba054-6ef0-4dec-b4c7-e5f480e0079a/scratchpad/out'
DST = '/home/wmt-tushar/WMT/WorkSpace/Demo/contra-three/public/assets'
os.makedirs(DST, exist_ok=True)
Y_OFF = 16          # nametable rows 28-29 show at the top of the screen
CAM_END = 3072      # camera x at the boss
LEVEL_W = CAM_END + 256

def P(*a): return os.path.join(OUT, *a)

# ---------------------------------------------------------------- map image
bg = Image.open(P('stage1_bg.png')).convert('RGB')
stage = Image.new('RGB', (LEVEL_W, 240), (0, 0, 0))
stage.paste(bg.crop((0, 0, bg.width, 240 - Y_OFF)), (0, Y_OFF))
intact = Image.open(P('audio', 'bg_03600.png')).convert('RGB')   # boss screen, BG only
stage.paste(intact, (CAM_END, 0))
stage.save(os.path.join(DST, 'stage1.png'))

# ---------------------------------------------------------------- collision
tiles = json.load(open(P('stage1_tiles.json')))['tiles']
ncols = LEVEL_W // 8
FLOOR = {0x01, 0x02, 0x03, 0x04, 0x05, 0x48, 0x49, 0x4a, 0x4b}
WATER = {0xc3, 0xfe, 0xff, 0xfd} | set(range(0xe9, 0xf0)) | set(range(0xf9, 0xfd))
cols = []
for c in range(ncols):
    cc = min(c, len(tiles[0]) - 1)
    col = [tiles[r][cc] for r in range(28)]
    floors = []
    for r in range(28):
        t = col[r]
        if t in FLOOR and (r == 0 or col[r - 1] not in FLOOR):
            floors.append(r * 8 + Y_OFF)
    water = None
    if c * 8 < 3150:
        for r in range(14, 28):
            if col[r] in WATER:
                water = r * 8 + Y_OFF
                break
    # floors under water surface are not reachable as ground
    if water is not None:
        floors = [f for f in floors if f < water]
    cols.append({'f': floors, 'w': water})

bridges = []
for bx in (768, 1056):
    bridges.append({'x': bx, 'y': 96 + Y_OFF, 'segs': 4, 'segW': 32})

# ---------------------------------------------------------------- object state frames
dyn = json.load(open(P('cells', 'dyn.json')))
cell = {(c['wx'], c['wy']): c for c in dyn}

def comps(x, y, w, h):
    cs = [cell[(cx, cy)] for cx in range(x, x + w, 16) for cy in range(y, y + h, 16) if (cx, cy) in cell]
    times = sorted(set(f['f'] for c in cs for f in c['frames']))
    out, seen = [], set()
    for t in times:
        im = bg.crop((x, y, x + w, y + h)).copy()
        for c in cs:
            fr = [f for f in c['frames'] if f['f'] <= t] or [min(c['frames'], key=lambda f: f['f'])]
            f = max(fr, key=lambda f: f['f'])
            im.paste(Image.open(P('cells', f['fn'])), (c['wx'] - x, c['wy'] - y))
        k = im.tobytes()
        if k not in seen:
            seen.add(k); out.append(im)
    return out

sprites = {}   # name -> (RGBA image, ax, ay)

def add(name, im, ax=None, ay=None):
    im = im.convert('RGBA')
    if ax is None: ax = im.width // 2
    if ay is None: ay = im.height
    sprites[name] = (im, ax, ay)

def opaque(im):
    return im.convert('RGBA')

# pillbox sensor: closed, opening, open
pill = comps(320, 128, 32, 32)
for i, im in enumerate(pill[:3]): add(f'pill_{i}', opaque(im), 0, 0)
# rotating gun: closed, opening + directions (math angle degrees)
guns = []; seen = set()
for x, y in [(1248, 128), (2976, 160), (3104, 160), (1632, 96), (1824, 96)]:
    for im in comps(x, y, 32, 32):
        k = im.tobytes()
        if k not in seen: seen.add(k); guns.append(im)
add('gun_closed', guns[0], 0, 0); add('gun_open1', guns[1], 0, 0)
gdir = {180: 2, 210: 3, 240: 4, 150: 6, 120: 8, 90: 10, 60: 11, 270: 12}
for ang, i in gdir.items(): add(f'gun_{ang}', guns[i], 0, 0)
mir = lambda im: im.transpose(Image.FLIP_LEFT_RIGHT)
add('gun_0', mir(guns[2]), 0, 0); add('gun_30', mir(guns[6]), 0, 0)
add('gun_300', mir(guns[4]), 0, 0); add('gun_330', mir(guns[3]), 0, 0)
# rock cannon (rises from the cliff): all states in order
rock = comps(2048, 128, 32, 32)
for i, im in enumerate(rock): add(f'rock_{i}', im, 0, 0)
# bridge: destroyed look of each 32px segment
br = comps(768, 96, 128, 32)
last = br[-1]
for s in range(4): add(f'bridge_gone_{s}', last.crop((s * 32, 0, s * 32 + 32, 32)), 0, 0)
# boss cannons (64x32 strip at world 3200, nt y 96)
bc = comps(3200, 96, 64, 32)
for i, im in enumerate(bc): add(f'bosscannon_{i}', im, 0, 0)
# destroyed boss: BG-only frame after the explosion, world 3200..3328
dead = Image.open(P('audio', 'bg_04020.png')).convert('RGB')
add('boss_dead', dead.crop((3200 - CAM_END, 0, 256, 240)), 0, 0)

# ---------------------------------------------------------------- sprite clean-up helpers
def components(im):
    px = im.load(); w, h = im.size; seen = set(); comps_ = []
    for y in range(h):
        for x in range(w):
            if px[x, y][3] and (x, y) not in seen:
                q = deque([(x, y)]); seen.add((x, y)); pts = []
                while q:
                    a, b = q.popleft(); pts.append((a, b))
                    for dx in (-1, 0, 1):
                        for dy in (-1, 0, 1):
                            n = (a + dx, b + dy)
                            if 0 <= n[0] < w and 0 <= n[1] < h and n not in seen and px[n][3]:
                                seen.add(n); q.append(n)
                comps_.append(pts)
    return comps_

def clean(im, minpix=8):
    """Remove stray bullet dots (small detached blobs) from a captured frame."""
    im = im.convert('RGBA').copy(); px = im.load()
    for pts in components(im):
        if len(pts) < minpix:
            for p in pts: px[p] = (0, 0, 0, 0)
    return im

def crop_bbox(im):
    bb = im.getbbox()
    return im.crop(bb), bb

# ---------------------------------------------------------------- player
pf = json.load(open(P('player', 'frames.json')))
pidx = {f['file'][:-4]: f for v in pf.values() for f in v}
FEET = 12

def add_player(name, key, do_clean=False):
    f = pidx[key]; im = Image.open(P('player', key + '.png')).convert('RGBA')
    ox, oy = f['ox'], f['oy']
    if do_clean:
        im = clean(im); im2, bb = crop_bbox(im); ox += bb[0]; oy += bb[1]; im = im2
    add(name, im, -ox, -oy + FEET)

add_player('p_stand', 'idle_0')
for i, k in enumerate(['runR_1', 'runR_2', 'runR_3', 'runR_4', 'runR_5']): add_player(f'p_run_{i}', k)
for i, k in enumerate(['jump_1', 'jump_2', 'jump_3', 'jump_4']): add_player(f'p_jump_{i}', k)
add_player('p_prone', 'prone_1')
add_player('p_up', 'up_1')
for i, k in enumerate(['runUp_1', 'runUp_2', 'runUp_3']): add_player(f'p_runup_{i}', k)
for i, k in enumerate(['runDown_1', 'runDown_2', 'runDown_3']): add_player(f'p_rundown_{i}', k)
add_player('p_splash', 'drop_2')
add_player('p_swim_0', 'swim_7'); add_player('p_swim_1', 'swim_8')
add_player('p_dive_0', 'drop_5'); add_player('p_dive_1', 'drop_6')
add_player('p_swimup', 'swim_10', True)
add_player('p_swimfwd', 'swim_18', True)
add_player('p_die_0', 'die_31'); add_player('p_die_1', 'die_34'); add_player('p_dead', 'die_35')
add_player('p_fire', 'fire_1', True)
# run + shoot forward (gun level) frames, cleaned of bullets
rs, seen = [], set()
for f in pf['runFire'][1:9]:
    key = f['file'][:-4]; im = clean(Image.open(P('player', key + '.png')))
    im2, bb = crop_bbox(im)
    k = im2.tobytes()
    if k in seen or im2.width < 22: continue
    seen.add(k); rs.append((key, im2, f['ox'] + bb[0], f['oy'] + bb[1]))
for i, (key, im, ox, oy) in enumerate(rs): add(f'p_runfire_{i}', im, -ox, -oy + FEET)
print('runfire frames', len(rs))

# ---------------------------------------------------------------- enemies & effects from the catalog
meta = {m['id']: m for m in json.load(open(P('spr', 'meta.json')))}
def S(i, do_clean=False):
    im = Image.open(P('spr', f'{i}.png')).convert('RGBA')
    if do_clean: im = clean(im)
    return crop_bbox(im)[0]
run_ids = sorted([19, 21, 47, 50, 51, 286], key=lambda i: meta[i]['first'])
for n, i in enumerate(run_ids): add(f'soldier_run_{n}', S(i))
add('soldier_jump', S(325)); add('soldier_die', S(424))
add('sniper_fwd', S(49)); add('sniper_down', S(577)); add('sniper_up', S(150, True))
add('capsule', S(151), None, None)
add('falcon_R', S(347))
add('splash', S(303))
add('medal', S(0), 0, 0)
b = S(2); add('bullet', b, b.width // 2, b.height // 2)
for n, i in enumerate([345, 364, 351]): im = S(i); add(f'exp_s_{n}', im, im.width // 2, im.height // 2)
for n, i in enumerate([34, 35, 41]): im = S(i); add(f'exp_b_{n}', im, im.width // 2, im.height // 2)

# ---------------------------------------------------------------- font (ASCII tiles from CHR)
ft = Image.open(P('font_tiles.png')).convert('L')
WHITE = (252, 252, 252)
def glyph(code):
    tx, ty = code % 16, code // 16
    g = ft.crop((tx * 8, ty * 8, tx * 8 + 8, ty * 8 + 8)); im = Image.new('RGBA', (8, 8), (0, 0, 0, 0)); p = im.load(); gp = g.load()
    for y in range(8):
        for x in range(8):
            if gp[x, y] > 128: p[x, y] = WHITE + (255,)
            elif gp[x, y] > 40: p[x, y] = (188, 188, 188, 255)
    return im
for ch in '0123456789ABCDEFGHIJKLMNOPQRSTUVWXYZ.':
    code = 0x40 if ch == '.' else ord(ch)
    add('font_' + ch, glyph(code), 0, 0)

# falcon letter variants: replace the R glyph with font letters in the same colours
fal = sprites['falcon_R'][0]
fp = fal.load()
cols_ = {}
for y in range(fal.height):
    for x in range(fal.width):
        c = fp[x, y]
        if c[3]: cols_[c[:3]] = cols_.get(c[:3], 0) + 1
print('falcon colours', cols_)
cx0, cx1 = fal.width // 2 - 4, fal.width // 2 + 4
for L in 'MSFLB':
    im = fal.copy(); p = im.load()
    letter_col = None
    for y in range(fal.height):
        for x in range(cx0, cx1):
            if p[x, y][3] and p[x, y][:3] != (0, 0, 0):
                letter_col = letter_col or p[x, y]
    # clear centre and redraw letter with dark outline
    for y in range(0, fal.height):
        for x in range(cx0 - 1, cx1 + 1):
            p[x, y] = (0, 0, 0, 0)
    g = glyph(ord(L)); gp = g.load()
    oy = (fal.height - 8) // 2
    for y in range(8):
        for x in range(8):
            if gp[x, y][3]:
                for dx in (-1, 0, 1):
                    for dy in (-1, 0, 1):
                        X, Y = cx0 + x + dx, oy + y + dy
                        if 0 <= X < im.width and 0 <= Y < im.height and not p[X, Y][3]: p[X, Y] = (0, 0, 0, 255)
    for y in range(8):
        for x in range(8):
            if gp[x, y][3]: p[cx0 + x, oy + y] = (216, 40, 0, 255) if gp[x, y][0] > 200 else (252, 116, 96, 255)
    add('falcon_' + L, im)

# generated weapon bullets in NES colours
def ball(r, core, rim):
    s = r * 2 + 1; im = Image.new('RGBA', (s, s)); d = ImageDraw.Draw(im)
    d.ellipse((0, 0, s - 1, s - 1), fill=rim + (255,)); d.ellipse((r // 2, r // 2, s - 1 - r // 2, s - 1 - r // 2), fill=core + (255,))
    return im
for n, r in enumerate((2, 3, 4)): im = ball(r, (252, 252, 252), (216, 40, 0)); add(f'bullet_s_{n}', im, im.width // 2, im.height // 2)
im = ball(3, (252, 224, 168), (228, 92, 16)); add('bullet_f', im, im.width // 2, im.height // 2)
im = Image.new('RGBA', (16, 3)); d = ImageDraw.Draw(im); d.rectangle((0, 0, 15, 2), fill=(60, 188, 252, 255)); d.line((0, 1, 15, 1), fill=(252, 252, 252, 255))
add('laser', im, 8, 1)
eb = ball(2, (252, 252, 252), (248, 56, 0)); add('ebullet', eb, eb.width // 2, eb.height // 2)

# ---------------------------------------------------------------- pack atlas (shelf)
items = sorted(sprites.items(), key=lambda kv: -kv[1][0].height)
AW = 512; x = y = rowh = 0; rects = {}
for name, (im, ax, ay) in items:
    if x + im.width + 1 > AW: x = 0; y += rowh + 1; rowh = 0
    rects[name] = (x, y, im.width, im.height, ax, ay); x += im.width + 1; rowh = max(rowh, im.height)
AH = y + rowh + 1
atlas = Image.new('RGBA', (AW, AH))
for name, (im, ax, ay) in sprites.items():
    r = rects[name]; atlas.paste(im, (r[0], r[1]))
atlas.save(os.path.join(DST, 'atlas.png'))
json.dump({k: {'x': v[0], 'y': v[1], 'w': v[2], 'h': v[3], 'ax': v[4], 'ay': v[5]} for k, v in rects.items()}, open(os.path.join(DST, 'atlas.json'), 'w'))

# title screen
Image.open(P('b1.png')).convert('RGB').save(os.path.join(DST, 'title.png'))

# ---------------------------------------------------------------- level data
def snap_floor(x, y):
    c = cols[max(0, min(ncols - 1, int(x) // 8))]
    cands = [f for f in c['f'] if f >= y - 12]
    return min(cands) if cands else y

snipers = []
for wx, top in [(303, 166), (623, 166), (1265, 85), (2353, 117)]:
    x = wx + 12; snipers.append({'x': x, 'y': snap_floor(x, top + 32)})
level = {
    'width': LEVEL_W, 'camEnd': CAM_END, 'cols': cols, 'bridges': bridges,
    'pillboxes': [{'x': 320, 'y': 128 + Y_OFF, 'drop': 'R'}, {'x': 1568, 'y': 128 + Y_OFF, 'drop': 'S'}, {'x': 2272, 'y': 160 + Y_OFF, 'drop': 'L'}],
    'guns': [{'x': x, 'y': y + Y_OFF} for x, y in [(1248, 128), (1632, 96), (1824, 96), (2976, 160), (3104, 160)]],
    'rocks': [{'x': x, 'y': y + Y_OFF} for x, y in [(2048, 128), (2176, 32), (2752, 96)]],
    'snipers': snipers,
    'capsules': [{'trigger': 200, 'y': 70, 'drop': 'M'}, {'trigger': 1080, 'y': 70, 'drop': 'S'}, {'trigger': 1490, 'y': 60, 'drop': 'F'}, {'trigger': 2320, 'y': 110, 'drop': 'B'}],
    'boss': {'x': 3200, 'wall': 3214, 'core': {'x': 3222, 'y': 156, 'w': 28, 'h': 38},
             'cannons': [{'x': 3220, 'y': 130}, {'x': 3248, 'y': 130}], 'sniper': {'x': 3236, 'y': 64},
             'cannonY': 96 + Y_OFF, 'floorY': 208},
    'start': {'x': 48, 'y': 0},
}
json.dump(level, open(os.path.join(DST, 'level1.json'), 'w'))
print('sprites', len(sprites), 'atlas', AW, AH, 'cols', ncols)
