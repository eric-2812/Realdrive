// The land beyond the track: coarse terrain out to several kilometres with an aerial
// photo, so the world doesn't end at the edge of the selection. Visual only.

const RINGS = [
  // [cell size, distance past the previous ring, metres below the real ground, photo]
  [24, 420, 1.2, 'backdrop_near'],
  [70, 1100, 4, 'backdrop_near'],
  [260, 7600, 14, 'backdrop'],
];

/** How far the backdrop reaches past the selection, in metres. */
export const REACH = RINGS.reduce((s, r) => s + r[1], 0);

/**
 * @param p bounds {x0,x1,z0,z1}, inRegion(x, z), ground(x, z), meshes
 * @returns {{name, x0, z0, size}[]} the squares the photos must cover
 */
export function buildBackdrop({ bounds, inRegion, ground, meshes }) {
  const cx = (bounds.x0 + bounds.x1) / 2, cz = (bounds.z0 + bounds.z1) / 2;
  const span = Math.max(bounds.x1 - bounds.x0, bounds.z1 - bounds.z0);
  const square = (name, reach) => {
    const size = Math.ceil(span + reach * 2);
    return { name, x0: cx - size / 2, z0: cz - size / 2, size };
  };
  const photos = { backdrop_near: square('backdrop_near', RINGS[0][1] + RINGS[1][1] + 160), backdrop: square('backdrop', REACH + 550) };
  let inner = null, pad = 0; // the hole left for the finer ring inside
  for (const [cell, dist, below, mat] of RINGS) {
    const { x0: X0, z0: Z0, size } = photos[mat];
    pad += dist;
    const gx0 = Math.floor((bounds.x0 - pad) / cell), gx1 = Math.ceil((bounds.x1 + pad) / cell);
    const gz0 = Math.floor((bounds.z0 - pad) / cell), gz1 = Math.ceil((bounds.z1 + pad) / cell);
    const nx = gx1 - gx0 + 1;
    const ids = new Map();
    const hidden = inner
      ? (x, z) => x > inner.x0 + cell && x < inner.x1 - cell && z > inner.z0 + cell && z < inner.z1 - cell
      : (x, z) => inRegion(x, z);
    let b = null;
    const vert = (i, j) => {
      const k = j * nx + i;
      if (ids.has(k)) return ids.get(k);
      const x = (gx0 + i) * cell, z = (gz0 + j) * cell;
      const id = b.vertex(x, ground(x, z) - below, z, Math.min(1, Math.max(0, (x - X0) / size)), 1 - Math.min(1, Math.max(0, (z - Z0) / size)));
      ids.set(k, id);
      return id;
    };
    for (let j = 0; j < gz1 - gz0; j++) for (let i = 0; i < gx1 - gx0; i++) {
      const x = (gx0 + i) * cell, z = (gz0 + j) * cell;
      if (hidden(x, z) && hidden(x + cell, z) && hidden(x, z + cell) && hidden(x + cell, z + cell)) continue;
      const nb = meshes.reserve(mat, null, 'ring' + cell, 4);
      if (nb !== b) { b = nb; ids.clear(); }
      const a = vert(i, j), c = vert(i + 1, j), d = vert(i, j + 1), e = vert(i + 1, j + 1);
      b.tri(a, d, c); // faces up
      b.tri(c, d, e);
    }
    inner = { x0: gx0 * cell, x1: gx1 * cell, z0: gz0 * cell, z1: gz1 * cell };
  }
  return Object.values(photos);
}
