// Adaptive terrain mesh.
//
// The ground is a grid of square cells. Cells near roads and buildings are split
// into a finer grid, so slopes beside a road can't cut through its edge and buildings
// sit on the real ground. Where a fine cell meets a coarse one, the fine vertices on
// the shared edge are placed on the coarse edge's straight line, so there are no cracks.
//
// `heightAt(x, z)` returns the height of the mesh itself (not the ideal ground), so
// trees and buildings can be placed exactly on what the game will show.

import { CHUNK } from './constants.js';

const FINE_BUDGET = 700000; // vertices spent on the fine grid, at most

/** Height inside a quad, matching how it is split into two triangles. */
function quadHeight(a, b, c, d, u, w, altDiagonal) {
  if (altDiagonal) {
    // triangles (a, b, d) and (a, d, c)
    return u >= w ? a + (b - a) * u + (d - b) * w : a + (c - a) * w + (d - c) * u;
  }
  // triangles (a, b, c) and (b, d, c)
  return u + w <= 1 ? a + (b - a) * u + (c - a) * w : d + (c - d) * (1 - u) + (b - d) * (1 - w);
}

/**
 * @param {object} p
 *   bounds {x0, x1, z0, z1}, cell (coarse spacing, metres)
 *   inRegion(x, z), skip(x, z) (true to leave a hole, e.g. tunnel portals)
 *   ground(x, z) ideal ground height
 *   needsDetail(x, z, radius) true if a road edge or building is within `radius`
 *   meshes (MeshSet), photo (bool), triUp(builder, a, b, c)
 */
