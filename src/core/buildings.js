// Buildings from OSM footprints: walls with whole windows on every wall, a ground
// floor with doors or shop fronts, gabled / hipped / pyramidal or flat roofs, and
// courtyards (inner rings). Walls are physical (WALL); roofs are visual.

import { ShapeUtils, Vector2 } from 'three';
import { CHUNK } from './constants.js';

const FLOOR = 3.2; // metres per upper floor (one texture repeat vertically)
const GROUND = 4; // ground floor height when it has its own facade
const BAY = 3.6; // metres per window bay (one texture repeat horizontally)
const PITCH = Math.tan((32 * Math.PI) / 180);
const OVERHANG = 0.35;

const HOUSE = /^(house|detached|semidetached_house|bungalow|cabin|terrace|farm|hut|static_caravan|villa|residential_house)$/;
const INDUSTRIAL = /^(industrial|warehouse|barn|farm_auxiliary|hangar|manufacture|storage_tank|shed|garage|garages|carport|greenhouse|service|transformer_tower)$/;
const SHOPS = /^(retail|commercial|supermarket|kiosk|shop|mall)$/;
const OFFICE = /^(office|hotel|government|hospital|university|college|public)$/;
const STONE = /^(church|cathedral|chapel|castle|monastery|temple|mosque|synagogue|ruins|fort|tower)$/;

// ---------------------------------------------------------------------------------
// Polygon helpers

function area(poly) {
  let a = 0;
  for (let i = 0, j = poly.length - 1; i < poly.length; j = i++) a += poly[j][0] * poly[i][1] - poly[i][0] * poly[j][1];
  return a / 2;
}

/** Drop near-duplicate and nearly collinear points (they would cut windows in half). */
function clean(poly) {
  let p = [];
  for (const q of poly) {
    const last = p[p.length - 1];
    if (!last || Math.hypot(q[0] - last[0], q[1] - last[1]) > 0.3) p.push(q);
  }
  if (p.length > 2 && Math.hypot(p[0][0] - p.at(-1)[0], p[0][1] - p.at(-1)[1]) < 0.3) p.pop();
  let changed = true;
  while (changed && p.length > 3) {
    changed = false;
    for (let i = 0; i < p.length; i++) {
      const a = p[(i + p.length - 1) % p.length], b = p[i], c = p[(i + 1) % p.length];
      const ux = b[0] - a[0], uz = b[1] - a[1], vx = c[0] - b[0], vz = c[1] - b[1];
      const cross = Math.abs(ux * vz - uz * vx) / ((Math.hypot(ux, uz) * Math.hypot(vx, vz)) || 1);
      if (cross < 0.06) {
        p.splice(i, 1);
        changed = true;
        break;
      }
    }
  }
  return p;
}

/** Minimum-area oriented bounding box (tries each edge direction). */
function orientedBox(poly) {
  let best = null;
  for (let i = 0; i < poly.length; i++) {
    const [x1, z1] = poly[i], [x2, z2] = poly[(i + 1) % poly.length];
    const l = Math.hypot(x2 - x1, z2 - z1);
    if (l < 0.5) continue;
    const ux = (x2 - x1) / l, uz = (z2 - z1) / l;
    let a0 = Infinity, a1 = -Infinity, b0 = Infinity, b1 = -Infinity;
    for (const [x, z] of poly) {
      const a = x * ux + z * uz, b = -x * uz + z * ux;
      a0 = Math.min(a0, a); a1 = Math.max(a1, a);
      b0 = Math.min(b0, b); b1 = Math.max(b1, b);
    }
    const ar = (a1 - a0) * (b1 - b0);
    if (!best || ar < best.area) best = { area: ar, ux, uz, a0, a1, b0, b1 };
  }
  if (!best) return null;
  let { ux, uz, a0, a1, b0, b1 } = best;
  // Long axis first.
  let L = (a1 - a0) / 2, S = (b1 - b0) / 2;
  const ca = (a0 + a1) / 2, cb = (b0 + b1) / 2;
  const cx = ca * ux - cb * uz, cz = ca * uz + cb * ux;
  let vx = -uz, vz = ux;
  if (S > L) {
    [L, S] = [S, L];
    [ux, uz, vx, vz] = [vx, vz, -ux, -uz];
  }
  return { cx, cz, ux, uz, vx, vz, L, S, area: best.area };
}

