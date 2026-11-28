// Files dropped onto the app: GPX, KML, GeoJSON routes, or a saved RealDrive project.
// Returns {route: [[lat, lon]]}, {box: {south, west, north, east}} or {project}.

export async function importFile(file) {
  const name = file.name.toLowerCase();
  const text = await file.text();
  if (name.endsWith('.gpx')) return parseGpx(text);
  if (name.endsWith('.kml')) return parseKml(text);
  if (name.endsWith('.json') || name.endsWith('.geojson')) {
    const json = JSON.parse(text);
    if (json.realdrive) return { project: json };
    return parseGeoJson(json);
  }
  throw new Error('Unsupported file. Use .gpx, .kml, .geojson or a .realdrive.json project.');
}

function xml(text) {
  const doc = new DOMParser().parseFromString(text, 'application/xml');
  if (doc.querySelector('parsererror')) throw new Error('The file is not valid XML.');
  return doc;
}

export function parseGpx(text) {
  const doc = xml(text);
  let pts = [...doc.getElementsByTagName('trkpt')];
  if (!pts.length) pts = [...doc.getElementsByTagName('rtept')];
  if (!pts.length) pts = [...doc.getElementsByTagName('wpt')];
  const route = pts.map((p) => [parseFloat(p.getAttribute('lat')), parseFloat(p.getAttribute('lon'))]).filter(valid);
  if (route.length < 2) throw new Error('No track found in the GPX file.');
  return { route };
}

export function parseKml(text) {
  const doc = xml(text);
  let best = [];
  for (const el of doc.getElementsByTagName('coordinates')) {
    const pts = el.textContent
      .trim()
      .split(/\s+/)
      .map((c) => c.split(',').map(parseFloat))
      .filter((c) => c.length >= 2)
      .map(([lon, lat]) => [lat, lon])
      .filter(valid);
    if (pts.length > best.length) best = pts;
  }
  if (best.length < 2) throw new Error('No line found in the KML file.');
  return { route: best };
}

export function parseGeoJson(json) {
  const lines = [];
  const polys = [];
  const visit = (g) => {
    if (!g) return;
    if (g.type === 'FeatureCollection') g.features.forEach((f) => visit(f.geometry));
    else if (g.type === 'Feature') visit(g.geometry);
    else if (g.type === 'GeometryCollection') g.geometries.forEach(visit);
    else if (g.type === 'LineString') lines.push(g.coordinates);
    else if (g.type === 'MultiLineString') lines.push(...g.coordinates);
    else if (g.type === 'Polygon') polys.push(g.coordinates[0]);
    else if (g.type === 'MultiPolygon') g.coordinates.forEach((p) => polys.push(p[0]));
  };
  visit(json);
  if (lines.length) {
    const longest = lines.reduce((a, b) => (b.length > a.length ? b : a));
    return { route: longest.map(([lon, lat]) => [lat, lon]).filter(valid) };
  }
  if (polys.length) {
    const all = polys.flat();
    const lats = all.map((c) => c[1]), lons = all.map((c) => c[0]);
    return { box: { south: Math.min(...lats), north: Math.max(...lats), west: Math.min(...lons), east: Math.max(...lons) } };
  }
  throw new Error('No line or area found in the GeoJSON file.');
}

const valid = ([a, b]) => Number.isFinite(a) && Number.isFinite(b) && Math.abs(a) <= 90 && Math.abs(b) <= 180;
