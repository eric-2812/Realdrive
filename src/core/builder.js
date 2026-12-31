// Turns OpenStreetMap data + an elevation model into track geometry.
//
// Everything here is pure (no DOM, no network) so it runs in a Web Worker, the main
// thread or Node tests alike.
//
// Coordinate frame: X east, Y up, Z south, metres, origin at the centre of the
// selection, heights relative to the ground at the origin.

import { makeProjection } from './geo.js';
import { MeshSet } from './mesh.js';
import { SegmentIndex, pointInPolygon } from './spatial.js';
import { buildTerrain } from './terrain.js';
import { addBuilding } from './buildings.js';
import { KERB, addGuardrails, addLamps, addSidewalks, addVerges, railAlong } from './roadside.js';
import { addRetainingWalls, collectStreet, placeStreet } from './streetscape.js';
import { paintLines, paintStopLines, paintZebra, roadPainter } from './markings.js';
import { SPECIES, addPlant, pickSpecies } from './vegetation.js';
import { buildBackdrop } from './backdrop.js';

import { CHUNK } from './constants.js';
export { CHUNK };
const BLEND = 14; // metres over which terrain blends from road level to natural ground
const ROAD_UNDER = 0.12; // terrain sits this far below the road surface
const EDGE = 0.3; // asphalt past the edge line
const SHOULDER = 0.7; // width of the sloped edge on each side of a road
const TUNNEL_H = 6.5; // height of tunnel tubes
const MAX_GRADE = 0.2; // steepest slope allowed on the main road (rise / run)

// Road surface materials. `level` decides draw order where roads overlap.
const STYLES = {
  motorway: { width: 8, mat: 'asphalt_lines', level: 4 },
  trunk: { width: 7.5, mat: 'asphalt_lines', level: 4 },
  primary: { width: 7, mat: 'asphalt_lines', level: 3 },
  secondary: { width: 6.5, mat: 'asphalt_lines', level: 3 },
  tertiary: { width: 6, mat: 'asphalt_lines', level: 2 },
  unclassified: { width: 5.5, mat: 'asphalt', level: 2 },
  residential: { width: 5.5, mat: 'asphalt', level: 1 },
  living_street: { width: 4.5, mat: 'asphalt', level: 1 },
  road: { width: 5, mat: 'asphalt', level: 1 },
  service: { width: 3.5, mat: 'asphalt', level: 0 },
  track: { width: 3.2, mat: 'dirt', level: 0 },
};
const UNPAVED = /^(unpaved|gravel|fine_gravel|dirt|earth|ground|grass|sand|mud|compacted|pebblestone|woodchips)$/;

export function roadStyle(tags = {}) {
  const hw = String(tags.highway || 'road');
  const isLink = hw.endsWith('_link');
  const base = STYLES[hw.replace('_link', '')] || STYLES.road;
  let width = isLink ? 5 : base.width;
  const w = parseFloat(tags.width);
  const lanes = parseInt(tags.lanes, 10);
  if (w >= 2 && w <= 30) width = w;
  else if (lanes >= 1 && lanes <= 8) width = Math.max(3.2, lanes * 3.3);
  let mat = base.mat;
  if (tags.surface && UNPAVED.test(tags.surface)) mat = 'dirt';
  if (hw === 'track' && /^(asphalt|paved|concrete)/.test(tags.surface || '')) mat = 'asphalt';
  return { width, mat, surface: mat === 'dirt' ? 'DIRT' : 'ROAD', level: base.level };
}

// ---------------------------------------------------------------------------------
// Polyline helpers (XZ plane)

function dedupe(pts, eps = 0.3) {
  const out = [pts[0]];
  for (let i = 1; i < pts.length; i++) {
    const p = out[out.length - 1];
    if (Math.hypot(pts[i][0] - p[0], pts[i][1] - p[1]) > eps) out.push(pts[i]);
  }
  return out;
}

function cumulative(pts) {
  const d = [0];
  for (let i = 1; i < pts.length; i++) d.push(d[i - 1] + Math.hypot(pts[i][0] - pts[i - 1][0], pts[i][1] - pts[i - 1][1]));
  return d;
}

/** Resample to (nearly) uniform spacing along the arc length. */
export function resample(pts, step) {
  if (pts.length < 2) return pts.slice();
  const d = cumulative(pts);
  const total = d[d.length - 1];
  const n = Math.max(1, Math.round(total / step));
  const out = [];
  let j = 0;
  for (let i = 0; i <= n; i++) {
    const s = (total * i) / n;
    while (j < d.length - 2 && d[j + 1] < s) j++;
    const seg = d[j + 1] - d[j] || 1;
    const t = Math.min(1, Math.max(0, (s - d[j]) / seg));
    out.push([pts[j][0] + (pts[j + 1][0] - pts[j][0]) * t, pts[j][1] + (pts[j + 1][1] - pts[j][1]) * t]);
  }
  return out;
}

/** Keep every original vertex (curves stay exact) and split segments longer than `maxStep`. */
export function densify(pts, maxStep) {
  const out = [pts[0]];
  for (let i = 1; i < pts.length; i++) {
    const [x0, z0] = pts[i - 1], [x1, z1] = pts[i];
    const n = Math.ceil(Math.hypot(x1 - x0, z1 - z0) / maxStep);
    for (let k = 1; k <= n; k++) out.push([x0 + ((x1 - x0) * k) / n, z0 + ((z1 - z0) * k) / n]);
  }
  return out;
}

/** Light Laplacian smoothing that keeps the end points fixed. */
function smoothLine(pts, passes) {
  let p = pts;
  for (let k = 0; k < passes; k++) {
    const q = [p[0]];
    for (let i = 1; i < p.length - 1; i++) {
      q.push([(p[i - 1][0] + 2 * p[i][0] + p[i + 1][0]) / 4, (p[i - 1][1] + 2 * p[i][1] + p[i + 1][1]) / 4]);
    }
    q.push(p[p.length - 1]);
    p = q;
  }
  return p;
}

/** Split a polyline into runs where keep(x, z) is true. */
function splitBy(pts, keep) {
  // Where the line crosses the boundary, add the exact crossing point (found by
  // bisection) so roads reach the edge instead of stopping at the last sample.
  const edge = (a, b) => {
    let lo = 0, hi = 1; // a is kept, b is not
    for (let k = 0; k < 10; k++) {
      const m = (lo + hi) / 2;
      if (keep(a[0] + (b[0] - a[0]) * m, a[1] + (b[1] - a[1]) * m)) lo = m;
      else hi = m;
    }
    return [a[0] + (b[0] - a[0]) * lo, a[1] + (b[1] - a[1]) * lo];
  };
  const runs = [];
  let cur = [];
  for (let i = 0; i < pts.length; i++) {
    const p = pts[i];
    if (keep(p[0], p[1])) {
      if (!cur.length && i > 0) cur.push(edge(p, pts[i - 1]));
      cur.push(p);
    } else {
      if (cur.length) cur.push(edge(pts[i - 1], p));
      if (cur.length >= 2) runs.push(dedupe(cur, 0.05));
      cur = [];
    }
  }
  if (cur.length >= 2) runs.push(dedupe(cur, 0.05));
  return runs.filter((r) => r.length >= 2);
}

/**
 * Close the small gaps left where a road ends at another one (smoothing a road can move
 * it a few metres away from the OSM node where a side street meets it). A road end that
 * points at a nearby road is extended to that road's centre line.
 */
