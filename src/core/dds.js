// Minimal uncompressed DDS encoder (32-bit BGRA with a full mipmap chain).
// Assetto Corsa reads DDS natively, and the mipmaps keep distant roads from shimmering.

export function encodeDDS(rgba, width, height) {
  const levels = [];
  let w = width, h = height, data = rgba;
  for (;;) {
    levels.push({ w, h, data });
    if (w === 1 && h === 1) break;
    const nw = Math.max(1, w >> 1), nh = Math.max(1, h >> 1);
    data = downsample(data, w, h, nw, nh);
    w = nw;
    h = nh;
  }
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

function downsample(src, w, h, nw, nh) {
  const dst = new Uint8ClampedArray(nw * nh * 4);
  const sx = w / nw, sy = h / nh;
  for (let y = 0; y < nh; y++) {
    for (let x = 0; x < nw; x++) {
      let r = 0, g = 0, b = 0, a = 0, n = 0;
      for (let dy = 0; dy < sy; dy++) {
        for (let dx = 0; dx < sx; dx++) {
          const i = ((y * sy + dy) * w + (x * sx + dx)) * 4;
          // Alpha-weighted so transparent pixels don't darken the edges of leaves.
          const al = src[i + 3];
          r += src[i] * al; g += src[i + 1] * al; b += src[i + 2] * al; a += al; n++;
        }
      }
      const o = (y * nw + x) * 4;
      if (a > 0) {
        dst[o] = r / a; dst[o + 1] = g / a; dst[o + 2] = b / a;
      }
      dst[o + 3] = a / n;
    }
  }
  return dst;
}
