// Writer (and a small reader, for tests) for Assetto Corsa's KN5 model format, version 5.
//
// Layout, little endian:
//   "sc6969"  u32 version
//   i32 textureCount   { i32 active, str name, u32 size, bytes (PNG or DDS) }
//   i32 materialCount  { str name, str shader, u8 blendMode, u8 alphaTested, i32 depthMode,
//                        u32 propCount { str name, f32 a, f32[2] b, f32[3] c, f32[4] d },
//                        u32 samplerCount { str name, u32 slot, str texture } }
//   node (recursive)
//     u32 class (1 = node, 2 = mesh), str name, u32 childCount, u8 active
//     node: f32[16] row-major matrix, then children
//     mesh: u8 castShadows, u8 visible, u8 transparent,
//           u32 vertexCount { f32[3] pos, f32[3] normal, f32[2] uv, f32[3] tangent },
//           u32 indexCount { u16 }, u32 material, u32 layer, f32 lodIn, f32 lodOut,
//           f32[3] sphereCentre, f32 sphereRadius, u8 renderable
//   strings are u32 byte length + UTF-8 bytes.
//
// Coordinates are right-handed, Y up (the same as three.js); front faces are
// counter-clockwise. UV v is stored as 1 - v (DirectX convention: v = 0 is the top row).

const enc = new TextEncoder();

class Writer {
  constructor(size = 1 << 20) {
    this.buf = new ArrayBuffer(size);
    this.view = new DataView(this.buf);
    this.u8 = new Uint8Array(this.buf);
    this.pos = 0;
  }
  ensure(n) {
    if (this.pos + n <= this.buf.byteLength) return;
    let size = this.buf.byteLength * 2;
    while (size < this.pos + n) size *= 2;
    const nb = new ArrayBuffer(size);
    new Uint8Array(nb).set(this.u8.subarray(0, this.pos));
    this.buf = nb;
    this.view = new DataView(nb);
    this.u8 = new Uint8Array(nb);
  }
  bytes(b) { this.ensure(b.length); this.u8.set(b, this.pos); this.pos += b.length; }
  u8v(v) { this.ensure(1); this.view.setUint8(this.pos, v); this.pos += 1; }
  u16(v) { this.ensure(2); this.view.setUint16(this.pos, v, true); this.pos += 2; }
  u32(v) { this.ensure(4); this.view.setUint32(this.pos, v, true); this.pos += 4; }
  i32(v) { this.ensure(4); this.view.setInt32(this.pos, v, true); this.pos += 4; }
  f32(v) { this.ensure(4); this.view.setFloat32(this.pos, v, true); this.pos += 4; }
  str(s) { const b = enc.encode(s); this.u32(b.length); this.bytes(b); }
  result() { return this.u8.slice(0, this.pos); }
}

export const IDENTITY = [1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1];

/**
 * @param {object} model
 *   textures: [{name, data: Uint8Array}]
 *   materials: [{name, shader, blendMode?, alphaTested?, depthMode?, properties: [{name, a?, b?, c?, d?}],
 *                samplers: [{name, slot, texture}]}]
 *   root: node tree. Node: {name, matrix?, children}. Mesh: {name, mesh: {positions, normals, uvs,
 *         indices}, material (index), castShadows?, visible?, transparent?, renderable?, layer?,
 *         lodIn?, lodOut?}
 * @returns {Uint8Array}
 */
export function writeKn5(model) {
  let size = 1024;
  for (const t of model.textures) size += t.data.length + 64;
  const w = new Writer(size + estimateNodes(model.root));
  w.bytes(enc.encode('sc6969'));
  w.u32(5);

  w.i32(model.textures.length);
  for (const t of model.textures) {
    w.i32(1);
    w.str(t.name);
    w.u32(t.data.length);
    w.bytes(t.data);
  }

  w.i32(model.materials.length);
  for (const m of model.materials) {
    w.str(m.name);
    w.str(m.shader || 'ksPerPixel');
    w.u8v(m.blendMode || 0);
    w.u8v(m.alphaTested ? 1 : 0);
    w.i32(m.depthMode || 0);
    const props = m.properties || [];
    w.u32(props.length);
    for (const p of props) {
      w.str(p.name);
      w.f32(p.a || 0);
      for (let i = 0; i < 2; i++) w.f32(p.b?.[i] || 0);
      for (let i = 0; i < 3; i++) w.f32(p.c?.[i] || 0);
      for (let i = 0; i < 4; i++) w.f32(p.d?.[i] || 0);
    }
    const samplers = m.samplers || [];
    w.u32(samplers.length);
    for (const s of samplers) {
      w.str(s.name);
      w.u32(s.slot);
      w.str(s.texture);
    }
  }

  writeNode(w, model.root);
  return w.result();
}

