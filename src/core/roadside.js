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
 * Pavements: a kerb face rising from the road edge, a paved top as wide as the space
 * up to the buildings, and an outer face down into the ground. They stop exactly where
 * another road begins. `widths[side][i]` is the width at frame i (0 = no pavement).
 */
export function addSidewalks({ frames, widths, inner, lift = 0, meshes, chunkOf, onOtherRoad }) {
  let pieces = 0;
  for (const s of [1, -1]) {
    const ww = widths[s];
    if (!ww) continue;
    const free = (f, w) => {
      for (const t of [0, 0.5, 1]) if (onOtherRoad(f.x + f.nx * s * (inner + w * t), f.z + f.nz * s * (inner + w * t))) return false;
      return true;
    };
    const mix = (a, b, t) => ({ x: a.x + (b.x - a.x) * t, z: a.z + (b.z - a.z) * t, nx: a.nx + (b.nx - a.nx) * t, nz: a.nz + (b.nz - a.nz) * t, y: a.y + (b.y - a.y) * t, d: a.d + (b.d - a.d) * t });
    // The last clear position between a free frame and a blocked one.
    const limit = (i, j) => {
      let lo = 0, hi = 1;
      const w = Math.min(ww[i], ww[j] || ww[i]);
      for (let k = 0; k < 6; k++) {
        const m = (lo + hi) / 2;
        if (free(mix(frames[i], frames[j], m), w)) lo = m;
        else hi = m;
      }
      return [mix(frames[i], frames[j], lo), w];
    };
    const ok = frames.map((f, i) => !f.kind && ww[i] > 0 && free(f, ww[i]));
    for (const [i0, i1] of runs(ok, 1, 0)) {
      const line = [];
      if (i0 > 0 && ww[i0 - 1] > 0 && !frames[i0 - 1].kind) line.push(limit(i0, i0 - 1));
      for (let i = i0; i <= i1; i++) line.push([frames[i], ww[i]]);
      if (i1 < frames.length - 1 && ww[i1 + 1] > 0 && !frames[i1 + 1].kind) line.push(limit(i1, i1 + 1));
      if (line.length < 2) continue;
      pieces++;
      const H = KERB + lift, K = 0.14; // kerb stone width
      const at = ([f], off, dy) => [f.x + f.nx * s * off, f.y + dy, f.z + f.nz * s * off];
      for (let i = 0; i < line.length - 1; i++) {
        const A = line[i], B = line[i + 1], f0 = A[0], f1 = B[0], w0 = inner + A[1], w1 = inner + B[1];
        const ck = chunkOf(f0.x, f0.z), dir = [f0.nx * s, 0, f0.nz * s], u0 = f0.d / 2, u1 = f1.d / 2;
        const top = meshes.reserve('sidewalk', 'ROAD', ck, 4);
        quadFacing(top, [at(A, inner + K, H), at(B, inner + K, H), at(B, w1, H), at(A, w0, H)], [0, 1, 0], [[0, f0.d / 2.4], [0, f1.d / 2.4], [(w1 - inner) / 2.4, f1.d / 2.4], [(w0 - inner) / 2.4, f0.d / 2.4]]);
        const kerb = meshes.reserve('kerb', null, ck, 12);
        quadFacing(kerb, [at(A, inner, -0.1), at(B, inner, -0.1), at(B, inner, H), at(A, inner, H)], [-dir[0], 0, -dir[2]], [[u0, 0], [u1, 0], [u1, 0.2], [u0, 0.2]]);
        quadFacing(kerb, [at(A, inner, H), at(B, inner, H), at(B, inner + K, H), at(A, inner + K, H)], [0, 1, 0], [[u0, 0.2], [u1, 0.2], [u1, 0.3], [u0, 0.3]]);
        quadFacing(kerb, [at(A, w0, -0.5), at(B, w1, -0.5), at(B, w1, H), at(A, w0, H)], dir, [[u0, 0], [u1, 0], [u1, 0.3], [u0, 0.3]]);
      }
      // Close both ends.
      for (const [e, sign] of [[line[0], -1], [line[line.length - 1], 1]]) {
        const [f, w] = e, kerb = meshes.reserve('kerb', null, chunkOf(f.x, f.z), 4);
        quadFacing(kerb, [at(e, inner, -0.3), at(e, inner + w, -0.3), at(e, inner + w, H), at(e, inner, H)], [f.nz * sign, 0, -f.nx * sign], [[0, 0], [w / 2, 0], [w / 2, 0.25], [0, 0.25]]);
      }
    }
  }
  return pieces;
}

/**
 * Gravel verge: a strip that covers the asphalt's edge and fades into the ground, on
 * country roads. `open(side, i)` says whether there is one at frame i.
 */
