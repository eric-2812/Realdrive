"""Colour-corrects a leaf picture and bleeds leaf colour under the transparent area, so
mipmaps have no dark halos. usage: leaves.py <dir> <tree name> [far]"""
import sys
import numpy as np
from PIL import Image
from scipy.ndimage import gaussian_filter as G
d, n = sys.argv[1:3]; far = len(sys.argv) > 3; f = f'{d}/{n}.png' if far else f'{d}/leaf_{n}.png'
a = np.asarray(Image.open(f).convert('RGBA'), np.float32); al = a[..., 3:] / 255; c = a[..., :3]
lum = lambda x: (x @ np.array([.299, .587, .114], np.float32))[..., None]
if not far:
    # Every species ends at a believable average brightness; greens are kept off neon.
    want = {'tree_pine': (84, 96, 56), 'tree_fir': (62, 78, 54), 'tree_oak': (86, 98, 58), 'tree_broad': (84, 104, 58), 'tree_street': (88, 108, 62), 'bush': (100, 108, 74)}[n]
    m = (c * al).sum((0, 1)) / al.sum(); c = c * (np.array(want, np.float32) / m) ** .85; l = lum(c); c = l + (c - l) * .92
    # Twigs the correction left bluish go back to brown.
    blue = np.clip((c[..., 2:3] - c[..., 1:2] + 6) / 12, 0, 1); c = c * (1 - blue) + l * np.array([.98, .88, .74], np.float32) * blue
num, den = c * al, al.copy(); solid = al
for s in (2, 6, 20, 60):
    w = np.stack([G(num[..., k], s) for k in range(3)], -1); e = G(den[..., 0], s)[..., None]; fill = np.where(e > 1e-3, w / np.maximum(e, 1e-3), c); c = np.where(solid > .5, c, np.where(e > 1e-3, fill, c)); num = np.where(e > 1e-3, c, 0); den = (e > 1e-3).astype(np.float32); solid = np.maximum(solid, den * .51)
Image.fromarray(np.dstack([np.clip(c, 0, 255), a[..., 3]]).astype(np.uint8), 'RGBA').save(f)
