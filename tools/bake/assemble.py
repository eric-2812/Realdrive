#!/usr/bin/env python3
"""Turns the baked images and CC0 photos into the small web textures in public/tex.
usage: assemble.py <photos dir> <baked dir> <out dir> [pictures [name ...]]   (pictures: only the baked ones, quicker)"""
import sys, os, json, glob
import numpy as np
from PIL import Image, ImageDraw, ImageFilter
from scipy.ndimage import gaussian_filter as G
P, B, O = sys.argv[1:4]; os.makedirs(O, exist_ok=True); rs = np.random.RandomState(7)
photo = lambda n, s=None: (lambda i: np.asarray(i if s is None else i.resize((s, s), Image.LANCZOS), np.float32))(Image.open(f'{P}/{n}_diff_1k.jpg').convert('RGB'))
def save(n, a, q=82):
    i = a if isinstance(a, Image.Image) else Image.fromarray(np.clip(a, 0, 255).astype(np.uint8)); i.save(f'{O}/{n}.webp', quality=q, method=6, exact=True)
lum = lambda a: a @ np.array([.299, .587, .114], np.float32)
noise = lambda h, w, s, sd=0: (lambda n: (n - n.mean()) / (n.std() + 1e-6))(G(np.random.RandomState(sd).randn(h, w), s, mode='wrap'))
def tint(a, rgb, contrast=1.0, chroma=0.35):
    """Recolour a photo: average becomes rgb; keep its contrast and a little of its own hue."""
    m = a.mean((0, 1)); l = lum(a)[..., None] / lum(m[None])[0]; own = a / np.maximum(lum(a)[..., None], 1) / (m / lum(m[None])[0]); return np.array(rgb, np.float32) * (1 + (l - 1) * contrast) * (1 + (own - 1) * chroma)
# --- facades and trees -------------------------------------------------------------
KEEP_NORMALS = ('fac_brick', 'fac_stone', 'fac_industrial', 'gnd_res')  # the others are smooth plaster: a normal map adds nothing
for f in glob.glob(f'{B}/*_color.png'):
    n = os.path.basename(f)[:-10]
    if os.path.exists(f'{O}/{n}.webp') and os.path.getmtime(f'{O}/{n}.webp') > os.path.getmtime(f): continue
    save(n, Image.open(f).convert('RGB'), 80)
    if n in KEEP_NORMALS: save(n + '_n', Image.open(f'{B}/{n}_normal.png').convert('RGB'), 80)
def tone(i, sat, mul):
    a = np.asarray(i, np.float32); c = a[..., :3]; l = (c @ np.array([.3, .59, .11], np.float32))[..., None]
    return Image.fromarray(np.dstack([((l + (c - l) * sat) * np.array(mul, np.float32)).clip(0, 255), a[..., 3:]]).astype(np.uint8), i.mode)
# pictures already finished by paint.cjs and trees.cjs: leaves, bark, far trees, cars, signs, props
for f in sorted(sum([glob.glob(f'{B}/{k}*.png') for k in ('leaf_', 'bark_', 'tree_', 'bush', 'car_', 'prop_', 'street', 'signs', 'tuft', 'manhole')], [])):
    n = os.path.basename(f)[:-4]
    if sys.argv[5:] and n not in sys.argv[5:]: continue
    i = Image.open(f); cut = n.startswith(('leaf_', 'tree_', 'bush', 'signs', 'tuft', 'manhole')); size = 512 if n.startswith(('bark_', 'prop_')) else None
    i = i.convert('RGBA' if cut else 'RGB')
    if size and i.width > size: i = i.resize((size, size), Image.LANCZOS)
    if n.startswith('prop_rock'): i = tone(i, 0.2, (1.05, 1.02, 0.96))   # boulders came very orange
    if n == 'tuft': i = tone(i, 0.95, (0.66, 0.78, 0.6))
    save(n, i, 84)
