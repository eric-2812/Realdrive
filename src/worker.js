// Builds the track geometry off the main thread so the page stays responsive.
import { buildTrack } from './core/builder.js';
import { Dem, FlatDem, LayeredDem } from './core/dem.js';

self.onmessage = (e) => {
  const { id, route, box, osm, elevation, opts } = e.data;
  try {
    let dem = new FlatDem();
    if (elevation) {
      dem = new Dem(elevation.zoom);
      for (const t of elevation.tiles) dem.addTile(elevation.zoom, t.x, t.y, t.heights);
      if (elevation.hires?.length) dem = new LayeredDem(dem, elevation.hires);
    }
    const track = buildTrack({ route, box, osm, dem }, opts, (stage) => self.postMessage({ id, progress: stage }));
    const transfer = [];
    for (const m of track.meshes) transfer.push(m.positions.buffer, m.normals.buffer, m.uvs.buffer, m.indices.buffer);
    self.postMessage({ id, track }, transfer);
  } catch (err) {
    self.postMessage({ id, error: err.message || String(err) });
  }
};
