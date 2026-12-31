// Where each texture comes from: baked files in public/tex (see tools/bake) or, for a
// few plain metal ones, drawn here. Works in the page and in workers.

const DRAWN = { awning, contact, rail, guardrail, lamp, lamp_glass: lampGlass, backdrop: plainLand, backdrop_near: plainLand };
/** Textures with see-through parts. */
export const HAS_ALPHA = /^(tree_|leaf_|bush|railing|verge|paint|signs|tuft|manhole|contact)/;

export const isDrawn = (name) => name in DRAWN;
export const drawTexture = (name) => DRAWN[name]();
export const textureUrl = (name, base) => new URL(`tex/${name}.webp`, base).href;

function rng(seed) {
  let s = seed >>> 0 || 1;
  return () => {
    s ^= s << 13; s ^= s >>> 17; s ^= s << 5;
    return (s >>> 0) / 4294967296;
  };
}

export function canvas(w, h) {
  if (typeof OffscreenCanvas !== 'undefined') return new OffscreenCanvas(w, h);
  return Object.assign(document.createElement('canvas'), { width: w, height: h });
}

/** Flat colour with fine grain and a little slow variation (tileable). */
function noisy(ctx, w, h, [r, g, b], amount, seed, blotch = 0) {
  const rand = rng(seed);
  const img = ctx.createImageData(w, h);
  const waves = Array.from({ length: 4 }, () => [1 + Math.floor(rand() * 4), 1 + Math.floor(rand() * 4), rand() * 6.28]);
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
    let low = 0;
    for (const [fx, fy, ph] of waves) low += Math.sin((x / w) * fx * 6.283 + (y / h) * fy * 6.283 + ph);
    const n = (rand() - 0.5) * amount + low * blotch;
    const i = (y * w + x) * 4;
    img.data[i] = r + n;
    img.data[i + 1] = g + n;
    img.data[i + 2] = b + n * 0.8;
    img.data[i + 3] = 255;
  }
  ctx.putImageData(img, 0, 0);
}

/** Concrete bridge parapet with a steel handrail on top (4 m x 1.3 m). */
function rail() {
  const c = canvas(512, 256), ctx = c.getContext('2d');
  noisy(ctx, 512, 256, [150, 147, 140], 12, 61, 2.5);
  const rand = rng(62);
  for (let i = 0; i < 70; i++) { // rain streaks
    const x = rand() * 512, y = 50 + rand() * 60, h = 40 + rand() * 120, g = ctx.createLinearGradient(0, y, 0, y + h);
    g.addColorStop(0, `rgba(70,66,58,${0.05 + rand() * 0.14})`);
    g.addColorStop(1, 'rgba(70,66,58,0)');
    ctx.fillStyle = g;
    ctx.fillRect(x, y, 3 + rand() * 12, h);
  }
  ctx.fillStyle = 'rgba(60,58,54,0.7)';
  for (const x of [0, 256]) ctx.fillRect(x, 48, 3, 208); // joints
  ctx.fillStyle = '#5c6166';
  ctx.fillRect(0, 0, 512, 48);
  ctx.fillStyle = '#8d9398';
  ctx.fillRect(0, 6, 512, 14);
  return c;
}

/** Galvanised steel of the guardrail: u runs along 4 m, v across the beam. */
function guardrail() {
  const c = canvas(512, 128), ctx = c.getContext('2d');
  noisy(ctx, 512, 128, [150, 154, 157], 14, 73, 3);
  const rand = rng(74);
  for (let i = 0; i < 260; i++) {
    ctx.fillStyle = `rgba(${96 + rand() * 50},${84 + rand() * 40},66,0.12)`;
    ctx.fillRect(rand() * 512, rand() * 128, 3 + rand() * 16, 1 + rand() * 3);
  }
  ctx.fillStyle = 'rgba(40,40,44,0.75)'; // splice and its bolts every 4 m
  ctx.fillRect(0, 0, 2, 128);
  for (const y of [26, 62, 98]) for (const x of [8, 22]) ctx.fillRect(x, y, 5, 5);
  return c;
}

/** Four striped canvases side by side: slope above, scalloped flap below. */
function awning() {
  const c = canvas(1024, 256), ctx = c.getContext('2d');
  [['#8f2f2b', '#e6dfd0'], ['#2f5a43', '#e4dfcf'], ['#34506f', '#e3e0d6'], ['#b98a3c', '#eae2cf']].forEach(([a, b], k) => {
    for (let i = 0; i < 8; i++) { ctx.fillStyle = i % 2 ? b : a; ctx.fillRect(k * 256 + i * 32, 0, 32, 256); }
  });
  const g = ctx.createLinearGradient(0, 0, 0, 256);
  g.addColorStop(0, 'rgba(0,0,0,0.12)'); g.addColorStop(0.7, 'rgba(0,0,0,0.02)'); g.addColorStop(0.8, 'rgba(0,0,0,0.3)'); g.addColorStop(0.83, 'rgba(0,0,0,0.06)'); g.addColorStop(1, 'rgba(0,0,0,0.2)');
  ctx.fillStyle = g;
  ctx.fillRect(0, 0, 1024, 256);
  return c;
}

/** Shade under a parked car. */
function contact() {
  const c = canvas(128, 128), ctx = c.getContext('2d'), img = ctx.createImageData(128, 128);
  for (let y = 0; y < 128; y++) for (let x = 0; x < 128; x++) {
    const edge = (v) => Math.min(1, (64 - Math.abs(v - 63.5)) / 26), k = edge(x) * edge(y);
    img.data[(y * 128 + x) * 4 + 3] = 205 * k * k * (3 - 2 * k);
  }
  ctx.putImageData(img, 0, 0);
  return c;
}

function lamp() {
  const c = canvas(64, 64);
  noisy(c.getContext('2d'), 64, 64, [84, 88, 91], 10, 75, 1);
  return c;
}

function lampGlass() {
  const c = canvas(16, 16), ctx = c.getContext('2d');
  ctx.fillStyle = '#e9e4d4';
  ctx.fillRect(0, 0, 16, 16);
  return c;
}

/** Distant land when there is no aerial photo. */
function plainLand() {
  const c = canvas(256, 256);
  noisy(c.getContext('2d'), 256, 256, [98, 106, 72], 14, 91, 5);
  return c;
}