function estimateNodes(node) {
  if (node.mesh) return 200 + node.mesh.positions.length * 15 + node.mesh.indices.length * 2;
  return 200 + (node.children || []).reduce((s, c) => s + estimateNodes(c), 0);
}

function writeNode(w, node) {
  if (node.mesh) {
    const { positions, normals, uvs, indices } = node.mesh;
    const vc = positions.length / 3;
    if (vc > 65536) throw new Error(`Mesh ${node.name} has ${vc} vertices (max 65536)`);
    w.u32(2);
    w.str(node.name);
    w.u32(0);
    w.u8v(1);
    w.u8v(node.castShadows === false ? 0 : 1);
    w.u8v(node.visible === false ? 0 : 1);
    w.u8v(node.transparent ? 1 : 0);
    w.u32(vc);
    const tangents = computeTangents(positions, uvs, indices);
    let minX = Infinity, minY = Infinity, minZ = Infinity, maxX = -Infinity, maxY = -Infinity, maxZ = -Infinity;
    w.ensure(vc * 44);
    for (let i = 0; i < vc; i++) {
      const x = positions[i * 3], y = positions[i * 3 + 1], z = positions[i * 3 + 2];
      if (x < minX) minX = x; if (x > maxX) maxX = x;
      if (y < minY) minY = y; if (y > maxY) maxY = y;
      if (z < minZ) minZ = z; if (z > maxZ) maxZ = z;
      w.f32(x); w.f32(y); w.f32(z);
      w.f32(normals[i * 3]); w.f32(normals[i * 3 + 1]); w.f32(normals[i * 3 + 2]);
      w.f32(uvs[i * 2]); w.f32(1 - uvs[i * 2 + 1]);
      w.f32(tangents[i * 3]); w.f32(tangents[i * 3 + 1]); w.f32(tangents[i * 3 + 2]);
    }
    w.u32(indices.length);
    w.ensure(indices.length * 2);
    for (let i = 0; i < indices.length; i++) w.u16(indices[i]);
    w.u32(node.material);
    w.u32(node.layer || 0);
    w.f32(node.lodIn || 0);
    w.f32(node.lodOut || 0);
    const cx = (minX + maxX) / 2, cy = (minY + maxY) / 2, cz = (minZ + maxZ) / 2;
    w.f32(cx); w.f32(cy); w.f32(cz);
    w.f32(Math.hypot(maxX - minX, maxY - minY, maxZ - minZ) / 2);
    w.u8v(node.renderable === false ? 0 : 1);
    return;
  }
  const children = node.children || [];
  w.u32(1);
  w.str(node.name);
  w.u32(children.length);
  w.u8v(1);
  const m = node.matrix || IDENTITY;
  for (let i = 0; i < 16; i++) w.f32(m[i]);
  for (const c of children) writeNode(w, c);
}

/** Per-vertex tangent along +U; falls back to +X. */
function computeTangents(positions, uvs, indices) {
  const t = new Float32Array(positions.length);
  for (let i = 0; i < indices.length; i += 3) {
    const a = indices[i], b = indices[i + 1], c = indices[i + 2];
    const e1x = positions[b * 3] - positions[a * 3], e1y = positions[b * 3 + 1] - positions[a * 3 + 1], e1z = positions[b * 3 + 2] - positions[a * 3 + 2];
    const e2x = positions[c * 3] - positions[a * 3], e2y = positions[c * 3 + 1] - positions[a * 3 + 1], e2z = positions[c * 3 + 2] - positions[a * 3 + 2];
    const du1 = uvs[b * 2] - uvs[a * 2], dv1 = uvs[b * 2 + 1] - uvs[a * 2 + 1];
    const du2 = uvs[c * 2] - uvs[a * 2], dv2 = uvs[c * 2 + 1] - uvs[a * 2 + 1];
    const det = du1 * dv2 - du2 * dv1;
    if (Math.abs(det) < 1e-12) continue;
    const r = 1 / det;
    const tx = (e1x * dv2 - e2x * dv1) * r, ty = (e1y * dv2 - e2y * dv1) * r, tz = (e1z * dv2 - e2z * dv1) * r;
    for (const k of [a, b, c]) {
      t[k * 3] += tx; t[k * 3 + 1] += ty; t[k * 3 + 2] += tz;
    }
  }
  for (let i = 0; i < t.length; i += 3) {
    const l = Math.hypot(t[i], t[i + 1], t[i + 2]);
    if (l > 1e-9) { t[i] /= l; t[i + 1] /= l; t[i + 2] /= l; }
    else { t[i] = 1; t[i + 1] = 0; t[i + 2] = 0; }
  }
  return t;
}

