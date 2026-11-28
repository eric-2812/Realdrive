// OpenStreetMap data through the public Overpass API (free, no key).

const ENDPOINTS = [
  'https://overpass-api.de/api/interpreter',
  'https://maps.mail.ru/osm/tools/overpass/api/interpreter',
  'https://overpass.kumi.systems/api/interpreter',
  'https://overpass.private.coffee/api/interpreter',
];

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

export function buildQuery({ box, route, corridor }, { buildings = true, trees = true } = {}) {
  let f;
  if (route) {
    const coords = thin(route, 250).map(([la, lo]) => `${la.toFixed(6)},${lo.toFixed(6)}`).join(',');
    f = `(around:${Math.round(corridor)},${coords})`;
  } else {
    f = `(${box.south.toFixed(6)},${box.west.toFixed(6)},${box.north.toFixed(6)},${box.east.toFixed(6)})`;
  }
  const parts = [
    // Parking aisles and driveways are countless in cities and add nothing to drive on.
    `way["highway"~"^(${HIGHWAYS})$"]["area"!="yes"]["service"!~"^(parking_aisle|driveway|drive-through)$"]${f};`,
  ];
  if (buildings) parts.push(`way["building"]${f};`);
  if (trees) {
    parts.push(`way["landuse"="forest"]${f};`);
    parts.push(`way["natural"="wood"]${f};`);
    parts.push(`node["natural"="tree"]${f};`);
  }
  return `[out:json][timeout:180];(${parts.join('')});out geom qt;`;
}

export function parseOverpass(json) {
  const out = { roads: [], buildings: [], forests: [], trees: [] };
  for (const el of json.elements || []) {
    const tags = el.tags || {};
    if (el.type === 'node') {
      if (tags.natural === 'tree') out.trees.push([el.lat, el.lon]);
      continue;
    }
    if (el.type !== 'way' || !el.geometry) continue;
    const pts = el.geometry.filter(Boolean).map((g) => [g.lat, g.lon]);
    if (pts.length < 2) continue;
    if (tags.highway) out.roads.push({ id: el.id, tags, pts });
    else if (tags.building) out.buildings.push({ id: el.id, tags, pts });
    else if (tags.landuse === 'forest' || tags.natural === 'wood') out.forests.push({ id: el.id, tags, pts });
  }
  return out;
}

export async function fetchOsm(selection, features, { signal, log = () => {} } = {}) {
  const query = buildQuery(selection, features);
  let lastErr;
  for (const url of ENDPOINTS) {
    try {
      const res = await fetch(url, {
        method: 'POST',
        body: 'data=' + encodeURIComponent(query),
        headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
        signal,
      });
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      const json = await res.json();
      return parseOverpass(json);
    } catch (e) {
      if (signal?.aborted) throw e;
      lastErr = e;
      log(`Overpass ${new URL(url).host}: ${e.message}`);
    }
  }
  const err = new Error('OpenStreetMap servers are busy (' + (lastErr?.message || 'error') + '). Try again in a minute.');
  err.code = 'OSM_BUSY';
  throw err;
}
