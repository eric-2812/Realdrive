// Things along the road that make it look real: pavements with kerbs in towns,
// steel guardrails where the ground drops away, and street lamps.
//
// `frames` describes a road centre line: [{x, z, nx, nz, y, d, kind}] where (nx, nz) is
// the unit normal (pointing to the right of the direction of travel), y the road height,
// d the distance along the road and kind 0 = ground, 1 = bridge, 2 = tunnel.

export const KERB = 0.15; // pavement height above the road
export const RAIL_POST_SPACING = 2;

/** Add a quad, wound so that its face points along (dx, dy, dz). */
function quadFacing(b, p, dir, uv) {
  const ids = p.map((q, k) => b.vertex(q[0], q[1], q[2], uv[k][0], uv[k][1]));
  const [a, c, d] = [p[0], p[1], p[2]];
  const nx = (c[1] - a[1]) * (d[2] - a[2]) - (c[2] - a[2]) * (d[1] - a[1]);
  const ny = (c[2] - a[2]) * (d[0] - a[0]) - (c[0] - a[0]) * (d[2] - a[2]);
  const nz = (c[0] - a[0]) * (d[1] - a[1]) - (c[1] - a[1]) * (d[0] - a[0]);
  if (nx * dir[0] + ny * dir[1] + nz * dir[2] >= 0) {
    b.tri(ids[0], ids[1], ids[2]);
    b.tri(ids[0], ids[2], ids[3]);
  } else {
    b.tri(ids[0], ids[2], ids[1]);
    b.tri(ids[0], ids[3], ids[2]);
  }
}

/** Box from its centre, half sizes along a horizontal frame (ux, uz) and up. No bottom face. */
function box(b, cx, cy, cz, ux, uz, hu, hv, hw) {
  const wx = -uz, wz = ux; // the other horizontal axis
  const P = (su, sv, sw) => [cx + ux * hu * su + wx * hw * sw, cy + hv * sv, cz + uz * hu * su + wz * hw * sw];
  const uv = [[0, 0], [1, 0], [1, 1], [0, 1]];
  quadFacing(b, [P(1, -1, -1), P(1, -1, 1), P(1, 1, 1), P(1, 1, -1)], [ux, 0, uz], uv);
  quadFacing(b, [P(-1, -1, -1), P(-1, -1, 1), P(-1, 1, 1), P(-1, 1, -1)], [-ux, 0, -uz], uv);
  quadFacing(b, [P(-1, -1, 1), P(1, -1, 1), P(1, 1, 1), P(-1, 1, 1)], [wx, 0, wz], uv);
  quadFacing(b, [P(-1, -1, -1), P(1, -1, -1), P(1, 1, -1), P(-1, 1, -1)], [-wx, 0, -wz], uv);
  quadFacing(b, [P(-1, 1, -1), P(1, 1, -1), P(1, 1, 1), P(-1, 1, 1)], [0, 1, 0], uv);
}

/** Runs of consecutive true values (closing small gaps, dropping short runs). */
function runs(flags, minLen = 3, gap = 2) {
  const f = flags.slice();
  for (let i = 0; i < f.length; i++) {
    if (f[i]) continue;
    let j = i;
    while (j < f.length && !f[j]) j++;
    if (i > 0 && j < f.length && j - i <= gap) for (let k = i; k < j; k++) f[k] = true;
    i = j - 1;
  }
  const out = [];
  for (let i = 0; i < f.length; ) {
    if (!f[i]) { i++; continue; }
    let j = i;
    while (j + 1 < f.length && f[j + 1]) j++;
    if (j - i + 1 >= minLen) out.push([i, j]);
    i = j + 1;
  }
  return out;
}

/**
 * Pavements: a kerb face rising from the road edge, a paved top, and an outer face down
 * into the ground. Cut wherever another road crosses (junctions, side streets).
 */
export function addSidewalks({ frames, sides, inner, width, meshes, chunkOf, onOtherRoad }) {
  let pieces = 0;
  for (const s of sides) {
    const ok = frames.map((f) => {
      if (f.kind) return false;
      const ax = f.x + f.nx * s * inner, az = f.z + f.nz * s * inner;
      const bx = f.x + f.nx * s * (inner + width), bz = f.z + f.nz * s * (inner + width);
      return !onOtherRoad(ax, az) && !onOtherRoad(bx, bz) && !onOtherRoad((ax + bx) / 2, (az + bz) / 2);
    });
    for (const [i0, i1] of runs(ok, 2, 0)) {
      pieces++;
      for (let i = i0; i < i1; i++) {
        const f0 = frames[i], f1 = frames[i + 1];
        const ck = chunkOf(f0.x, f0.z);
        const at = (f, off, dy) => [f.x + f.nx * s * off, f.y + dy, f.z + f.nz * s * off];
        const outDir = [f0.nx * s, 0, f0.nz * s];
        const top = meshes.reserve('sidewalk', 'ROAD', ck, 4);
        quadFacing(top, [at(f0, inner, KERB), at(f1, inner, KERB), at(f1, inner + width, KERB), at(f0, inner + width, KERB)], [0, 1, 0], [
          [0, f0.d / 2], [0, f1.d / 2], [width / 2, f1.d / 2], [width / 2, f0.d / 2],
        ]);
        const kerb = meshes.reserve('kerb', null, ck, 8);
        quadFacing(kerb, [at(f0, inner, -0.08), at(f1, inner, -0.08), at(f1, inner, KERB), at(f0, inner, KERB)], [-outDir[0], 0, -outDir[2]], [
          [f0.d / 2, 0], [f1.d / 2, 0], [f1.d / 2, 0.25], [f0.d / 2, 0.25],
        ]);
        quadFacing(kerb, [at(f0, inner + width, -0.4), at(f1, inner + width, -0.4), at(f1, inner + width, KERB), at(f0, inner + width, KERB)], outDir, [
          [f0.d / 2, 0], [f1.d / 2, 0], [f1.d / 2, 0.25], [f0.d / 2, 0.25],
        ]);
      }
    }
  }
  return pieces;
}

