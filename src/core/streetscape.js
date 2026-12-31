// Everything that stands along a road: parked cars, lamps, signs, bins, containers,
// benches, marker posts, chevrons on bends, grass tufts, rocks and retaining walls.
//
// Roads first propose places (`collectStreet`), then `placeStreet` puts down the ones
// nearest the drive until each kind's budget is spent, so big areas stay light.

import { EDGE_LIFT, KERB } from './roadside.js';
import { stampModel } from './models.js';

// Most copies of each kind. The numbers keep the whole lot under ~1 M triangles.
export const BUDGET = { car: 340, shrub: 900, lamp: 1600, sign: 700, bin: 500, container: 260, bench: 260, cabinet: 160, planter: 200, bollard: 400, post: 1400, tuft: 15000, rock: 800, manhole: 900 };
const CARS = { hatch: 4.06, suv: 4.42, sedan: 4.68, van: 4.5 };
const WIDE = 1.8; // car width
const LEAVE = 2.75; // clear lane width left for driving

/** Position, axes and height at distance d along a road's frames. */
export function walker(frames) {
  let k = 1;
  return (d) => {
    while (k < frames.length - 1 && frames[k].d < d) k++;
    while (k > 1 && frames[k - 1].d > d) k--;
    const a = frames[k - 1], b = frames[k], t = Math.max(0, Math.min(1, (d - a.d) / (b.d - a.d || 1)));
    const nx = a.nx + (b.nx - a.nx) * t, nz = a.nz + (b.nz - a.nz) * t, l = Math.hypot(nx, nz) || 1;
    return { x: a.x + (b.x - a.x) * t, y: a.y + (b.y - a.y) * t, z: a.z + (b.z - a.z) * t, nx: nx / l, nz: nz / l, slope: (b.y - a.y) / (b.d - a.d || 1), i: t < 0.5 ? k - 1 : k, kind: a.kind || b.kind };
  };
}
/** Signed curvature (1/m, positive = bends right) at frame i, over about 24 m. */
function bend(frames, i) {
  let a = i, b = i;
  while (a > 0 && frames[i].d - frames[a].d < 12) a--;
  while (b < frames.length - 1 && frames[b].d - frames[i].d < 12) b++;
  const L = frames[b].d - frames[a].d;
  if (L < 8) return 0;
  const p = frames[a], q = frames[b];
  return Math.asin(Math.max(-1, Math.min(1, p.nx * q.nz - p.nz * q.nx))) / L;
}

/**
 * Propose things for one road.
 * r: {frames, half (centre to kerb), sw (pavement widths per side), main, level, oneway, dirt}
 * env: {other(x,z) on another road, rand(), heightAt, railed(side,i), rocky, zebras[], stops[{d,dir}]}
 */
