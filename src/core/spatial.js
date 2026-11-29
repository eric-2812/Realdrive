// Uniform-grid spatial index over 2D line segments in the XZ plane.

export class SegmentIndex {
  constructor(cellSize = 16) {
    this.cell = cellSize;
    this.cells = new Map();
    this.segs = [];
  }

  key(cx, cz) {
    return cx * 73856093 ^ cz * 19349663;
  }

  /** Add a segment; `data` is returned with query results (e.g. the road's half width). */
  add(x1, z1, x2, z2, data) {
    const id = this.segs.length;
    this.segs.push({ x1, z1, x2, z2, data });
    const c = this.cell;
    const cx0 = Math.floor(Math.min(x1, x2) / c);
    const cx1 = Math.floor(Math.max(x1, x2) / c);
    const cz0 = Math.floor(Math.min(z1, z2) / c);
    const cz1 = Math.floor(Math.max(z1, z2) / c);
    for (let cz = cz0; cz <= cz1; cz++) {
      for (let cx = cx0; cx <= cx1; cx++) {
        const k = this.key(cx, cz);
        let list = this.cells.get(k);
        if (!list) this.cells.set(k, (list = []));
        list.push(id);
      }
    }
  }

  addPolyline(pts, data) {
    for (let i = 1; i < pts.length; i++) {
      this.add(pts[i - 1][0], pts[i - 1][1], pts[i][0], pts[i][1], data);
    }
  }

  /**
   * Visit the segments near (x, z) within `radius`. `score(dist, seg)` returns a value
   * to minimise; the best {score, dist, seg} is returned, or null if nothing is in range.
   */
  best(x, z, radius, score = (d) => d) {
    const c = this.cell;
    const cx0 = Math.floor((x - radius) / c);
    const cx1 = Math.floor((x + radius) / c);
    const cz0 = Math.floor((z - radius) / c);
    const cz1 = Math.floor((z + radius) / c);
    let best = null;
    const seen = this._seen || (this._seen = new Set());
    seen.clear();
    for (let cz = cz0; cz <= cz1; cz++) {
      for (let cx = cx0; cx <= cx1; cx++) {
        const list = this.cells.get(this.key(cx, cz));
        if (!list) continue;
        for (const id of list) {
          if (seen.has(id)) continue;
          seen.add(id);
          const s = this.segs[id];
          const dx = s.x2 - s.x1, dz = s.z2 - s.z1;
          const l2 = dx * dx + dz * dz;
          let t = l2 > 0 ? ((x - s.x1) * dx + (z - s.z1) * dz) / l2 : 0;
          t = t < 0 ? 0 : t > 1 ? 1 : t;
          const d = Math.hypot(s.x1 + t * dx - x, s.z1 + t * dz - z);
          if (d > radius) continue;
          const sc = score(d, s, t);
          if (!best || sc < best.score) best = { score: sc, dist: d, seg: s, t };
        }
      }
    }
    return best;
  }

  /** Call fn(dist, seg, t) for every segment within `radius` of (x, z). */
  forEach(x, z, radius, fn) {
    const c = this.cell;
    const seen = this._seen2 || (this._seen2 = new Set());
    seen.clear();
    for (let cz = Math.floor((z - radius) / c); cz <= Math.floor((z + radius) / c); cz++) {
      for (let cx = Math.floor((x - radius) / c); cx <= Math.floor((x + radius) / c); cx++) {
        const list = this.cells.get(this.key(cx, cz));
        if (!list) continue;
        for (const id of list) {
          if (seen.has(id)) continue;
          seen.add(id);
          const s = this.segs[id];
          const dx = s.x2 - s.x1, dz = s.z2 - s.z1;
          const l2 = dx * dx + dz * dz;
          let t = l2 > 0 ? ((x - s.x1) * dx + (z - s.z1) * dz) / l2 : 0;
          t = t < 0 ? 0 : t > 1 ? 1 : t;
          const d = Math.hypot(s.x1 + t * dx - x, s.z1 + t * dz - z);
          if (d <= radius) fn(d, s, t);
        }
      }
    }
  }

  nearestDist(x, z, radius) {
    const b = this.best(x, z, radius);
    return b ? b.dist : Infinity;
  }
}

export function pointSegDist(px, pz, x1, z1, x2, z2) {
  const dx = x2 - x1;
  const dz = z2 - z1;
  const l2 = dx * dx + dz * dz;
  let t = l2 > 0 ? ((px - x1) * dx + (pz - z1) * dz) / l2 : 0;
  t = t < 0 ? 0 : t > 1 ? 1 : t;
  const ex = x1 + t * dx - px;
  const ez = z1 + t * dz - pz;
  return Math.sqrt(ex * ex + ez * ez);
}

export function pointInPolygon(x, z, poly) {
  let inside = false;
  for (let i = 0, j = poly.length - 1; i < poly.length; j = i++) {
    const [xi, zi] = poly[i];
    const [xj, zj] = poly[j];
    if (zi > z !== zj > z && x < ((xj - xi) * (z - zi)) / (zj - zi) + xi) inside = !inside;
  }
  return inside;
}
