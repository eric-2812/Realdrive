// Procedural textures, painted on canvases. The same canvases feed the 3D preview
// and are encoded to DDS for Assetto Corsa. No downloaded images, no licences to worry about.

import { encodeDDS } from '../core/dds.js';
import { encodeDDSDXT1 } from '../core/dxt.js';
import { MATERIALS } from '../core/acpack.js';

function rng(seed) {
  let s = seed >>> 0 || 1;
  return () => {
    s ^= s << 13; s ^= s >>> 17; s ^= s << 5;
    return (s >>> 0) / 4294967296;
  };
}

function canvas(w, h) {
  const c = document.createElement('canvas');
  c.width = w;
  c.height = h;
  return c;
}

/** Fill with a base colour plus per-pixel noise and soft blotches (tileable). */
function noisy(ctx, w, h, [r, g, b], amount, seed, blotch = 0) {
  const rand = rng(seed);
  const img = ctx.createImageData(w, h);
  // Low-frequency tileable variation from a few wrapped sine waves.
  const waves = Array.from({ length: 4 }, () => [1 + Math.floor(rand() * 4), 1 + Math.floor(rand() * 4), rand() * 6.28]);
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      let low = 0;
      for (const [fx, fy, ph] of waves) low += Math.sin((x / w) * fx * 6.283 + (y / h) * fy * 6.283 + ph);
      const n = (rand() - 0.5) * amount + low * blotch;
      const i = (y * w + x) * 4;
      img.data[i] = r + n;
      img.data[i + 1] = g + n;
      img.data[i + 2] = b + n * 0.8;
      img.data[i + 3] = 255;
    }
  }
  ctx.putImageData(img, 0, 0);
}

function grass() {
  const c = canvas(512, 512), ctx = c.getContext('2d');
  noisy(ctx, 512, 512, [84, 112, 52], 34, 11, 7);
  const rand = rng(5);
  for (let i = 0; i < 2500; i++) {
    ctx.fillStyle = `rgba(${40 + rand() * 60},${80 + rand() * 60},${30 + rand() * 30},0.5)`;
    ctx.fillRect(rand() * 512, rand() * 512, 1 + rand() * 2, 2 + rand() * 4);
  }
  return c;
}

function asphalt(lines) {
  const W = 512, H = 1024;
  const c = canvas(W, H), ctx = c.getContext('2d');
  noisy(ctx, W, H, [72, 72, 74], 30, 21, 3);
  // Gravel shoulders at both edges (u < 0.07 and u > 0.93).
  const sh = Math.round(W * 0.07);
  for (const x0 of [0, W - sh]) {
    const g = ctx.createImageData(sh, H);
    const rand = rng(x0 + 3);
    for (let i = 0; i < g.data.length; i += 4) {
      const v = 105 + (rand() - 0.5) * 50;
      g.data[i] = v + 8; g.data[i + 1] = v + 2; g.data[i + 2] = v - 10; g.data[i + 3] = 255;
    }
    ctx.putImageData(g, x0, 0);
  }
  // Darker tyre tracks along each lane.
  for (const u of [0.24, 0.38, 0.62, 0.76]) {
    const g = ctx.createLinearGradient(W * (u - 0.05), 0, W * (u + 0.05), 0);
    g.addColorStop(0, 'rgba(0,0,0,0)');
    g.addColorStop(0.5, 'rgba(0,0,0,0.12)');
    g.addColorStop(1, 'rgba(0,0,0,0)');
    ctx.fillStyle = g;
    ctx.fillRect(W * (u - 0.05), 0, W * 0.1, H);
  }
  const srand = rng(99);
  for (let i = 0; i < 9000; i++) {
    const v = 50 + srand() * 90;
    ctx.fillStyle = `rgba(${v},${v},${v + 3},0.6)`;
    ctx.fillRect(W * 0.07 + srand() * W * 0.86, srand() * H, 1.5, 1.5);
  }
  if (lines) {
    ctx.fillStyle = 'rgba(235,235,230,0.92)';
    const lw = Math.round(W * 0.018);
    ctx.fillRect(Math.round(W * 0.09), 0, lw, H); // edge lines
    ctx.fillRect(Math.round(W * 0.91) - lw, 0, lw, H);
    // Centre dashes: 3 m painted, 9 m gap over a 12 m repeat.
    ctx.fillRect(Math.round(W / 2 - lw / 2), 0, lw, H * 0.25);
  }
  return c;
}