export function collectStreet(list, r, env) {
  const { frames, half, sw } = r, { other, rand } = env, at = walker(frames), total = frames.at(-1).d, first = frames[0].d;
  if (total - first < 8) return;
  const walk = (side, i) => sw[side]?.[i] || 0;
  const put = (kind, model, x, y, z, angle, extra) => list.push({ kind, model, x, y, z, angle, ...extra });
  /** Angle looking from the pavement on `side` towards the road. */
  const facing = (p, side) => Math.atan2(-p.nx * side, -p.nz * side);
  const along = (p, dir = 1) => Math.atan2(p.nz * dir, -p.nx * dir); // driving direction (normal points right)
  const clearOf = (d, spots, m) => spots.every((s) => Math.abs(s - d) > m);
  const stops = env.stops.map((s) => s.d);

  // --- parked cars ---
  if (!r.dirt && (sw[1] || sw[-1])) {
    const width = 2 * half, need = r.oneway ? 3.4 : r.main ? 6 : 2 * LEAVE;
    let spare = width - need;
    for (const side of rand() < 0.5 ? [1, -1] : [-1, 1]) {
      let d = first + 6 + rand() * 6, block = rand() < 0.75, left = 3 + Math.floor(rand() * 7), used = false;
      while (d < total - 6) {
        const p = at(d), w = walk(side, p.i);
        // Two wheels up on a wide pavement where the street is tight, as people do.
        const up = spare < WIDE + 0.1 && w >= 2.3 ? Math.min(1.15, w - 1.2) : 0;
        const fits = w > 0 && !p.kind && spare + up >= WIDE + 0.1 && (!r.main || up > 0 || width > 8.5) && Math.abs(bend(frames, p.i)) < 0.02;
        if (--left <= 0) { block = !block; left = block ? 2 + Math.floor(rand() * 7) : 1 + Math.floor(rand() * 4); }
        const type = ((q) => (q < 0.42 ? 'hatch' : q < 0.7 ? 'suv' : q < 0.85 ? 'sedan' : 'van'))(rand());
        const L = CARS[type], off = half - WIDE / 2 - 0.12 + up;
        if (fits && block && rand() < 0.86 && clearOf(d, env.zebras, 7.5) && clearOf(d, stops, 9)) {
          const x = p.x + p.nx * side * off, z = p.z + p.nz * side * off, tx = p.nz, tz = -p.nx;
          let free = true;
          for (const e of [-L / 2 - 6, 0, L / 2 + 6]) if (other(x + tx * e, z + tz * e)) free = false;
          if (free) {
            const g = up ? ((KERB / WIDE) * side * 0.95) : 0, n = [-p.slope * tx - g * p.nx, 1, -p.slope * tz - g * p.nz], l = Math.hypot(...n);
            const dir = side > 0 || r.oneway ? 1 : -1;
            put('car', `car_${type}_${Math.floor(rand() * 4)}`, x, p.y + EDGE_LIFT + (up ? KERB * 0.45 : 0), z, along(p, dir) + (rand() - 0.5) * 0.03, { up: n.map((v) => v / l), size: [WIDE / 2, L / 2] });
            used = true;
          }
        }
        d += L + 0.7 + rand() * 0.7;
      }
      if (used) spare -= WIDE;
    }
  }

  // --- on the pavement ---
  for (const side of [1, -1]) {
    if (!sw[side]) continue;
    const spot = (d, off) => { const p = at(d), x = p.x + p.nx * side * off, z = p.z + p.nz * side * off; return p.kind || other(x, z) ? null : [p, x, p.y + KERB, z]; };
    const every = (gap, fn) => { for (let d = first + gap * (0.25 + rand() * 0.6); d < total - 3; d += gap * (0.75 + rand() * 0.5)) fn(d, walk(side, at(d).i)); };
    const kerb = half + 0.42;
    every(46, (d, w) => { const s = w > 1.6 && clearOf(d, env.zebras, 3) && spot(d, kerb); if (s) put('bin', 'bin', s[1], s[2], s[3], facing(s[0], side)); });
    every(62, (d, w) => { const s = w > 3.2 && spot(d, half + w - 0.75); if (s) put('bench', 'bench', s[1], s[2], s[3], facing(s[0], side)); });
    every(140, (d, w) => { const s = w > 1.9 && w < 5.4 && spot(d, half + w - 0.32); if (s) put('cabinet', 'cabinet', s[1], s[2], s[3], facing(s[0], side)); });
    every(170, (d, w) => { if (w < 2.4) return; const n = 2 + Math.floor(rand() * 3), kinds = [3, 1, 2, 0].slice(0, n); kinds.forEach((c, k) => { const s = spot(d + k * 1.5, half + 0.75); if (s && clearOf(d + k * 1.5, env.zebras, 4)) put('container', 'container' + c, s[1], s[2], s[3], facing(s[0], side) + (rand() - 0.5) * 0.08); }); });
    every(95, (d, w) => { const s = w > 3.6 && spot(d, kerb + 0.15); if (s) put('planter', rand() < 0.5 ? 'planter' : 'planter_b', s[1], s[2], s[3], facing(s[0], side), { plant: true }); });
    every(130, (d, w) => { const s = w > 1.4 && spot(d, kerb); if (s) put('sign', ['sign_nopark', 'sign_nopark', 'sign_parking', 'sign_s30'][Math.floor(rand() * 4)], s[1], s[2], s[3], along(s[0], side > 0 ? -1 : r.oneway ? -1 : 1)); });
    // Zebra crossings: a sign on each approach and bollards beside the bars.
    for (const c of env.zebras) {
      if (r.oneway && side < 0) continue;
      const s = walk(side, at(c).i) > 1.2 && spot(c - 2.6 * side, kerb);
      if (s) put('sign', 'sign_zebra', s[1], s[2], s[3], along(s[0], -side));
      for (const e of [-3.1, 3.1]) { const q = walk(side, at(c).i) > 1.6 && spot(c + e, half + 0.35); if (q) put('bollard', 'bollard', q[1], q[2], q[3], 0); }
    }
  }
  // Stop or give-way signs where this road meets a bigger one.
  for (const { d, dir } of env.stops) {
    const p = at(d - dir * 0.8), side = dir, w = walk(side, p.i), off = half + (w ? 0.42 : 0.9), x = p.x + p.nx * side * off, z = p.z + p.nz * side * off;
    if (!p.kind && !other(x, z)) put('sign', rand() < 0.45 ? 'sign_stop' : 'sign_yield', x, w ? p.y + KERB : env.heightAt(x, z), z, along(p, -dir));
  }
  // Manhole covers in town.
  if (!r.dirt && (sw[1] || sw[-1])) for (let d = first + 8 + rand() * 25; d < total - 5; d += 28 + rand() * 40) {
    const p = at(d), off = (rand() - 0.5) * half * 1.1;
    if (!p.kind && (walk(1, p.i) || walk(-1, p.i)) && clearOf(d, env.zebras, 3)) put('manhole', 'manhole', p.x + p.nx * off, p.y, p.z + p.nz * off, along(p), { off, slope: p.slope });
  }

  // --- open road ---
  const open = (side, i) => !walk(side, i) && !frames[i].kind;
  const rural = r.level >= 2 || r.main;
  if (rural && !r.dirt) {
    let nextPost = first + 12, nextChev = 0;
    for (let i = 1; i < frames.length; i++) {
      const f = frames[i], k = bend(frames, i), R = 1 / Math.max(1e-6, Math.abs(k));
      if (f.d >= nextPost) {
        nextPost = f.d + (R < 90 ? 14 : R < 250 ? 26 : 50);
        for (const side of [1, -1]) {
          const x = f.x + f.nx * side * (half + 0.85), z = f.z + f.nz * side * (half + 0.85);
          if (open(side, i) && !env.railed(side, i) && !other(x, z)) put('post', 'delineator', x, Math.min(env.heightAt(x, z), f.y) - 0.04, z, along(f, side > 0 ? -1 : 1));
        }
      }
      if (R < 48 && f.d >= nextChev) {
        // Arrow boards on the outside of a tight bend, turned to whoever arrives.
        nextChev = f.d + 9;
        const out = k > 0 ? -1 : 1, x = f.x + f.nx * out * (half + 1.5), z = f.z + f.nz * out * (half + 1.5);
        if (open(out, i) && !other(x, z)) for (const dir of r.oneway ? [1] : [1, -1]) put('sign', (k > 0) === (dir > 0) ? 'sign_chevR' : 'sign_chevL', x + f.nz * dir * -0.07, Math.min(f.y + 0.1, env.heightAt(x, z)) - 0.05, z - f.nx * dir * -0.07, along(f, -dir) + (dir > 0 ? 1 : -1) * (k > 0 ? -0.35 : 0.35));
      }
    }
    // A warning sign ahead of the first tight bend after a straight.
    let calm = 200;
    for (let i = 1; i < frames.length; i++) {
      const k = bend(frames, i);
      if (Math.abs(k) > 1 / 48) {
        if (calm > 120 && frames[i].d - first > 70) {
          const p = at(frames[i].d - 60), x = p.x + p.nx * (half + 1.2), z = p.z + p.nz * (half + 1.2);
          if (open(1, p.i) && !env.railed(1, p.i) && !other(x, z)) put('sign', k > 0 ? 'sign_bendR' : 'sign_bendL', x, env.heightAt(x, z) - 0.05, z, along(p, -1));
        }
        calm = 0;
      } else calm += frames[i].d - frames[i - 1].d;
    }
  }
  // Wild grass on the verges, thicker near the edge; stones further out.
  for (let i = 1; i < frames.length; i++) {
    const f = frames[i], L = f.d - frames[i - 1].d;
    for (const side of [1, -1]) {
      if (!open(side, i)) continue;
      for (let n = L * 2.1; n > rand(); n--) {
        const o = half + 0.75 + rand() ** 1.8 * 4.5, s = -rand() * L, x = f.x + f.nx * side * o + f.nz * s, z = f.z + f.nz * side * o - f.nx * s;
        if (!other(x, z)) put('tuft', 'tuft', x, 0, z, rand() * 3.14, { scale: 0.28 + rand() * 0.42, far: o - half });
      }
      if (env.rocky && rand() < L / 22) {
        const o = half + 2 + rand() * 7, x = f.x + f.nx * side * o, z = f.z + f.nz * side * o;
        if (!other(x, z)) put('rock', 'rock_' + 'abcd'[Math.floor(rand() * 4)], x, 0, z, rand() * 6.28, { scale: 0.35 + rand() ** 3 * 1.1 });
      }
    }
  }
}