export function addVerges({ frames, half, lift, surface, meshes, chunkOf, open, onOtherRoad }) {
  // offset from the asphalt edge, height relative to the road surface, u across the texture
  const PROFILE = [[-0.3, lift + 0.006, 0.04], [0.28, lift + 0.01, 0.38], [0.8, -0.035, 0.66], [1.35, -0.095, 0.97]];
  for (const s of [1, -1]) {
    let prev = null, builder = null;
    for (let i = 0; i < frames.length; i++) {
      const f = frames[i];
      const mid = half + 0.6;
      if (f.kind || !open(s, i) || onOtherRoad(f.x + f.nx * s * mid, f.z + f.nz * s * mid)) { prev = null; continue; }
      const pts = PROFILE.map(([o, dy, u]) => {
        const x = f.x + f.nx * s * (half + o), z = f.z + f.nz * s * (half + o);
        return [x, surface(x, z, i) + dy, z, u, f.d / 5.6];
      });
      if (prev) {
        const b = meshes.reserve('verge', null, chunkOf(f.x, f.z), 8);
        const A = prev.map((p) => b.vertex(p[0], p[1], p[2], p[3], p[4], [0, 1, 0])), B = pts.map((p) => b.vertex(p[0], p[1], p[2], p[3], p[4], [0, 1, 0]));
        for (let k = 0; k < 3; k++) {
          if (s > 0) { b.tri(A[k], A[k + 1], B[k + 1]); b.tri(A[k], B[k + 1], B[k]); }
          else { b.tri(A[k], B[k + 1], A[k + 1]); b.tri(A[k], B[k], B[k + 1]); }
        }
      }
      prev = pts;
    }
  }
}

/**
 * Steel guardrails on the sides where the natural ground falls away more than `minDrop`
 * metres just past the road edge (embankments, cliffs, mountain bends).
 */
export function addGuardrails({ frames, offset, ground, minDrop = 2, meshes, chunkOf, onOtherRoad, skip = () => false }) {
  let metres = 0;
  for (const s of [1, -1]) {
    const need = frames.map((f, i) => {
      if (f.kind) return false;
      const g1 = ground(f.x + f.nx * s * (offset + 4), f.z + f.nz * s * (offset + 4));
      const g2 = ground(f.x + f.nx * s * (offset + 9), f.z + f.nz * s * (offset + 9));
      const x = f.x + f.nx * s * offset, z = f.z + f.nz * s * offset;
      return f.y - Math.min(g1, g2) > minDrop && !onOtherRoad(x, z) && !skip(x, z, s, i);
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

/** Six-sided tapered pole. */
function pole(b, x, y0, y1, z, r0, r1) {
  const N = 6;
  for (let k = 0; k < N; k++) {
    const a = (k / N) * Math.PI * 2, c = ((k + 1) / N) * Math.PI * 2;
    const na = [Math.cos(a), 0, Math.sin(a)], nc = [Math.cos(c), 0, Math.sin(c)];
    const v = [b.vertex(x + na[0] * r0, y0, z + na[2] * r0, k / N, 0, na), b.vertex(x + nc[0] * r0, y0, z + nc[2] * r0, (k + 1) / N, 0, nc), b.vertex(x + nc[0] * r1, y1, z + nc[2] * r1, (k + 1) / N, 1, nc), b.vertex(x + na[0] * r1, y1, z + na[2] * r1, k / N, 1, na)];
    b.tri(v[0], v[2], v[1]);
    b.tri(v[0], v[3], v[2]);
  }
}

/** Street lamps every `spacing` metres where there is a pavement: pole, arm and head. */
export function addLamps({ frames, widths, inner, spacing = 28, meshes, chunkOf, onOtherRoad, budget }) {
  let count = 0, k = 0;
  const both = widths[1] && widths[-1] && inner > 4.2; // wide streets: alternate sides
  let next = frames[0].d + spacing / 2;
  for (let i = 1; i < frames.length && budget.left > 0; i++) {
    const f0 = frames[i - 1], f1 = frames[i];
    while (next <= f1.d && budget.left > 0) {
      const t = (next - f0.d) / (f1.d - f0.d || 1);
      next += both ? spacing / 2 : spacing;
      const side = both ? (k++ % 2 ? 1 : -1) : widths[1]?.[i] ? 1 : -1;
      if (f0.kind || f1.kind || !(widths[side]?.[i] > 1.2)) continue;
      const off = inner + 0.5;
      const x = f0.x + (f1.x - f0.x) * t + f0.nx * side * off, z = f0.z + (f1.z - f0.z) * t + f0.nz * side * off;
      if (onOtherRoad(x, z)) continue;
      const y = f0.y + (f1.y - f0.y) * t + KERB;
      const ck = chunkOf(x, z), b = meshes.reserve('lamp', null, ck + 's', 80) /* own mesh: it has its own normals */;
      const ix = -f0.nx * side, iz = -f0.nz * side; // towards the road
      pole(b, x, y, y + 0.9, z, 0.11, 0.1);
      pole(b, x, y + 0.9, y + 7.4, z, 0.075, 0.045);
      const m = meshes.reserve('lamp', null, ck, 60);
      box(m, x + ix * 0.7, y + 7.42, z + iz * 0.7, ix, iz, 0.72, 0.03, 0.03);
      box(m, x + ix * 1.65, y + 7.43, z + iz * 1.65, ix, iz, 0.34, 0.05, 0.13);
      const g = meshes.reserve('lamp_glass', null, ck, 4);
      const P = (u, w) => [x + ix * (1.65 + u) - iz * w, y + 7.375, z + iz * (1.65 + u) + ix * w];
      quadFacing(g, [P(-0.28, -0.1), P(0.28, -0.1), P(0.28, 0.1), P(-0.28, 0.1)], [0, -1, 0], [[0, 0], [1, 0], [1, 1], [0, 1]]);
      count++;
      budget.left--;
    }
  }
  return count;
}
