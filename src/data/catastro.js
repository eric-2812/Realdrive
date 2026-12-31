// Spanish Cadastre (Dirección General del Catastro) INSPIRE buildings: the official
// footprint of every building part in Spain, with its real number of floors.
//
// It is slow on dense cities, and OpenStreetMap already has most city buildings, so it
// is only used to fill gaps: ~500 m cells where OSM has (almost) no buildings.

import { withTimeout } from './net.js';

const CELL_LAT = 0.0045; // ~500 m
const MAX_CELLS = 40;
const GIVE_UP = 12; // failed requests in a row that mean the service is down or refusing us
const URL = 'https://ovc.catastro.meh.es/INSPIRE/wfsBU.aspx?service=WFS&version=2.0.0&request=GetFeature&TYPENAMES=BU:BuildingPart&SRSNAME=EPSG::4258';
export const CATASTRO_CREDIT = 'Edificios: Dirección General del Catastro (INSPIRE)';

function pairs(posList) {
  const v = posList.trim().split(/\s+/).map(Number);
  const out = [];
  for (let i = 0; i + 1 < v.length; i += 2) out.push([v[i], v[i + 1]]); // lat, lon (EPSG:4258)
  return out;
}

function areaM2(ring) {
  const lat0 = ring[0][0], k = 111320, c = Math.cos((lat0 * Math.PI) / 180);
  let a = 0;
  for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) {
    a += ring[j][1] * c * k * ring[i][0] * k - ring[i][1] * c * k * ring[j][0] * k;
  }
  return Math.abs(a / 2);
}

/** Building parts from a WFS response: [{id, tags, pts, holes}]. */
export function parseBuildingParts(xml) {
  const out = [];
  const re = /<bu-ext2d:BuildingPart gml:id="([^"]+)"([\s\S]*?)<\/bu-ext2d:BuildingPart>/g;
  let m;
  while ((m = re.exec(xml))) {
    const [, id, body] = m;
    const floors = parseInt((body.match(/numberOfFloorsAboveGround>(\d+)</) || [])[1] || '0', 10);
    if (!(floors >= 1)) continue; // underground parts, pools, yards
    const patches = body.split('<gml:PolygonPatch>').slice(1);
    patches.forEach((patch, k) => {
      const ext = patch.match(/<gml:exterior>[\s\S]*?<gml:posList[^>]*>([^<]+)</);
      if (!ext) return;
      const pts = pairs(ext[1]);
      if (pts.length < 4) return;
      const holes = [...patch.matchAll(/<gml:interior>[\s\S]*?<gml:posList[^>]*>([^<]+)</g)].map((h) => pairs(h[1]));
      const a = areaM2(pts);
      const building = floors <= 2 && a < 300 ? 'house' : floors <= 2 && a > 1500 ? 'industrial' : 'apartments';
      out.push({ id: id + (k ? '_' + k : ''), tags: { building, 'building:levels': String(floors), source: 'catastro' }, pts, holes });
    });
  }
  return out;
}

function inside([la, lo], ring) {
  let c = false;
  for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) {
    const [ai, oi] = ring[i], [aj, oj] = ring[j];
    if (oi > lo !== oj > lo && la < ((aj - ai) * (lo - oi)) / (oj - oi) + ai) c = !c;
  }
  return c;
}

/** ~500 m cells covering a selection (box, or the corridor around a route). */
export function selectionCells(sel) {
  const cellLon = (lat) => CELL_LAT / Math.cos((lat * Math.PI) / 180);
  const cells = new Map();
  const add = (lat, lon) => {
    const cy = Math.floor(lat / CELL_LAT), lon0 = cellLon(lat);
    const cx = Math.floor(lon / lon0);
    const k = cx + ',' + cy;
    if (!cells.has(k)) cells.set(k, { south: cy * CELL_LAT, north: (cy + 1) * CELL_LAT, west: cx * lon0, east: (cx + 1) * lon0 });
  };
  if (sel.box) {
    const { south, west, north, east } = sel.box;
    for (let la = south; la < north + CELL_LAT; la += CELL_LAT / 2)
      for (let lo = west; lo < east + cellLon(la); lo += cellLon(la) / 2) add(Math.min(la, north), Math.min(lo, east));
  } else {
    const r = (sel.corridor || 200) / 111320;
    for (const [la, lo] of sel.route) {
      const rl = r / Math.cos((la * Math.PI) / 180);
      for (const dla of [-r, 0, r]) for (const dlo of [-rl, 0, rl]) add(la + dla, lo + dlo);
    }
  }
  return [...cells.values()];
}

/**
 * Cadastre buildings for the parts of the selection where OSM has almost none.
 * Returns {buildings, cells, failed}.
 */
export async function fetchCatastroGaps(sel, osmBuildings, { signal, onProgress = () => {}, fetchImpl = fetch, retryMs = 1200 } = {}) {
  const all = selectionCells(sel);
  // OSM buildings per cell (by first vertex).
  const count = (c) => osmBuildings.reduce((n, b) => {
    const [la, lo] = b.pts[0];
    return n + (la >= c.south && la < c.north && lo >= c.west && lo < c.east ? 1 : 0);
  }, 0);
  const gaps = all.filter((c) => count(c) < 4).slice(0, MAX_CELLS);
  const found = new Map();
  let failed = 0, done = 0, next = 0, streak = 0;
  // The service often drops a request: try again, then ask for the cell in four pieces.
  const load = async (c, tries, split) => {
    for (let k = 0; k < tries; k++) {
      if (streak >= GIVE_UP) return false;
      try {
        const res = await fetchImpl(`${URL}&BBOX=${c.south.toFixed(6)},${c.west.toFixed(6)},${c.north.toFixed(6)},${c.east.toFixed(6)}`, { signal: withTimeout(signal, 45000) });
        if (!res.ok) throw new Error('HTTP ' + res.status);
        for (const b of parseBuildingParts(await res.text())) found.set(b.id, b);
        streak = 0;
        return true;
      } catch (e) {
        if (signal?.aborted) throw e;
        streak++;
        await new Promise((r) => setTimeout(r, retryMs * (k + 1)));
      }
    }
    if (!split) return false;
    const la = (c.south + c.north) / 2, lo = (c.west + c.east) / 2;
    let ok = true;
    for (const q of [[c.south, la, c.west, lo], [c.south, la, lo, c.east], [la, c.north, c.west, lo], [la, c.north, lo, c.east]]) {
      if (!(await load({ south: q[0], north: q[1], west: q[2], east: q[3] }, 1, false))) ok = false;
    }
    return ok;
  };
  const worker = async () => {
    while (next < gaps.length) {
      if (!(await load(gaps[next++], 2, true))) failed++;
      onProgress(++done, gaps.length);
    }
  };
  await Promise.all([worker(), worker(), worker()]);
  // Don't duplicate buildings OSM already has.
  const osmNear = osmBuildings.filter((b) => b.pts.length > 3);
  const buildings = [...found.values()].filter((b) => {
    let la = 0, lo = 0;
    for (const p of b.pts) { la += p[0]; lo += p[1]; }
    const c = [la / b.pts.length, lo / b.pts.length];
    return !osmNear.some((o) => Math.abs(o.pts[0][0] - c[0]) < 0.002 && Math.abs(o.pts[0][1] - c[1]) < 0.003 && inside(c, o.pts));
  });
  return { buildings, cells: gaps.length, failed };
}