export function snapRoadEnds(roads, ground) {
  const idx = new SegmentIndex(16);
  roads.forEach((r, ri) => {
    for (let i = 1; i < r.pts.length; i++) idx.add(r.pts[i - 1][0], r.pts[i - 1][1], r.pts[i][0], r.pts[i][1], { ri, half: r.width / 2 });
  });
  roads.forEach((r, ri) => {
    if (r.main) return;
    for (const atEnd of [false, true]) {
      const n = r.pts.length;
      const end = atEnd ? r.pts[n - 1] : r.pts[0];
      const prev = atEnd ? r.pts[n - 2] : r.pts[1];
      const tl = Math.hypot(end[0] - prev[0], end[1] - prev[1]) || 1;
      const tx = (end[0] - prev[0]) / tl, tz = (end[1] - prev[1]) / tl;
      const hit = idx.best(end[0], end[1], 20, (d, sg) => {
        if (sg.data.ri === ri) return Infinity;
        const gap = d - sg.data.half;
        const limit = roads[sg.data.ri].main ? 12 : 4;
        return gap > 0.2 && gap < limit ? gap : Infinity;
      });
      if (!hit || hit.score === Infinity) continue;
      const sg = hit.seg;
      const px = sg.x1 + (sg.x2 - sg.x1) * hit.t, pz = sg.z1 + (sg.z2 - sg.z1) * hit.t;
      const vx = px - end[0], vz = pz - end[1];
      const vl = Math.hypot(vx, vz) || 1;
      if ((vx * tx + vz * tz) / vl < 0.6) continue; // the road doesn't head that way: a real dead end
      // Reach half a metre into the other carriageway, not its centre: less overlap.
      const reach = Math.max(0.3, vl - sg.data.half + 0.5);
      const steps = Math.max(1, Math.ceil(reach / 3));
      const add = [];
      for (let k = 1; k <= steps; k++) add.push([end[0] + (vx / vl) * (reach * k) / steps, end[1] + (vz / vl) * (reach * k) / steps]);
      r.pts = atEnd ? r.pts.concat(add) : add.reverse().concat(r.pts);
    }
    if (r.pts.length !== r.h.length) {
      const kinds = new Uint8Array(r.pts.length).fill(r.kinds[0]);
      r.kinds = kinds;
      r.h = profile(r.pts, kinds, ground, false);
    }
  });
  anchorJunctions(roads);
}

/**
 * Make each road meet the road it runs into at that road's height: the end of the minor
 * road is lifted or lowered to match, ramping back to its own profile over at least
 * 20 m (no steeper than 12 %). The main road and bigger roads win.
 */
export function anchorJunctions(roads) {
  const idx = new SegmentIndex(16);
  roads.forEach((r, ri) => {
    for (let i = 1; i < r.pts.length; i++) idx.add(r.pts[i - 1][0], r.pts[i - 1][1], r.pts[i][0], r.pts[i][1], { ri, i });
  });
  const rank = (r) => (r.main ? 100 : r.level);
  // Bigger roads first, so a chain of junctions settles from the main road outwards.
  const order = roads.map((r, ri) => ri).sort((a, b) => rank(roads[b]) - rank(roads[a]));
  for (const ri of order) {
    const r = roads[ri];
    if (r.main) continue;
    const d = cumulative(r.pts);
    for (const atEnd of [false, true]) {
      const end = atEnd ? r.pts.at(-1) : r.pts[0];
      const hit = idx.best(end[0], end[1], 12, (dist, sg) => {
        const o = roads[sg.data.ri];
        if (sg.data.ri === ri || rank(o) < rank(r)) return Infinity;
        return dist - o.width / 2 - 1 <= 0 ? dist : Infinity;
      });
      if (!hit || hit.score === Infinity) continue;
      const o = roads[hit.seg.data.ri];
      const k = hit.seg.data.i;
      const target = o.h[k - 1] + (o.h[k] - o.h[k - 1]) * hit.t;
      const delta = target - (atEnd ? r.h.at(-1) : r.h[0]);
      if (Math.abs(delta) < 0.03 || Math.abs(delta) > 15) continue; // > 15 m: different levels, not a junction
      const ramp = Math.max(20, Math.abs(delta) / 0.12);
      const total = d.at(-1);
      for (let i = 0; i < r.h.length; i++) {
        const s = atEnd ? total - d[i] : d[i];
        if (s >= ramp) continue;
        const t = s / ramp;
        r.h[i] += delta * (1 - t * t * (3 - 2 * t));
      }
    }
  }
}

/**
 * Join OSM ways that continue each other (same style, same structure, meeting at a node
 * no other way touches), so a road split into many ways is built as one smooth ribbon.
 */
export function mergeWays(ways, keyOf) {
  const nk = ([a, b]) => a.toFixed(7) + ',' + b.toFixed(7);
  const touches = new Map();
  for (const w of ways) for (const k of new Set(w.pts.map(nk))) touches.set(k, (touches.get(k) || 0) + 1);
  const byEnd = new Map();
  ways.forEach((w, i) => {
    for (const k of [nk(w.pts[0]), nk(w.pts.at(-1))]) {
      if (!byEnd.has(k)) byEnd.set(k, []);
      byEnd.get(k).push(i);
    }
  });
  const used = new Uint8Array(ways.length);
  const out = [];
  ways.forEach((w, i) => {
    if (used[i]) return;
    used[i] = 1;
    let pts = w.pts.slice();
    const key = keyOf(w);
    const grow = (atEnd) => {
      for (;;) {
        const node = atEnd ? pts.at(-1) : pts[0];
        const k = nk(node);
        if (touches.get(k) !== 2) return;
        const j = (byEnd.get(k) || []).find((c) => !used[c] && keyOf(ways[c]) === key);
        if (j === undefined) return;
        used[j] = 1;
        let q = ways[j].pts.slice();
        if (atEnd) {
          if (nk(q[0]) !== k) q.reverse();
          pts = pts.concat(q.slice(1));
        } else {
          if (nk(q.at(-1)) !== k) q.reverse();
          pts = q.slice(0, -1).concat(pts);
        }
        if (nk(pts[0]) === nk(pts.at(-1))) return; // closed loop
      }
    };
    grow(true);
    grow(false);
    out.push({ ...w, pts });
  });
  return out;
}

function polygonArea(poly) {
  let a = 0;
  for (let i = 0, j = poly.length - 1; i < poly.length; j = i++) a += poly[j][0] * poly[i][1] - poly[i][0] * poly[j][1];
  return a / 2;
}

function hash(n) {
  let x = (n | 0) ^ 0x9e3779b9;
  x = Math.imul(x ^ (x >>> 16), 0x85ebca6b);
  x = Math.imul(x ^ (x >>> 13), 0xc2b2ae35);
  return ((x ^ (x >>> 16)) >>> 0) / 4294967296;
}

function rng(seed) {
  let s = seed >>> 0 || 1;
  return () => {
    s ^= s << 13;
    s ^= s >>> 17;
    s ^= s << 5;
    return (s >>> 0) / 4294967296;
  };
}

export const isTunnel = (tags = {}) => /^(yes|building_passage|avalanche_protector)$/.test(tags.tunnel || '');
export const isBridge = (tags = {}) => !!tags.bridge && tags.bridge !== 'no';

/**
 * Mark the points of the main road that run over a bridge (1) or through a tunnel (2),
 * by matching them to OSM ways tagged bridge / tunnel that run in the same direction.
 */
export function matchStructures(line, osmRoads, proj) {
  const kinds = new Uint8Array(line.length);
  const idx = new SegmentIndex(16);
  for (const w of osmRoads) {
    const kind = isTunnel(w.tags) ? 2 : isBridge(w.tags) ? 1 : 0;
    if (kind) idx.addPolyline(w.pts.map(([la, lo]) => proj.toXZ(la, lo)), { kind });
  }
  if (!idx.segs.length) return kinds;
  for (let i = 0; i < line.length; i++) {
    const a = line[Math.max(0, i - 1)], c = line[Math.min(line.length - 1, i + 1)];
    const tl = Math.hypot(c[0] - a[0], c[1] - a[1]) || 1;
    const tx = (c[0] - a[0]) / tl, tz = (c[1] - a[1]) / tl;
    const hit = idx.best(line[i][0], line[i][1], 6, (d, s) => {
      const ax = s.x2 - s.x1, az = s.z2 - s.z1;
      const cos = Math.abs(ax * tx + az * tz) / (Math.hypot(ax, az) || 1);
      return cos < 0.75 ? 1e9 : d;
    });
    if (hit && hit.score < 1e9) kinds[i] = hit.seg.data.kind;
  }
  // Close small gaps, then drop runs too short to matter.
  for (let i = 1; i < kinds.length - 1; i++) {
    if (kinds[i]) continue;
    for (let g = 1; g <= 2; g++) {
      if (kinds[i - 1] && kinds[i + g] === kinds[i - 1]) {
        for (let k = 0; k < g; k++) kinds[i + k] = kinds[i - 1];
        break;
      }
    }
  }
  for (let i = 0; i < kinds.length; ) {
    let j = i;
    while (j + 1 < kinds.length && kinds[j + 1] === kinds[i]) j++;
    if (kinds[i] && j - i + 1 < 3) kinds.fill(0, i, j + 1);
    i = j + 1;
  }
  return kinds;
}