export function buildTerrain(p) {
  const { bounds, cell, inRegion, skip, ground, needsDetail, meshes, photo, triUp, inTown = () => false, onGrid = () => {} } = p;
  const per = Math.max(1, Math.round(CHUNK / cell)); // coarse cells per chunk side
  const step = CHUNK / per;
  const gx0 = Math.floor(bounds.x0 / step), gx1 = Math.ceil(bounds.x1 / step);
  const gz0 = Math.floor(bounds.z0 / step), gz1 = Math.ceil(bounds.z1 / step);

  // 1. Classify every coarse cell: 0 = outside, 1 = coarse, 2 = fine.
  const W = gx1 - gx0, H = gz1 - gz0;
  const kind = new Uint8Array(W * H);
  let fineCells = 0;
  for (let j = 0; j < H; j++) {
    for (let i = 0; i < W; i++) {
      const mx = (gx0 + i + 0.5) * step, mz = (gz0 + j + 0.5) * step;
      if (!inRegion(mx, mz) || skip(mx, mz)) continue;
      const fine = needsDetail(mx, mz, step * 0.75 + 3);
      kind[j * W + i] = fine ? 2 : 1;
      if (fine) fineCells++;
    }
  }
  const cellKind = (gi, gj) => {
    const i = gi - gx0, j = gj - gz0;
    return i < 0 || j < 0 || i >= W || j >= H ? 0 : kind[j * W + i];
  };
  // Fine subdivision: about 1.5 m cells, within the vertex budget, and small enough per mesh.
  let f = Math.max(1, Math.min(Math.ceil(step / 1.5), Math.floor(Math.sqrt(FINE_BUDGET / Math.max(1, fineCells)))));
  f = Math.max(1, Math.min(f, Math.floor(240 / per)));
  const fineStep = step / f;
  onGrid(fineStep);

  // 2. Heights on the fine lattice (global lattice indices I, J).
  const memo = new Map();
  const key = (I, J) => (I + 4e6) * 1e7 + (J + 4e6);
  const lattice = (I, J) => {
    const k = key(I, J);
    let h = memo.get(k);
    if (h !== undefined) return h;
    const ri = ((I % f) + f) % f, rj = ((J % f) + f) % f;
    const ci = Math.floor(I / f), cj = Math.floor(J / f);
    if (ri !== 0 && rj === 0) {
      // On a horizontal coarse edge: constrained unless both neighbours are fine.
      if (cellKind(ci, cj - 1) !== 2 || cellKind(ci, cj) !== 2) {
        const a = lattice(ci * f, J), b = lattice((ci + 1) * f, J);
        h = a + ((b - a) * ri) / f;
      }
    } else if (rj !== 0 && ri === 0) {
      if (cellKind(ci - 1, cj) !== 2 || cellKind(ci, cj) !== 2) {
        const a = lattice(I, cj * f), b = lattice(I, (cj + 1) * f);
        h = a + ((b - a) * rj) / f;
      }
    }
    if (h === undefined) h = ground(I * fineStep, J * fineStep);
    memo.set(k, h);
    return h;
  };

  // 3. Build the meshes, chunk by chunk.
  const photoChunks = new Map();
  const scarps = []; // [x, y, z, material] of near-vertical faces
  let tris = 0;
  const cx0 = Math.floor(bounds.x0 / CHUNK), cx1 = Math.floor(bounds.x1 / CHUNK);
  const cz0 = Math.floor(bounds.z0 / CHUNK), cz1 = Math.floor(bounds.z1 / CHUNK);
  const N = per * f; // fine lattice steps per chunk side
  for (let cz = cz0; cz <= cz1; cz++) {
    for (let cx = cx0; cx <= cx1; cx++) {
      const baseI = cx * N, baseJ = cz * N;
      const cells = [];
      for (let j = 0; j < per; j++) for (let i = 0; i < per; i++) {
        const k = cellKind(cx * per + i, cz * per + j);
        if (k) cells.push([i, j, k]);
      }
      if (!cells.length) continue;
      const mat = photo ? `photo_${cx}_${cz}` : 'grass';
      if (photo) photoChunks.set(mat, { cx, cz });
      const ids = new Map();
      let b = meshes.reserve(mat, 'GRASS', cx + ',' + cz, 4);
      const vert = (li, lj) => {
        const k = li * 100000 + lj;
        let id = ids.get(k);
        if (id === undefined) {
          const I = baseI + li, J = baseJ + lj;
          const x = I * fineStep, z = J * fineStep;
          id = photo ? b.vertex(x, lattice(I, J), z, li / N, 1 - lj / N) : b.vertex(x, lattice(I, J), z, x / 12, -z / 12);
          ids.set(k, id);
        }
        return id;
      };
      // Near-vertical ground (cuttings, retaining walls): an aerial photo has no detail
      // there, only a smear, so those faces get stone in town and rock elsewhere.
      const corners = (t) => t.map((i) => [b.pos[i * 3], b.pos[i * 3 + 1], b.pos[i * 3 + 2]]);
      const normal = ([p0, p1, p2]) => {
        const ux = p1[0] - p0[0], uy = p1[1] - p0[1], uz = p1[2] - p0[2], vx = p2[0] - p0[0], vy = p2[1] - p0[1], vz = p2[2] - p0[2];
        const n = [uy * vz - uz * vy, uz * vx - ux * vz, ux * vy - uy * vx], l = Math.hypot(...n) || 1;
        return n.map((v) => Math.abs(v) / l);
      };
      const steep = (t) => {
        const P = corners(t), up = normal(P)[1];
        if (up > 0.8) return null;
        if (inTown(P[0][0], P[0][2])) return up > 0.76 ? null : 'scarp_wall';
        // A steep bank still shows the photo, stretched; scrub planted on it hides that.
        if (up >= 0.6) scarps.push([...P[0], 'bank']);
        return up < 0.6 ? 'scarp_rock' : null;
      };
      const stone = (mat, t) => {
        const P = corners(t), n = normal(P), w = meshes.reserve(mat, 'GRASS', cx + ',' + cz, 3);
        const foot = P.reduce((a, q) => (q[1] < a[1] ? q : a)), face = n[2] > n[0];
        scarps.push([...foot, mat]);
        // Neighbouring faces share their corners, so the rock is shaded round, not faceted.
        triUp(w, ...P.map((q) => {
          const shared = (w.shared ??= new Map()), k = q[0] + ',' + q[2] + face;
          if (!shared.has(k)) shared.set(k, w.vertex(...q, (face ? q[0] : q[2]) / 3.2, q[1] / 3.2));
          return shared.get(k);
        }));
      };
      const quad = (li, lj, s, alt) => {
        const a = vert(li, lj), bb = vert(li + s, lj), c = vert(li, lj + s), d = vert(li + s, lj + s);
        const pair = alt ? [[a, bb, d], [a, d, c]] : [[a, bb, c], [bb, d, c]];
        const kind = steep(pair[0]) || steep(pair[1]);
        for (const t of pair) kind ? stone(kind, t) : triUp(b, ...t);
        tris += 2;
      };
      for (const [i, j, k] of cells) {
        if (b.vertexCount > 56000) {
          b = meshes.reserve(mat, 'GRASS', cx + ',' + cz, 60000);
          ids.clear();
        }
        // Diagonal direction alternates on the global grid (heightAt relies on the same rule).
        const gi = cx * per + i, gj = cz * per + j;
        if (k === 1) quad(i * f, j * f, f, (gi + gj) & 1);
        else for (let sj = 0; sj < f; sj++) for (let si = 0; si < f; si++) quad(i * f + si, j * f + sj, 1, (baseI + i * f + si + baseJ + j * f + sj) & 1);
      }
    }
  }

  /** Height of the terrain mesh at (x, z). */
  const heightAt = (x, z) => {
    const gi = Math.floor(x / step), gj = Math.floor(z / step);
    const k = cellKind(gi, gj);
    if (!k) return ground(x, z);
    let I, J, s;
    if (k === 1) {
      I = gi * f; J = gj * f; s = f;
    } else {
      I = Math.floor(x / fineStep); J = Math.floor(z / fineStep); s = 1;
    }
    const u = x / fineStep - I, w = z / fineStep - J;
    const alt = k === 1 ? (gi + gj) & 1 : (I + J) & 1;
    return quadHeight(lattice(I, J), lattice(I + s, J), lattice(I, J + s), lattice(I + s, J + s), u / s, w / s, alt);
  };

  return { photoChunks, scarps, heightAt, tris, fine: f, fineStep, step, fineCells };
}
