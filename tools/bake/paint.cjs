// Paints car, sign and street textures and copies the props' own: node paint.cjs <origin> <models url folder> <models dir> <out dir>
const { chromium } = require('playwright'); const fs = require('fs'); const { execFileSync } = require('child_process');
(async () => { const [, , origin, url, dir, out] = process.argv; const b = await chromium.launch({ args: ['--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader'] }); const p = await b.newPage(); p.on('pageerror', (e) => { console.log('ERR', e.stack); process.exit(1); });
  await p.goto(`${origin}/tools/bake/paint.html?models=${encodeURIComponent(url)}`); await p.waitForFunction(() => window.ready, null, { timeout: 100000 }); for (const [n, u] of Object.entries(await p.evaluate(() => window.result))) fs.writeFileSync(`${out}/${n}.png`, Buffer.from(u.split(',')[1], 'base64')); await b.close();
  for (const [n, c] of Object.entries(JSON.parse(fs.readFileSync(__dirname + '/models.json')))) { const g = JSON.parse(fs.readFileSync(`${dir}/${c.src}/${c.src}.gltf`)), mats = new Set(); const re = c.nodes && new RegExp(c.nodes); for (const nd of g.nodes) if (nd.mesh !== undefined && (!re || re.test(nd.name))) for (const q of g.meshes[nd.mesh].primitives) mats.add(q.material); const m = g.materials[[...mats][0]], i = m.pbrMetallicRoughness.baseColorTexture; if (!i) { console.log(n, 'no texture', m.name); continue; } execFileSync('python3', ['-c', 'import sys;from PIL import Image;Image.open(sys.argv[1]).convert("RGB").save(sys.argv[2])', `${dir}/${c.src}/${g.images[g.textures[i.index].source].uri}`, `${out}/prop_${n}.png`]); }
  for (const f of ['tuft']) execFileSync('python3', ['-c', `
import sys, numpy as np
from PIL import Image
from scipy.ndimage import gaussian_filter as G
f = sys.argv[1]; a = np.asarray(Image.open(f), np.float32); al = a[..., 3:] / 255; w = np.stack([G(a[..., k] * al[..., 0], 5) for k in range(3)], -1) / np.maximum(G(al[..., 0], 5)[..., None], 1e-3); c = np.where(al > .5, a[..., :3], w)
Image.fromarray(np.dstack([c.clip(0, 255), a[..., 3]]).astype(np.uint8), 'RGBA').save(f)`, `${out}/${f}.png`]); console.log('painted'); })();
