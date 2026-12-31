// Packs every game model into public/models/models.bin (read by src/core/models.js):
//   node models.mjs <glTF models dir> <baked trees dir> <meshoptimizer dir> <out file> [report]
import { readFileSync, writeFileSync, mkdirSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { CARS, LAY, carMesh } from './cars.js';
import { streetModels } from './street.js';
const [, , SRC, TREES, MESHOPT, OUT] = process.argv, here = dirname(fileURLToPath(import.meta.url));
const { MeshoptSimplifier: MS } = await import(pathToFileURL(join(MESHOPT, 'meshopt_simplifier.js')).href); await MS.ready;
const T = await import('three');
const models = {};
/** Merge the wanted nodes of a glTF into one triangle list, world space. */
function readGltf(name, want) {
  const dir = join(SRC, name), g = JSON.parse(readFileSync(join(dir, name + '.gltf'))), bufs = g.buffers.map((b) => readFileSync(join(dir, b.uri))), M = { P: [], N: [], U: [], I: [] }, re = want && new RegExp(want);
  const acc = (i) => { const a = g.accessors[i], v = g.bufferViews[a.bufferView], n = { SCALAR: 1, VEC2: 2, VEC3: 3, VEC4: 4 }[a.type], C = { 5126: [Float32Array, 4], 5123: [Uint16Array, 2], 5125: [Uint32Array, 4], 5121: [Uint8Array, 1] }[a.componentType], b = bufs[v.buffer], out = new C[0](a.count * n), st = v.byteStride || n * C[1], dv = new DataView(b.buffer, b.byteOffset + (v.byteOffset || 0) + (a.byteOffset || 0)); for (let k = 0; k < a.count; k++) for (let j = 0; j < n; j++) { const o = k * st + j * C[1]; out[k * n + j] = C[1] === 1 ? dv.getUint8(o) : C[1] === 2 ? dv.getUint16(o, true) : a.componentType === 5126 ? dv.getFloat32(o, true) : dv.getUint32(o, true); } return out; };
  const walk = (i, parent) => { const n = g.nodes[i], m = new T.Matrix4(); if (n.matrix) m.fromArray(n.matrix); else m.compose(new T.Vector3(...(n.translation || [0, 0, 0])), new T.Quaternion(...(n.rotation || [0, 0, 0, 1])), new T.Vector3(...(n.scale || [1, 1, 1]))); m.premultiply(parent);
    if (n.mesh !== undefined && (!re || re.test(n.name))) for (const p of g.meshes[n.mesh].primitives) { const pos = acc(p.attributes.POSITION), nr = acc(p.attributes.NORMAL), uv = acc(p.attributes.TEXCOORD_0), ix = acc(p.indices), b = M.P.length / 3, nm = new T.Matrix3().getNormalMatrix(m), v = new T.Vector3(); for (let k = 0; k < pos.length / 3; k++) { v.fromArray(pos, k * 3).applyMatrix4(m); M.P.push(v.x, v.y, v.z); v.fromArray(nr, k * 3).applyMatrix3(nm).normalize(); M.N.push(v.x, v.y, v.z); M.U.push(uv[k * 2], 1 - uv[k * 2 + 1]); } for (const k of ix) M.I.push(k + b); }
    for (const c of n.children || []) walk(c, m); };
  for (const r of g.scenes[g.scene || 0].nodes) walk(r, new T.Matrix4()); return M;
}
function simplify(M, tris) {
  const P = new Float32Array(M.P); let [res, err] = MS.simplifyWithAttributes(new Uint32Array(M.I), P, 3, new Float32Array(M.U), 2, [0.25, 0.25], null, tris * 3, 0.15, ['Prune']);
  if (res.length > tris * 3 * 1.35) [res, err] = MS.simplify(new Uint32Array(M.I), P, 3, tris * 3, 0.5, ['Permissive', 'Prune']);
  const o = { P: [], N: [], U: [], I: [] }, map = new Map(); for (const i of res) { if (!map.has(i)) { map.set(i, map.size); o.P.push(...M.P.slice(i * 3, i * 3 + 3)); o.N.push(...M.N.slice(i * 3, i * 3 + 3)); o.U.push(...M.U.slice(i * 2, i * 2 + 2)); } o.I.push(map.get(i)); } return [o, err];
}
for (const [name, c] of Object.entries(JSON.parse(readFileSync(join(here, 'models.json'))))) {
  const full = readGltf(c.src, c.nodes), [M, err] = simplify(full, c.tris), lo = [1e9, 1e9, 1e9], hi = [-1e9, -1e9, -1e9]; for (let i = 0; i < M.P.length; i++) { lo[i % 3] = Math.min(lo[i % 3], M.P[i]); hi[i % 3] = Math.max(hi[i % 3], M.P[i]); }
  const k = c.unit ? 1 / Math.max(hi[0] - lo[0], hi[2] - lo[2]) : c.scale || 1, turn = hi[2] - lo[2] > hi[0] - lo[0] && !c.unit; // long side along X
  for (let i = 0; i < M.P.length; i += 3) { let x = (M.P[i] - (lo[0] + hi[0]) / 2) * k, y = (M.P[i + 1] - lo[1]) * k, z = (M.P[i + 2] - (lo[2] + hi[2]) / 2) * k, nx = M.N[i], nz = M.N[i + 2]; if (turn) { [x, z] = [z, -x]; [nx, nz] = [nz, -nx]; } M.P.splice(i, 3, x, y, z); M.N[i] = nx; M.N[i + 2] = nz; }
  models[name] = { ['prop_' + name]: M }; console.log(name, full.I.length / 3, '->', M.I.length / 3, 'err', err.toFixed(3), 'size', hi.map((v, i) => ((v - lo[i]) * k).toFixed(2)).join(' x '));
}
for (const [name, c] of Object.entries(CARS)) c.colors.forEach((_, i) => { const all = carMesh(c), dark = (k) => all.U[k * 2] === LAY.dark[0] && all.U[k * 2 + 1] === LAY.dark[1], pick = (want) => { const o = { P: [], N: [], U: [], I: [] }, ids = new Map(); for (const k of all.I) { if (dark(k) !== want) continue; if (!ids.has(k)) { ids.set(k, ids.size); o.P.push(...all.P.slice(k * 3, k * 3 + 3)); o.N.push(...all.N.slice(k * 3, k * 3 + 3)); o.U.push(...all.U.slice(k * 2, k * 2 + 2)); } o.I.push(ids.get(k)); } return o; }, M = pick(false), under = pick(true);
  // The floor and the wheel wells are matt black, so they don't mirror the sky.
  under.U = under.U.map((_, j) => (j & 1 ? 1 - 64 / 1024 : 448 / 1024)); M.U = M.U.map((v, j) => (j & 1 ? 1 - (v + (i >> 1) * 1024) / 2048 : (v + (i & 1) * 1024) / 2048)); models[`car_${name}_${i}`] = { ['car_' + name]: M, street: under }; });
for (const [name, parts] of Object.entries(streetModels())) { models[name] = {}; for (const [mat, m] of Object.entries(parts)) models[name][mat] = { P: m.P, N: m.N, I: m.I, U: m.U.map((v, j) => (j & 1 ? 1 - v / 1024 : v / 1024)) }; }
for (const n of Object.keys(JSON.parse(readFileSync(join(here, 'trees.json'))))) { const t = JSON.parse(readFileSync(join(TREES, n + '.json'))); models[n] = { ['leaf_' + n]: t.parts.leaves }; if (t.parts.trunk) models[n]['bark_' + n] = t.parts.trunk; }
// --- file: "RDM1", header length, JSON header, then 16-bit data (positions and uvs scaled per part).
const head = {}, chunks = []; let at = 0; const add = (a) => { const b = Buffer.from(a.buffer, a.byteOffset, a.byteLength), pad = (4 - (b.length % 4)) % 4, o = at; chunks.push(b, Buffer.alloc(pad)); at += b.length + pad; return o; };
let verts = 0; for (const [n, parts] of Object.entries(models)) head[n] = Object.entries(parts).map(([material, M]) => { const max = (a) => a.reduce((s, v) => Math.max(s, Math.abs(v)), 1e-6), ps = max(M.P) / 32767, us = max(M.U) / 32767; verts += M.P.length / 3; return { material, v: M.P.length / 3, i: M.I.length, ps, us, at: [add(Int16Array.from(M.P, (v) => Math.round(v / ps))), add(Int8Array.from(M.N, (v) => Math.round(v * 127))), add(Int16Array.from(M.U, (v) => Math.round(v / us))), add(Uint16Array.from(M.I))] }; });
const js = Buffer.from(JSON.stringify(head)), pad = Buffer.alloc((4 - (js.length % 4)) % 4, 32), h = Buffer.alloc(8); h.write('RDM1'); h.writeUInt32LE(js.length + pad.length, 4); mkdirSync(dirname(OUT), { recursive: true }); writeFileSync(OUT, Buffer.concat([h, js, pad, ...chunks])); console.log(Object.keys(models).length, 'models', verts, 'vertices', ((at + js.length) / 1e6).toFixed(2), 'MB');