/** Quad wound to face `dir`. */
function quad(b, p, dir, uv) {
  const ids = p.map((q, k) => b.vertex(q[0], q[1], q[2], uv[k][0], uv[k][1]));
  const ux = p[1][0] - p[0][0], uy = p[1][1] - p[0][1], uz = p[1][2] - p[0][2], vx = p[2][0] - p[0][0], vy = p[2][1] - p[0][1], vz = p[2][2] - p[0][2];
  const f = (uy * vz - uz * vy) * dir[0] + (uz * vx - ux * vz) * dir[1] + (ux * vy - uy * vx) * dir[2];
  if (f >= 0) { b.tri(ids[0], ids[1], ids[2]); b.tri(ids[0], ids[2], ids[3]); }
  else { b.tri(ids[0], ids[2], ids[1]); b.tri(ids[0], ids[3], ids[2]); }
}

/** Box in a wall's frame: a = along (t), o = outwards (n), without its back face. */
function prism(b, x, z, tx, tz, nx, nz, a0, a1, y0, y1, o0, o1) {
  const P = (a, y, o) => [x + tx * a + nx * o, y, z + tz * a + nz * o], S = 2;
  const uv = (w, h) => [[0, 0], [w / S, 0], [w / S, h / S], [0, h / S]];
  quad(b, [P(a0, y0, o1), P(a1, y0, o1), P(a1, y1, o1), P(a0, y1, o1)], [nx, 0, nz], uv(a1 - a0, y1 - y0));
  quad(b, [P(a0, y0, o0), P(a1, y0, o0), P(a1, y1, o0), P(a0, y1, o0)], [-nx, 0, -nz], uv(a1 - a0, y1 - y0));
  quad(b, [P(a0, y0, o0), P(a0, y0, o1), P(a0, y1, o1), P(a0, y1, o0)], [-tx, 0, -tz], uv(o1 - o0, y1 - y0));
  quad(b, [P(a1, y0, o0), P(a1, y0, o1), P(a1, y1, o1), P(a1, y1, o0)], [tx, 0, tz], uv(o1 - o0, y1 - y0));
  quad(b, [P(a0, y1, o0), P(a1, y1, o0), P(a1, y1, o1), P(a0, y1, o1)], [0, 1, 0], uv(a1 - a0, o1 - o0));
  quad(b, [P(a0, y0, o0), P(a1, y0, o0), P(a1, y0, o1), P(a0, y0, o1)], [0, -1, 0], uv(a1 - a0, o1 - o0));
}

// ---------------------------------------------------------------------------------

/**
 * Facade of a building. Every facade texture is 4 window bays wide; `rows` is how many
 * floors it holds, so neighbouring windows differ (blinds, curtains, shutters).
 */
export function buildingStyle(tags, seed, footprintArea, height) {
  const type = tags.building || 'yes';
  const pick = (list, k = 1) => list[Math.floor(((seed * k * 97.13) % 1) * list.length)];
  if (STONE.test(type) || tags.historic) return { upper: 'fac_stone', rows: 2, ground: null, floor: 4 };
  if (INDUSTRIAL.test(type)) return { upper: 'fac_industrial', rows: 2, ground: null, floor: 4.5 };
  if (HOUSE.test(type) || (type === 'yes' && footprintArea < 160 && height < 9)) {
    return { upper: pick(['fac_house_a', 'fac_house_b', 'fac_house_c', 'fac_house_a', 'fac_house_b']), rows: 4, ground: null, floor: 3, house: true };
  }
  if (OFFICE.test(type)) return { upper: 'fac_office', rows: 4, ground: 'gnd_shop', floor: 3.6 };
  const shops = SHOPS.test(type);
  const upper = shops && seed > 0.5 ? 'fac_office' : pick(['fac_res_c', 'fac_res_a', 'fac_res_d', 'fac_res_b', 'fac_brick', 'fac_res_c']);
  const ground = shops || (height > 7 && (seed * 7) % 1 > 0.45) ? 'gnd_shop' : height > 7 ? 'gnd_res' : null;
  return { upper, rows: 4, ground, floor: upper === 'fac_office' ? 3.6 : FLOOR, balconies: /fac_res_[cd]/.test(upper) };
}

