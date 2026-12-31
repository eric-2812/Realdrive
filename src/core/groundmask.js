// What the ground is made of, read from the aerial photo: which close-up texture
// (grass, soil, hard surface, woodland litter) to blend in where.

/**
 * @param rgba  size x size photo
 * @returns side x side RGBA weights that add up to 255: R grass, G soil, B hard, A litter
 */
export function detailMask(rgba, size, side) {
  const out = new Uint8Array(side * side * 4), k = size / side;
  const w = [0, 0, 0, 0];
  for (let y = 0; y < side; y++) for (let x = 0; x < side; x++) {
    let r = 0, g = 0, b = 0, n = 0;
    for (let j = Math.floor(y * k); j < (y + 1) * k; j++) for (let i = Math.floor(x * k); i < (x + 1) * k; i++) {
      const p = (Math.min(size - 1, j) * size + Math.min(size - 1, i)) * 4;
      r += rgba[p]; g += rgba[p + 1]; b += rgba[p + 2]; n++;
    }
    r /= n; g /= n; b /= n;
    const l = 0.3 * r + 0.59 * g + 0.11 * b;
    const green = (g - Math.max(r, b)) / (l + 20), warm = (r - b) / (l + 20);
    const dark = Math.max(0, Math.min(1, (92 - l) / 40));
    const g0 = Math.max(0, Math.min(1, green * 8 + 0.35));
    w[0] = g0 * (1 - dark) + 0.02;
    w[3] = Math.min(1, g0 + 0.3 * Math.max(0, warm * 4)) * dark;
    w[1] = Math.max(0, Math.min(1, (warm - 0.1) * 6)) * (1 - g0);
    w[2] = Math.max(0, 1 - w[0] - w[1] - w[3]);
    const s = 255 / (w[0] + w[1] + w[2] + w[3]);
    const o = (y * side + x) * 4;
    out[o] = w[0] * s; out[o + 1] = w[1] * s; out[o + 3] = w[3] * s;
    out[o + 2] = 255 - out[o] - out[o + 1] - out[o + 3];
  }
  return out;
}

/**
 * Lift the shadows baked into an aerial photo and take the colour cast out of them (in
 * place). The game and the preview cast their own shadows; two layers go black.
 */
export function softenShade(rgba) {
  const gain = new Float32Array(256), keep = new Float32Array(256);
  for (let l = 0; l < 256; l++) {
    const t = l / 255;
    gain[l] = (255 * Math.min(1, t * 0.93 + 0.11 * Math.pow(1 - t, 5))) / Math.max(l, 6);
    keep[l] = 0.42 + 0.36 * Math.min(1, t / 0.45);
  }
  for (let i = 0; i < rgba.length; i += 4) {
    const r = rgba[i], g = rgba[i + 1], b = rgba[i + 2];
    const l = (r * 77 + g * 150 + b * 29) >> 8, k = keep[l], q = gain[l];
    rgba[i] = Math.min(255, (l + (r - l) * k) * q);
    rgba[i + 1] = Math.min(255, (l + (g - l) * k) * q);
    rgba[i + 2] = Math.min(255, Math.max(0, (l + (b - l) * k) * q));
  }
  return rgba;
}