/**
 * Put down what fits in the budgets, nearest the drive first.
 * @returns {Object<string, number>} how many of each kind
 */
export function placeStreet(list, { meshes, models, chunkOf, heightAt, near, blocked, budget = BUDGET }) {
  const count = {}, kinds = new Map();
  for (const e of list) {
    if (!kinds.has(e.kind)) kinds.set(e.kind, []);
    kinds.get(e.kind).push(e);
  }
  for (const [kind, all] of kinds) {
    const max = budget[kind] ?? 0;
    if (all.length > max) {
      for (const e of all) e.p = near(e.x, e.z) + (e.far || 0) * 12;
      all.sort((a, b) => a.p - b.p);
    }
    count[kind] = 0;
    for (const e of all) {
      if (count[kind] >= max) break;
      const ck = chunkOf(e.x, e.z);
      if (kind === 'tuft') {
        if (blocked(e.x, e.z, 0.3)) continue;
        tuft(meshes, ck, e.x, heightAt(e.x, e.z) - 0.05 - 0.12 * e.scale, e.z, e.angle, e.scale);
      } else if (kind === 'manhole') {
        const b = meshes.reserve('manhole', null, ck, 4), c = Math.cos(e.angle), s = Math.sin(e.angle), R = 0.36;
        const v = [[-R, -R], [R, -R], [R, R], [-R, R]].map(([a, d], i) => b.vertex(e.x + c * a + s * d, e.y + EDGE_LIFT + 0.026 + d * e.slope, e.z - s * a + c * d, i === 1 || i === 2 ? 1 : 0, i > 1 ? 1 : 0, [0, 1, 0]));
        b.tri(v[0], v[2], v[1]); b.tri(v[0], v[3], v[2]);
      } else {
        const parts = models[e.model];
        if (!parts || (kind !== 'sign' && kind !== 'post' && kind !== 'bollard' && kind !== 'lamp' && kind !== 'shrub' && blocked(e.x, e.z, kind === 'car' ? 0.95 : 0.25))) continue;
        const y = kind === 'rock' ? heightAt(e.x, e.z) - 0.16 * e.scale : e.y;
        stampModel(meshes, parts, ck, e.x, y, e.z, e.angle, e.scale || 1, e.up);
        if (kind === 'planter' && models.bush) stampModel(meshes, models.bush, ck, e.x, y + 0.3, e.z, e.angle, [0.42, 1.0, 0.3]);
        if (e.size) carBox(meshes, ck, e);
        if (kind === 'car' || kind === 'container') contact(meshes, ck, e, ...(e.size || [0.62, 0.5]));
      }
      count[kind]++;
    }
  }
  return count;
}