function dirt() {
  const c = canvas(512, 512), ctx = c.getContext('2d');
  noisy(ctx, 512, 512, [128, 106, 78], 40, 31, 6);
  const rand = rng(9);
  for (let i = 0; i < 1500; i++) {
    const v = 90 + rand() * 90;
    ctx.fillStyle = `rgba(${v},${v * 0.9},${v * 0.75},0.8)`;
    ctx.fillRect(rand() * 512, rand() * 512, 1 + rand() * 3, 1 + rand() * 3);
  }
  return c;
}

/** One floor (3.2 m) by 4 m of facade, with a window. */
function wall(base, frame) {
  const c = canvas(256, 256), ctx = c.getContext('2d');
  noisy(ctx, 256, 256, base, 14, base[0], 2);
  ctx.fillStyle = frame;
  ctx.fillRect(70, 50, 116, 120);
  const grad = ctx.createLinearGradient(0, 56, 0, 164);
  grad.addColorStop(0, '#5d7387');
  grad.addColorStop(1, '#2c3a47');
  ctx.fillStyle = grad;
  ctx.fillRect(78, 58, 100, 104);
  ctx.fillStyle = frame;
  ctx.fillRect(125, 58, 6, 104);
  ctx.fillStyle = 'rgba(0,0,0,0.18)';
  ctx.fillRect(0, 250, 256, 6);
  return c;
}

function roof(tiles) {
  const c = canvas(256, 256), ctx = c.getContext('2d');
  if (!tiles) {
    noisy(ctx, 256, 256, [96, 96, 98], 26, 41, 4);
    return c;
  }
  noisy(ctx, 256, 256, [150, 66, 48], 22, 43, 3);
  ctx.fillStyle = 'rgba(60,20,10,0.45)';
  for (let y = 0; y < 256; y += 16) ctx.fillRect(0, y, 256, 3);
  for (let y = 0; y < 256; y += 16) for (let x = (y / 16) % 2 ? 0 : 16; x < 256; x += 32) ctx.fillRect(x, y, 2, 16);
  return c;
}

function tree() {
  const W = 256, H = 512;
  const c = canvas(W, H), ctx = c.getContext('2d');
  ctx.clearRect(0, 0, W, H);
  ctx.fillStyle = '#4a3423';
  ctx.fillRect(W / 2 - 9, H * 0.62, 18, H * 0.38);
  const rand = rng(77);
  // Foliage drawn as many small blobs inside a cone; y=0 is the top of the tree.
  for (let i = 0; i < 900; i++) {
    const t = rand();
    const y = H * 0.04 + t * H * 0.66;
    const spread = (W * 0.46) * Math.min(1, 0.25 + t * 0.95);
    const x = W / 2 + (rand() * 2 - 1) * spread;
    const g = 70 + rand() * 60;
    ctx.fillStyle = `rgb(${g * 0.45},${g},${g * 0.35})`;
    ctx.beginPath();
    ctx.arc(x, y, 5 + rand() * 9, 0, Math.PI * 2);
    ctx.fill();
  }
  return c;
}

function concrete() {
  const c = canvas(256, 256), ctx = c.getContext('2d');
  noisy(ctx, 256, 256, [150, 148, 142], 24, 51, 3);
  ctx.fillStyle = 'rgba(40,40,40,0.35)';
  ctx.fillRect(0, 0, 256, 3); // panel joints every 4 m
  ctx.fillRect(0, 0, 3, 256);
  ctx.fillStyle = 'rgba(230,180,40,0.9)';
  ctx.fillRect(0, 232, 256, 10); // a reflective band low on the wall
  return c;
}

function rail() {
  const c = canvas(256, 256), ctx = c.getContext('2d');
  noisy(ctx, 256, 256, [170, 172, 176], 12, 61, 1);
  ctx.fillStyle = 'rgba(60,60,64,0.8)';
  for (let x = 0; x < 256; x += 64) ctx.fillRect(x, 0, 8, 256); // posts every metre
  ctx.fillStyle = 'rgba(210,212,216,1)';
  ctx.fillRect(0, 80, 256, 40); // beam
  return c;
}

