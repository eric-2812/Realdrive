// Geographic helpers: a local tangent-plane projection and slippy-map tile math.
//
// Local frame (same as three.js and the KN5 format): X = east, Y = up,
// Z = south (so north is -Z). Units are metres.

export const EARTH_RADIUS = 6378137;
const DEG = Math.PI / 180;

export function makeProjection(lat0, lon0) {
  const k = DEG * EARTH_RADIUS;
  const c = Math.cos(lat0 * DEG);
  return {
    lat0,
    lon0,
    toXZ(lat, lon) {
      return [(lon - lon0) * k * c, -(lat - lat0) * k];
    },
    toLatLon(x, z) {
      return [lat0 - z / k, lon0 + x / (k * c)];
    },
  };
}

/** Fractional slippy-map tile X for a longitude. */
export function lonToTileX(lon, zoom) {
  return ((lon + 180) / 360) * 2 ** zoom;
}

/** Fractional slippy-map tile Y for a latitude. */
export function latToTileY(lat, zoom) {
  const r = lat * DEG;
  return ((1 - Math.log(Math.tan(r) + 1 / Math.cos(r)) / Math.PI) / 2) * 2 ** zoom;
}

/** Great-circle distance in metres. */
export function haversine(a, b) {
  const dLat = (b[0] - a[0]) * DEG;
  const dLon = (b[1] - a[1]) * DEG;
  const s =
    Math.sin(dLat / 2) ** 2 +
    Math.cos(a[0] * DEG) * Math.cos(b[0] * DEG) * Math.sin(dLon / 2) ** 2;
  return 2 * EARTH_RADIUS * Math.asin(Math.min(1, Math.sqrt(s)));
}

export function polylineLength(latlons) {
  let len = 0;
  for (let i = 1; i < latlons.length; i++) len += haversine(latlons[i - 1], latlons[i]);
  return len;
}

/** Bounding box {south, west, north, east} of [lat, lon] points, grown by `pad` metres. */
export function bboxOf(latlons, pad = 0) {
  let s = Infinity, w = Infinity, n = -Infinity, e = -Infinity;
  for (const [lat, lon] of latlons) {
    if (lat < s) s = lat;
    if (lat > n) n = lat;
    if (lon < w) w = lon;
    if (lon > e) e = lon;
  }
  const dLat = pad / (DEG * EARTH_RADIUS);
  const dLon = dLat / Math.max(0.05, Math.cos(((s + n) / 2) * DEG));
  return { south: s - dLat, west: w - dLon, north: n + dLat, east: e + dLon };
}

export function boxArea(box) {
  const h = haversine([box.south, box.west], [box.north, box.west]);
  const mid = (box.south + box.north) / 2;
  const w = haversine([mid, box.west], [mid, box.east]);
  return w * h;
}
