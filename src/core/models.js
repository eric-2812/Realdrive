// The 3D model library (public/models/models.bin, made by tools/bake/models.mjs):
// trees, cars, street furniture, rocks. Each model is one or more parts, one per
// material, standing on the origin with +Y up, in metres (trees: 1 = their height).

/** @returns {Object<string, Array<{material, P, N, U, I}>>} */
export function parseModels(buffer) {
  const v = new DataView(buffer), n = v.getUint32(4, true);
  if (v.getUint32(0, true) !== 0x314d4452) throw new Error('models.bin: unknown format');
  const head = JSON.parse(new TextDecoder().decode(new Uint8Array(buffer, 8, n))), base = 8 + n, out = {};
  for (const [name, parts] of Object.entries(head)) {
    out[name] = parts.map((p) => ({
      material: p.material,
      P: Float32Array.from(new Int16Array(buffer, base + p.at[0], p.v * 3), (x) => x * p.ps),
      N: Float32Array.from(new Int8Array(buffer, base + p.at[1], p.v * 3), (x) => x / 127),
      U: Float32Array.from(new Int16Array(buffer, base + p.at[2], p.v * 2), (x) => x * p.us),
      I: new Uint16Array(buffer.slice(base + p.at[3], base + p.at[3] + p.i * 2)),
    }));
  }
  return out;
}

/**
 * Add a copy of a model. `angle` turns it so its +Z looks along (sin a, cos a);
 * `up` (unit vector) leans it, for cars on a slope; scale is a number or [x, y, z].
 */
export function stampModel(meshes, parts, chunk, x, y, z, angle = 0, scale = 1, up = null) {
  const [sx, sy, sz] = typeof scale === 'number' ? [scale, scale, scale] : scale;
  // Axes of the model in the world: r = its X, u = its Y, f = its Z.
  let f = [Math.sin(angle), 0, Math.cos(angle)], u = [0, 1, 0], r = [f[2], 0, -f[0]];
  if (up) {
    u = up;
    const d = f[0] * u[0] + f[2] * u[2];
    f = [f[0] - u[0] * d, -u[1] * d, f[2] - u[2] * d];
    const l = Math.hypot(...f) || 1;
    f = f.map((c) => c / l);
    r = [u[1] * f[2] - u[2] * f[1], u[2] * f[0] - u[0] * f[2], u[0] * f[1] - u[1] * f[0]];
  }
  let tris = 0;
  for (const { material, P, N, U, I } of parts) {
    const n = P.length / 3, b = meshes.reserve(material, null, chunk, n), first = b.vertexCount;
    b.nrm ??= [];
    for (let i = 0; i < n; i++) {
      const px = P[i * 3] * sx, py = P[i * 3 + 1] * sy, pz = P[i * 3 + 2] * sz;
      let nx = N[i * 3] / sx, ny = N[i * 3 + 1] / sy, nz = N[i * 3 + 2] / sz;
      const l = Math.hypot(nx, ny, nz) || 1;
      nx /= l; ny /= l; nz /= l;
      b.pos.push(x + r[0] * px + u[0] * py + f[0] * pz, y + r[1] * px + u[1] * py + f[1] * pz, z + r[2] * px + u[2] * py + f[2] * pz);
      b.nrm.push(r[0] * nx + u[0] * ny + f[0] * nz, r[1] * nx + u[1] * ny + f[1] * nz, r[2] * nx + u[2] * ny + f[2] * nz);
      b.uv.push(U[i * 2], U[i * 2 + 1]);
    }
    for (let i = 0; i < I.length; i++) b.idx.push(first + I[i]);
    tris += I.length / 3;
  }
  return tris;
}
