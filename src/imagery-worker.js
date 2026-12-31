// Downloads aerial photo tiles, cuts one texture per 256 m terrain chunk, and
// compresses it to DXT1. Runs off the main thread.
import { CHUNK } from './core/constants.js';
import { encodeDDS } from './core/dds.js';
import { encodeDDSDXT1 } from './core/dxt.js';
import { detailMask, softenShade } from './core/groundmask.js';
import { detectPlants } from './core/vegetation.js';
import { latToTileY, lonToTileX, makeProjection } from './core/geo.js';
import { SOURCES, photoZoom } from './data/imagery.js';

const MAX_CACHED = 300;
const MASK = 128; // ground-type mask, 2 m per pixel
const BACKDROP = 2048;
const FILL = '#6b7a52'; // shown where a tile is missing

self.onmessage = async (e) => {
  const { chunks, center, source, size, zoom, previewSize, backdrop, plants: wantPlants } = e.data;
  try {
    const src = SOURCES[source];
    const proj = makeProjection(center[0], center[1]);
    const cache = new Map(); // "x/y" -> Promise<ImageBitmap|null>
    let missing = 0;
    const tile = (x, y, zoom) => {
      const k = zoom + '/' + x + '/' + y;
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
    // Web-Mercator pixel rectangle of a square of ground, and of a chunk.
    const area = (x, z, side, zoom) => {
      const [n, w] = proj.toLatLon(x, z);
      const [s, ea] = proj.toLatLon(x + side, z + side);
      return { x0: lonToTileX(w, zoom) * 256, y0: latToTileY(n, zoom) * 256, x1: lonToTileX(ea, zoom) * 256, y1: latToTileY(s, zoom) * 256 };
    };
    const rect = ({ cx, cz }) => area(cx * CHUNK, cz * CHUNK, CHUNK, zoom);
    const tilesOf = (r) => {
      const list = [];
      for (let ty = Math.floor(r.y0 / 256); ty <= Math.floor((r.y1 - 1e-6) / 256); ty++)
        for (let tx = Math.floor(r.x0 / 256); tx <= Math.floor((r.x1 - 1e-6) / 256); tx++) list.push([tx, ty]);
      return list;
    };
    /** Draw the photo of rectangle r (at a zoom) over the whole of a canvas. */
    const paint = async (ctx, side, r, zoom) => {
      const sx = side / (r.x1 - r.x0), sy = side / (r.y1 - r.y0);
      ctx.fillStyle = FILL;
      ctx.fillRect(0, 0, side, side);
      const list = tilesOf(r);
      for (let i = 0; i < list.length; i += 24) {
        // A batch at a time: the backdrop alone can need more tiles than fit in memory.
        await Promise.all(list.slice(i, i + 24).map(async ([tx, ty]) => {
          const bmp = await tile(tx, ty, zoom);
          if (!bmp) missing++;
          else ctx.drawImage(bmp, (tx * 256 - r.x0) * sx, (ty * 256 - r.y0) * sy, 256 * sx + 0.5, 256 * sy + 0.5);
        }));
      }
    };
    const flip = (px, side) => {
      const out = new Uint8Array(px.length), row = side * 4;
      for (let y = 0; y < side; y++) out.set(px.subarray(y * row, (y + 1) * row), (side - 1 - y) * row);
      return out;
    };
    const canvas = new OffscreenCanvas(size, size);
    const ctx = canvas.getContext('2d', { willReadFrequently: true });
    const small = new OffscreenCanvas(previewSize, previewSize);
    const sctx = small.getContext('2d', { willReadFrequently: true });
    const textures = {};
    const previews = {};
    const transfer = [];
    const plants = [];
    const keep = (name, dds, px, side) => {
      textures[`rd_${name}.dds`] = dds;
      const up = flip(px, side); // bottom row first, as WebGL expects
      previews[name] = { w: side, h: side, data: up };
      transfer.push(dds.buffer, up.buffer);
    };
    // Start downloading a few chunks ahead so the network stays busy while we encode.
    const AHEAD = 3;
    for (let i = 0; i < Math.min(AHEAD, chunks.length); i++) tilesOf(rect(chunks[i])).forEach(([x, y]) => tile(x, y, zoom));
    for (let i = 0; i < chunks.length; i++) {
      if (i + AHEAD < chunks.length) tilesOf(rect(chunks[i + AHEAD])).forEach(([x, y]) => tile(x, y, zoom));
      const c = chunks[i];
      await paint(ctx, size, rect(c), zoom);
      const img = ctx.getImageData(0, 0, size, size), full = img.data;
      const mask = detailMask(full, size, MASK);
      if (wantPlants) for (const [x, z, v] of detectPlants(full, size, CHUNK, c.cx * 7919 + c.cz * 104729)) plants.push([c.cx * CHUNK + x, c.cz * CHUNK + z, v]);
      softenShade(full);
      ctx.putImageData(img, 0, 0);
      sctx.drawImage(canvas, 0, 0, previewSize, previewSize);
      keep(`photo_${c.cx}_${c.cz}`, encodeDDSDXT1(full, size, size), sctx.getImageData(0, 0, previewSize, previewSize).data, previewSize);
      keep(`mask_${c.cx}_${c.cz}`, encodeDDS(mask, MASK, MASK, { weights: true }), mask, MASK);
      self.postMessage({ progress: [i + 1, chunks.length] });
    }
    for (const sq of backdrop || []) {
      const far = new OffscreenCanvas(BACKDROP, BACKDROP), fctx = far.getContext('2d', { willReadFrequently: true });
      const z = photoZoom(center[0], sq.size / BACKDROP, 16);
      await paint(fctx, BACKDROP, area(sq.x0, sq.z0, sq.size, z), z);
      const px = softenShade(fctx.getImageData(0, 0, BACKDROP, BACKDROP).data);
      keep(sq.name, encodeDDSDXT1(px, BACKDROP, BACKDROP), px, BACKDROP);
    }
    for (const p of cache.values()) p.then((b) => b?.close());
    self.postMessage({ result: { textures, previews, missing, plants } }, transfer);
  } catch (err) {
    self.postMessage({ error: err.message || String(err) });
  }
};