export function buildingHeight(tags, seed) {
  const h = parseFloat(tags.height);
  if (h > 1 && h < 400) return h;
  const levels = parseFloat(tags['building:levels']);
  if (levels > 0 && levels < 120) return levels * FLOOR + 1;
  const type = tags.building || 'yes';
  if (/^(garage|garages|shed|carport|hut|kiosk|roof)$/.test(type)) return 3 + seed;
  if (HOUSE.test(type)) return 5.5 + seed * 2.5;
  if (/^(apartments|hotel|office)$/.test(type)) return 12 + seed * 9;
  if (STONE.test(type)) return 14 + seed * 6;
  if (/^(industrial|warehouse|commercial|retail|supermarket|barn)$/.test(type)) return 7 + seed * 4;
  return 6 + seed * 4;
}

function roofShape(tags, style, poly, seed) {
  const tag = tags['roof:shape'];
  if (tag) {
    if (/^(gabled|saltbox|gambrel|mansard)$/.test(tag)) return 'gabled';
    if (/^(hipped|half-hipped|side_hipped)$/.test(tag)) return 'hipped';
    if (/^(pyramidal|dome|cone|onion)$/.test(tag)) return 'pyramidal';
    return 'flat';
  }
  if (style.house) return seed > 0.4 ? 'gabled' : 'hipped';
  if (style.upper === 'fac_stone') return 'gabled';
  if (style.upper === 'fac_industrial' && Math.abs(area(poly)) < 600) return 'gabled';
  return 'flat';
}

/**
 * Add one building. `outer` and `holes` are footprint rings in local XZ.
 * Returns false if the building was skipped.
 */