// ---- Facades -----------------------------------------------------------------------
// Upper floors: one texture = one window bay (3.6 m) by one floor; v = 0 is the floor line.
// Ground floors: one bay by 4 m. The bottom 4% of every facade is plain (used for plinths).

function shade(hex, k) {
  const n = parseInt(hex.slice(1), 16);
  const f = (c) => Math.max(0, Math.min(255, Math.round(c * k)));
  return `rgb(${f(n >> 16)},${f((n >> 8) & 255)},${f(n & 255)})`;
}
function rgbOf(hex) {
  const n = parseInt(hex.slice(1), 16);
  return [n >> 16, (n >> 8) & 255, n & 255];
}

function glass(ctx, x, y, w, h, tint = ['#7f97ab', '#2f3d4a']) {
  const g = ctx.createLinearGradient(x, y, x + w * 0.6, y + h);
  g.addColorStop(0, tint[0]);
  g.addColorStop(1, tint[1]);
  ctx.fillStyle = g;
  ctx.fillRect(x, y, w, h);
  ctx.fillStyle = 'rgba(255,255,255,0.13)';
  ctx.beginPath();
  ctx.moveTo(x + w * 0.15, y);
  ctx.lineTo(x + w * 0.45, y);
  ctx.lineTo(x + w * 0.05, y + h * 0.7);
  ctx.lineTo(x, y + h * 0.7);
  ctx.lineTo(x, y + h * 0.25);
  ctx.closePath();
  ctx.fill();
}

function windowUnit(ctx, { x, y, w, h, frame, sill = true, shutters = null, bars = 1 }) {
  ctx.fillStyle = 'rgba(0,0,0,0.25)';
  ctx.fillRect(x - 4, y - 4, w + 8, h + 8); // reveal shadow
  ctx.fillStyle = frame;
  ctx.fillRect(x - 10, y - 10, w + 20, h + 20);
  glass(ctx, x, y, w, h);
  ctx.fillStyle = frame;
  if (bars >= 1) ctx.fillRect(x + w / 2 - 4, y, 8, h);
  ctx.fillRect(x, y + h * 0.38, w, 7);
  if (sill) {
    ctx.fillStyle = 'rgba(0,0,0,0.25)';
    ctx.fillRect(x - 18, y + h + 14, w + 36, 6);
    ctx.fillStyle = shade(frame.startsWith('#') ? frame : '#dddddd', 0.92);
    ctx.fillRect(x - 18, y + h + 6, w + 36, 10);
  }
  if (shutters) {
    const sw = w * 0.5;
    for (const sx of [x - 10 - sw - 4, x + w + 14]) {
      ctx.fillStyle = shutters;
      ctx.fillRect(sx, y - 10, sw, h + 20);
      ctx.fillStyle = 'rgba(0,0,0,0.22)';
      for (let k = y - 4; k < y + h + 8; k += 12) ctx.fillRect(sx + 4, k, sw - 8, 4);
    }
  }
}

function facadeCanvas(base, noiseAmt = 12, w = 512, h = 512) {
  const c = canvas(w, h), ctx = c.getContext('2d');
  noisy(ctx, w, h, rgbOf(base), noiseAmt, parseInt(base.slice(1), 16) % 997, 2);
  return [c, ctx];
}

function facadeRes(base, frame, opts = {}) {
  const [c, ctx] = facadeCanvas(base);
  // floor band (string course) at the bottom
  ctx.fillStyle = shade(base, 0.86);
  ctx.fillRect(0, 486, 512, 26);
  ctx.fillStyle = shade(base, 1.06);
  ctx.fillRect(0, 482, 512, 5);
  if (opts.balcony) {
    windowUnit(ctx, { x: 176, y: 90, w: 160, h: 380, frame, sill: false });
    ctx.fillStyle = 'rgba(30,30,32,0.95)';
    ctx.fillRect(130, 330, 252, 10);
    for (let k = 134; k < 380; k += 16) ctx.fillRect(k, 340, 5, 132);
    ctx.fillStyle = shade(base, 0.7);
    ctx.fillRect(120, 470, 272, 16); // slab
  } else {
    windowUnit(ctx, { x: 186, y: 120, w: 140, h: 230, frame, shutters: opts.shutters });
  }
  return c;
}

