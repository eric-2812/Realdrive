// Bakes trees.json: node trees.cjs <origin> <models url folder> <meshoptimizer url> <out dir> [name...]
const { chromium } = require('playwright'); const fs = require('fs'); const { execFileSync } = require('child_process');
const png = (f, url) => fs.writeFileSync(f, Buffer.from(url.split(',')[1], 'base64')), url = (f) => 'data:image/png;base64,' + fs.readFileSync(f).toString('base64');
(async () => { const [, , origin, models, meshopt, out, ...only] = process.argv; const all = JSON.parse(fs.readFileSync(__dirname + '/trees.json')); fs.mkdirSync(out, { recursive: true });
  const b = await chromium.launch({ args: ['--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--js-flags=--max-old-space-size=6000'] });
  const queue = only.length ? only : Object.keys(all);
  const one = async () => { while (queue.length) { const n = queue.shift(), t = Date.now(), p = await b.newPage(); p.on('pageerror', (e) => { console.log(n, 'ERR', e.stack); process.exit(1); }); p.on('console', (m) => m.type() !== 'warning' && console.log(m.text().slice(0, 300)));
    await p.goto(`${origin}/tools/bake/trees.html?name=${n}&models=${encodeURIComponent(models)}&meshopt=${encodeURIComponent(meshopt)}&o=${encodeURIComponent(JSON.stringify(all[n]))}`); await p.waitForFunction(() => window.ready, null, { timeout: 170000 }); const r = await p.evaluate(() => window.result);
    png(`${out}/leaf_${n}.png`, r.atlas); if (r.bark) png(`${out}/bark_${n}.png`, r.bark);
    // Colour-correct and bleed the edges before the far picture is taken from it.
    execFileSync('python3', [__dirname + '/leaves.py', out, n]);
    const f = await p.evaluate(([a, k]) => window.far(a, k, 512, 512), [url(`${out}/leaf_${n}.png`), r.bark ? url(`${out}/bark_${n}.png`) : null]); png(`${out}/${n}.png`, f.png); execFileSync('python3', [__dirname + '/leaves.py', out, n, 'far']);
    fs.writeFileSync(`${out}/${n}.json`, JSON.stringify({ aspect: f.aspect, top: f.top, parts: r.parts })); console.log(n, 'aspect', f.aspect.toFixed(2), 'clusters', r.clusters, 'tris', Object.values(r.parts).map((x) => x.I.length / 3).join('+'), ((Date.now() - t) / 1000).toFixed(0) + 's'); await p.close(); } };
  await Promise.all([one(), one()]); await b.close(); })();
