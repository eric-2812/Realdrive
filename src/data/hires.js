// High-resolution national elevation models (LiDAR-derived), all free and open:
//   Spain   IGN MDT05      5 m   (CC BY 4.0)          ArcGrid text, millimetre precision
//   France  IGN RGE ALTI   1-5 m (Licence Ouverte)    BIL float32
//   USA     USGS 3DEP      1-10 m (public domain)     BSQ float32
// Rasters are fetched per z14 tile and used on top of the worldwide Terrarium tiles.

import { tilesForSelection } from './terrain.js';
import { withTimeout } from './net.js';

const ZOOM = 14;
const MAX_SAMPLES = 14e6; // per track, so big selections stay light

function tileBounds(x, y, z) {
  const n = 2 ** z;
  const lat = (t) => (Math.atan(Math.sinh(Math.PI * (1 - (2 * t) / n))) * 180) / Math.PI;
  return { west: (x / n) * 360 - 180, east: ((x + 1) / n) * 360 - 180, north: lat(y), south: lat(y + 1) };
}

/** Parse an Esri ASCII grid (possibly wrapped in a multipart response). */
export function parseArcGrid(text) {
  const start = text.indexOf('ncols');
  if (start < 0) throw new Error('No grid in response');
  const lines = text.slice(start).split(/\r?\n/);
  const head = {};
  let i = 0;
  for (; i < lines.length; i++) {
    const m = lines[i].trim().match(/^([a-zA-Z_]+)\s+(-?[\d.eE+-]+)$/);
    if (!m) break;
    head[m[1].toLowerCase()] = parseFloat(m[2]);
  }
  const w = head.ncols, h = head.nrows, cs = head.cellsize;
  const data = new Float32Array(w * h);
  let k = 0;
  for (; i < lines.length && k < data.length; i++) {
    const row = lines[i].trim();
    if (!row || row.startsWith('--')) continue;
    for (const v of row.split(/\s+/)) if (k < data.length) data[k++] = parseFloat(v);
  }
  if (k < data.length) throw new Error('Grid is incomplete');
  const nodata = head.nodata_value ?? -9999;
  const west = head.xllcorner ?? head.xllcenter - cs / 2;
  const south = head.yllcorner ?? head.yllcenter - cs / 2;
  return { west, south, east: west + w * cs, north: south + h * cs, w, h, data, nodata };
}

const size = (b, res) => {
  const lat = (b.north + b.south) / 2;
  const wm = (b.east - b.west) * 111320 * Math.cos((lat * Math.PI) / 180);
  const hm = (b.north - b.south) * 110570;
  return [Math.min(2048, Math.max(8, Math.round(wm / res))), Math.min(2048, Math.max(8, Math.round(hm / res)))];
};

export const HIRES = {
  es: {
    name: 'IGN MDT05 (5 m)',
    credit: 'Relieve MDT05 © Instituto Geográfico Nacional de España (CC BY 4.0)',
    res: 5,
    async fetch(b, res, signal) {
      const url =
        'https://servicios.idee.es/wcs-inspire/mdt?SERVICE=WCS&REQUEST=GetCoverage&VERSION=2.0.1&CoverageId=Elevacion4258_5' +
        `&SUBSET=Lat(${b.south.toFixed(7)},${b.north.toFixed(7)})&SUBSET=Long(${b.west.toFixed(7)},${b.east.toFixed(7)})&FORMAT=ArcGrid`;
      const res2 = await fetch(url, { signal });
      if (!res2.ok) throw new Error('HTTP ' + res2.status);
      return parseArcGrid(await res2.text());
    },
  },
  fr: {
    name: 'IGN RGE ALTI',
    credit: 'RGE ALTI® © IGN France (Licence Ouverte Etalab 2.0)',
    res: 2,
    async fetch(b, res, signal) {
      const [w, h] = size(b, res);
      const url =
        'https://data.geopf.fr/wms-r?SERVICE=WMS&VERSION=1.3.0&REQUEST=GetMap&LAYERS=ELEVATION.ELEVATIONGRIDCOVERAGE.HIGHRES&STYLES=' +
        `&CRS=EPSG:4326&BBOX=${b.south},${b.west},${b.north},${b.east}&WIDTH=${w}&HEIGHT=${h}&FORMAT=image/x-bil;bits=32`;
      const r = await fetch(url, { signal });
      if (!r.ok) throw new Error('HTTP ' + r.status);
      const buf = await r.arrayBuffer();
      if (buf.byteLength < w * h * 4) throw new Error('Short raster');
      return { ...b, w, h, data: new Float32Array(buf.slice(0, w * h * 4)), nodata: -99999 };
    },
  },
  us: {
    name: 'USGS 3DEP',
    credit: 'Elevation: USGS 3D Elevation Program (public domain)',
    res: 3,
    async fetch(b, res, signal) {
      const [w, h] = size(b, res);
      const url =
        'https://elevation.nationalmap.gov/arcgis/rest/services/3DEPElevation/ImageServer/exportImage' +
        `?bbox=${b.west},${b.south},${b.east},${b.north}&bboxSR=4326&imageSR=4326&size=${w},${h}&format=bsq&pixelType=F32&interpolation=RSP_BilinearInterpolation&f=image`;
      const r = await fetch(url, { signal });
      if (!r.ok) throw new Error('HTTP ' + r.status);
      const buf = await r.arrayBuffer();
      if (buf.byteLength < w * h * 4) throw new Error('Short raster');
      return { ...b, w, h, data: new Float32Array(buf.slice(0, w * h * 4)), nodata: -3.4e38 };
    },
  },
};

export function hiresForCountry(code) {
  const c = String(code || '').toLowerCase();
  return HIRES[c] ? c : null;
}

/**
 * Download high-resolution rasters covering a selection. Pieces that fail are skipped
 * (the worldwide tiles fill in). Returns {source, rasters, failed}.
 */
export async function fetchHires(selection, country, { signal, onProgress = () => {} } = {}) {
  const src = HIRES[country];
  const tiles = tilesForSelection(selection, ZOOM);
  const bounds = tiles.map((t) => tileBounds(t.x, t.y, ZOOM));
  const area = bounds.reduce((s, b) => {
    const [w, h] = size(b, 1);
    return s + w * h;
  }, 0);
  const res = Math.max(src.res, Math.sqrt(area / MAX_SAMPLES));
  const rasters = [];
  let failed = 0, done = 0, next = 0;
  const worker = async () => {
    while (next < bounds.length) {
      const b = bounds[next++];
      // A small margin so neighbouring rasters overlap and bilinear sampling is seamless.
      const pad = 0.0002;
      const box = { south: b.south - pad, north: b.north + pad, west: b.west - pad, east: b.east + pad };
      let r = null;
      for (let attempt = 0; attempt < 2 && !r; attempt++) {
        try {
          r = await src.fetch(box, res, withTimeout(signal, 60000));
        } catch (e) {
          if (signal?.aborted) throw e;
        }
      }
      if (r) rasters.push(r);
      else failed++;
      onProgress(++done, bounds.length);
    }
  };
  await Promise.all([worker(), worker(), worker()]);
  return { source: country, name: src.name, credit: src.credit, res, rasters, failed };
}
