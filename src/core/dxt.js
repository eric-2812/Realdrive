// DXT1 (BC1) texture compression and DDS container, for aerial photos.
// 4 bits per pixel: an RGBA photo shrinks 8x, which keeps large tracks loadable.

import { mipmaps } from './dds.js';

function to565(r, g, b) {
  return ((r >> 3) << 11) | ((g >> 2) << 5) | (b >> 3);
}
function from565(c) {
  const r = (c >> 11) & 31, g = (c >> 5) & 63, b = c & 31;
  return [(r << 3) | (r >> 2), (g << 2) | (g >> 4), (b << 3) | (b >> 2)];
}

/** Compress one RGBA image (width and height multiples of 4, or smaller than 4) to DXT1 blocks. */
export function compressDXT1(rgba, w, h) {
  const bw = Math.max(1, Math.ceil(w / 4)), bh = Math.max(1, Math.ceil(h / 4));
  const out = new Uint8Array(bw * bh * 8);
  const view = new DataView(out.buffer);
  const px = new Int32Array(48);
  let o = 0;
  for (let by = 0; by < bh; by++) {
    for (let bx = 0; bx < bw; bx++) {
      let rmin = 255, gmin = 255, bmin = 255, rmax = 0, gmax = 0, bmax = 0;
      for (let j = 0; j < 4; j++) {
        const y = Math.min(h - 1, by * 4 + j);
        for (let i = 0; i < 4; i++) {
          const x = Math.min(w - 1, bx * 4 + i);
          const s = (y * w + x) * 4, k = (j * 4 + i) * 3;
          const r = rgba[s], g = rgba[s + 1], b = rgba[s + 2];
          px[k] = r; px[k + 1] = g; px[k + 2] = b;
          if (r < rmin) rmin = r; if (r > rmax) rmax = r;
          if (g < gmin) gmin = g; if (g > gmax) gmax = g;
          if (b < bmin) bmin = b; if (b > bmax) bmax = b;
        }
      }
      // Pull the bounding box in a little: better colours for photographic blocks.
      const ir = (rmax - rmin) >> 4, ig = (gmax - gmin) >> 4, ib = (bmax - bmin) >> 4;
      let c0 = to565(Math.min(255, rmax - ir), Math.min(255, gmax - ig), Math.min(255, bmax - ib));
      let c1 = to565(Math.max(0, rmin + ir), Math.max(0, gmin + ig), Math.max(0, bmin + ib));
      let indices = 0;
      if (c0 !== c1) {
        if (c0 < c1) [c0, c1] = [c1, c0]; // c0 > c1 selects 4-colour mode
        const p0 = from565(c0), p1 = from565(c1);
        const pal = [p0, p1, p0.map((v, i) => (2 * v + p1[i]) / 3), p0.map((v, i) => (v + 2 * p1[i]) / 3)];
        for (let k = 15; k >= 0; k--) {
          const r = px[k * 3], g = px[k * 3 + 1], b = px[k * 3 + 2];
          let best = 0, bd = Infinity;
          for (let q = 0; q < 4; q++) {
            const d = (r - pal[q][0]) ** 2 + (g - pal[q][1]) ** 2 + (b - pal[q][2]) ** 2;
            if (d < bd) { bd = d; best = q; }
          }
          indices = (indices << 2) | best;
        }
      }
      view.setUint16(o, c0, true);
      view.setUint16(o + 2, c1, true);
      view.setUint32(o + 4, indices >>> 0, true);
      o += 8;
    }
  }
  return out;
}

function halve(src, w, h) {
  const nw = Math.max(1, w >> 1), nh = Math.max(1, h >> 1);
  const dst = new Uint8ClampedArray(nw * nh * 4);
  for (let y = 0; y < nh; y++) {
    for (let x = 0; x < nw; x++) {
      const x0 = Math.min(w - 1, x * 2), x1 = Math.min(w - 1, x * 2 + 1);
      const y0 = Math.min(h - 1, y * 2), y1 = Math.min(h - 1, y * 2 + 1);
      for (let c = 0; c < 4; c++) {
        dst[(y * nw + x) * 4 + c] = (src[(y0 * w + x0) * 4 + c] + src[(y0 * w + x1) * 4 + c] + src[(y1 * w + x0) * 4 + c] + src[(y1 * w + x1) * 4 + c] + 2) >> 2;
      }
    }
  }
  return dst;
}