// -----------------------------------------------------------------------------------
// Reader (used by tests to check that what we write parses back).

const dec = new TextDecoder();

export function readKn5(bytes) {
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  let p = 0;
  const u8 = () => view.getUint8(p++);
  const u16 = () => { const v = view.getUint16(p, true); p += 2; return v; };
  const u32 = () => { const v = view.getUint32(p, true); p += 4; return v; };
  const i32 = () => { const v = view.getInt32(p, true); p += 4; return v; };
  const f32 = () => { const v = view.getFloat32(p, true); p += 4; return v; };
  const str = () => { const n = u32(); const s = dec.decode(bytes.subarray(p, p + n)); p += n; return s; };

  const magic = dec.decode(bytes.subarray(0, 6));
  p = 6;
  if (magic !== 'sc6969') throw new Error('Not a KN5 file');
  const version = u32();
  if (version > 5) u32();
  const textures = [];
  for (let n = i32(), i = 0; i < n; i++) {
    i32();
    const name = str();
    const size = u32();
    textures.push({ name, data: bytes.subarray(p, p + size) });
    p += size;
  }
  const materials = [];
  for (let n = i32(), i = 0; i < n; i++) {
    const m = { name: str(), shader: str(), blendMode: u8(), alphaTested: !!u8(), depthMode: i32(), properties: [], samplers: [] };
    for (let k = u32(), j = 0; j < k; j++) {
      m.properties.push({ name: str(), a: f32(), b: [f32(), f32()], c: [f32(), f32(), f32()], d: [f32(), f32(), f32(), f32()] });
    }
    for (let k = u32(), j = 0; j < k; j++) m.samplers.push({ name: str(), slot: u32(), texture: str() });
    materials.push(m);
  }
  const readNode = () => {
    const cls = u32();
    const name = str();
    const childCount = u32();
    u8();
    if (cls === 1) {
      const matrix = [];
      for (let i = 0; i < 16; i++) matrix.push(f32());
      const children = [];
      for (let i = 0; i < childCount; i++) children.push(readNode());
      return { name, matrix, children };
    }
    if (cls !== 2) throw new Error('Unsupported node class ' + cls);
    const castShadows = !!u8(), visible = !!u8(), transparent = !!u8();
    const vc = u32();
    const positions = new Float32Array(vc * 3), normals = new Float32Array(vc * 3), uvs = new Float32Array(vc * 2);
    for (let i = 0; i < vc; i++) {
      positions[i * 3] = f32(); positions[i * 3 + 1] = f32(); positions[i * 3 + 2] = f32();
      normals[i * 3] = f32(); normals[i * 3 + 1] = f32(); normals[i * 3 + 2] = f32();
      uvs[i * 2] = f32(); uvs[i * 2 + 1] = 1 - f32();
      f32(); f32(); f32();
    }
    const ic = u32();
    const indices = new Uint16Array(ic);
    for (let i = 0; i < ic; i++) indices[i] = u16();
    const material = u32(), layer = u32(), lodIn = f32(), lodOut = f32();
    const sphere = [f32(), f32(), f32(), f32()];
    const renderable = !!u8();
    return { name, mesh: { positions, normals, uvs, indices }, material, layer, lodIn, lodOut, sphere, castShadows, visible, transparent, renderable };
  };
  const root = readNode();
  if (p !== bytes.length) throw new Error(`Trailing bytes: read ${p} of ${bytes.length}`);
  return { version, textures, materials, root };
}
