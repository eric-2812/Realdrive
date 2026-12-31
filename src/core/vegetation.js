// Trees and bushes. Near the road they are 3D models (trunk, branches and leaf cards, see
// tools/bake/trees.html); further away, crossed billboards with pictures of those same
// models: the front (left half of the texture) and the side (right half), one per plane.

import { stampModel } from './models.js';

// aspect: width / height of the pictures; top: their height for a tree of height 1, as
// printed by trees.cjs. slim: how much the crown is narrowed. h: range of heights, m.
export const SPECIES = {
  tree_pine: { aspect: 1.792, top: 1.077, slim: 0.62, h: [7.5, 13] },
  tree_fir: { aspect: 0.725, top: 0.994, slim: 0.95, h: [9, 18] },
  tree_oak: { aspect: 1.105, top: 1.014, slim: 0.95, h: [4.5, 8] },
  tree_broad: { aspect: 1.354, top: 1.04, slim: 0.8, h: [6, 11] },
  tree_street: { aspect: 1.282, top: 1.057, slim: 0.88, h: [6, 9.5] },
  bush: { aspect: 2.271, top: 0.721, slim: 1, h: [1.1, 2.3] },
};
const UP = [0, 1, 0];

/** `models`: pass the library to get the 3D version. */
export function addPlant(meshes, chunk, species, x, y, z, h, angle, models = null) {
  const s = SPECIES[species], parts = models?.[species];
  if (parts) {
    stampModel(meshes, parts, chunk, x, y, z, angle, [h * s.slim, h, h * s.slim]);
    return;
  }
  const b = meshes.reserve(species, null, chunk, 16);
  h *= s.top;
  const w = h * s.aspect * s.slim;
  for (let q = 0; q < 2; q++) {
    const a = angle + (q * Math.PI) / 2; // the pictures were taken from the model's +Z and +X
    const dx = (Math.cos(a) * w) / 2, dz = (-Math.sin(a) * w) / 2;
    const u0 = q * 0.5 + 0.004, u1 = q * 0.5 + 0.496;
    const v0 = b.vertex(x - dx, y, z - dz, u0, 0.004, UP);
    const v1 = b.vertex(x + dx, y, z + dz, u1, 0.004, UP);
    const v2 = b.vertex(x + dx, y + h, z + dz, u1, 0.996, UP);
    const v3 = b.vertex(x - dx, y + h, z - dz, u0, 0.996, UP);
    b.tri(v0, v1, v2); b.tri(v0, v2, v3); // front
    b.tri(v0, v2, v1); b.tri(v0, v3, v2); // back
  }
}

/** What grows here: OSM's leaf type if known, otherwise by latitude and altitude. */
export function pickSpecies(r, { lat, altitude, leaf }) {
  if (leaf === 'needleleaved') return altitude > 1300 || Math.abs(lat) > 46 ? 'tree_fir' : 'tree_pine';
  if (leaf === 'broadleaved') return Math.abs(lat) < 44 && altitude < 900 ? 'tree_oak' : 'tree_broad';
  if (altitude > 1300) return r < 0.65 ? 'tree_pine' : 'tree_fir';
  if (Math.abs(lat) < 44) return r < 0.5 ? 'tree_pine' : r < 0.9 ? 'tree_oak' : 'tree_broad';
  return r < 0.55 ? 'tree_broad' : r < 0.8 ? 'tree_fir' : 'tree_oak';
}

/**
 * Find trees and bushes in an aerial photo: jittered cells whose pixels are mostly dark
 * and green. `rgba` is a size x size image covering `metres`; returns [x, z, vigour]
 * in metres from its top-left corner, vigour 0-1 (small bush to big crown).
 */
export function detectPlants(rgba, size, metres, seed = 1) {
  const CELL = 4.5, ppm = size / metres, out = [];
  let s = seed >>> 0 || 1;
  const rand = () => ((s = (Math.imul(s, 1664525) + 1013904223) >>> 0) / 4294967296);
  // A pixel is foliage if green leads and it is darker than grass usually is.
  const leafy = (x, y) => {
    const i = ((y | 0) * size + (x | 0)) * 4, r = rgba[i], g = rgba[i + 1], b = rgba[i + 2], l = 0.3 * r + 0.59 * g + 0.11 * b;
    return l > 14 && l < 96 && g >= r * 0.99 && g > b * 1.03 ? 1 : 0;
  };
  const n = Math.floor(metres / CELL), rad = Math.max(1, 1.9 * ppm), step = Math.max(1, rad / 4);
  for (let j = 0; j < n; j++) for (let i = 0; i < n; i++) {
    let mx = (i + 0.2 + rand() * 0.6) * CELL * ppm, my = (j + 0.2 + rand() * 0.6) * CELL * ppm;
    let hit = 0, tot = 0, sx = 0, sy = 0;
    for (let dy = -rad; dy <= rad; dy += step) for (let dx = -rad; dx <= rad; dx += step) {
      const x = mx + dx, y = my + dy;
      if (x < 0 || y < 0 || x >= size || y >= size) continue;
      tot++;
      if (leafy(x, y)) { hit++; sx += dx; sy += dy; }
    }
    const f = tot ? hit / tot : 0;
    if (f < 0.42) continue;
    mx += (sx / hit) * 0.8; // move onto the crown's centre
    my += (sy / hit) * 0.8;
    out.push([mx / ppm, my / ppm, Math.min(1, (f - 0.42) / 0.5)]);
  }
  return out;
}
