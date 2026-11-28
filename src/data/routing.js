// Snap waypoints to real roads with the public OSRM demo server (free, no key).
// Falls back to straight lines when routing is unavailable.

export async function routeThrough(waypoints, { signal } = {}) {
  if (waypoints.length < 2) return { pts: waypoints.slice(), snapped: false };
  const coords = waypoints.map(([la, lo]) => `${lo.toFixed(6)},${la.toFixed(6)}`).join(';');
  const url = `https://router.project-osrm.org/route/v1/driving/${coords}?overview=full&geometries=geojson&continue_straight=true`;
  try {
    const res = await fetch(url, { signal: signal ? AbortSignal.any([signal, AbortSignal.timeout(15000)]) : AbortSignal.timeout(15000) });
    if (!res.ok) throw new Error('HTTP ' + res.status);
    const json = await res.json();
    if (json.code !== 'Ok' || !json.routes?.length) throw new Error(json.code || 'no route');
    const pts = json.routes[0].geometry.coordinates.map(([lo, la]) => [la, lo]);
    return { pts, snapped: true };
  } catch (e) {
    if (signal?.aborted) throw e;
    return { pts: waypoints.slice(), snapped: false, error: e.message };
  }
}
