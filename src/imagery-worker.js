// Downloads aerial photo tiles, cuts one texture per 256 m terrain chunk, and
// compresses it to DXT1. Runs off the main thread.
import { CHUNK } from './core/constants.js';
import { encodeDDSDXT1 } from './core/dxt.js';
import { latToTileY, lonToTileX, makeProjection } from './core/geo.js';
import { SOURCES } from './data/imagery.js';

const MAX_CACHED = 300;
const FILL = '#6b7a52'; // shown where a tile is missing

self.onmessage = async (e) => {
  const { chunks, center, source, size, zoom, previewSize } = e.data;
  try {
    const src = SOURCES[source];
    const proj = makeProjection(center[0], center[1]);
    const cache = new Map(); // "x/y" -> Promise<ImageBitmap|null>
    let missing = 0;
    const tile = (x, y) => {
      const k = x + '/' + y;
      if (cache.has(k)) {
        const p = cache.get(k);
        cache.delete(k); // move to the end (most recently used)
        cache.set(k, p);
        return p;
      }
      const p = (async () => {
        for (let attempt = 0; attempt < 3; attempt++) {
          try {
            const res = await fetch(src.url(zoom, x, y));
            if (res.status === 404 || res.status === 204) return null;
            if (!res.ok) throw new Error('HTTP ' + res.status);
            const blob = await res.blob();
            if (!blob.size) return null;
            return await createImageBitmap(blob);
          } catch {
            await new Promise((r) => setTimeout(r, 400 * (attempt + 1)));
          }
        }
        return null;
      })();
      cache.set(k, p);
      while (cache.size > MAX_CACHED) {
        const [oldKey, old] = cache.entries().next().value;
        cache.delete(oldKey);
        old.then((b) => b?.close());
      }
      return p;
    };
    // Web-Mercator pixel rectangle of a chunk.
    const rect = ({ cx, cz }) => {
      const [n, w] = proj.toLatLon(cx * CHUNK, cz * CHUNK);
      const [s, ea] = proj.toLatLon((cx + 1) * CHUNK, (cz + 1) * CHUNK);
      return { x0: lonToTileX(w, zoom) * 256, y0: latToTileY(n, zoom) * 256, x1: lonToTileX(ea, zoom) * 256, y1: latToTileY(s, zoom) * 256 };
    };
    const tilesOf = (r) => {
      const list = [];
      for (let ty = Math.floor(r.y0 / 256); ty <= Math.floor((r.y1 - 1e-6) / 256); ty++)
        for (let tx = Math.floor(r.x0 / 256); tx <= Math.floor((r.x1 - 1e-6) / 256); tx++) list.push([tx, ty]);
      return list;
    };
    const canvas = new OffscreenCanvas(size, size);
    const ctx = canvas.getContext('2d', { willReadFrequently: true });
    const small = new OffscreenCanvas(previewSize, previewSize);
    const sctx = small.getContext('2d', { willReadFrequently: true });
    const textures = {};
    const previews = {};
    const transfer = [];
    // Start downloading a few chunks ahead so the network stays busy while we encode.
    const AHEAD = 3;
    for (let i = 0; i < Math.min(AHEAD, chunks.length); i++) tilesOf(rect(chunks[i])).forEach(([x, y]) => tile(x, y));
    for (let i = 0; i < chunks.length; i++) {
      if (i + AHEAD < chunks.length) tilesOf(rect(chunks[i + AHEAD])).forEach(([x, y]) => tile(x, y));
      const c = chunks[i];
      const r = rect(c);
      const sx = size / (r.x1 - r.x0), sy = size / (r.y1 - r.y0);
      ctx.fillStyle = FILL;
      ctx.fillRect(0, 0, size, size);
      for (const [tx, ty] of tilesOf(r)) {
        const bmp = await tile(tx, ty);
        if (!bmp) {
          missing++;
          continue;
        }
        ctx.drawImage(bmp, (tx * 256 - r.x0) * sx, (ty * 256 - r.y0) * sy, 256 * sx + 0.5, 256 * sy + 0.5);
      }
      const name = `photo_${c.cx}_${c.cz}`;
      const dds = encodeDDSDXT1(ctx.getImageData(0, 0, size, size).data, size, size);
      textures[`rd_${name}.dds`] = dds;
      transfer.push(dds.buffer);
      // Small copy for the 3D preview, bottom row first (as WebGL expects).
      sctx.drawImage(canvas, 0, 0, previewSize, previewSize);
      const px = sctx.getImageData(0, 0, previewSize, previewSize).data;
      const flipped = new Uint8Array(px.length);
      const row = previewSize * 4;
      for (let y = 0; y < previewSize; y++) flipped.set(px.subarray(y * row, (y + 1) * row), (previewSize - 1 - y) * row);
      previews[name] = { w: previewSize, h: previewSize, data: flipped };
      transfer.push(flipped.buffer);
      self.postMessage({ progress: [i + 1, chunks.length] });
    }
    for (const p of cache.values()) p.then((b) => b?.close());
    self.postMessage({ result: { textures, previews, missing } }, transfer);
  } catch (err) {
    self.postMessage({ error: err.message || String(err) });
  }
};
