// OpenStreetMap data through the public Overpass API (free, no key).
//
// Public servers reject big queries when they are busy (HTTP 429 / 502 / 504), so the
// selection is downloaded in small pieces, roads first, rotating between servers and
// retrying with a pause. Buildings and trees are optional: if they can't be fetched the
// track is still built.

import { withTimeout } from './net.js';

export const ENDPOINTS = [
  'https://overpass-api.de/api/interpreter',
  'https://overpass.private.coffee/api/interpreter',
  'https://lz4.overpass-api.de/api/interpreter',
  'https://overpass.kumi.systems/api/interpreter',
  'https://z.overpass-api.de/api/interpreter',
  'https://maps.mail.ru/osm/tools/overpass/api/interpreter',
];
const PIECE_KM2 = 6; // area pieces
const PIECE_KM = 5; // route pieces
const REQUEST_MS = 90000;

const HIGHWAYS =
  'motorway|trunk|primary|secondary|tertiary|unclassified|residential|living_street|service|road|track|' +
  'motorway_link|trunk_link|primary_link|secondary_link|tertiary_link';

/** Keep at most `max` points, evenly spread, always keeping the ends. */
function thin(pts, max) {
  if (pts.length <= max) return pts;
  const out = [];
  for (let i = 0; i < max; i++) out.push(pts[Math.round((i * (pts.length - 1)) / (max - 1))]);
  return out;
}

export function buildQuery({ box, route, corridor }, { roads = true, buildings = true, trees = true } = {}) {
  let f;
  if (route) {
    const coords = thin(route, 250).map(([la, lo]) => `${la.toFixed(6)},${lo.toFixed(6)}`).join(',');
    f = `(around:${Math.round(corridor)},${coords})`;
  } else {
    f = `(${box.south.toFixed(6)},${box.west.toFixed(6)},${box.north.toFixed(6)},${box.east.toFixed(6)})`;
  }
  const parts = [];
  // Parking aisles and driveways are countless in cities and add nothing to drive on.
  if (roads) parts.push(`way["highway"~"^(${HIGHWAYS})$"]["area"!="yes"]["service"!~"^(parking_aisle|driveway|drive-through)$"]${f};`);
  if (buildings) {
    parts.push(`way["building"]${f};`);
    parts.push(`relation["building"]["type"="multipolygon"]${f};`);
    parts.push(`way["barrier"="guard_rail"]${f};`);
    parts.push(`node["highway"="crossing"]["crossing"!~"^(unmarked|no)$"]["crossing:markings"!="no"]${f};`);
  }
  if (trees) {
    parts.push(`way["landuse"="forest"]${f};`);
    parts.push(`way["natural"="wood"]${f};`);
    parts.push(`node["natural"="tree"]${f};`);
  }
  return `[out:json][timeout:90];(${parts.join('')});out geom qt;`;
}

/** Join way pieces end to end into closed rings. */
export function assembleRings(pieces) {
  const same = (a, b) => Math.abs(a[0] - b[0]) < 1e-7 && Math.abs(a[1] - b[1]) < 1e-7;
  const left = pieces.filter((p) => p.length >= 2).map((p) => p.slice());
  const rings = [];
  while (left.length) {
    let ring = left.shift();
    let grew = true;
    while (!same(ring[0], ring.at(-1)) && grew) {
      grew = false;
      for (let i = 0; i < left.length; i++) {
        const p = left[i];
        if (same(ring.at(-1), p[0])) ring = ring.concat(p.slice(1));
        else if (same(ring.at(-1), p.at(-1))) ring = ring.concat(p.slice(0, -1).reverse());
        else continue;
        left.splice(i, 1);
        grew = true;
        break;
      }
    }
    if (ring.length >= 4 && same(ring[0], ring.at(-1))) rings.push(ring);
  }
  return rings;
}

function inRing([la, lo], ring) {
  let inside = false;
  for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) {
    const [ai, oi] = ring[i], [aj, oj] = ring[j];
    if (oi > lo !== oj > lo && la < ((aj - ai) * (lo - oi)) / (oj - oi) + ai) inside = !inside;
  }
  return inside;
}

export function parseOverpass(json) {
  const out = { roads: [], buildings: [], forests: [], trees: [], barriers: [], crossings: [] };
  for (const el of json.elements || []) {
    const tags = el.tags || {};
    if (el.type === 'relation') {
      // Multipolygon buildings (big or complex ones, courtyards as inner rings).
      if (!tags.building || !el.members) continue;
      const ring = (role) => assembleRings(el.members.filter((m) => m.type === 'way' && m.role === role && m.geometry).map((m) => m.geometry.filter(Boolean).map((g) => [g.lat, g.lon])));
      const outers = ring('outer'), inners = ring('inner');
      outers.forEach((o, k) => {
        const holes = inners.filter((h) => inRing(h[0], o));
        out.buildings.push({ id: el.id * 10 + k, tags, pts: o, holes });
      });
      continue;
    }
    if (el.type === 'node') {
      if (tags.natural === 'tree') out.trees.push([el.lat, el.lon]);
      else if (tags.highway === 'crossing') out.crossings.push([el.lat, el.lon]);
      continue;
    }
    if (el.type !== 'way' || !el.geometry) continue;
    const pts = el.geometry.filter(Boolean).map((g) => [g.lat, g.lon]);
    if (pts.length < 2) continue;
    if (tags.highway) out.roads.push({ id: el.id, tags, pts });
    else if (tags.barrier === 'guard_rail') out.barriers.push({ id: el.id, tags, pts });
    else if (tags.building) out.buildings.push({ id: el.id, tags, pts });
    else if (tags.landuse === 'forest' || tags.natural === 'wood') out.forests.push({ id: el.id, tags, pts });
  }
  return out;
}

