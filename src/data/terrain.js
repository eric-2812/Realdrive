// Elevation tiles: "Terrain Tiles" on AWS Open Data (Terrarium encoding, free, CORS enabled).

import { bboxOf } from '../core/geo.js';
import { decodeTerrarium, tilesForBox } from '../core/dem.js';

const URL_TEMPLATE = 'https://s3.amazonaws.com/elevation-tiles-prod/terrarium/{z}/{x}/{y}.png';

/** Tiles needed for a selection at a zoom level, without duplicates. */
export function tilesForSelection({ box, route, corridor }, zoom) {
  const seen = new Map();
  const add = (b) => {
    for (const t of tilesForBox(b, zoom)) seen.set(t.x + '/' + t.y, t);
  };
  if (box) add(bboxOf([[box.south, box.west], [box.north, box.east]], 60));
  else {
    // Pad each piece of the route by the corridor (plus a margin for smoothing).
    const step = 20;
    for (let i = 0; i < route.length - 1; i += step) {
      add(bboxOf(route.slice(i, Math.min(route.length, i + step + 1)), corridor + 80));
    }
  }
  return [...seen.values()];
}

/** Highest zoom (most detail) that keeps the download reasonable. */
export function pickZoom(selection, maxTiles = 160) {
  for (let z = 15; z >= 10; z--) {
    if (tilesForSelection(selection, z).length <= maxTiles) return z;
  }
  return 10;
}

async function decodePng(blob) {
  const bmp = await createImageBitmap(blob, { colorSpaceConversion: 'none', premultiplyAlpha: 'none' });
  const canvas = typeof OffscreenCanvas !== 'undefined' ? new OffscreenCanvas(bmp.width, bmp.height) : Object.assign(document.createElement('canvas'), { width: bmp.width, height: bmp.height });
  const ctx = canvas.getContext('2d', { willReadFrequently: true });
  ctx.drawImage(bmp, 0, 0);
  return ctx.getImageData(0, 0, bmp.width, bmp.height).data;
}

/**
 * Download elevation tiles. Returns {zoom, tiles: [{x, y, heights: Float32Array}]}.
 */
export async function fetchElevation(selection, { signal, onProgress = () => {} } = {}) {
  const zoom = pickZoom(selection);
  return fetchTiles(tilesForSelection(selection, zoom), zoom, { signal, onProgress });
}

/** Coarse elevation of the surroundings, for the hills beyond the track. */
export async function fetchFarElevation({ box, route }, metres, { signal } = {}) {
  const b = bboxOf(box ? [[box.south, box.west], [box.north, box.east]] : route, metres);
  let zoom = 12;
  while (zoom > 8 && tilesForBox(b, zoom).length > 30) zoom--;
  return fetchTiles(tilesForBox(b, zoom), zoom, { signal, onProgress: () => {} });
}

async function fetchTiles(list, zoom, { signal, onProgress }) {
  const tiles = [];
  let done = 0;
  const queue = list.slice();
  const worker = async () => {
    while (queue.length) {
      const t = queue.shift();
      const url = URL_TEMPLATE.replace('{z}', zoom).replace('{x}', t.x).replace('{y}', t.y);
      let heights = null;
      for (let attempt = 0; attempt < 3 && !heights; attempt++) {
        try {
          const res = await fetch(url, { signal });
          if (!res.ok) throw new Error('HTTP ' + res.status);
          heights = decodeTerrarium(await decodePng(await res.blob()));
        } catch (e) {
          if (signal?.aborted) throw e;
          if (attempt === 2) throw new Error('Could not download elevation tile ' + url);
        }
      }
      tiles.push({ x: t.x, y: t.y, heights });
      onProgress(++done, list.length);
    }
  };
  await Promise.all(Array.from({ length: 6 }, worker));
  return { zoom, tiles };
}