/** DDS file with DXT1 data and a full mipmap chain. */
export function encodeDDSDXT1(rgba, width, height) {
  const levels = [];
  let w = width, h = height, data = rgba;
  for (;;) {
    levels.push(compressDXT1(data, w, h));
    if (w === 1 && h === 1) break;
    data = halve(data, w, h);
    w = Math.max(1, w >> 1);
    h = Math.max(1, h >> 1);
  }
  return container(levels, width, height, 'DXT1');
}

/** DDS file with DXT5 data (colour plus smooth alpha) for see-through textures. */
export function encodeDDSDXT5(rgba, width, height, opts = {}) {
  const levels = mipmaps(rgba, width, height, opts.cutout).map(({ w, h, data }) => {
    const colour = compressDXT1(data, w, h), n = colour.length / 8, out = new Uint8Array(n * 16), bw = Math.max(1, Math.ceil(w / 4));
    for (let k = 0; k < n; k++) {
      const bx = (k % bw) * 4, by = Math.floor(k / bw) * 4, a = new Uint8Array(16);
      let lo = 255, hi = 0;
      for (let i = 0; i < 16; i++) {
        a[i] = data[(Math.min(h - 1, by + (i >> 2)) * w + Math.min(w - 1, bx + (i & 3))) * 4 + 3];
        lo = Math.min(lo, a[i]); hi = Math.max(hi, a[i]);
      }
      const o = k * 16;
      out[o] = hi; out[o + 1] = lo;
      if (hi > lo) {
        // Eight levels from hi (index 0) to lo (index 1); 2-7 lie in between.
        let bits = 0n;
        for (let i = 15; i >= 0; i--) {
          const t = Math.round(((hi - a[i]) * 7) / (hi - lo));
          bits = (bits << 3n) | BigInt(t === 0 ? 0 : t === 7 ? 1 : t + 1);
        }
        for (let i = 0; i < 6; i++) out[o + 2 + i] = Number((bits >> BigInt(8 * i)) & 255n);
      }
      out.set(colour.subarray(k * 8, k * 8 + 8), o + 8);
    }
    return out;
  });
  return container(levels, width, height, 'DXT5');
}

function container(levels, width, height, fourcc) {
  const body = levels.reduce((s, l) => s + l.length, 0);
  const out = new Uint8Array(128 + body);
  const v = new DataView(out.buffer);
  out.set([0x44, 0x44, 0x53, 0x20]); // "DDS "
  v.setUint32(4, 124, true);
  v.setUint32(8, 0x1 | 0x2 | 0x4 | 0x1000 | 0x20000 | 0x80000, true); // caps|height|width|pixelformat|mipmapcount|linearsize
  v.setUint32(12, height, true);
  v.setUint32(16, width, true);
  v.setUint32(20, levels[0].length, true);
  v.setUint32(28, levels.length, true);
  v.setUint32(76, 32, true);
  v.setUint32(80, 0x4, true); // fourcc
  for (let i = 0; i < 4; i++) out[84 + i] = fourcc.charCodeAt(i);
  v.setUint32(108, 0x1000 | 0x400000 | 0x8, true);
  let p = 128;
  for (const l of levels) {
    out.set(l, p);
    p += l.length;
  }
  return out;
}

/** Decode DXT1 blocks back to RGBA (tests only). */
export function decodeDXT1(blocks, w, h) {
  const out = new Uint8Array(w * h * 4);
  const v = new DataView(blocks.buffer, blocks.byteOffset, blocks.byteLength);
  const bw = Math.max(1, Math.ceil(w / 4));
  for (let by = 0; by < Math.ceil(h / 4); by++) {
    for (let bx = 0; bx < bw; bx++) {
      const o = (by * bw + bx) * 8;
      const c0 = v.getUint16(o, true), c1 = v.getUint16(o + 2, true), idx = v.getUint32(o + 4, true);
      const p0 = from565(c0), p1 = from565(c1);
      const pal = c0 > c1 ? [p0, p1, p0.map((x, i) => (2 * x + p1[i]) / 3), p0.map((x, i) => (x + 2 * p1[i]) / 3)] : [p0, p1, p0.map((x, i) => (x + p1[i]) / 2), [0, 0, 0]];
      for (let k = 0; k < 16; k++) {
        const x = bx * 4 + (k % 4), y = by * 4 + (k >> 2);
        if (x >= w || y >= h) continue;
        const c = pal[(idx >>> (k * 2)) & 3];
        out.set([c[0], c[1], c[2], 255], (y * w + x) * 4);
      }
    }
  }
  return out;
}