/** Split a selection into pieces small enough for busy public servers. */
export function splitSelection(sel) {
  if (sel.box) {
    const { south, west, north, east } = sel.box;
    const h = (north - south) * 111.32;
    const w = (east - west) * 111.32 * Math.cos((((south + north) / 2) * Math.PI) / 180);
    const n = Math.max(1, Math.ceil(Math.sqrt((w * h) / PIECE_KM2)));
    const nx = Math.max(1, Math.round(n * Math.sqrt(w / h || 1))), ny = Math.max(1, Math.ceil((n * n) / nx));
    const out = [];
    for (let j = 0; j < ny; j++) for (let i = 0; i < nx; i++) {
      out.push({ box: { south: south + ((north - south) * j) / ny, north: south + ((north - south) * (j + 1)) / ny, west: west + ((east - west) * i) / nx, east: west + ((east - west) * (i + 1)) / nx } });
    }
    return out;
  }
  // Route: consecutive stretches of about PIECE_KM, overlapping by one point.
  const pts = sel.route, out = [];
  let start = 0, len = 0;
  for (let i = 1; i < pts.length; i++) {
    const dy = (pts[i][0] - pts[i - 1][0]) * 111.32, dx = (pts[i][1] - pts[i - 1][1]) * 111.32 * Math.cos((pts[i][0] * Math.PI) / 180);
    len += Math.hypot(dx, dy);
    if (len >= PIECE_KM || i === pts.length - 1) {
      out.push({ route: pts.slice(start, i + 1), corridor: sel.corridor });
      start = i;
      len = 0;
    }
  }
  return out.length ? out : [sel];
}

let preferred = 0; // index of the server that answered last

/** Run one query, rotating between servers, with up to three rounds of retries. */
export async function runQuery(query, { signal, onRetry = () => {}, fetchImpl = fetch, pause = (ms) => new Promise((r) => setTimeout(r, ms)) } = {}) {
  let attempt = 0, lastErr;
  for (let round = 0; round < 3; round++) {
    for (let k = 0; k < ENDPOINTS.length; k++) {
      const idx = (preferred + k) % ENDPOINTS.length;
      const url = ENDPOINTS[idx];
      try {
        const res = await fetchImpl(url, {
          method: 'POST',
          body: 'data=' + encodeURIComponent(query),
          headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
          signal: withTimeout(signal, REQUEST_MS),
        });
        if (!res.ok) throw new Error('HTTP ' + res.status);
        const json = await res.json();
        // Overpass reports its own timeouts / memory limits as a 200 with a remark.
        if (json.remark && /error|timed out|out of memory/i.test(json.remark) && !(json.elements || []).length) throw new Error(json.remark);
        preferred = idx;
        return json;
      } catch (e) {
        if (signal?.aborted) throw e;
        lastErr = e;
        onRetry(++attempt, new URL(url).host, e.message);
      }
    }
    await pause(4000 * (round + 1));
  }
  const err = new Error('OpenStreetMap servers are busy (' + (lastErr?.message || 'error') + '). Try again in a minute.');
  err.code = 'OSM_BUSY';
  throw err;
}

function merge(into, part, seen) {
  for (const key of ['roads', 'buildings', 'forests', 'barriers']) {
    for (const it of part[key]) {
      const id = key + it.id;
      if (seen.has(id)) continue;
      seen.add(id);
      into[key].push(it);
    }
  }
  for (const key of ['trees', 'crossings']) {
    for (const t of part[key]) {
      const id = key[0] + t[0].toFixed(7) + ',' + t[1].toFixed(7);
      if (seen.has(id)) continue;
      seen.add(id);
      into[key].push(t);
    }
  }
}

/**
 * Download roads (required), then buildings and trees (optional), piece by piece.
 * onStatus({stage: 'roads' | 'extras', done, total}) / ({retry, host}) / ({extrasFailed: true})
 */
export async function fetchOsm(selection, features, { signal, onStatus = () => {}, run = runQuery } = {}) {
  const pieces = splitSelection(selection);
  const out = { roads: [], buildings: [], forests: [], trees: [], barriers: [], crossings: [] };
  const seen = new Set();
  const onRetry = (n, host) => onStatus({ retry: n, host });
  // Two requests at a time: public Overpass servers allow two slots per user.
  const stage = async (name, opts) => {
    let next = 0, done = 0;
    onStatus({ stage: name, done: 0, total: pieces.length });
    const worker = async () => {
      while (next < pieces.length) {
        const piece = pieces[next++];
        const json = await run(buildQuery(piece, opts), { signal, onRetry });
        merge(out, parseOverpass(json), seen);
        onStatus({ stage: name, done: ++done, total: pieces.length });
      }
    };
    await Promise.all([worker(), worker()]);
  };
  await stage('roads', { roads: true, buildings: false, trees: false });
  if (features.buildings || features.trees) {
    try {
      await stage('extras', { roads: false, buildings: features.buildings, trees: features.trees });
    } catch (e) {
      if (signal?.aborted) throw e;
      onStatus({ extrasFailed: true });
    }
  }
  return out;
}