function facadeBrick() {
  const [c, ctx] = facadeCanvas('#8e4b37', 6);
  const rand = rng(91);
  for (let y = 0; y < 512; y += 16) {
    const off = (y / 16) % 2 ? 0 : 24;
    for (let x = -off; x < 512; x += 48) {
      const k = 0.85 + rand() * 0.3;
      ctx.fillStyle = `rgb(${142 * k},${74 * k},${54 * k})`;
      ctx.fillRect(x + 2, y + 2, 44, 12);
    }
  }
  windowUnit(ctx, { x: 186, y: 120, w: 140, h: 230, frame: '#efeae2' });
  ctx.fillStyle = '#d9d2c4';
  ctx.fillRect(170, 92, 172, 16); // lintel
  return c;
}

function facadeOffice() {
  const c = canvas(512, 512), ctx = c.getContext('2d');
  glass(ctx, 0, 0, 512, 512, ['#8aa3b8', '#3a4d5e']);
  ctx.fillStyle = '#3b4248'; // spandrel
  ctx.fillRect(0, 410, 512, 102);
  ctx.fillStyle = '#9aa3aa'; // mullions
  for (const x of [0, 254, 508]) ctx.fillRect(x - 4, 0, 8, 512);
  ctx.fillRect(0, 404, 512, 8);
  return c;
}

function facadeIndustrial() {
  const [c, ctx] = facadeCanvas('#a9adb0', 8);
  for (let x = 0; x < 512; x += 32) {
    ctx.fillStyle = 'rgba(0,0,0,0.14)';
    ctx.fillRect(x, 0, 10, 512);
    ctx.fillStyle = 'rgba(255,255,255,0.12)';
    ctx.fillRect(x + 12, 0, 6, 512);
  }
  ctx.fillStyle = '#5f666c';
  ctx.fillRect(0, 60, 512, 70);
  glass(ctx, 20, 70, 472, 50, ['#9fb2c0', '#46586a']);
  ctx.fillStyle = '#5f666c';
  for (let x = 20; x < 500; x += 118) ctx.fillRect(x, 70, 6, 50);
  ctx.fillStyle = '#6e7377';
  ctx.fillRect(0, 490, 512, 22);
  return c;
}

function facadeHouse(base, shutters) {
  const [c, ctx] = facadeCanvas(base, 14);
  ctx.fillStyle = shade(base, 0.85);
  ctx.fillRect(0, 494, 512, 18);
  windowUnit(ctx, { x: 196, y: 140, w: 120, h: 190, frame: '#f2efe8', shutters });
  return c;
}

function facadeStone() {
  const [c, ctx] = facadeCanvas('#b9ad98', 10);
  const rand = rng(17);
  for (let y = 0; y < 512; y += 40) {
    let x = -rand() * 60;
    while (x < 512) {
      const w = 60 + rand() * 70;
      ctx.strokeStyle = 'rgba(70,60,45,0.45)';
      ctx.lineWidth = 3;
      ctx.strokeRect(x, y, w, 40);
      x += w;
    }
  }
  // arched window
  ctx.fillStyle = '#6d6150';
  ctx.beginPath();
  ctx.moveTo(196, 380);
  ctx.lineTo(196, 200);
  ctx.arc(256, 200, 60, Math.PI, 0);
  ctx.lineTo(316, 380);
  ctx.closePath();
  ctx.fill();
  ctx.save();
  ctx.clip();
  glass(ctx, 196, 140, 120, 240, ['#5d6c78', '#222b33']);
  ctx.restore();
  return c;
}

function groundShop() {
  const [c, ctx] = facadeCanvas('#d8d2c6', 10);
  ctx.fillStyle = '#4a4a4a'; // plinth (bottom 4% plain)
  ctx.fillRect(0, 476, 512, 36);
  ctx.fillStyle = '#2b2f33'; // shop frame
  ctx.fillRect(28, 96, 456, 380);
  glass(ctx, 40, 108, 300, 360, ['#9fb0bd', '#38444f']);
  ctx.fillStyle = '#3a3026'; // door
  ctx.fillRect(352, 108, 120, 368);
  glass(ctx, 366, 122, 92, 200, ['#8698a6', '#2c3640']);
  ctx.fillStyle = '#c9a54a'; // handle
  ctx.fillRect(448, 300, 8, 40);
  ctx.fillStyle = '#26323b'; // sign band
  ctx.fillRect(28, 30, 456, 56);
  ctx.fillStyle = 'rgba(255,255,255,0.75)';
  ctx.fillRect(70, 50, 180, 14);
  return c;
}

