// Procedural textures, painted on canvases. The same canvases feed the 3D preview
// and are encoded to DDS for Assetto Corsa. No downloaded images, no licences to worry about.

import { encodeDDS } from '../core/dds.js';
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
  };
  return cache;
}

/** DDS bytes keyed by texture file name (as referenced by the KN5 materials). */
export function materialTextures() {
  const out = {};
  for (const [name, c] of Object.entries(materialCanvases())) {
    const data = c.getContext('2d').getImageData(0, 0, c.width, c.height).data;
    out[MATERIALS[name].texture] = encodeDDS(data, c.width, c.height);
  }
  return out;
}
