// Mesh accumulation. Geometry is grouped by (material, surface, chunk) and split so
// that no mesh exceeds the KN5 limit of 65536 vertices (indices are 16-bit).

const MAX_VERTS = 60000;

export class MeshBuilder {
  constructor() {
    this.pos = [];
    this.uv = [];
    this.nrm = null; // optional explicit normals
    this.idx = [];
  }

  get vertexCount() {
    return this.pos.length / 3;
  }

  vertex(x, y, z, u, v, n) {
    this.pos.push(x, y, z);
    this.uv.push(u, v);
    if (n) {
      if (!this.nrm) this.nrm = [];
      this.nrm.push(n[0], n[1], n[2]);
    }
    return this.pos.length / 3 - 1;
  }

  tri(a, b, c) {
    this.idx.push(a, b, c);
  }

  finish() {
    const positions = new Float32Array(this.pos);
    const uvs = new Float32Array(this.uv);
    const indices = new Uint16Array(this.idx);
    const normals = this.nrm ? new Float32Array(this.nrm) : computeNormals(positions, indices);
    return { positions, normals, uvs, indices };
  }
}

export function computeNormals(positions, indices) {
  const n = new Float32Array(positions.length);
  for (let i = 0; i < indices.length; i += 3) {
    const a = indices[i] * 3, b = indices[i + 1] * 3, c = indices[i + 2] * 3;
    const ux = positions[b] - positions[a], uy = positions[b + 1] - positions[a + 1], uz = positions[b + 2] - positions[a + 2];
    const vx = positions[c] - positions[a], vy = positions[c + 1] - positions[a + 1], vz = positions[c + 2] - positions[a + 2];
    const nx = uy * vz - uz * vy, ny = uz * vx - ux * vz, nz = ux * vy - uy * vx;
    for (const k of [a, b, c]) {
      n[k] += nx;
      n[k + 1] += ny;
      n[k + 2] += nz;
    }
  }
  for (let i = 0; i < n.length; i += 3) {
    const l = Math.hypot(n[i], n[i + 1], n[i + 2]) || 1;
    n[i] /= l;
    n[i + 1] /= l;
    n[i + 2] /= l;
    if (l === 1 && n[i] === 0 && n[i + 1] === 0 && n[i + 2] === 0) n[i + 1] = 1;
  }
  return n;
}

/**
 * A collection of meshes keyed by material + physics surface + spatial chunk.
 * `surface` is an Assetto Corsa surface key (e.g. "ROAD", "GRASS", "WALL") or null for
 * purely visual geometry. Chunks ending in "#hidden" are physics only: never drawn.
 */
export class MeshSet {
  constructor() {
    this.groups = new Map();
    this.done = [];
  }

  get(material, surface, chunk = '', opts = {}) {
    const key = material + '|' + (surface || '') + '|' + chunk;
    let g = this.groups.get(key);
    if (!g) {
      g = { material, surface, chunk, opts, builder: new MeshBuilder() };
      this.groups.set(key, g);
    }
    return g.builder;
  }

  /** Call before adding `n` more vertices to a group so it can roll over to a new mesh. */
  reserve(material, surface, chunk, n, opts) {
    const b = this.get(material, surface, chunk, opts);
    if (b.vertexCount + n > MAX_VERTS) {
      const key = material + '|' + (surface || '') + '|' + chunk;
      const g = this.groups.get(key);
      this.done.push({ ...g, builder: g.builder });
      g.builder = new MeshBuilder();
      return g.builder;
    }
    return b;
  }

  /** Finished meshes: [{material, surface, chunk, opts, positions, normals, uvs, indices}]. */
  finish() {
    const out = [];
    for (const g of [...this.done, ...this.groups.values()]) {
      if (g.builder.idx.length === 0) continue;
      out.push({ material: g.material, surface: g.surface, chunk: g.chunk, hidden: g.chunk.endsWith('#hidden'), opts: g.opts, ...g.builder.finish() });
    }
    return out;
  }
}