if 'pictures' in sys.argv: sys.exit()
# --- ground detail: multiplied over the aerial photo, so average is mid grey ----------
def detail(n, src, contrast, chroma=.35, s=512):
    a = photo(src, s); low = np.stack([G(a[..., k], s / 16, mode='wrap') for k in range(3)], -1); r = a / np.maximum(low, 8); l = lum(r)[..., None]; r = (1 + (l - 1) * contrast) * (1 + (r / np.maximum(l, .05) - 1) * chroma); r *= 1 / r.mean(); save(n, 127.5 * r, 80)
detail('detail_grass', 'leafy_grass', 1.25, .5); detail('detail_soil', 'dry_ground_rocks', .8); detail('detail_hard', 'asphalt_04', 1.0, .1); detail('detail_litter', 'forest_ground_04', 1.2)
detail('detail_asphalt', 'worn_asphalt', .6, .15); detail('detail_gravel', 'rocky_trail', 1.15, .3)
# --- roads: 1 road width x 28 m; fine grain comes from detail_asphalt -------------------
def road(n, base, patches, cracks, seed):
    H, W = 2048, 1024; r = np.random.RandomState(seed); u = (np.arange(W) + .5) / W; a = np.ones((H, W), np.float32)
    a += .035 * noise(H, W, 90, seed) + .025 * noise(H, W, 22, seed + 1) + .02 * noise(H, W, (260, 5), seed + 2)
    for c in (.17, .37, .63, .83): a -= (.055 + .02 * noise(H, W, (300, 30), seed + 3)) * np.exp(-((u - c) / .045) ** 2)      # wheel tracks
    for c in (.27, .73): a -= .05 * np.exp(-((u - c) / .03) ** 2) * (1 + .5 * noise(H, W, (120, 12), seed + 4))              # oil line
    e = np.exp(-np.minimum(u, 1 - u) / .035); dust = np.clip(e * (1 + .5 * noise(H, W, (50, 9), seed + 5)), 0, 1)
    im = Image.new('L', (W, H), 128); d = ImageDraw.Draw(im)
    for _ in range(patches):
        w, h = r.randint(120, 420), r.randint(150, 620); x, y = r.randint(20, W - w - 20), r.randint(10, H - h - 10); v = r.randint(108, 146); d.rectangle((x, y, x + w, y + h), fill=v); d.rectangle((x, y, x + w, y + h), outline=92, width=r.randint(4, 9))
    a *= 1 + (np.asarray(im.filter(ImageFilter.GaussianBlur(1.6)), np.float32) - 128) / 128 * .8
    im = Image.new('L', (W, H), 0); d = ImageDraw.Draw(im)
    for _ in range(cracks):
        x, y = r.uniform(.05, .95) * W, r.uniform(0, H); home = r.choice([np.pi / 2, 0], p=[.65, .35]); ang = home + r.randn() * .2; sealed = r.rand() < .35; w = 9 if sealed else 2
        for _ in range(r.randint(20, 90)):
            ang += r.randn() * .2; ang += (home - ang) * .22; nx, ny = x + np.cos(ang) * 11, y + np.sin(ang) * 11
            for oy in (0, -H, H): d.line((x, y + oy, nx, ny + oy), fill=170 if sealed else 255, width=w)
            x, y = nx, ny
            if not 0 < x < W: break
    a *= 1 - .33 * np.asarray(im.filter(ImageFilter.GaussianBlur(.8)), np.float32) / 255
    c = np.array(base, np.float32) * a[..., None]; c += (np.array([150, 138, 116], np.float32) - c) * (.45 * dust)[..., None]; save(n, c, 84)
