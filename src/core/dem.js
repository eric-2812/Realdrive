// Elevation model built from Terrarium-encoded tiles (AWS / Mapzen terrain tiles).
// Height in metres = (R * 256 + G + B / 256) - 32768.
//
// The DEM is a sparse cache of decoded tiles. Callers add tiles with
// `addTile(z, x, y, rgba)` and then sample with `heightAt(lat, lon)`.

import { latToTileY, lonToTileX } from './geo.js';

export const TILE_SIZE = 256;

export function decodeTerrarium(rgba) {
  const out = new Float32Array(TILE_SIZE * TILE_SIZE);
  for (let i = 0, j = 0; i < out.length; i++, j += 4) {
    out[i] = rgba[j] * 256 + rgba[j + 1] + rgba[j + 2] / 256 - 32768;
  }
  return out;
}

/** Tiles {z, x, y} needed to cover a bbox at the given zoom. */
export function tilesForBox(box, zoom) {
  const x0 = Math.floor(lonToTileX(box.west, zoom));
  const x1 = Math.floor(lonToTileX(box.east, zoom));
  const y0 = Math.floor(latToTileY(box.north, zoom));
  const y1 = Math.floor(latToTileY(box.south, zoom));
  const tiles = [];
  for (let y = y0; y <= y1; y++) for (let x = x0; x <= x1; x++) tiles.push({ z: zoom, x, y });
  return tiles;
}

export class Dem {
  constructor(zoom) {
    this.zoom = zoom;
    this.tiles = new Map();
    this.fallback = 0;
  }

  addTile(z, x, y, heights) {
    if (z !== this.zoom) throw new Error('DEM zoom mismatch');
    const data = heights instanceof Float32Array ? heights : decodeTerrarium(heights);
    this.tiles.set(x + '/' + y, data);
    // Fallback height for pixels outside any loaded tile: the first tile's centre.
    if (this.tiles.size === 1) this.fallback = data[128 * TILE_SIZE + 128];
  }

  /** Height of one global pixel (integer coordinates). */
  pixel(px, py) {
    const tx = Math.floor(px / TILE_SIZE);
    const ty = Math.floor(py / TILE_SIZE);
    const t = this.tiles.get(tx + '/' + ty);
    if (!t) return this.fallback;
    return t[(py - ty * TILE_SIZE) * TILE_SIZE + (px - tx * TILE_SIZE)];
  }

  heightAt(lat, lon) {
    const gx = lonToTileX(lon, this.zoom) * TILE_SIZE - 0.5;
    const gy = latToTileY(lat, this.zoom) * TILE_SIZE - 0.5;
    const x0 = Math.floor(gx);
    const y0 = Math.floor(gy);
    const fx = gx - x0;
    const fy = gy - y0;
    const h00 = this.pixel(x0, y0);
    const h10 = this.pixel(x0 + 1, y0);
    const h01 = this.pixel(x0, y0 + 1);
    const h11 = this.pixel(x0 + 1, y0 + 1);
    return (h00 * (1 - fx) + h10 * fx) * (1 - fy) + (h01 * (1 - fx) + h11 * fx) * fy;
  }
}

/** A flat DEM, useful for tests and for when elevation is turned off. */
export class FlatDem {
  heightAt() {
    return 0;
  }
}

/**
 * High-resolution rasters on top of a base DEM. Each raster: {south, west, north, east,
 * w, h, data (row 0 = north), nodata}. Points not covered (or with no data) use the base.
 */
export class LayeredDem {
  constructor(base, rasters) {
    this.base = base;
    this.rasters = rasters;
    this.fine = rasters.length > 0;
    this.index = new Map();
    // Register each raster under every z14 tile it overlaps.
    for (const r of rasters) {
      const x0 = Math.floor(lonToTileX(r.west, 14)), x1 = Math.floor(lonToTileX(r.east, 14));
      const y0 = Math.floor(latToTileY(r.north, 14)), y1 = Math.floor(latToTileY(r.south, 14));
      for (let y = y0; y <= y1; y++) for (let x = x0; x <= x1; x++) {
        const k = x + '/' + y;
        if (!this.index.has(k)) this.index.set(k, []);
        this.index.get(k).push(r);
      }
    }
  }

  key(lat, lon) {
    return Math.floor(lonToTileX(lon, 14)) + '/' + Math.floor(latToTileY(lat, 14));
  }

  sample(r, lat, lon) {
    if (lat < r.south || lat > r.north || lon < r.west || lon > r.east) return null;
    const fx = ((lon - r.west) / (r.east - r.west)) * r.w - 0.5;
    const fy = ((r.north - lat) / (r.north - r.south)) * r.h - 0.5;
    const x0 = Math.max(0, Math.min(r.w - 2, Math.floor(fx))), y0 = Math.max(0, Math.min(r.h - 2, Math.floor(fy)));
    const tx = Math.max(0, Math.min(1, fx - x0)), ty = Math.max(0, Math.min(1, fy - y0));
    const d = r.data, w = r.w;
    const a = d[y0 * w + x0], b = d[y0 * w + x0 + 1], c = d[(y0 + 1) * w + x0], e = d[(y0 + 1) * w + x0 + 1];
    const bad = (v) => !(v > -1000 && v < 9000) || v === r.nodata;
    if (bad(a) || bad(b) || bad(c) || bad(e)) return null;
    return (a * (1 - tx) + b * tx) * (1 - ty) + (c * (1 - tx) + e * tx) * ty;
  }

  heightAt(lat, lon) {
    const list = this.index.get(this.key(lat, lon));
    if (list) {
      for (const r of list) {
        const v = this.sample(r, lat, lon);
        if (v !== null) return v;
      }
    }
    return this.base.heightAt(lat, lon);
  }
}