/** Height profile of a road: smoothed ground, straight across bridges and tunnels. */
export function profile(pts, kinds, ground, isMain) {
  const n = pts.length;
  const d = cumulative(pts);
  const h = new Float64Array(n);
  for (let i = 0; i < n; i++) h[i] = ground(pts[i][0], pts[i][1]);
  for (let i = 0; i < n; ) {
    if (!kinds[i]) {
      i++;
      continue;
    }
    let j = i;
    while (j + 1 < n && kinds[j + 1]) j++; // a tunnel straight onto a bridge counts as one structure
    const a = i - 1, b = j + 1;
    if (a >= 0 && b < n) {
      for (let k = i; k <= j; k++) h[k] = h[a] + ((h[b] - h[a]) * (d[k] - d[a])) / (d[b] - d[a] || 1);
    } else {
      // The road starts or ends on the structure, so only one end is known: stay level with it.
      const level = a < 0 && b >= n ? Math.min(h[0], h[n - 1]) : a < 0 ? h[b] : h[a];
      for (let k = i; k <= j; k++) h[k] = level;
    }
    i = j + 1;
  }
  if (isMain) {
    gradeLimit(h, d, MAX_GRADE);
    for (let pass = 0; pass < 2; pass++) movingAverage(h, 4);
    gradeLimit(h, d, MAX_GRADE);
  }
  return h;
}

function gradeLimit(h, d, g) {
  for (let i = 1; i < h.length; i++) {
    const m = g * (d[i] - d[i - 1]);
    h[i] = Math.min(Math.max(h[i], h[i - 1] - m), h[i - 1] + m);
  }
  for (let i = h.length - 2; i >= 0; i--) {
    const m = g * (d[i + 1] - d[i]);
    h[i] = Math.min(Math.max(h[i], h[i + 1] - m), h[i + 1] + m);
  }
}

function movingAverage(h, r) {
  const src = Float64Array.from(h);
  for (let i = 0; i < h.length; i++) {
    let s = 0, n = 0;
    for (let k = Math.max(0, i - r); k <= Math.min(h.length - 1, i + r); k++) {
      s += src[k];
      n++;
    }
    h[i] = s / n;
  }
}

/** Vertical quad visible from both sides (separate vertices so each side lights correctly). */
function wallQuad(b, x1, z1, x2, z2, y1, y2, height, u1, u2) {
  for (const side of [0, 1]) {
    const p0 = b.vertex(x1, y1, z1, u1, 0);
    const p1 = b.vertex(x2, y2, z2, u2, 0);
    const p2 = b.vertex(x2, y2 + height, z2, u2, height / 4);
    const p3 = b.vertex(x1, y1 + height, z1, u1, height / 4);
    if (side) {
      b.tri(p0, p1, p2);
      b.tri(p0, p2, p3);
    } else {
      b.tri(p0, p2, p1);
      b.tri(p0, p3, p2);
    }
  }
}

const smoothstep = (t) => (t <= 0 ? 0 : t >= 1 ? 1 : t * t * (3 - 2 * t));
const chunkOf = (x, z) => Math.floor(x / CHUNK) + ',' + Math.floor(z / CHUNK);

/** Add a triangle, flipping it if needed so that it faces up (+Y). */
function triUp(b, i0, i1, i2) {
  const p = b.pos;
  const ax = p[i0 * 3], az = p[i0 * 3 + 2];
  const ny = (p[i1 * 3 + 2] - az) * (p[i2 * 3] - ax) - (p[i1 * 3] - ax) * (p[i2 * 3 + 2] - az);
  if (ny >= 0) b.tri(i0, i1, i2);
  else b.tri(i0, i2, i1);
}

// ---------------------------------------------------------------------------------

/**
 * @param {object} input
 *   route: [[lat, lon], ...] main road to drive (road mode) or null
 *   box: {south, west, north, east} (area mode) or null
 *   osm: {roads, buildings, forests, trees} from data/overpass.js (may be empty)
 *   dem: object with heightAt(lat, lon)
 * @param {object} opts
 *   corridor: metres kept on each side of the route (road mode)
 *   routeWidth: width of the main road in metres
 *   terrainCell: terrain grid spacing in metres
 *   sideRoads, buildings, trees: booleans
 *   start: [lat, lon] preferred start position (area mode)
 *   gridSlots: number of pit / grid positions
 */