road('road_main', (100, 100, 99), 2, 4, 3); road('road_minor', (110, 108, 104), 6, 13, 5)
H, W = 1024, 512; u = (np.arange(W) + .5) / W; rut = np.exp(-((u - .27) / .1) ** 2) + np.exp(-((u - .73) / .1) ** 2); g = np.clip(np.exp(-((u - .5) / .09) ** 2) * (1 + .8 * noise(H, W, 12, 9)) + np.exp(-np.minimum(u, 1 - u) / .06) * (1 + .7 * noise(H, W, 10, 8)), 0, 1)[..., None] * .75
c = np.array([158, 134, 104], np.float32) * (1 + .13 * (rut - .5) + .05 * noise(H, W, 30, 4) + .04 * noise(H, W, (90, 6), 5))[..., None]; save('road_dirt', c * (1 - g) + np.array([112, 112, 66], np.float32) * (1 + .1 * noise(H, W, 3, 6))[..., None] * g)
# verge: gravel strip that fades out on both sides (u: asphalt -> field), 1.4 m x 5.6 m
H, W = 1024, 256; a = np.tile(photo('rocky_trail', 512), (2, 1, 1))[:, :W]; u = (np.arange(W) + .5) / W; al = np.clip((u - .10) / .12 + .45 * noise(H, W, 7, 11), 0, 1) * np.clip((.80 - u) / .24 + .5 * noise(H, W, 9, 12), 0, 1); save('verge', Image.fromarray(np.dstack([np.clip(tint(a, (139, 126, 106), 1.1), 0, 255), al * 255]).astype(np.uint8), 'RGBA'), 84)
# road paint, 1 m x 4 m, worn
H, W = 1024, 256; w = noise(H, W, 1.2, 21) * .5 + noise(H, W, 9, 22) * .55 + noise(H, W, 40, 23) * .35; al = np.clip(.93 - np.clip(w - .75, 0, 2) * .75, .12, 1); v = 222 + 9 * noise(H, W, 5, 24) + 5 * noise(H, W, 1, 25); save('paint', Image.fromarray(np.dstack([v, v, v - 6, al * 255]).clip(0, 255).astype(np.uint8), 'RGBA'), 84)
# --- plain photo materials ------------------------------------------------------------
save('sidewalk', tint(photo('concrete_pavement_02'), (158, 153, 145), 1.15, .3)); save('concrete', tint(photo('brushed_concrete'), (150, 146, 138), .8, .3)[:512, :512])
k = tint(photo('brushed_concrete', 512), (168, 165, 158), .7, .2); k[:, :5] *= .6; k[:, 256:260] *= .62; save('kerb', k)
t = photo('ceramic_roof_01'); l = lum(t)[..., None]; l = l / l.mean(); own = np.clip((t[..., :1] - t[..., 1:2]) / 60, -.6, 1); v = np.stack([noise(1024, 1024, 26, 31)] * 3, -1)
save('roof_tiles_a', np.array([148, 104, 84], np.float32) * (1 + (l - 1) * 1.0) * (1 + .10 * own + .06 * v)); save('roof_tiles_b', np.array([134, 104, 84], np.float32) * (1 + (l - 1) * 1.05) * (1 + .1 * own + .07 * v))
save('roof_flat', tint(photo('gravel_floor_02', 512), (150, 147, 140), .9)); save('grass', tint(photo('leafy_grass'), (104, 112, 62), 1.1, .7))
save('scarp_wall', tint(photo('rustic_stone_wall_02'), (146, 136, 118), .9, .5)); save('scarp_rock', tint(photo('dry_ground_rocks'), (150, 134, 110), 1.1, .6))
# wrought iron balcony railing, 1.2 m x 1.0 m
i = Image.new('L', (1024, 1024), 0); d = ImageDraw.Draw(i)
for x in range(0, 1024, 102): d.rectangle((x + 44, 40, x + 58, 1010), fill=255); d.ellipse((x + 33, 480, x + 69, 540), outline=255, width=11)
d.rectangle((0, 14, 1024, 52), fill=255); d.rectangle((0, 948, 1024, 974), fill=255); d.rectangle((0, 150, 1024, 164), fill=255); i = i.resize((256, 256), Image.LANCZOS); g = np.full((256, 256), 42.) + 5 * noise(256, 256, 4, 41); save('railing', Image.fromarray(np.dstack([g, g + 1, g + 3, np.asarray(i)]).clip(0, 255).astype(np.uint8), 'RGBA'))
print(len(os.listdir(O)), 'files', round(sum(os.path.getsize(f'{O}/{f}') for f in os.listdir(O)) / 1e6, 2), 'MB')
