// Road paint as thin strips just above the asphalt, so lines can stop at junctions,
// follow the road's real width, and stop lines and zebra crossings can exist at all.

const LINE = 0.12; // metres
const ABOVE = 0.012;

/**
 * A painter for one road. `frames`: [{x, z, nx, nz, d, kind}] along the centre line,
 * `heightAt(x, z, i)` gives the painted height at frame i.
 */
export function roadPainter({ frames, heightAt, meshes, chunkOf }) {
  const total = frames[frames.length - 1].d;
  const at = (d) => {
    let lo = 0, hi = frames.length - 1;
    while (hi - lo > 1) {
      const m = (lo + hi) >> 1;
      if (frames[m].d <= d) lo = m;
      else hi = m;
    }
    const a = frames[lo], b = frames[hi], t = Math.min(1, Math.max(0, (d - a.d) / (b.d - a.d || 1)));
    const nx = a.nx + (b.nx - a.nx) * t, nz = a.nz + (b.nz - a.nz) * t, l = Math.hypot(nx, nz) || 1;
    return { x: a.x + (b.x - a.x) * t, z: a.z + (b.z - a.z) * t, nx: nx / l, nz: nz / l, i: t < 0.5 ? lo : hi, lo };
  };
  /** Paint from d0 to d1 (along) and o0 to o1 (across, + = right). */
  const patch = (d0, d1, o0, o1) => {
    d0 = Math.max(0, d0);
    d1 = Math.min(total, d1);
    if (d1 - d0 < 0.05) return;
    const cuts = [d0];
    for (let k = at(d0).lo + 1; k < frames.length && frames[k].d < d1 - 0.05; k++) if (frames[k].d > d0 + 0.05) cuts.push(frames[k].d);
    cuts.push(d1);
    const b = meshes.reserve('paint', null, chunkOf(at(d0).x, at(d0).z), cuts.length * 2);
    let prev = null;
    for (const d of cuts) {
      const p = at(d);
      const cur = [o0, o1].map((o) => {
        const x = p.x + p.nx * o, z = p.z + p.nz * o;
        return b.vertex(x, heightAt(x, z, p.i) + ABOVE, z, o + p.nx * 0.3, d / 4, [0, 1, 0]);
      });
      // Right is +normal: this order faces up.
      if (prev) {
        b.tri(prev[0], prev[1], cur[1]);
        b.tri(prev[0], cur[1], cur[0]);
      }
      prev = cur;
    }
  };
  return { at, patch, total };
}

/** Ranges of distance along the road where ok(position) holds, found to ~10 cm. */
function openRanges(p, offset, ok, step = 1.5) {
  const test = (d) => {
    const q = p.at(d);
    return ok(q.x + q.nx * offset, q.z + q.nz * offset, q);
  };
  const edge = (a, b, va) => {
    for (let k = 0; k < 5; k++) {
      const m = (a + b) / 2;
      if (test(m) === va) a = m;
      else b = m;
    }
    return (a + b) / 2;
  };
  const out = [];
  let start = test(0) ? 0 : null, prev = start !== null;
  for (let d = Math.min(step, p.total); ; d = Math.min(p.total, d + step)) {
    const v = test(d);
    if (v !== prev) {
      const e = edge(Math.max(0, d - step), d, prev);
      if (v) start = e;
      else out.push([start, e]);
      prev = v;
    }
    if (d >= p.total) break;
  }
  if (prev) out.push([start, p.total]);
  return out;
}

/** Edge lines and centre dashes for a lined road. */
export function paintLines(p, { half, oneway, lanes, onAnyRoad, onBiggerRoad }) {
  for (const s of [1, -1]) {
    const o = s * (half - 0.22);
    for (const [a, b] of openRanges(p, o + s * 0.5, (x, z) => !onAnyRoad(x, z))) p.patch(a, b, o - LINE / 2, o + LINE / 2);
  }
  // Lane separators: 3 m dashes every 9 m; the middle of a wide two-way road is solid.
  const n = Math.max(1, lanes || (half * 2 >= 6 ? 2 : 1));
  for (let k = 1; k < n; k++) {
    const o = -half + (2 * half * k) / n;
    const solid = !oneway && n >= 4 && k === n / 2;
    for (const [a, b] of openRanges(p, o, (x, z) => !onBiggerRoad(x, z))) {
      if (solid) p.patch(a, b, o - LINE / 2, o + LINE / 2);
      else for (let d = Math.ceil(a / 9) * 9; d < b; d += 9) p.patch(d, Math.min(b, d + 3), o - 0.05, o + 0.05);
    }
  }
}

/** Stop line across the approaching lane where this road runs into a bigger one. Returns [{d, dir}]. */
export function paintStopLines(p, { half, oneway, onBiggerRoad }) {
  const count = [];
  const open = openRanges(p, 0, (x, z) => !onBiggerRoad(x, z), 1);
  for (const [a, b] of open) {
    if (b - a < 10) continue;
    if (b < p.total - 0.2 || onBiggerRoad(p.at(p.total).x, p.at(p.total).z)) {
      p.patch(b - 1.3, b - 0.9, oneway ? -half + 0.3 : 0.1, half - 0.3);
      count.push({ d: b - 1.1, dir: 1 });
    }
    if (!oneway && a > 0.2) {
      p.patch(a + 0.9, a + 1.3, -half + 0.3, -0.1);
      count.push({ d: a + 1.1, dir: -1 });
    }
  }
  return count;
}

/** Zebra crossing: 50 cm bars along the road, 50 cm apart, 4 m long. */
export function paintZebra(p, d, half) {
  if (d < 2.5 || d > p.total - 2.5) return false;
  const n = Math.floor((2 * half - 0.4) / 1);
  const o0 = -(n - 0.5) / 2;
  for (let k = 0; k < n; k++) p.patch(d - 2, d + 2, o0 + k - 0.0, o0 + k + 0.5);
  return n > 0;
}
