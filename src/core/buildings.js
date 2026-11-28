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

// ---------------------------------------------------------------------------------

export function buildingStyle(tags, seed, footprintArea, height) {
  const type = tags.building || 'yes';
  if (STONE.test(type) || tags.historic) return { upper: 'fac_stone', ground: null, floor: 4 };
  if (INDUSTRIAL.test(type)) return { upper: 'fac_industrial', ground: null, floor: 4.5 };
  if (HOUSE.test(type) || (type === 'yes' && footprintArea < 160 && height < 9)) {
    return { upper: ['fac_house_a', 'fac_house_b', 'fac_house_c'][Math.floor(seed * 3)], ground: null, floor: 3, house: true };
  }
  if (OFFICE.test(type)) return { upper: 'fac_office', ground: 'gnd_shop', floor: 3.6 };
  if (SHOPS.test(type)) return { upper: seed > 0.5 ? 'fac_office' : 'fac_res_b', ground: 'gnd_shop', floor: FLOOR };
  const upper = ['fac_res_a', 'fac_res_b', 'fac_brick', 'fac_res_a'][Math.floor(seed * 4)];
  return { upper, ground: height > 7 ? (seed * 7 % 1 > 0.45 ? 'gnd_shop' : 'gnd_res') : null, floor: FLOOR };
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
export function addBuilding({ outer, holes = [], tags = {}, seed, meshes, heightAt, photo, photoChunks, triUp, chunkOf }) {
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
  const base = gMin - 0.5; // walls start below the lowest ground point
  const plinthTop = gMax + 0.05;
  const groundH = style.ground && height >= GROUND + FLOOR ? GROUND : 0;
  const floors = Math.max(1, Math.round((height - groundH) / style.floor));
  const eave = plinthTop + groundH + floors * style.floor;
  const shape = roofShape(tags, style, poly, seed);
  const flat = shape === 'flat';
  const parapet = flat && !style.house ? 0.6 : 0;

  // Walls, band by band: plinth, ground floor, upper floors, parapet.
  const bands = [];
  if (plinthTop - base > 0.01) bands.push({ mat: style.ground || style.upper, y0: base, y1: plinthTop, v0: 0.005, v1: 0.03, plain: true });
  if (groundH) bands.push({ mat: style.ground, y0: plinthTop, y1: plinthTop + groundH, v0: 0, v1: 1 });
  bands.push({ mat: style.upper, y0: plinthTop + groundH, y1: eave, v0: 0, v1: floors });
  if (parapet) bands.push({ mat: style.upper, y0: eave, y1: eave + parapet, v0: 0, v1: 0.15 });
  for (const ring of [poly, ...inner]) {
    for (const band of bands) {
      const wb = meshes.reserve(band.mat, 'WALL', ck, ring.length * 4);
      for (let i = 0; i < ring.length; i++) {
        const [x1, z1] = ring[i], [x2, z2] = ring[(i + 1) % ring.length];
        const len = Math.hypot(x2 - x1, z2 - z1);
        // Whole windows on every wall; very short walls get plain wall.
        const bays = Math.max(1, Math.round(len / BAY));
        const [u1, u2] = len < 2.2 || band.plain ? [0.02, 0.08] : [0, bays];
        const p0 = wb.vertex(x1, band.y0, z1, u1, band.v0);
        const p1 = wb.vertex(x2, band.y0, z2, u2, band.v0);
        const p2 = wb.vertex(x2, band.y1, z2, u2, band.v1);
        const p3 = wb.vertex(x1, band.y1, z1, u1, band.v1);
        wb.tri(p0, p1, p2);
        wb.tri(p0, p2, p3);
      }
    }
  }

  // Roof material: the aerial photo when the roof lies inside one photo chunk.
  const pcx = Math.floor(poly[0][0] / CHUNK), pcz = Math.floor(poly[0][1] / CHUNK);
  const photoMat = `photo_${pcx}_${pcz}`;
  const span = shape === 'flat' ? 0 : OVERHANG + 1;
  const inChunk = (x, z) => x - span >= pcx * CHUNK && x + span < (pcx + 1) * CHUNK && z - span >= pcz * CHUNK && z + span < (pcz + 1) * CHUNK;
  const usePhoto = photo && photoChunks.has(photoMat) && poly.every(([x, z]) => inChunk(x, z));
  const roofMat = usePhoto ? photoMat : flat ? 'roof_flat' : 'roof_tiles';
  const rb = meshes.reserve(roofMat, null, ck, poly.length * 3 + 16);
  const rv = (x, y, z) =>
    usePhoto ? rb.vertex(x, y, z, (x - pcx * CHUNK) / CHUNK, 1 - (z - pcz * CHUNK) / CHUNK) : rb.vertex(x, y, z, x / 3, -z / 3);

  const box = shape === 'gabled' || shape === 'hipped' ? orientedBox(poly) : null;
  const boxy = box && a / box.area > 0.72;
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
    const face = (pts) => {
      const ids = pts.map((p) => rv(...p));
      for (let i = 1; i + 1 < ids.length; i++) triUp(rb, ids[0], ids[i], ids[i + 1]);
    };
    face([c1, c2, r2, r1]);
    face([c4, c3, r2, r1]);
    if (shape === 'hipped') {
      face([c2, c3, r2]);
      face([c1, c4, r1]);
    } else {
      // Gable ends: triangles of wall up to the ridge, facing out.
      const wb = meshes.reserve(style.upper, 'WALL', ck, 12);
      for (const sgn of [-1, 1]) {
        const e1 = P(sgn * box.L, -box.S, eave), e2 = P(sgn * box.L, box.S, eave), top = P(sgn * box.L, 0, ridgeY);
        const ids = [e1, e2, top].map(([x, y, z], k) => wb.vertex(x, y, z, k === 2 ? 0.5 : k, (y - eave) / style.floor + 0.2));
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
    const apex = rv(mx, eave + rise, mz);
    for (let i = 0; i < poly.length; i++) {
      const [x1, z1] = poly[i], [x2, z2] = poly[(i + 1) % poly.length];
      triUp(rb, rv(x1, eave, z1), rv(x2, eave, z2), apex);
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
  return true;
}