export function buildTrack(input, opts = {}, onProgress = () => {}) {
  const o = {
    corridor: 200,
    routeWidth: 7,
    terrainCell: 0,
    sideRoads: true,
    buildings: true,
    trees: true,
    gridSlots: 8,
    maxTrees: 30000,
    maxBuildings: 20000,
    photo: false, // aerial photo on the ground and roofs (one texture per chunk)
    ...opts,
  };
  const { route, box, dem } = input;
  const osm = { roads: [], buildings: [], forests: [], trees: [], ...(input.osm || {}) };
  if (!route && !box) throw new Error('Nothing selected: draw a road or an area first.');
  if (route && route.length < 2) throw new Error('A road needs at least two points.');

  // --- Projection and height functions ---------------------------------------
  let lat0, lon0;
  if (route) {
    const lats = route.map((p) => p[0]);
    const lons = route.map((p) => p[1]);
    lat0 = (Math.min(...lats) + Math.max(...lats)) / 2;
    lon0 = (Math.min(...lons) + Math.max(...lons)) / 2;
  } else {
    lat0 = (box.south + box.north) / 2;
    lon0 = (box.west + box.east) / 2;
  }
  const proj = makeProjection(lat0, lon0);
  const h0 = dem.heightAt(lat0, lon0);
  const raw = (x, z) => {
    const [la, lo] = proj.toLatLon(x, z);
    return dem.heightAt(la, lo) - h0;
  };
  // Smoothed ground used for road surfaces: removes DEM noise so roads are drivable.
  // With LiDAR data (dem.fine) the ground is trustworthy, so roads follow it more closely.
  const sr = dem.fine ? 0.5 : 1;
  const STENCIL = [[0, 0, 2]];
  for (let i = 0; i < 6; i++) STENCIL.push([6 * sr * Math.cos((i * Math.PI) / 3), 6 * sr * Math.sin((i * Math.PI) / 3), 1]);
  for (let i = 0; i < 8; i++) STENCIL.push([14 * sr * Math.cos((i * Math.PI) / 4 + 0.39), 14 * sr * Math.sin((i * Math.PI) / 4 + 0.39), 0.6]);
  const STW = STENCIL.reduce((s, p) => s + p[2], 0);
  const smooth = (x, z) => {
    let h = 0;
    for (const [dx, dz, w] of STENCIL) h += raw(x + dx, z + dz) * w;
    return h / STW;
  };

  // --- Region -----------------------------------------------------------------
  let mainLine = null;
  let inRegion;
  let bounds;
  if (route) {
    let pts = dedupe(route.map(([la, lo]) => proj.toXZ(la, lo)));
    if (pts.length < 2) throw new Error('The road is too short.');
    pts = resample(pts, 2);
    pts = smoothLine(pts, 4);
    mainLine = resample(pts, 2.5);
    const corridor = Math.max(30, o.corridor);
    const idx = new SegmentIndex(Math.max(32, corridor / 2));
    idx.addPolyline(mainLine, null);
    inRegion = (x, z) => idx.nearestDist(x, z, corridor) <= corridor;
    let x0 = Infinity, x1 = -Infinity, z0 = Infinity, z1 = -Infinity;
    for (const [x, z] of mainLine) {
      x0 = Math.min(x0, x); x1 = Math.max(x1, x);
      z0 = Math.min(z0, z); z1 = Math.max(z1, z);
    }
    bounds = { x0: x0 - corridor, x1: x1 + corridor, z0: z0 - corridor, z1: z1 + corridor };
  } else {
    const [xa, za] = proj.toXZ(box.north, box.west);
    const [xb, zb] = proj.toXZ(box.south, box.east);
    bounds = { x0: Math.min(xa, xb), x1: Math.max(xa, xb), z0: Math.min(za, zb), z1: Math.max(za, zb) };
    inRegion = (x, z) => x >= bounds.x0 && x <= bounds.x1 && z >= bounds.z0 && z <= bounds.z1;
  }
  const inner = (margin) =>
    route
      ? (x, z) => (margin < 0 || inRegion(x, z)) && insideCorridor(x, z, margin)
      : (x, z) => x >= bounds.x0 + margin && x <= bounds.x1 - margin && z >= bounds.z0 + margin && z <= bounds.z1 - margin;
  let corridorIdx = null;
  function insideCorridor(x, z, margin) {
    if (!corridorIdx) {
      corridorIdx = new SegmentIndex(Math.max(32, o.corridor / 2));
      corridorIdx.addPolyline(mainLine, null);
    }
    return corridorIdx.nearestDist(x, z, o.corridor - Math.min(0, margin)) <= Math.max(30, o.corridor) - margin;
  }

  // --- Roads --------------------------------------------------------------------
  onProgress('roads');
  // kind per point: 0 = on the ground, 1 = bridge, 2 = tunnel
  const roads = [];
  const mainHalf = o.routeWidth / 2;
  let mainIdx = null;
  if (mainLine) {
    const kinds = matchStructures(mainLine, osm.roads, proj);
    const h = profile(mainLine, kinds, smooth, true);
    roads.push({ pts: mainLine, h, kinds, width: o.routeWidth, mat: 'asphalt_lines', surface: 'ROAD', level: 6, main: true });
    mainIdx = new SegmentIndex(16);
    mainIdx.addPolyline(mainLine, null);
  }
  const selArea = mainLine ? cumulative(mainLine).at(-1) * 2 * Math.max(30, o.corridor) : (bounds.x1 - bounds.x0) * (bounds.z1 - bounds.z0);
  const roadStep = selArea > 30e6 ? 8 : selArea > 10e6 ? 6 : 4;
  if (o.sideRoads || !route) {
    const keep = inner(BLEND + 4);
    const styleKey = (w) => {
      const st = roadStyle(w.tags);
      return [st.mat, st.width, st.level, isBridge(w.tags) ? 1 : 0, w.tags.sidewalk || ''].join('|');
    };
    for (const way of mergeWays(osm.roads.filter((w) => !isTunnel(w.tags)), styleKey)) {
      const style = roadStyle(way.tags);
      let pts = dedupe(way.pts.map(([la, lo]) => proj.toXZ(la, lo)));
      if (pts.length < 2) continue;
      // Even spacing, then a light smoothing so OSM corners don't fold the ribbon.
      const closed = pts.length > 3 && Math.hypot(pts[0][0] - pts.at(-1)[0], pts[0][1] - pts.at(-1)[1]) < 0.5;
      pts = resample(pts, Math.min(roadStep, 3));
      if (!closed && pts.length > 4) pts = smoothLine(pts, 2);
      const k = mainIdx
        ? (x, z) => keep(x, z) && mainIdx.nearestDist(x, z, mainHalf + 2) > mainHalf - 0.5
        : keep;
      const kind = isBridge(way.tags) ? 1 : 0;
      for (const run of splitBy(pts, k)) {
        // Drop slivers that run alongside the main road (left over from parallel ways).
        if (mainIdx) {
          const near = run.filter(([x, z]) => mainIdx.nearestDist(x, z, mainHalf + style.width / 2 + 6) < mainHalf + style.width / 2 + 5).length;
          const touching = run.filter(([x, z]) => mainIdx.nearestDist(x, z, mainHalf + style.width / 2 + 2) < mainHalf + style.width / 2 + 1.5).length;
          if (near / run.length > 0.5 || touching / run.length > 0.3) continue;
        }
        const kinds = new Uint8Array(run.length).fill(kind);
        roads.push({ pts: run, h: profile(run, kinds, smooth, false), kinds, ...style, id: way.id, tags: way.tags });
      }
    }
  }
  if (!roads.length) throw new Error('There are no roads in the selection.');
  snapRoadEnds(roads, smooth);
  // Towns: where buildings line a road, the space up to them becomes pavement. Its width
  // is measured frame by frame against the real footprints, so it never ends up out in
  // the fields, and it reaches the house fronts in narrow streets.
  const footIdx = new SegmentIndex(16);
  for (const b of osm.buildings) footIdx.addPolyline(b.pts.map(([la, lo]) => proj.toXZ(la, lo)), null);
  const frontDistance = (x, z, dx, dz, max) => {
    let best = Infinity;
    footIdx.forEach(x + (dx * max) / 2, z + (dz * max) / 2, max / 2 + 8, (_, sg) => {
      const ex = sg.x2 - sg.x1, ez = sg.z2 - sg.z1, den = dx * ez - dz * ex;
      if (Math.abs(den) < 1e-9) return;
      const t = ((sg.x1 - x) * ez - (sg.z1 - z) * ex) / den, u = ((sg.x1 - x) * dz - (sg.z1 - z) * dx) / den;
      if (t > 0 && u >= -0.02 && u <= 1.02 && t < best) best = t;
    });
    return best;
  };
  const MAX_WALK = 5.5, LOOK = 15;
  roads.forEach((r, ri) => {
    r.rid = ri;
    r.sw = {};
    if (r.mat === 'dirt' || r.level < 1 || r.level === 4 || !footIdx.segs.length) return;
    const tag = r.tags?.sidewalk || '';
    if (/^(no|none)$/.test(tag)) return;
    const inner = r.width / 2 + EDGE;
    const n = r.pts.length;
    for (const side of [1, -1]) {
      if ((tag === 'left' && side === 1) || (tag === 'right' && side === -1)) continue;
      const dist = r.pts.map(([x, z], i) => {
        const a = r.pts[Math.max(0, i - 1)], c = r.pts[Math.min(n - 1, i + 1)];
        const l = Math.hypot(c[0] - a[0], c[1] - a[1]) || 1;
        return frontDistance(x, z, (-(c[1] - a[1]) / l) * side, ((c[0] - a[0]) / l) * side, inner + LOOK) - inner;
      });
      // A house within reach here or a little further along keeps the pavement going.
      const span = Math.max(2, Math.round(16 / (cumulative(r.pts).at(-1) / Math.max(1, n - 1) || 3)));
      const w = new Float32Array(n);
      for (let i = 0; i < n; i++) {
        let hits = 0, near = Infinity;
        for (let k = Math.max(0, i - span); k <= Math.min(n - 1, i + span); k++) if (dist[k] < LOOK) { hits++; near = Math.min(near, dist[k]); }
        const tagged = /^(both|yes|left|right)$/.test(tag);
        if (hits / (2 * span + 1) < 0.22 && !tagged) continue;
        const room = Math.min(dist[i], near + 1.5, MAX_WALK);
        w[i] = Math.max(1.3, Number.isFinite(room) ? (dist[i] <= MAX_WALK + 0.6 ? dist[i] : Math.min(2.4, room)) : 1.8);
      }
      // Ease width changes, but never into a building.
      const e = Float32Array.from(w);
      for (let i = 0; i < n; i++) if (w[i]) {
        let sum = 0, c = 0;
        for (let k = Math.max(0, i - 1); k <= Math.min(n - 1, i + 1); k++) if (w[k]) { sum += w[k]; c++; }
        e[i] = Math.min(Math.max(1.3, dist[i]), sum / c);
      }
      if (e.some((v) => v > 0)) r.sw[side] = e;
    }
    // One-way streets in town have a kerb on the far side too (a median, usually).
    if (/^(yes|1|-1)$/.test(r.tags?.oneway || '') && !/^(left|right)$/.test(tag)) {
      const a = r.sw[1] || new Float32Array(n), b = r.sw[-1] || new Float32Array(n);
      const a2 = a.map((v, i) => v || (b[i] ? 1.5 : 0)), b2 = b.map((v, i) => v || (a[i] ? 1.5 : 0));
      if (a2.some((v) => v)) r.sw = { 1: a2, '-1': b2 };
    }
  });
  // Road edges, used to shape the terrain around roads. Main-road segments that sit
  // well above or below the natural ground also go in `deepIdx`, searched further out,
  // so cuttings and embankments get gentle slopes.
  const roadIdx = new SegmentIndex(16);
  const deepIdx = new SegmentIndex(32);
  const tunnelIdx = new SegmentIndex(16);
  let maxHalf = 0;
  for (const r of roads) {
    const carriage = r.width / 2 + EDGE;
    for (let i = 1; i < r.pts.length; i++) {
      const [x1, z1] = r.pts[i - 1], [x2, z2] = r.pts[i];
      const kind = r.kinds[i - 1] && r.kinds[i] ? r.kinds[i] : 0;
      // Ground is flattened under the pavement or the verge too.
      const walk = Math.max(r.sw[1]?.[i - 1] || 0, r.sw[1]?.[i] || 0, r.sw[-1]?.[i - 1] || 0, r.sw[-1]?.[i] || 0);
      const halfW = carriage + Math.max(walk, SHOULDER);
      maxHalf = Math.max(maxHalf, halfW);
      const data = { halfW, carriage, rid: r.rid, level: r.main ? 9 : r.level, h1: r.h[i - 1], h2: r.h[i], kind };
      roadIdx.add(x1, z1, x2, z2, data);
      if (r.main && (kind || Math.abs(smooth((x1 + x2) / 2, (z1 + z2) / 2) - (r.h[i - 1] + r.h[i]) / 2) > 1.5)) deepIdx.add(x1, z1, x2, z2, data);
      if (kind === 2) tunnelIdx.add(x1, z1, x2, z2, data);
    }
  }
  const edgeScore = (d, s) => d - s.data.halfW;
  /** Distance from the edge of the nearest carriageway (pavements not included). */
  const carriageDist = (x, z, radius = 4) => {
    const hit = roadIdx.best(x, z, radius + maxHalf, (d, s) => d - s.data.carriage);
    return hit ? hit.score : Infinity;
  };
  /** True if (x, z) is on the carriageway of a road other than `rid`. */
  const onOtherRoad = (rid, margin = 0.05, minLevel = -1) => (x, z) => {
    const hit = roadIdx.best(x, z, 16, (d, s) => (s.data.rid === rid || s.data.level < minLevel ? Infinity : d - s.data.carriage));
    return !!hit && hit.score < margin;
  };
  /** Distance from the edge of the nearest road (negative = on the road). */
  const edgeDist = (x, z, radius = BLEND) => {
    const hit = roadIdx.best(x, z, radius + maxHalf, edgeScore);
    return hit ? hit.score : Infinity;
  };
  /**
   * Height of the road surface at (x, z), shared by every road: where roads meet, each
   * one blends towards the others within JOIN metres of their edge, so overlapping
   * surfaces at junctions sit at the same height. Roads more than LEVEL metres above or
   * below `own` (bridges, flyovers) are left alone.
   */
  const JOIN = 6, LEVEL = 2.5;
  const nearestPerRoad = new Map();
  const surfaceAt = (x, z, own) => {
    nearestPerRoad.clear();
    roadIdx.forEach(x, z, maxHalf + JOIN, (d, sg, t) => {
      const rid = sg.data.rid;
      const prev = nearestPerRoad.get(rid);
      if (!prev || d < prev.d) nearestPerRoad.set(rid, { d, sg, t });
    });
    let sw = 0, sh = 0;
    for (const { d, sg, t } of nearestPerRoad.values()) {
      const hr = sg.data.h1 + (sg.data.h2 - sg.data.h1) * t;
      if (Math.abs(hr - own) > LEVEL) continue;
      const e = d - sg.data.carriage;
      const w = e <= 0 ? 1 : smoothstep(1 - e / JOIN);
      if (w <= 0) continue;
      sw += w;
      sh += w * hr;
    }
    return sw > 0 ? sh / sw : own;
  };
  const MAXW = 60;
  // Ground stays flat this far past the road edge, so coarse terrain triangles can't poke through.
  let plateau = 1;
  /** Ground height: natural terrain, flattened under roads and blended out to the sides. */
  const groundAt = (x, z) => {
    const r = raw(x, z);
    const score = (d, s, t) => {
      const hr = s.data.h1 + (s.data.h2 - s.data.h1) * t;
      if (s.data.kind === 2 && r > hr + 0.5) return 2; // tunnel: leave the hill above alone
      if (s.data.kind === 1 && r < hr - 0.5) return 2; // bridge: leave the valley below alone
      const e = d - s.data.halfW;
      const w = Math.min(MAXW, Math.max(BLEND, Math.abs(r - hr) * 1.4 + 3));
      return smoothstep((e - plateau) / (w - plateau)) + e * 1e-6;
    };
    let hit = roadIdx.best(x, z, BLEND + plateau + maxHalf, score);
    const deep = deepIdx.segs.length ? deepIdx.best(x, z, MAXW + maxHalf, score) : null;
    if (deep && (!hit || deep.score < hit.score)) hit = deep;
    let g = r;
    if (hit && hit.score < 1) {
      const s = hit.seg.data;
      const base = surfaceAt(x, z, s.h1 + (s.h2 - s.h1) * hit.t) - ROAD_UNDER;
      g = base + (r - base) * Math.max(0, Math.min(1, hit.score));
    }
    // Never let the ground rise above any road next to it (roads at different heights
    // can sit close together). Tunnels are exempt: the hill stays above them.
    const low = roadIdx.best(x, z, plateau + maxHalf, (d, s, t) =>
      s.data.kind !== 2 && d - s.data.halfW <= plateau ? s.data.h1 + (s.data.h2 - s.data.h1) * t : Infinity,
    );
    if (low && low.score !== Infinity) g = Math.min(g, surfaceAt(x, z, low.score) - ROAD_UNDER);
    return g;
  };
  /** True where terrain would cut through a tunnel tube (near the portals). */
  const inTunnel = (x, z) => {
    if (!tunnelIdx.segs.length) return false;
    const hit = tunnelIdx.best(x, z, maxHalf + 4);
    if (!hit) return false;
    const hr = hit.seg.data.h1 + (hit.seg.data.h2 - hit.seg.data.h1) * hit.t;
    const r = raw(x, z);
    return r > hr - 0.5 && r < hr + TUNNEL_H + 2;
  };

  const meshes = new MeshSet();

  // --- Buildings to place (needed first: the terrain gets finer around them) ------
  const placed = [];
  const bldIdx = new SegmentIndex(16);
  if (o.buildings) {
    const keep = inner(4);
    const [sx, sz] = o.start ? proj.toXZ(o.start[0], o.start[1]) : mainLine ? mainLine[0] : [0, 0];
    let list = osm.buildings;
    if (list.length > o.maxBuildings) {
      // Too many to keep the track light: keep the ones nearest the start.
      const d2 = (b) => {
        const [x, z] = proj.toXZ(b.pts[0][0], b.pts[0][1]);
        return (x - sx) ** 2 + (z - sz) ** 2;
      };
      list = list.map((b) => [d2(b), b]).sort((a, b) => a[0] - b[0]).slice(0, Math.round(o.maxBuildings * 1.15)).map((e) => e[1]);
    }
    for (const bld of list) {
      if (placed.length >= o.maxBuildings) break;
      const outer = dedupe(bld.pts.map(([la, lo]) => proj.toXZ(la, lo)), 0.2);
      if (outer.length < 3) continue;
      if (!outer.every(([x, z]) => keep(x, z))) continue;
      // Footprints often touch the pavement; skip only those that reach well into a road.
      if (outer.some(([x, z]) => carriageDist(x, z, 2) < -0.5)) continue;
      const holes = (bld.holes || []).map((h) => dedupe(h.map(([la, lo]) => proj.toXZ(la, lo)), 0.2));
      placed.push({ outer, holes, tags: bld.tags || {}, id: bld.id });
      for (const ring of [outer, ...holes]) bldIdx.addPolyline([...ring, ring[0]], null);
    }
  }

  // --- Terrain ------------------------------------------------------------------
  onProgress('terrain');
  const cell = o.terrainCell > 0 ? o.terrainCell : Math.min(14, Math.max(3, Math.sqrt(selArea / 500000)));
  const terrain = buildTerrain({
    bounds,
    cell,
    inRegion,
    skip: inTunnel,
    ground: groundAt,
    needsDetail: (x, z, r) => edgeDist(x, z, r) < r || bldIdx.nearestDist(x, z, r) < r,
    onGrid: (fineStep) => (plateau = Math.max(1, fineStep * 0.75 + 0.3)),
    meshes,
    photo: o.photo,
    triUp,
    inTown: (x, z) => footIdx.segs.length > 0 && footIdx.nearestDist(x, z, 35) < 35,
  });
  const photoChunks = terrain.photoChunks;
  const terrainTris = terrain.tris;
  const heightAt = terrain.heightAt;

  // --- Road ribbons, tunnel tubes and bridge railings ------------------------------
  onProgress('ribbons');
  let roadLength = 0;
  const furniture = { sidewalks: 0, lamps: 0, railM: 0, stops: 0, zebras: 0, cars: 0, signs: 0 };
  const models = input.models || {};
  const street = []; // everything proposed along the roads, placed once all are known
  const streetRand = rng(987654);
  const nearBuilding = (x, z, d) => bldIdx.segs.length > 0 && bldIdx.nearestDist(x, z, d) < d;
  // Zebra crossings mapped in OSM, as distances along the road they are on.
  const crossings = new Map();
  for (const [la, lo] of osm.crossings || []) {
    const [x, z] = proj.toXZ(la, lo);
    const hit = roadIdx.best(x, z, 3, (dd) => dd);
    if (!hit) continue;
    const r = roads[hit.seg.data.rid], cum = cumulative(r.pts);
    let best = 0, bd = Infinity;
    r.pts.forEach(([px, pz], i) => { const q = Math.hypot(px - x, pz - z); if (q < bd) { bd = q; best = cum[i]; } });
    if (!crossings.has(r.rid)) crossings.set(r.rid, []);
    if (crossings.get(r.rid).every((c) => Math.abs(c - best) > 6)) crossings.get(r.rid).push(best);
  }
  const lampBudget = { left: o.maxLamps ?? 8000 };
  // Guardrails mapped in OSM: placed at road level when they run beside a road.
  const osmRailIdx = new SegmentIndex(16);
  for (const w of osm.barriers || []) {
    let pts = dedupe(w.pts.map(([la, lo]) => proj.toXZ(la, lo)));
    if (pts.length < 2 || !pts.every(([x, z]) => inRegion(x, z))) continue;
    pts = densify(pts, 2);
    osmRailIdx.addPolyline(pts, null);
    const cum = cumulative(pts);
    const rail = pts.map(([x, z], i) => {
      const hit = roadIdx.best(x, z, maxHalf + 4, (dd, sg) => dd - sg.data.carriage);
      const y = hit && hit.score < 4 ? hit.seg.data.h1 + (hit.seg.data.h2 - hit.seg.data.h1) * hit.t : heightAt(x, z) + 0.1;
      return [x, y, z, cum[i]];
    });
    if (o.roadside !== false) furniture.railM += railAlong(rail, meshes, chunkOf);
  }
  const nearOsmRail = (x, z) => osmRailIdx.segs.length > 0 && osmRailIdx.nearestDist(x, z, 3) < 3;
  roads.forEach((r, ri) => {
    const pts = r.pts;
    const d = cumulative(pts);
    roadLength += d[d.length - 1];
    const half = r.width / 2;
    const lift = 0.03 + r.level * 0.008 + (ri % 5) * 0.0015;
    const repeat = r.mat === 'dirt' ? 14 : 28;
    const us = [0.995, 0.985, 0.015, 0.005];
    const offs = [half + EDGE + 0.5, half + EDGE, -(half + EDGE), -(half + EDGE + 0.5)];
    // Neighbouring roads show different stretches of the (28 m) texture.
    const v0 = hash(r.id || ri) * 7;
    let builder = null;
    let prev = null; // indices of the previous cross-section in the current builder
    let prevSection = null;
    const sides = []; // per point: [left x, z, right x, z, y]
    const frames = [];
    const overRoad = onOtherRoad(r.rid, 0.6);
    for (let i = 0; i < pts.length; i++) {
      const a = pts[Math.max(0, i - 1)], c = pts[Math.min(pts.length - 1, i + 1)];
      let tx = c[0] - a[0], tz = c[1] - a[1];
      const tl = Math.hypot(tx, tz) || 1;
      tx /= tl; tz /= tl;
      const nx = -tz, nz = tx;
      const [px, pz] = pts[i];
      const own = r.h[i];
      // Tunnels keep their own level; bridges blend with roads at their level (where they
      // land), never with roads passing underneath (more than LEVEL apart).
      const onStructure = r.kinds[i] === 2;
      const y = onStructure ? own : surfaceAt(px, pz, own);
      frames.push({ x: px, z: pz, nx, nz, y, d: d[i], kind: r.kinds[i] });
      const section = offs.map((off, k) => {
        const x = px + nx * off, z = pz + nz * off;
        const edge = k === 0 || k === 3;
        const ys = onStructure ? own : surfaceAt(x, z, own);
        // The outer skirt dips into the ground, except where it lies on another road.
        return [x, edge && !overRoad(x, z) ? ys - 0.06 : ys + lift, z, us[k], d[i] / repeat + v0];
      });
      const o2 = half + EDGE + 0.35;
      sides.push([px + nx * o2, pz + nz * o2, px - nx * o2, pz - nz * o2, y]);
      const nb = meshes.reserve(r.mat, r.surface, chunkOf(px, pz), 8);
      if (nb !== builder) {
        // New chunk (or the old mesh is full): repeat the last cross-section here.
        builder = nb;
        prev = prevSection ? prevSection.map((s) => builder.vertex(...s)) : null;
      }
      const cur = section.map((s) => builder.vertex(...s));
      if (prev) {
        for (let k = 0; k < 3; k++) {
          triUp(builder, prev[k], cur[k], cur[k + 1]);
          triUp(builder, prev[k], cur[k + 1], prev[k + 1]);
        }
      }
      prev = cur;
      prevSection = section;
    }
    // Structures along runs of tunnel / bridge points.
    for (let i = 1; i < pts.length; i++) {
      const kind = r.kinds[i - 1] && r.kinds[i] ? r.kinds[i] : 0;
      if (!kind) continue;
      const [l1x, l1z, r1x, r1z, y1] = sides[i - 1];
      const [l2x, l2z, r2x, r2z, y2] = sides[i];
      const ck = chunkOf(pts[i][0], pts[i][1]);
      const v1 = d[i - 1] / 4, v2 = d[i] / 4;
      if (kind === 2) {
        const wb = meshes.reserve('concrete', 'WALL', ck, 16);
        wallQuad(wb, l1x, l1z, l2x, l2z, y1 - 0.3, y2 - 0.3, TUNNEL_H, v1, v2);
        wallQuad(wb, r1x, r1z, r2x, r2z, y1 - 0.3, y2 - 0.3, TUNNEL_H, v1, v2);
        const cb = meshes.reserve('concrete', null, ck, 8);
        const top1 = y1 + TUNNEL_H - 0.3, top2 = y2 + TUNNEL_H - 0.3;
        for (const up of [false, true]) {
          const q = [cb.vertex(l1x, top1, l1z, 0, v1), cb.vertex(l2x, top2, l2z, 0, v2), cb.vertex(r2x, top2, r2z, 2, v2), cb.vertex(r1x, top1, r1z, 2, v1)];
          triUp(cb, q[0], q[1], q[2]);
          triUp(cb, q[0], q[2], q[3]);
          if (!up) {
            // flip the two triangles just added so this copy faces down, into the tunnel
            const ix = cb.idx, L = ix.length;
            [ix[L - 5], ix[L - 4]] = [ix[L - 4], ix[L - 5]];
            [ix[L - 2], ix[L - 1]] = [ix[L - 1], ix[L - 2]];
          }
        }
      } else {
        const wb = meshes.reserve('rail', 'WALL', ck, 16);
        wallQuad(wb, l1x, l1z, l2x, l2z, y1 - 0.4, y2 - 0.4, 1.3, v1, v2);
        wallQuad(wb, r1x, r1z, r2x, r2z, y1 - 0.4, y2 - 0.4, 1.3, v1, v2);
      }
    }
    // Pavements and lamps in towns; guardrails on rural roads above a drop.
    if (o.roadside === false) return;
    const other = onOtherRoad(r.rid);
    const surf = (x, z, i) => (r.kinds[i] === 2 ? r.h[i] : surfaceAt(x, z, r.h[i]));
    const hasWalk = (side, i) => (r.sw[side]?.[i] || 0) > 0;
    if (r.sw[1] || r.sw[-1]) {
      furniture.sidewalks += addSidewalks({ frames, widths: r.sw, inner: half + EDGE, lift: (ri % 7) * 0.003, meshes, chunkOf, onOtherRoad: other });
      addLamps({ frames, widths: r.sw, inner: half + EDGE, onOtherRoad: other, budget: lampBudget, put: (x, y, z, angle) => street.push({ kind: 'lamp', model: 'lamp', x, y, z, angle }) });
    }
    addVerges({ frames, half: half + EDGE, lift, surface: surf, meshes, chunkOf, open: (side, i) => !hasWalk(side, i), onOtherRoad: other });
    if (r.mat !== 'dirt' && (r.main || r.level >= 2)) {
      furniture.railM += addGuardrails({ frames, offset: half + EDGE + 0.55, ground: raw, meshes, chunkOf, onOtherRoad: onOtherRoad(r.rid, 1), skip: (x, z, side, i) => hasWalk(side, i) || nearOsmRail(x, z) });
    }
    const oneway = /^(yes|1|-1|true)$/.test(r.tags?.oneway || '') || r.tags?.highway === 'motorway' || r.tags?.junction === 'roundabout';
    const stops = [], zebras = [];
    const furnish = () => {
      if (o.props === false) return;
      collectStreet(street, { frames, half: half + EDGE, sw: r.sw, main: r.main, level: r.level, oneway, dirt: r.mat === 'dirt' }, {
        other: onOtherRoad(r.rid, 0.5), rand: streetRand, heightAt, zebras, stops, rocky: !(r.sw[1] || r.sw[-1]),
        railed: (side, i) => { const f = frames[i], e = half + EDGE, at = (k) => raw(f.x + f.nx * side * (e + k), f.z + f.nz * side * (e + k)); return f.y - Math.min(at(4.55), at(9.55)) > 2 || nearOsmRail(f.x + f.nx * side * e, f.z + f.nz * side * e); },
      });
      if (r.sw[1] || r.sw[-1]) furniture.wallM = (furniture.wallM || 0) + addRetainingWalls({ frames, edge: (side, i) => (hasWalk(side, i) ? half + EDGE + r.sw[side][i] : 0), ground: heightAt, meshes, chunkOf, blocked: (x, z, d) => nearBuilding(x, z, d) || carriageDist(x, z, 4) < 1 });
    };
    // Paint.
    if (r.surface !== 'ROAD' || cumulative(pts).at(-1) < 6) { furnish(); return; }
    const p = roadPainter({ frames, heightAt: (x, z, i) => surf(x, z, i) + lift, meshes, chunkOf });
    const rank = r.main ? 9 : r.level;
    const lanes = parseInt(r.tags?.lanes, 10) || 0;
    const onBigger = onOtherRoad(r.rid, 0.05, rank);
    if (r.mat === 'asphalt_lines') paintLines(p, { half, oneway, lanes, onAnyRoad: onOtherRoad(r.rid, 0.3), onBiggerRoad: onBigger });
    if (r.level >= 1 && !r.main) stops.push(...paintStopLines(p, { half, oneway, onBiggerRoad: onOtherRoad(r.rid, 0.05, rank + 1) }));
    furniture.stops += stops.length;
    for (const c of crossings.get(r.rid) || []) if (paintZebra(p, c, half)) zebras.push(c);
    furniture.zebras += zebras.length;
    furnish();
  });

  // --- Buildings -------------------------------------------------------------------
  let buildingCount = 0;
  const detailBudget = { balconies: o.maxBalconies ?? 9000, windows: o.maxWindows ?? 14000, reach: 42 };
  // Windows with real depth: as far from the roads as the budget allows.
  const facing = [0, 0, 0, 0], REACH = [42, 30, 20, 12];
  for (const { outer, tags } of placed) for (let i = 0; i < outer.length; i++) {
    const [x1, z1] = outer[i], [x2, z2] = outer[(i + 1) % outer.length], d = carriageDist((x1 + x2) / 2, (z1 + z2) / 2, 45);
    const n = (Math.hypot(x2 - x1, z2 - z1) / 3.6) * Math.max(1, (parseFloat(tags.height) || (parseFloat(tags['building:levels']) || 2.5) * 3.2) / 3.2);
    REACH.forEach((m, k) => { if (d < m) facing[k] += n * 0.7; });
  }
  detailBudget.reach = REACH[facing.findIndex((n) => n < detailBudget.windows)] || 12;
  if (placed.length) {
    onProgress('buildings');
    for (const p of placed) {
      const ok = addBuilding({
        outer: p.outer,
        holes: p.holes,
        tags: p.tags,
        // From the position: cadastre ids aren't numbers, and nearby houses must differ.
        seed: hash(Math.round(p.outer[0][0] * 10) * 7919 + Math.round(p.outer[0][1] * 10)),
        meshes,
        heightAt,
        photo: o.photo,
        photoChunks,
        triUp,
        chunkOf,
        roadDistance: (x, z) => carriageDist(x, z, 45),
        models,
        budget: detailBudget,
      });
      if (ok) buildingCount++;
    }
  }

  // --- Trees ------------------------------------------------------------------------
  let treeCount = 0;
  // Triangles left for 3D trees; the ones further from the road are pictures.
  const treeBudget = { tris: o.maxTreeTris ?? 700000 };
  const driveIdx = new SegmentIndex(64);
  if (mainLine) driveIdx.addPolyline(mainLine, null);
  /** How far something is from the drive, to decide what gets the detail. */
  const priority = (x, z) => (mainLine ? Math.min(400, driveIdx.nearestDist(x, z, 400)) : hash(Math.floor(x * 5) * 13 + Math.floor(z * 5)) * 60);
  const treeOk = inner(3);
  /** Plant [x, z, height or 0, species or null, leaf type] spots where there is room. */
  const plant = (set, spots, max, tris = treeBudget.tris) => {
    const list = [];
    for (const [x, z, height, kind, leaf] of spots) {
      if (treeCount >= max) break;
      if (!treeOk(x, z)) continue;
      const r = hash(Math.floor(x * 7) * 31 + Math.floor(z * 7));
      const y = heightAt(x, z);
      const species = kind || pickSpecies(r, { lat: lat0, altitude: y + h0, leaf });
      const range = SPECIES[species].h;
      const h = height || range[0] + ((r * 13) % 1) * (range[1] - range[0]);
      const crown = species === 'bush' ? 0.6 : 1.4;
      if (bldIdx.segs.length && bldIdx.nearestDist(x, z, crown + 0.4) < crown + 0.4) continue;
      if (carriageDist(x, z, 4) < crown) continue;
      treeCount++;
      // On the terrain mesh, a little sunk so roots never show on slopes.
      const road = carriageDist(x, z, 45);
      list.push({ x, y: y - 0.12 - h * 0.012, z, h, species, a: r * Math.PI, p: road < 45 ? road + priority(x, z) * 0.5 : Infinity });
    }
    list.sort((a, b) => a.p - b.p);
    for (const t of list) {
      const solid = t.p < Infinity && tris > 0 && models[t.species];
      if (solid) for (const q of solid) { tris -= q.I.length / 3; treeBudget.tris -= q.I.length / 3; }
      addPlant(set, chunkOf(t.x, t.z), t.species, t.x, t.y, t.z, t.h, t.a, solid ? models : null);
    }
  };
  const forests = osm.forests.map((f) => ({ poly: f.pts.map(([la, lo]) => proj.toXZ(la, lo)), leaf: f.tags?.leaf_type })).filter((f) => f.poly.length > 2);
  if (o.trees) {
    onProgress('trees');
    // Single OSM trees are mostly street trees.
    plant(meshes, osm.trees.map(([la, lo]) => { const [x, z] = proj.toXZ(la, lo); return [x, z, 0, footIdx.segs.length && footIdx.nearestDist(x, z, 25) < 25 ? 'tree_street' : null]; }), o.maxTrees, treeBudget.tris * (o.photo ? 0.5 : 1));
    // With aerial photos the forests are planted from the picture itself (see plantFromPhoto).
    if (!o.photo) {
      const rand = rng(1234567);
      for (const { poly, leaf } of forests) {
        let x0 = Infinity, x1 = -Infinity, z0 = Infinity, z1 = -Infinity;
        for (const [x, z] of poly) {
          x0 = Math.min(x0, x); x1 = Math.max(x1, x);
          z0 = Math.min(z0, z); z1 = Math.max(z1, z);
        }
        // Only scatter inside the part of the forest that is in the selection.
        x0 = Math.max(x0, bounds.x0); x1 = Math.min(x1, bounds.x1);
        z0 = Math.max(z0, bounds.z0); z1 = Math.min(z1, bounds.z1);
        if (x0 >= x1 || z0 >= z1) continue;
        const spots = [];
        let want = Math.min(4000, Math.floor(Math.min(Math.abs(polygonArea(poly)), (x1 - x0) * (z1 - z0)) / 60));
        for (let tries = want * 4; want > 0 && tries > 0; tries--) {
          const x = x0 + rand() * (x1 - x0), z = z0 + rand() * (z1 - z0);
          if (pointInPolygon(x, z, poly)) { spots.push([x, z, 0, null, leaf]); want--; }
        }
        plant(meshes, spots, o.maxTrees);
      }
    }
  }
  /** Second pass, once the aerial photos are in: plants found in them, nearest to roads first. */
  const plantFromPhoto = (found) => {
    const set = new MeshSet();
    const ranked = found.map(([x, z, v]) => {
      const road = Math.min(60, Math.max(0, carriageDist(x, z, 60)));
      return [road + (1 - v) * 12, x, z, v];
    }).sort((a, b) => a[0] - b[0]);
    const spots = ranked.map(([, x, z, v]) => {
      const f = forests.find((g) => pointInPolygon(x, z, g.poly));
      const r = hash(Math.floor(x * 3) * 17 + Math.floor(z * 3));
      const bush = !f && v < 0.35 + r * 0.3;
      return bush ? [x, z, 0.9 + v * 1.6 + r * 0.6, 'bush'] : [x, z, 0, null, f?.leaf];
    });
    const before = treeCount;
    plant(set, spots, o.maxTrees);
    return { meshes: set.finish(), count: treeCount - before };
  };

  // --- Street scene ----------------------------------------------------------------
  const spawns = placeSpawns({ mainLine, roads, proj, start: o.start, slots: o.gridSlots });
  if (o.props !== false) {
    onProgress('props');
    // Stones and bushes at the foot of cuttings, which hide the hard edge of the rock face.
    for (const [x, y, z, mat] of terrain.scarps) {
      const r = streetRand(), road = carriageDist(x, z, 40);
      if (road < 2.4 || road >= 40) continue;
      if (r < (mat === 'scarp_rock' ? 0.16 : 0)) street.push({ kind: 'rock', model: 'rock_' + 'abcd'[Math.floor(r * 997) % 4], x, y, z, angle: r * 900, scale: 0.6 + ((r * 7919) % 1) ** 2 * 1.5 });
      else if (r > (mat === 'scarp_wall' ? 0.96 : 0.86)) street.push({ kind: 'shrub', model: 'bush', x, y: y - 0.15, z, angle: r * 900, scale: 0.8 + ((r * 7919) % 1) * 1.1 });
    }
  }
  const starts = spawns ? [...spawns.grid, spawns.hotlap] : [];
  const onGrid = (x, z) => starts.some((m) => Math.hypot(m[12] - x, m[14] - z) < 6);
  const put = placeStreet(street.filter((e) => e.kind !== 'car' || !onGrid(e.x, e.z)), { meshes, models, chunkOf, heightAt, near: priority, blocked: nearBuilding });
  Object.assign(furniture, { lamps: put.lamp || 0, cars: put.car || 0, signs: put.sign || 0 });

  // --- Beyond the selection -------------------------------------------------------
  let backdrop = null;
  if (input.farDem) {
    onProgress('backdrop');
    const far = (x, z) => {
      const [la, lo] = proj.toLatLon(x, z);
      return input.farDem.heightAt(la, lo) - h0;
    };
    // The detailed ground just past the edge (as far as it was downloaded), the coarse one further out.
    const near = inner(-55);
    backdrop = buildBackdrop({ bounds, inRegion, meshes, ground: (x, z) => (near(x, z) ? raw(x, z) : far(x, z)) });
  }

  // --- Start / pit positions ----------------------------------------------------

  // --- Outline for the map image -------------------------------------------------
  const outline = mainLine
    ? [mainLine]
    : roads.filter((r) => r.level >= 1).map((r) => r.pts);

  const list = meshes.finish();
  return {
    meshes: list,
    spawns,
    outline,
    photoChunks: [...photoChunks.values()],
    backdrop,
    plantFromPhoto,
    allRoads: roads.map((r) => ({ pts: r.pts, h: Array.from(r.h), kinds: Array.from(r.kinds), width: r.width, main: !!r.main })),
    bounds,
    center: [lat0, lon0],
    stats: {
      roads: roads.length,
      roadKm: roadLength / 1000,
      mainKm: mainLine ? cumulative(mainLine).at(-1) / 1000 : 0,
      buildings: buildingCount,
      sidewalks: furniture.sidewalks,
      lamps: furniture.lamps,
      cars: furniture.cars,
      signs: furniture.signs,
      guardrailKm: furniture.railM / 1000,
      stopLines: furniture.stops,
      zebras: furniture.zebras,
      tunnels: mainLine ? countRuns(roads[0].kinds, 2) : 0,
      bridges: roads.reduce((n, r) => n + (r.main ? countRuns(r.kinds, 1) : 0), 0),
      trees: treeCount,
      terrainCell: cell,
      triangles: list.reduce((s, m) => s + m.indices.length / 3, 0),
      vertices: list.reduce((s, m) => s + m.positions.length / 3, 0),
      terrainTris,
    },
  };
}

