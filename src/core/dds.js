// Minimal uncompressed DDS encoder (32-bit BGRA with a full mipmap chain).
// Assetto Corsa reads DDS natively, and the mipmaps keep distant roads from shimmering.

/** Mipmap chain: [{w, h, data}]. */
export function mipmaps(rgba, width, height, cutout = false, weights = false) {
  const levels = [];
  let w = width, h = height, data = rgba;
  for (;;) {
    levels.push({ w, h, data });
    if (w === 1 && h === 1) break;
    const nw = Math.max(1, w >> 1), nh = Math.max(1, h >> 1);
    data = downsample(data, w, h, nw, nh, weights);
    w = nw;
    h = nh;
  }
  if (cutout) {
    for (const l of levels) if (l.data === rgba) l.data = rgba.slice();
    keepCoverage(levels);
    bleedColour(levels);
  }
  return levels;
}

/**
 * @param {{cutout?: boolean, weights?: boolean}} [opts] cutout: for alpha-tested textures (leaves, railings).
 *   Each mip keeps the same share of visible pixels, so trees don't thin out far away.
 *   weights: the four channels are unrelated numbers, so average each on its own.
 */
export function encodeDDS(rgba, width, height, { cutout = false, weights = false } = {}) {
  const levels = mipmaps(rgba, width, height, cutout, weights);
  const bodySize = levels.reduce((s, l) => s + l.w * l.h * 4, 0);
  const out = new Uint8Array(128 + bodySize);
  const v = new DataView(out.buffer);
  out.set([0x44, 0x44, 0x53, 0x20]); // "DDS "
  v.setUint32(4, 124, true); // header size
  v.setUint32(8, 0x1 | 0x2 | 0x4 | 0x8 | 0x1000 | 0x20000, true); // caps|height|width|pitch|pixelformat|mipmapcount
  v.setUint32(12, height, true);
  v.setUint32(16, width, true);
  v.setUint32(20, width * 4, true); // pitch
  v.setUint32(24, 0, true); // depth
  v.setUint32(28, levels.length, true);
  // pixel format at offset 76
  v.setUint32(76, 32, true);
  v.setUint32(80, 0x1 | 0x40, true); // alphapixels | rgb
  v.setUint32(84, 0, true);
  v.setUint32(88, 32, true);
  v.setUint32(92, 0x00ff0000, true);
  v.setUint32(96, 0x0000ff00, true);
  v.setUint32(100, 0x000000ff, true);
  v.setUint32(104, 0xff000000, true);
  v.setUint32(108, 0x1000 | 0x400000 | 0x8, true); // texture | mipmap | complex
  let p = 128;
  for (const l of levels) {
    const d = l.data;
    for (let i = 0; i < l.w * l.h * 4; i += 4) {
      out[p++] = d[i + 2];
      out[p++] = d[i + 1];
      out[p++] = d[i];
      out[p++] = d[i + 3];
    }
  }
  return out;
}

const CUT = 77; // alpha the game's cut-out shader treats as the edge (0.3)

function keepCoverage(levels) {
  const share = (d, k) => {
    let n = 0;
    for (let i = 3; i < d.length; i += 4) if (d[i] * k >= CUT) n++;
    return n / (d.length / 4);
  };
  const want = share(levels[0].data, 1);
  for (const { w, h, data } of levels.slice(1)) {
    if (w < 4 || h < 4) continue;
    let lo = 0.5, hi = 6;
    for (let i = 0; i < 10; i++) {
      const m = (lo + hi) / 2;
      if (share(data, m) < want) lo = m;
      else hi = m;
    }
    for (let i = 3; i < data.length; i += 4) data[i] = Math.min(255, data[i] * hi);
  }
}

/** Give fully transparent pixels the colour of their surroundings (no dark outlines). */
function bleedColour(levels) {
  for (let k = levels.length - 2; k >= 0; k--) {
    const { w, h, data } = levels[k], up = levels[k + 1];
    for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
      const i = (y * w + x) * 4;
      if (data[i + 3]) continue;
      const j = (Math.min(up.h - 1, y >> 1) * up.w + Math.min(up.w - 1, x >> 1)) * 4;
      data[i] = up.data[j]; data[i + 1] = up.data[j + 1]; data[i + 2] = up.data[j + 2];
    }
  }
}

function downsample(src, w, h, nw, nh, weights) {
  const dst = new Uint8ClampedArray(nw * nh * 4);
  const sx = w / nw, sy = h / nh;
  for (let y = 0; y < nh; y++) {
    for (let x = 0; x < nw; x++) {
      let r = 0, g = 0, b = 0, a = 0, sum = 0, n = 0;
      for (let dy = 0; dy < sy; dy++) {
        for (let dx = 0; dx < sx; dx++) {
          const i = ((y * sy + dy) * w + (x * sx + dx)) * 4;
          // Alpha-weighted so transparent pixels don't darken the edges of leaves.
          const al = weights ? 1 : src[i + 3];
          r += src[i] * al; g += src[i + 1] * al; b += src[i + 2] * al; a += src[i + 3]; sum += al; n++;
        }
      }
      const o = (y * nw + x) * 4;
      if (sum > 0) {
        dst[o] = r / sum; dst[o + 1] = g / sum; dst[o + 2] = b / sum;
      }
      dst[o + 3] = a / n;
    }
  }
  return dst;
}