/** Two crossed cards with a picture of a tuft (four different ones in the texture). */
function tuft(meshes, ck, x, y, z, a, s) {
  const b = meshes.reserve('tuft', null, ck, 8), k = Math.floor((a * 1000) % 4), w = s * 0.62, up = [0, 1, 0];
  for (const t of [a, a + 1.4]) {
    const dx = Math.cos(t) * w, dz = Math.sin(t) * w, u0 = k / 4 + 0.004, u1 = (k + 1) / 4 - 0.004;
    const v = [b.vertex(x - dx, y, z - dz, u0, 0.01, up), b.vertex(x + dx, y, z + dz, u1, 0.01, up), b.vertex(x + dx, y + s, z + dz, u1, 0.99, up), b.vertex(x - dx, y + s, z - dz, u0, 0.99, up)];
    b.tri(v[0], v[1], v[2]); b.tri(v[0], v[2], v[3]); b.tri(v[0], v[2], v[1]); b.tri(v[0], v[3], v[2]);
  }
}

/** Soft dark patch on the ground under something heavy, so it sits instead of hovering. */
function contact(meshes, ck, { x, y, z, angle, up: u = [0, 1, 0] }, w, l) {
  const b = meshes.reserve('contact', null, ck, 4), s = Math.sin(angle), c = Math.cos(angle), W = w + 0.28, L = l + 0.28;
  const v = [[-W, -L], [W, -L], [W, L], [-W, L]].map(([a, d], i) => {
    const dx = c * a + s * d, dz = -s * a + c * d;
    return b.vertex(x + dx, y + 0.02 - (u[0] * dx + u[2] * dz) / u[1], z + dz, i === 1 || i === 2 ? 1 : 0, i > 1 ? 1 : 0, [0, 1, 0]);
  });
  b.tri(v[0], v[2], v[1]); b.tri(v[0], v[3], v[2]);
}

