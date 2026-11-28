// Track outline (Content Manager) and minimap (in game) images.

import { mapLayout } from '../core/acpack.js';

async function toPng(canvas) {
  const blob = await new Promise((r) => canvas.toBlob(r, 'image/png'));
  return new Uint8Array(await blob.arrayBuffer());
}

function drawLines(ctx, lines, toPx, width, color) {
  ctx.strokeStyle = color;
  ctx.lineWidth = width;
  ctx.lineCap = 'round';
  ctx.lineJoin = 'round';
  for (const line of lines) {
    ctx.beginPath();
    line.forEach(([x, z], i) => {
      const [px, py] = toPx(x, z);
      if (i) ctx.lineTo(px, py);
      else ctx.moveTo(px, py);
    });
    ctx.stroke();
  }
}

/** map.png must match data/map.ini, which uses the same layout. */
export async function mapImage(track) {
  const L = mapLayout(track.outline);
  const c = document.createElement('canvas');
  c.width = L.width;
  c.height = L.height;
  const ctx = c.getContext('2d');
  const toPx = (x, z) => [(x + L.xOffset) / L.scale, (z + L.zOffset) / L.scale];
  drawLines(ctx, track.outline, toPx, 7, 'rgba(0,0,0,0.6)');
  drawLines(ctx, track.outline, toPx, 4, '#ffffff');
  return toPng(c);
}

/** ui/outline.png: white outline on transparent, as Kunos tracks have. */
export async function outlineImage(track, size = 512) {
  const L = mapLayout(track.outline, size, 24);
  const c = document.createElement('canvas');
  c.width = size;
  c.height = size;
  const ctx = c.getContext('2d');
  const ox = (size - L.width) / 2, oy = (size - L.height) / 2;
  const toPx = (x, z) => [ox + (x + L.xOffset) / L.scale, oy + (z + L.zOffset) / L.scale];
  drawLines(ctx, track.outline, toPx, 6, '#ffffff');
  const g = track.spawns?.grid?.[0];
  if (g) {
    const [px, py] = toPx(g[12], g[14]);
    ctx.fillStyle = '#e5484d';
    ctx.beginPath();
    ctx.arc(px, py, 9, 0, Math.PI * 2);
    ctx.fill();
  }
  return toPng(c);
}