function countRuns(kinds, kind) {
  let n = 0;
  for (let i = 0; i < kinds.length; i++) if (kinds[i] === kind && kinds[i - 1] !== kind) n++;
  return n;
}

/** Row-major 4x4 matrix (DirectX convention, translation in the last row). */
export function spawnMatrix(x, y, z, fx, fz) {
  const l = Math.hypot(fx, fz) || 1;
  fx /= l; fz /= l;
  // Rows: local X, local Y (up), local Z (forward, the direction the car faces), position.
  return [fz, 0, -fx, 0, 0, 1, 0, 0, fx, 0, fz, 0, x, y, z, 1];
}

function placeSpawns({ mainLine, roads, proj, start, slots }) {
  // Pick the polyline to put the grid on.
  let line, s0, width, heights;
  if (mainLine) {
    line = mainLine;
    width = roads[0].width;
    heights = roads[0].h;
  } else {
    const candidates = roads.filter((r) => r.mat !== 'dirt').length ? roads.filter((r) => r.mat !== 'dirt') : roads;
    if (!candidates.length) return null;
    const target = start ? proj.toXZ(start[0], start[1]) : [0, 0];
    let best = null;
    for (const r of candidates) {
      const d = cumulative(r.pts);
      for (let i = 0; i < r.pts.length; i++) {
        const dist = Math.hypot(r.pts[i][0] - target[0], r.pts[i][1] - target[1]) - d.at(-1) * 0.002 * (start ? 0 : 1);
        if (!best || dist < best.dist) best = { dist, r, s: d[i] };
      }
    }
    line = best.r.pts;
    width = best.r.width;
    heights = best.r.h;
    s0 = best.s;
  }
  const d = cumulative(line);
  const total = d.at(-1);
  const spacing = 8;
  const count = Math.max(1, Math.min(slots, Math.floor(total / spacing) - 1));
  if (s0 === undefined) {
    s0 = Math.min(total - 5, 12 + spacing * count);
    // Don't start inside a tunnel or on a bridge: move to the first clear stretch long enough for the grid.
    const kinds = roads[0].kinds;
    const need = spacing * count + 16;
    let runStart = 0;
    for (let i = 0; i < kinds.length; i++) {
      if (kinds[i]) {
        runStart = i + 1;
        continue;
      }
      if (d[i] - (runStart < d.length ? d[runStart] : 0) >= need) {
        s0 = Math.min(total - 5, d[runStart] + need - 4);
        break;
      }
    }
  }
  else s0 = Math.min(Math.max(s0, spacing * count * 0.5), total - 5);
  const at = (s) => {
    s = Math.min(Math.max(s, 0), total);
    let i = 1;
    while (i < d.length - 1 && d[i] < s) i++;
    const t = (s - d[i - 1]) / (d[i] - d[i - 1] || 1);
    const x = line[i - 1][0] + (line[i][0] - line[i - 1][0]) * t;
    const z = line[i - 1][1] + (line[i][1] - line[i - 1][1]) * t;
    const y = heights[i - 1] + (heights[i] - heights[i - 1]) * t;
    return { x, y, z, fx: line[i][0] - line[i - 1][0], fz: line[i][1] - line[i - 1][1] };
  };
  const lane = Math.min(width / 4, 1.8);
  const grid = [];
  for (let k = 0; k < count; k++) {
    let s = s0 - 4 - k * spacing;
    if (s < 1) s = s0 + 4 + (k - Math.floor((s0 - 5) / spacing)) * spacing;
    const p = at(s);
    const l = Math.hypot(p.fx, p.fz) || 1;
    const side = k % 2 === 0 ? 1 : -1;
    // local X points to the driver's left: (fz, -fx)
    const x = p.x + (p.fz / l) * lane * side;
    const z = p.z + (-p.fx / l) * lane * side;
    grid.push(spawnMatrix(x, p.y + 0.35, z, p.fx, p.fz));
  }
  const line0 = at(s0);
  const l0 = Math.hypot(line0.fx, line0.fz) || 1;
  const lx = line0.fz / l0, lz = -line0.fx / l0;
  const gate = width / 2 + 1.5;
  const gL = [line0.x + lx * gate, line0.z + lz * gate];
  const gR = [line0.x - lx * gate, line0.z - lz * gate];
  const hot = at(Math.max(0, s0 - 80));
  const endP = at(total - 3);
  return {
    grid,
    hotlap: spawnMatrix(hot.x, hot.y + 0.35, hot.z, hot.fx, hot.fz),
    timeL: spawnMatrix(gL[0], line0.y + 1, gL[1], line0.fx, line0.fz),
    timeR: spawnMatrix(gR[0], line0.y + 1, gR[1], line0.fx, line0.fz),
    finish: endP,
    startS: s0,
    length: total,
    width,
  };
}