/**
 * Steel guardrails on the sides where the natural ground falls away more than `minDrop`
 * metres just past the road edge (embankments, cliffs, mountain bends).
 */
export function addGuardrails({ frames, offset, ground, minDrop = 2, meshes, chunkOf, onOtherRoad, skip = () => false }) {
  let metres = 0;
  for (const s of [1, -1]) {
    const need = frames.map((f) => {
      if (f.kind) return false;
      const g1 = ground(f.x + f.nx * s * (offset + 4), f.z + f.nz * s * (offset + 4));
      const g2 = ground(f.x + f.nx * s * (offset + 9), f.z + f.nz * s * (offset + 9));
      const x = f.x + f.nx * s * offset, z = f.z + f.nz * s * offset;
      return f.y - Math.min(g1, g2) > minDrop && !onOtherRoad(x, z) && !skip(x, z);
    });
    for (const [i0, i1] of runs(need, 4, 3)) {
      const pts = [];
      for (let i = i0; i <= i1; i++) {
        const f = frames[i];
        pts.push([f.x + f.nx * s * offset, f.y, f.z + f.nz * s * offset, f.d]);
      }
      metres += railAlong(pts, meshes, chunkOf);
    }
  }
  return metres;
}

/** A W-beam rail on posts along [x, y (road level), z, distance] points. */
export function railAlong(pts, meshes, chunkOf) {
  let metres = 0;
  let nextPost = pts[0][3];
  for (let i = 1; i < pts.length; i++) {
    const [x0, y0, z0, d0] = pts[i - 1], [x1, y1, z1, d1] = pts[i];
    const len = Math.hypot(x1 - x0, z1 - z0);
    if (len < 0.01) continue;
    metres += len;
    const ck = chunkOf(x0, z0);
    const beam = meshes.reserve('guardrail', 'WALL', ck, 8);
    const nx = -(z1 - z0) / len, nz = (x1 - x0) / len;
    const uv = [[d0 / 4, 0], [d1 / 4, 0], [d1 / 4, 1], [d0 / 4, 1]];
    const q = [[x0, y0 + 0.42, z0], [x1, y1 + 0.42, z1], [x1, y1 + 0.78, z1], [x0, y0 + 0.78, z0]];
    quadFacing(beam, q, [nx, 0, nz], uv);
    quadFacing(beam, q, [-nx, 0, -nz], uv);
    const posts = meshes.reserve('lamp', null, ck, 40);
    while (nextPost <= d1) {
      const t = (nextPost - d0) / (d1 - d0 || 1);
      const px = x0 + (x1 - x0) * t, pz = z0 + (z1 - z0) * t, py = y0 + (y1 - y0) * t;
      box(posts, px + nx * 0.12, py + 0.2, pz + nz * 0.12, (x1 - x0) / len, (z1 - z0) / len, 0.05, 0.55, 0.05);
      nextPost += RAIL_POST_SPACING;
    }
  }
  return metres;
}

/** Street lamps every `spacing` metres on one side: pole, arm reaching over the road, head. */
export function addLamps({ frames, side, offset, spacing = 30, meshes, chunkOf, budget }) {
  let count = 0;
  let next = frames[0].d + spacing / 2;
  for (let i = 1; i < frames.length && count < budget.left; i++) {
    const f0 = frames[i - 1], f1 = frames[i];
    if (f0.kind || f1.kind) continue;
    while (next <= f1.d && count < budget.left) {
      const t = (next - f0.d) / (f1.d - f0.d || 1);
      const x = f0.x + (f1.x - f0.x) * t + f0.nx * side * offset, z = f0.z + (f1.z - f0.z) * t + f0.nz * side * offset;
      const y = f0.y + (f1.y - f0.y) * t + KERB;
      const b = meshes.reserve('lamp', null, chunkOf(x, z), 80);
      const ix = -f0.nx * side, iz = -f0.nz * side; // towards the road
      box(b, x, y + 3.6, z, ix, iz, 0.08, 3.6, 0.08); // pole, 7.2 m
      box(b, x + ix * 0.8, y + 7.1, z + iz * 0.8, ix, iz, 0.8, 0.05, 0.05); // arm
      box(b, x + ix * 1.6, y + 7.0, z + iz * 1.6, ix, iz, 0.32, 0.09, 0.16); // head
      count++;
      budget.left--;
      next += spacing;
    }
  }
  return count;
}