function groundRes() {
  const [c, ctx] = facadeCanvas('#cfc6b6', 12);
  ctx.fillStyle = '#8c8578'; // stone plinth
  ctx.fillRect(0, 448, 512, 64);
  ctx.fillStyle = 'rgba(0,0,0,0.25)';
  ctx.fillRect(0, 446, 512, 4);
  windowUnit(ctx, { x: 186, y: 150, w: 140, h: 220, frame: '#ece6da', sill: true });
  ctx.fillStyle = 'rgba(25,25,25,0.9)'; // grille
  for (let x = 186; x <= 326; x += 20) ctx.fillRect(x, 150, 4, 220);
  ctx.fillRect(186, 250, 140, 4);
  return c;
}

// ---- Trees -------------------------------------------------------------------------

function treeBroad() {
  const W = 256, H = 512;
  const c = canvas(W, H), ctx = c.getContext('2d');
  ctx.fillStyle = '#4b3726';
  ctx.beginPath();
  ctx.moveTo(W / 2 - 10, H);
  ctx.lineTo(W / 2 - 6, H * 0.45);
  ctx.lineTo(W / 2 + 6, H * 0.45);
  ctx.lineTo(W / 2 + 10, H);
  ctx.fill();
  ctx.strokeStyle = '#4b3726';
  ctx.lineWidth = 5;
  for (const [dx, y] of [[-50, 0.5], [46, 0.55], [-30, 0.38]]) {
    ctx.beginPath();
    ctx.moveTo(W / 2, H * (y + 0.12));
    ctx.lineTo(W / 2 + dx, H * y);
    ctx.stroke();
  }
  const rand = rng(31);
  // crown: an irregular round cluster, darker underneath
  for (let i = 0; i < 1600; i++) {
    const a = rand() * Math.PI * 2, r = Math.sqrt(rand());
    const x = W / 2 + Math.cos(a) * r * W * 0.46;
    const y = H * 0.36 + Math.sin(a) * r * H * 0.3;
    const light = 0.55 + 0.45 * (1 - (y - H * 0.06) / (H * 0.6)) + (rand() - 0.5) * 0.2;
    ctx.fillStyle = `rgb(${50 * light},${105 * light},${38 * light})`;
    ctx.beginPath();
    ctx.arc(x, y, 4 + rand() * 7, 0, Math.PI * 2);
    ctx.fill();
  }
  return c;
}

function treeConifer() {
  const W = 256, H = 512;
  const c = canvas(W, H), ctx = c.getContext('2d');
  ctx.fillStyle = '#3e2c1e';
  ctx.fillRect(W / 2 - 7, H * 0.8, 14, H * 0.2);
  const rand = rng(53);
  for (let i = 0; i < 2200; i++) {
    const t = rand(); // 0 top .. 1 bottom of the crown
    const y = H * 0.03 + t * H * 0.8;
    const half = W * 0.46 * t * (0.85 + 0.15 * Math.sin(t * 40));
    const x = W / 2 + (rand() * 2 - 1) * half;
    const light = 0.6 + 0.4 * (1 - t) + (rand() - 0.5) * 0.25;
    ctx.fillStyle = `rgb(${28 * light},${72 * light},${40 * light})`;
    ctx.fillRect(x - 3, y - 2, 6 + rand() * 6, 3 + rand() * 3);
  }
  return c;
}

// ---- Roadside ----------------------------------------------------------------------

