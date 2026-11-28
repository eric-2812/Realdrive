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
