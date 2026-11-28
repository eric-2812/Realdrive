import { withTimeout } from './net.js';

// Place search with Nominatim (OpenStreetMap). Also accepts "lat, lon".

export async function searchPlace(q, { signal } = {}) {
  const m = q.trim().match(/^(-?\d+(?:\.\d+)?)\s*[,; ]\s*(-?\d+(?:\.\d+)?)$/);
  if (m) {
    const lat = parseFloat(m[1]), lon = parseFloat(m[2]);
    if (Math.abs(lat) <= 90 && Math.abs(lon) <= 180) return [{ name: `${lat}, ${lon}`, lat, lon }];
  }
  const url = `https://nominatim.openstreetmap.org/search?format=json&limit=6&q=${encodeURIComponent(q)}`;
  const res = await fetch(url, { signal: withTimeout(signal, 15000), headers: { 'Accept-Language': navigator.language || 'en' } });
  if (!res.ok) throw new Error('HTTP ' + res.status);
  const json = await res.json();
  return json.map((r) => ({
    name: r.display_name,
    lat: parseFloat(r.lat),
    lon: parseFloat(r.lon),
    bbox: r.boundingbox?.map(parseFloat), // [south, north, west, east]
  }));
}

/** Country and town for the track's ui_track.json. */
export async function reverseGeocode(lat, lon) {
  try {
    const url = `https://nominatim.openstreetmap.org/reverse?format=json&zoom=10&lat=${lat}&lon=${lon}`;
    const res = await fetch(url, { headers: { 'Accept-Language': 'en' }, signal: withTimeout(null, 6000) });
    const a = (await res.json()).address || {};
    return { country: a.country || '', city: a.city || a.town || a.village || a.county || '', code: a.country_code || '' };
  } catch {
    return { country: '', city: '', code: '' };
  }
}
