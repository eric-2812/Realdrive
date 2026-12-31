// Builds the track geometry off the main thread so the page stays responsive.
import { buildTrack } from './core/builder.js';
import { parseModels } from './core/models.js';
import { Dem, FlatDem, LayeredDem } from './core/dem.js';

let plantFromPhoto = null;

const buffers = (meshes) => meshes.flatMap((m) => [m.positions.buffer, m.normals.buffer, m.uvs.buffer, m.indices.buffer]);
function makeDem({ zoom, tiles }) {
  const dem = new Dem(zoom);
  for (const t of tiles) dem.addTile(zoom, t.x, t.y, t.heights);
  return dem;
}

self.onmessage = (e) => {
  const { id, plants } = e.data;
  try {
    // Second message: trees and bushes found in the aerial photos.
    if (plants) {
      const planted = plantFromPhoto(plants);
      self.postMessage({ id, planted }, buffers(planted.meshes));
      return;
    }
    const { route, box, osm, elevation, opts, models } = e.data;
    let dem = new FlatDem();
    if (elevation) {
      dem = makeDem(elevation);
      if (elevation.hires?.length) dem = new LayeredDem(dem, elevation.hires);
    }
    const farDem = elevation?.far ? makeDem(elevation.far) : null;
    const { plantFromPhoto: plant, ...track } = buildTrack({ route, box, osm, dem, farDem, models: models ? parseModels(models) : null }, opts, (stage) => self.postMessage({ id, progress: stage }));
    plantFromPhoto = plant;
    self.postMessage({ id, track }, buffers(track.meshes));
  } catch (err) {
    self.postMessage({ id, error: err.message || String(err) });
  }
};