function sidewalkTex() {
  // 2 m x 2 m of 40 cm paving slabs.
  const c = canvas(512, 512), ctx = c.getContext('2d');
  noisy(ctx, 512, 512, [176, 172, 164], 14, 71, 2);
  const rand = rng(72);
  for (let y = 0; y < 512; y += 102.4) {
    for (let x = 0; x < 512; x += 102.4) {
      const k = 0.92 + rand() * 0.14;
      ctx.fillStyle = `rgba(${176 * k},${172 * k},${164 * k},0.55)`;
      ctx.fillRect(x + 3, y + 3, 96, 96);
    }
  }
  ctx.fillStyle = 'rgba(70,68,64,0.55)';
  for (let k = 0; k <= 512; k += 102.4) {
    ctx.fillRect(k - 1.5, 0, 3, 512);
    ctx.fillRect(0, k - 1.5, 512, 3);
  }
  return c;
}

function kerbTex() {
  const c = canvas(256, 256), ctx = c.getContext('2d');
  noisy(ctx, 256, 256, [196, 194, 188], 16, 73, 2);
  ctx.fillStyle = 'rgba(60,60,60,0.5)';
  for (let x = 0; x < 256; x += 128) ctx.fillRect(x, 0, 3, 256); // joints every 1 m
  return c;
}

function guardrailTex() {
  // W-beam: v runs across the beam height, u along 4 m.
  const c = canvas(512, 128), ctx = c.getContext('2d');
  const g = ctx.createLinearGradient(0, 0, 0, 128);
  for (const [t, v] of [[0, 150], [0.18, 215], [0.32, 120], [0.5, 205], [0.68, 120], [0.82, 215], [1, 150]]) g.addColorStop(t, `rgb(${v},${v + 3},${v + 6})`);
  ctx.fillStyle = g;
  ctx.fillRect(0, 0, 512, 128);
  const rand = rng(74);
  for (let i = 0; i < 900; i++) {
    ctx.fillStyle = `rgba(${90 + rand() * 60},${80 + rand() * 50},70,0.15)`;
    ctx.fillRect(rand() * 512, rand() * 128, 2 + rand() * 6, 1 + rand() * 2);
  }
  ctx.fillStyle = 'rgba(40,40,44,0.8)'; // bolts at the splice every 4 m
  for (const y of [40, 88]) for (const x of [6, 18]) ctx.fillRect(x, y, 5, 5);
  return c;
}

function lampTex() {
  const c = canvas(64, 64), ctx = c.getContext('2d');
  noisy(ctx, 64, 64, [72, 76, 80], 10, 75, 1);
  return c;
}

let cache = null;

/** Canvases keyed by material name. */
export function materialCanvases() {
  if (cache) return cache;
  cache = {
    grass: grass(),
    asphalt_lines: asphalt(true),
    asphalt: asphalt(false),
    dirt: dirt(),
    wall_a: wall([214, 204, 182], '#efe9dc'),
    wall_b: wall([236, 234, 228], '#9a9a9a'),
    wall_c: wall([158, 92, 70], '#e8e2d6'),
    roof_flat: roof(false),
    roof_tiles: roof(true),
    concrete: concrete(),
    rail: rail(),
    tree: tree(),
    fac_res_a: facadeRes('#e2d3b5', '#f3efe6', { shutters: '#4f6b4a' }),
    fac_res_b: facadeRes('#efece6', '#8f8f8f', { balcony: true }),
    fac_brick: facadeBrick(),
    fac_office: facadeOffice(),
    fac_industrial: facadeIndustrial(),
    fac_house_a: facadeHouse('#f1ece2', '#6b4a33'),
    fac_house_b: facadeHouse('#e3c79a', '#40566e'),
    fac_house_c: facadeHouse('#d9b9a8', null),
    fac_stone: facadeStone(),
    gnd_shop: groundShop(),
    gnd_res: groundRes(),
    sidewalk: sidewalkTex(),
    kerb: kerbTex(),
    guardrail: guardrailTex(),
    lamp: lampTex(),
    tree_broad: treeBroad(),
    tree_conifer: treeConifer(),
  };
  return cache;
}

/** DDS bytes keyed by texture file name (as referenced by the KN5 materials). */
export function materialTextures() {
  const out = {};
  for (const [name, c] of Object.entries(materialCanvases())) {
    const data = c.getContext('2d').getImageData(0, 0, c.width, c.height).data;
    // Opaque textures go DXT1 (8x smaller); trees keep their alpha.
    out[MATERIALS[name].texture] = name.startsWith('tree') ? encodeDDS(data, c.width, c.height) : encodeDDSDXT1(data, c.width, c.height);
  }
  return out;
}