/** Invisible collision box round a parked car. */
function carBox(meshes, ck, { x, y, z, angle, size: [w, l] }) {
  const b = meshes.reserve('concrete', 'WALL', ck + '#hidden', 8), s = Math.sin(angle), c = Math.cos(angle);
  const P = (a, d, h) => b.vertex(x + c * a * w + s * d * l, y + h, z - s * a * w + c * d * l, 0, 0);
  const q = [[-1, 1], [1, 1], [1, -1], [-1, -1]], lo = q.map(([a, d]) => P(a, d, 0.05)), hi = q.map(([a, d]) => P(a, d, 1.4));
  for (let i = 0; i < 4; i++) { const j = (i + 1) % 4; b.tri(lo[i], lo[j], hi[j]); b.tri(lo[i], hi[j], hi[i]); }
}

/**
 * Stone retaining walls where the ground rises right behind a street in town: a wall with
 * a coping instead of an earth bank. `edge(side, i)` is the distance from the centre line
 * where the flat part ends.
 */
export function addRetainingWalls({ frames, edge, ground, meshes, chunkOf, blocked }) {
  let metres = 0;
  const T = 0.32, top = (h) => Math.min(3.4, h + 0.25);
  for (const side of [1, -1]) {
    const pt = frames.map((f, i) => {
      const o = edge(side, i);
      if (!o || f.kind) return null;
      const P = (e) => [f.x + f.nx * side * e, f.z + f.nz * side * e], g = Math.min(ground(...P(o + 2.4)), ground(...P(o + 3.6))) - f.y;
      return g < 0.75 || blocked(...P(o + 0.4), 1.1) ? null : { f, o, h: top(g), P };
    });
    for (let i0 = 0; i0 < pt.length; i0++) {
      if (!pt[i0]) continue;
      let i1 = i0;
      while (i1 + 1 < pt.length && pt[i1 + 1]) i1++;
      if (i1 - i0 >= 2) {
        for (let i = i0; i < i1; i++) {
          const a = pt[i], b = pt[i + 1], ck = chunkOf(a.f.x, a.f.z), n = [-a.f.nx * side, 0, -a.f.nz * side], len = b.f.d - a.f.d;
          const h = (q, j) => (Math.max(q.h, pt[Math.max(i0, j - 1)].h) + Math.max(q.h, pt[Math.min(i1, j + 1)].h)) / 2;
          const ya = a.f.y + h(a, i), yb = b.f.y + h(b, i + 1), at = (q, e, y) => { const [x, z] = q.P(q.o + e); return [x, y, z]; };
          const w = meshes.reserve('scarp_wall', 'WALL', ck, 8), c = meshes.reserve('concrete', null, ck, 12), S = 2.6;
          face(w, [at(a, 0, a.f.y - 0.5), at(b, 0, b.f.y - 0.5), at(b, 0, yb), at(a, 0, ya)], n, [[a.f.d / S, -0.5 / S], [b.f.d / S, -0.5 / S], [b.f.d / S, (yb - b.f.y) / S], [a.f.d / S, (ya - a.f.y) / S]]);
          face(w, [at(a, T, a.f.y - 0.5), at(b, T, b.f.y - 0.5), at(b, T, yb), at(a, T, ya)], [-n[0], 0, -n[2]], [[a.f.d / S, -0.5 / S], [b.f.d / S, -0.5 / S], [b.f.d / S, (yb - b.f.y) / S], [a.f.d / S, (ya - a.f.y) / S]]);
          const u0 = a.f.d / 2, u1 = b.f.d / 2;
          face(c, [at(a, -0.05, ya + 0.09), at(b, -0.05, yb + 0.09), at(b, T + 0.05, yb + 0.09), at(a, T + 0.05, ya + 0.09)], [0, 1, 0], [[u0, 0], [u1, 0], [u1, 0.21], [u0, 0.21]]);
          face(c, [at(a, -0.05, ya - 0.01), at(b, -0.05, yb - 0.01), at(b, -0.05, yb + 0.09), at(a, -0.05, ya + 0.09)], n, [[u0, 0], [u1, 0], [u1, 0.05], [u0, 0.05]]);
          metres += len;
        }
        for (const [q, s, j] of [[pt[i0], -1, i0], [pt[i1], 1, i1]]) { const hq = (Math.max(q.h, pt[Math.max(i0, j - 1)].h) + Math.max(q.h, pt[Math.min(i1, j + 1)].h)) / 2, [x0, z0] = q.P(q.o), [x1, z1] = q.P(q.o + T), y = q.f.y; face(meshes.reserve('scarp_wall', 'WALL', chunkOf(q.f.x, q.f.z), 4), [[x0, y - 0.5, z0], [x1, y - 0.5, z1], [x1, y + hq, z1], [x0, y + hq, z0]], [q.f.nz * s, 0, -q.f.nx * s], [[0, 0], [T / 2.6, 0], [T / 2.6, 1], [0, 1]]); }
      }
      i0 = i1;
    }
  }
  return metres;
}
function face(b, p, dir, uv) {
  const id = p.map((q, k) => b.vertex(q[0], q[1], q[2], uv[k][0], uv[k][1])), u = [0, 1, 2].map((k) => p[1][k] - p[0][k]), v = [0, 1, 2].map((k) => p[2][k] - p[0][k]);
  const f = (u[1] * v[2] - u[2] * v[1]) * dir[0] + (u[2] * v[0] - u[0] * v[2]) * dir[1] + (u[0] * v[1] - u[1] * v[0]) * dir[2];
  if (f >= 0) { b.tri(id[0], id[1], id[2]); b.tri(id[0], id[2], id[3]); } else { b.tri(id[0], id[2], id[1]); b.tri(id[0], id[3], id[2]); }
}