export function addBuilding({ outer, holes = [], tags = {}, seed, meshes, heightAt, photo, photoChunks, triUp, chunkOf, roadDistance = () => 0, budget = { balconies: 0 } }) {
  let poly = clean(outer);
  if (poly.length < 3) return false;
  let a = area(poly);
  if (Math.abs(a) < 8) return false;
  if (a > 0) poly = poly.slice().reverse(); // clockwise in X-Z: walls built below face out
  a = Math.abs(a);
  const inner = holes.map(clean).filter((h) => h.length >= 3 && Math.abs(area(h)) > 4).map((h) => (area(h) < 0 ? h.slice().reverse() : h));

  // Sit on the terrain mesh: sample along every wall.
  let gMin = Infinity, gMax = -Infinity;
  for (const ring of [poly, ...inner]) {
    for (let i = 0; i < ring.length; i++) {
      const [x1, z1] = ring[i], [x2, z2] = ring[(i + 1) % ring.length];
      const n = Math.max(1, Math.ceil(Math.hypot(x2 - x1, z2 - z1) / 2));
      for (let k = 0; k < n; k++) {
        const g = heightAt(x1 + ((x2 - x1) * k) / n, z1 + ((z2 - z1) * k) / n);
        gMin = Math.min(gMin, g);
        gMax = Math.max(gMax, g);
      }
    }
  }
  const height = buildingHeight(tags, seed);
  const style = buildingStyle(tags, seed, a, height);
  const ck = chunkOf(poly[0][0], poly[0][1]);
  // On a slope the ground floor is partly buried on the uphill side, as in real life,
  // instead of standing on a tall blank plinth.
  const base = gMin - 0.5;
  const plinthTop = gMin + 0.05 + Math.min(gMax - gMin, 0.9) * 0.6;
  const groundH = style.ground && height >= GROUND + FLOOR ? GROUND : 0;
  const floors = Math.max(1, Math.round((height - groundH + Math.max(0, gMax - plinthTop) * 0.5) / style.floor));
  const eave = plinthTop + groundH + floors * style.floor;
  let shape = roofShape(tags, style, poly, seed);
  // Gable walls only close the house if the footprint fills its rectangle; otherwise hip the roof.
  if (shape === 'gabled') {
    const b = orientedBox(poly);
    if (!b || a / b.area < 0.93) shape = 'hipped';
  }
  const flat = shape === 'flat';
  const parapet = flat && !style.house ? 0.9 : 0;
  const s4 = Math.floor(seed * 4096); // which part of the facade texture this building starts at
  const u0 = s4 & 3, v0 = (s4 >> 2) % style.rows;

  // Walls, band by band: plinth, ground floor, upper floors, parapet.
  const bands = [];
  bands.push({ mat: 'concrete', y0: base, y1: plinthTop, plinth: true });
  if (groundH) bands.push({ mat: style.ground, y0: plinthTop, y1: plinthTop + groundH, v0: 0, v1: 1 });
  bands.push({ mat: style.upper, y0: plinthTop + groundH, y1: eave, v0: v0 / style.rows, v1: (v0 + floors) / style.rows });
  if (parapet) bands.push({ mat: 'concrete', y0: eave, y1: eave + parapet, plinth: true });
  let bay0 = 0;
  for (const ring of [poly, ...inner]) {
    for (let i = 0; i < ring.length; i++) {
      const [x1, z1] = ring[i], [x2, z2] = ring[(i + 1) % ring.length];
      const len = Math.hypot(x2 - x1, z2 - z1);
      const bays = Math.max(1, Math.round(len / BAY));
      const blank = len < 2; // too narrow for a window
      for (const band of bands) {
        const wb = meshes.reserve(band.mat, 'WALL', ck, 4);
        // Whole windows on every wall; the texture's first 2.5 % is plain wall.
        const [u1, u2] = band.plinth ? [0, len / 2] : blank ? [0.002, 0.022] : [(u0 + bay0) / 4, (u0 + bay0 + bays) / 4];
        const [va, vb] = band.plinth ? [band.y0 / 2, band.y1 / 2] : [band.v0, band.v1];
        const p0 = wb.vertex(x1, band.y0, z1, u1, va);
        const p1 = wb.vertex(x2, band.y0, z2, u2, va);
        const p2 = wb.vertex(x2, band.y1, z2, u2, vb);
        const p3 = wb.vertex(x1, band.y1, z1, u1, vb);
        wb.tri(p0, p1, p2);
        wb.tri(p0, p2, p3);
      }
      if (len > 0.5) {
        const nx = -(z2 - z1) / len, nz = (x2 - x1) / len; // outward
        const tx = (x2 - x1) / len, tz = (z2 - z1) / len;
        const slab = (mat, a0, a1, y0, y1, out, back = 0) => prism(meshes.reserve(mat, null, ck, 24), x1, z1, tx, tz, nx, nz, a0, a1, y0, y1, -back, out);
        if (flat && !style.house) {
          slab('concrete', -0.12, len + 0.12, eave - 0.12, eave + 0.12, 0.3); // cornice
          slab('concrete', -0.03, len + 0.03, eave + parapet, eave + parapet + 0.07, 0.07, 0.3); // coping
        }
        // Real balconies on street fronts close enough to be seen in profile.
        const mx = (x1 + x2) / 2, mz = (z1 + z2) / 2;
        if (style.balconies && !blank && budget.balconies > 0 && roadDistance(mx + nx * 2, mz + nz * 2) < 14) {
          const bw = len / bays;
          for (let f = 0; f < floors; f++) {
            const y = plinthTop + groundH + f * style.floor;
            if (y < gMax + 2.2) continue;
            for (let k = 0; k < bays && budget.balconies > 0; k++) {
              if (((k * 7 + f * 0 + s4) % 5) === 0) continue; // some bays have plain windows, all the way up
              const c = (k + 0.5) * bw, w = Math.min(bw - 0.3, 2.1) / 2, D = 0.75;
              slab('concrete', c - w, c + w, y - 0.03, y + 0.1, D);
              const rb = meshes.reserve('railing', null, ck, 24);
              const P = (a, o, h) => [x1 + tx * a + nx * o, y + 0.1 + h, z1 + tz * a + nz * o];
              for (const [A, B, L, dir] of [[[c - w + 0.03, D - 0.03], [c + w - 0.03, D - 0.03], 2 * w, [nx, nz]], [[c - w + 0.03, 0], [c - w + 0.03, D - 0.03], D, [-tx, -tz]], [[c + w - 0.03, D - 0.03], [c + w - 0.03, 0], D, [tx, tz]]]) {
                for (const flip of [1, -1]) quad(rb, [P(A[0], A[1], 0), P(B[0], B[1], 0), P(B[0], B[1], 1), P(A[0], A[1], 1)], [dir[0] * flip, 0, dir[1] * flip], [[0, 0], [L / 1.2, 0], [L / 1.2, 1], [0, 1]]);
              }
              budget.balconies--;
            }
          }
        }
      }
      bay0 += bays;
    }
  }

  // Roof material: the aerial photo when the roof lies inside one photo chunk.
  const pcx = Math.floor(poly[0][0] / CHUNK), pcz = Math.floor(poly[0][1] / CHUNK);
  const photoMat = `photo_${pcx}_${pcz}`;
  // Flat roofs keep the photo (terraces, courtyards, machinery). Pitched roofs are seen
  // from the road at a low angle, where the photo smears, so they get real tiles.
  const inChunk = (x, z) => x >= pcx * CHUNK && x < (pcx + 1) * CHUNK && z >= pcz * CHUNK && z < (pcz + 1) * CHUNK;
  const usePhoto = flat && photo && photoChunks.has(photoMat) && poly.every(([x, z]) => inChunk(x, z));
  const roofMat = usePhoto ? photoMat : flat ? 'roof_flat' : style.upper === 'fac_industrial' ? 'roof_flat' : (seed * 31) % 1 > 0.4 ? 'roof_tiles' : 'roof_tiles_b';
  const rb = meshes.reserve(roofMat, null, ck, poly.length * 3 + 40);
  /** A sloping face, eave edge first (p[0] -> p[1]): tiles run down the slope. */
  const tiled = (pts) => {
    const [a, b] = pts, l = Math.hypot(b[0] - a[0], b[2] - a[2]) || 1, ex = (b[0] - a[0]) / l, ez = (b[2] - a[2]) / l;
    const ids = pts.map(([x, y, z]) => {
      const along = (x - a[0]) * ex + (z - a[2]) * ez;
      const run = Math.hypot(x - a[0] - ex * along, z - a[2] - ez * along);
      return rb.vertex(x, y, z, along / 2.6, Math.hypot(run, y - a[1]) / 2.6);
    });
    for (let i = 1; i + 1 < ids.length; i++) triUp(rb, ids[0], ids[i], ids[i + 1]);
  };
  const rv = (x, y, z) =>
    usePhoto ? rb.vertex(x, y, z, (x - pcx * CHUNK) / CHUNK, 1 - (z - pcz * CHUNK) / CHUNK) : rb.vertex(x, y, z, x / 3, -z / 3);

  const box = shape === 'gabled' || shape === 'hipped' ? orientedBox(poly) : null;
  const boxy = box && a / box.area > 0.88;
  if ((shape === 'gabled' || shape === 'hipped') && boxy) {
    const { cx, cz, ux, uz, vx, vz } = box;
    const L = box.L + OVERHANG, S = box.S + OVERHANG;
    const rise = Math.min(6, box.S * PITCH);
    const ridgeY = eave + rise;
    const eaveY = eave - OVERHANG * PITCH;
    const P = (a, b, y) => [cx + ux * a + vx * b, y, cz + uz * a + vz * b];
    const ridgeHalf = shape === 'hipped' ? Math.max(0, L - S) : L;
    const r1 = P(-ridgeHalf, 0, ridgeY), r2 = P(ridgeHalf, 0, ridgeY);
    const c1 = P(-L, -S, eaveY), c2 = P(L, -S, eaveY), c3 = P(L, S, eaveY), c4 = P(-L, S, eaveY);
    tiled([c1, c2, r2, r1]);
    tiled([c4, c3, r2, r1]);
    // Eaves: a board under the tiles' edge and the soffit back to the wall.
    const edges = [[c1, c2, [-vx, -vz]], [c3, c4, [vx, vz]]];
    if (shape === 'hipped') edges.push([c2, c3, [ux, uz]], [c4, c1, [-ux, -uz]]);
    const eb = meshes.reserve('concrete', null, ck, 40);
    for (const [p, q, n] of edges) {
      const L2 = Math.hypot(q[0] - p[0], q[2] - p[2]) / 2, dn = (v, k, y) => [v[0] - n[0] * k, y, v[2] - n[1] * k];
      quad(eb, [dn(p, 0, eaveY - 0.14), dn(q, 0, eaveY - 0.14), q, p], [n[0], 0, n[1]], [[0, 0], [L2, 0], [L2, 0.07], [0, 0.07]]);
      }
    // One soffit under the whole roof, so footprints that don't fill it show no gaps.
    quad(eb, [c1, c2, c3, c4].map(([x, , z]) => [x, eaveY - 0.14, z]), [0, -1, 0], [[0, 0], [box.L / 2, 0], [box.L / 2, box.S / 2], [0, box.S / 2]]);
    // A chimney on most houses.
    if (style.house && box.L > 3 && seed > 0.25) {
      const [px, , pz] = P(ridgeHalf * (seed - 0.6), box.S * 0.3, 0), cy = ridgeY + 0.5;
      prism(meshes.reserve('concrete', null, ck, 24), px, pz, ux, uz, vx, vz, -0.35, 0.35, eave, cy, -0.3, 0.3);
      prism(meshes.reserve('concrete', null, ck, 24), px, pz, ux, uz, vx, vz, -0.43, 0.43, cy, cy + 0.09, -0.38, 0.38);
    }
    if (shape === 'hipped') {
      tiled([c2, c3, r2]);
      tiled([c1, c4, r1]);
    } else {
      // Gable ends: triangles of wall up to the ridge, facing out.
      const wb = meshes.reserve(style.upper, 'WALL', ck, 12);
      for (const sgn of [-1, 1]) {
        const e1 = P(sgn * box.L, -box.S, eave), e2 = P(sgn * box.L, box.S, eave), top = P(sgn * box.L, 0, ridgeY);
        const ids = [e1, e2, top].map(([x, y, z], k) => wb.vertex(x, y, z, 0.002 + (k === 2 ? 0.01 : k * 0.02), ((y - eave) / style.floor) * 0.2));
        // outward = sgn * u
        const [ax, ay, az] = e1, [bx, by, bz] = e2, [tx, ty, tz] = top;
        const nx = (by - ay) * (tz - az) - (bz - az) * (ty - ay);
        const nz = (bx - ax) * (ty - ay) - (by - ay) * (tx - ax);
        if (nx * ux * sgn + nz * uz * sgn >= 0) wb.tri(ids[0], ids[1], ids[2]);
        else wb.tri(ids[0], ids[2], ids[1]);
      }
    }
    return true;
  }
  if (shape !== 'flat' && !inner.length && Math.abs(a) < 900) {
    // Pyramid from the centroid (any compact footprint).
    let mx = 0, mz = 0;
    for (const [x, z] of poly) { mx += x; mz += z; }
    mx /= poly.length; mz /= poly.length;
    const rise = Math.min(6, Math.sqrt(a) * 0.5 * PITCH);
    for (let i = 0; i < poly.length; i++) {
      const [x1, z1] = poly[i], [x2, z2] = poly[(i + 1) % poly.length];
      tiled([[x1, eave, z1], [x2, eave, z2], [mx, eave + rise, mz]]);
    }
    return true;
  }
  // Flat roof (with courtyards cut out).
  const top = eave + 0.02;
  const faces = ShapeUtils.triangulateShape(
    poly.map(([x, z]) => new Vector2(x, z)),
    inner.map((h) => h.map(([x, z]) => new Vector2(x, z))),
  );
  const all = [...poly, ...inner.flat()];
  const first = rb.vertexCount;
  for (const [x, z] of all) rv(x, top, z);
  for (const [i0, i1, i2] of faces) triUp(rb, first + i0, first + i1, first + i2);
  // The stair head that sticks out of the roof of most blocks of flats.
  if (!style.house && floors >= 3 && a > 130 && !inner.length) {
    const o = orientedBox(poly);
    if (o && o.S > 4 && a / o.area > 0.75) {
      const px = o.cx + o.ux * o.L * (seed - 0.5) * 0.8, pz = o.cz + o.uz * o.L * (seed - 0.5) * 0.8;
      prism(meshes.reserve('concrete', null, ck, 24), px, pz, o.ux, o.uz, o.vx, o.vz, -1.9, 1.9, eave, eave + 2.7, -1.4, 1.4);
    }
  }
  return true;
}
