// Parked cars, modelled by code: a body lofted from cross-sections (with real wheel
// arches), wheels and mirrors. The same numbers drive the geometry and the painted
// texture, so doors, windows and lights always line up. +Z is the front, metres.

export const CARS = {
  hatch: { L: 4.06, W: 1.77, wheel: 0.315, axles: [1.27, -1.29], floor: 0.2,
    top: [[2.03, 0.64], [1.97, 0.74], [1.75, 0.83], [1.02, 0.965], [0.16, 1.4], [-0.35, 1.455], [-1.0, 1.44], [-1.62, 1.36], [-1.93, 1.0], [-2.0, 0.9], [-2.03, 0.72]],
    belt: [[2.03, 0.6], [1.75, 0.78], [1.02, 0.9], [-0.5, 0.94], [-1.6, 1.0], [-2.03, 0.86]],
    glass: { ws: [1.0, 0.17], rw: [-1.63, -1.92], side: [0.86, -1.52], pillars: [-0.36], doors: [0.86, -0.36, -1.18] }, colors: ['#e9eae8', '#a3161c', '#2b4f86', '#6b6f73'] },
  suv: { L: 4.42, W: 1.85, wheel: 0.35, axles: [1.36, -1.32], floor: 0.26, cladding: true,
    top: [[2.21, 0.74], [2.15, 0.9], [1.9, 1.0], [1.1, 1.1], [0.36, 1.55], [-0.25, 1.635], [-1.2, 1.615], [-1.83, 1.53], [-2.1, 1.14], [-2.18, 1.0], [-2.21, 0.8]],
    belt: [[2.21, 0.72], [1.9, 0.92], [1.1, 1.03], [-0.5, 1.07], [-1.7, 1.13], [-2.21, 0.96]],
    glass: { ws: [1.08, 0.37], rw: [-1.84, -2.09], side: [0.96, -1.74], pillars: [-0.28, -1.22], doors: [0.96, -0.28, -1.2] }, colors: ['#dfe1e0', '#17191c', '#9aa0a4', '#23385a'] },
  sedan: { L: 4.68, W: 1.82, wheel: 0.33, axles: [1.42, -1.4], floor: 0.19,
    top: [[2.34, 0.62], [2.27, 0.72], [2.0, 0.81], [1.1, 0.94], [0.22, 1.37], [-0.4, 1.43], [-0.95, 1.395], [-1.68, 1.05], [-1.95, 1.03], [-2.27, 1.0], [-2.34, 0.76]],
    belt: [[2.34, 0.58], [2.0, 0.76], [1.1, 0.87], [-0.5, 0.92], [-1.6, 0.97], [-2.34, 0.88]],
    glass: { ws: [1.08, 0.23], rw: [-0.97, -1.66], side: [0.94, -1.36], pillars: [-0.3], doors: [0.94, -0.3, -1.2] }, colors: ['#1b1d21', '#b4b8ba', '#ecece9', '#4a4f55'] },
  van: { L: 4.5, W: 1.85, wheel: 0.325, axles: [1.45, -1.33], floor: 0.2, boxy: true, plastic: true,
    top: [[2.25, 0.72], [2.18, 0.88], [1.95, 0.98], [1.42, 1.12], [0.72, 1.7], [0.2, 1.81], [-1.0, 1.83], [-2.0, 1.8], [-2.17, 1.7], [-2.23, 1.0], [-2.25, 0.8]],
    belt: [[2.25, 0.68], [1.95, 0.9], [1.42, 1.02], [0, 1.07], [-2.25, 1.07]],
    glass: { ws: [1.4, 0.74], rw: null, side: [1.24, 0.02], pillars: [], doors: [1.24, 0.02], slide: [-0.1, -1.15] }, colors: ['#eceded', '#e4e6e5', '#c9cccc', '#d9dad6'] },
};
const lerp = (t, a, b) => a + (b - a) * t, clamp = (v, a, b) => Math.max(a, Math.min(b, v));
/** Smooth curve through [z, value] points (z descending). */
function curve(pts, z) {
  if (z >= pts[0][0]) return pts[0][1];
  for (let i = 1; i < pts.length; i++) if (z >= pts[i][0]) {
    const [z0, v0] = pts[i - 1], [z1, v1] = pts[i], t = (z0 - z) / (z0 - z1), a = pts[i - 2] || pts[i - 1], b = pts[i + 1] || pts[i];
    const h = z1 - z0, lim = (m) => { const s = (v1 - v0) / h; return s === 0 || m * s < 0 ? 0 : Math.abs(m) > 2.5 * Math.abs(s) ? 2.5 * s : m; };
    const m0 = lim((v1 - a[1]) / ((z1 - a[0]) || 1)) * h, m1 = lim((b[1] - v0) / ((b[0] - z0) || 1)) * h, t2 = t * t, t3 = t2 * t;
    return (2 * t3 - 3 * t2 + 1) * v0 + (t3 - 2 * t2 + t) * m0 + (-2 * t3 + 3 * t2) * v1 + (t3 - t2) * m1;
  }
  return pts.at(-1)[1];
}
export const beltAt = (c, z) => curve(c.belt, z);
/** How much of the greenhouse there is at z: 0 on the bonnet, 1 under the roof. */
export const cabin = (c, z) => { const [a, b] = c.glass.ws, r = c.glass.rw; return clamp((a - z) / (a - b), 0, 1) * (r ? clamp((z - r[1]) / (r[0] - r[1]), 0, 1) : clamp((z + c.L / 2 - 0.02) / 0.2, 0, 1)); };
const ARCH = 1.17; // arch radius / wheel radius

/** Half cross-section at z, bottom to top: [x, y] x 9. */
export function section(c, z) {
  const h = c.L / 2, W = c.W / 2, top = curve(c.top, z), belt = Math.min(beltAt(c, z), top - 0.03), k = cabin(c, z);
  // Plan view: rounded nose and tail.
  const e = (h - Math.abs(z)) / (z > 0 ? 0.62 : c.boxy ? 0.22 : 0.45), plan = e >= 1 ? 1 : lerp(Math.sqrt(1 - (1 - e) ** 2), z > 0 ? 0.74 : 0.82, 1);
  const w = W * plan;
  let low = c.floor + 0.05 * clamp((Math.abs(z) - h + 0.3) / 0.3, 0, 1), arch = 0;
  for (const a of c.axles) { const r = c.wheel * ARCH, d = Math.abs(z - a); if (d < r + 1e-6) arch = Math.max(arch, c.wheel + Math.sqrt(Math.max(0, r * r - d * d))); }
  const y0 = Math.max(low, arch), y1 = y0 + 0.07, y2 = Math.max(y1 + 0.03, lerp(0.42, c.floor, belt)), y3 = Math.max(y2 + 0.03, belt - 0.13);
  const roofW = lerp(k, w - 0.1, W * (c.boxy ? 0.86 : 0.7)), edge = lerp(k, belt + (top - belt) * 0.45, top - (c.boxy ? 0.1 : 0.085));
  return [[w - 0.03, y0], [w - 0.006, y1], [w, y2], [w - 0.012, y3], [w - 0.055, belt], [roofW, edge], [roofW - 0.075 - 0.05 * (1 - k), lerp(k, top - (top - belt) * 0.22, top - 0.032)], [roofW * 0.5, top - 0.006], [0, top]];
}
/** Texture layout of one colour (1024 px square): side, top, then front, rear and wheel. */
export const LAY = { side: [4, 4, 1016, 384], top: [4, 396, 1016, 276], front: [4, 680, 396, 336], rear: [404, 680, 396, 336], wheel: [808, 680, 210, 210], dark: [900, 960] };
export function layout(c) {
  const sx = LAY.side[2] / (c.L + 0.1), ty = LAY.top[3] / (c.W + 0.06), fx = LAY.front[2] / (c.W + 0.08);
  return { sx, side: (z, y) => [LAY.side[0] + (c.L / 2 + 0.05 - z) * sx, LAY.side[1] + LAY.side[3] - (y - 0.12) * (LAY.side[3] / 1.76)], top: (z, x) => [LAY.top[0] + (c.L / 2 + 0.05 - z) * sx, LAY.top[1] + LAY.top[3] / 2 + x * ty], sy: LAY.side[3] / 1.76, ty, fx,
    front: (x, y) => [LAY.front[0] + LAY.front[2] / 2 + x * fx, LAY.front[1] + LAY.front[3] - (y - 0.12) * (LAY.front[3] / 1.76)], rear: (x, y) => [LAY.rear[0] + LAY.rear[2] / 2 - x * fx, LAY.rear[1] + LAY.rear[3] - (y - 0.12) * (LAY.rear[3] / 1.76)] };
}

/** Geometry of one car: {P, N, U, I}; U in pixels of a 1024 px tile (top-down). */
export function carMesh(c) {
  const h = c.L / 2, zs = new Set(); const l = layout(c);
  const n = 17; for (let i = 0; i <= n; i++) zs.add(h - (c.L * i) / n);
  for (const a of c.axles) { const r = c.wheel * ARCH; for (const k of [1, 0.985, 0.82, 0.45, 0]) { zs.add(a + r * k); zs.add(a - r * k); } for (const z of [...zs]) if (Math.abs(Math.abs(z - a) - r) < 0.06 && Math.abs(z - a) !== r && Math.abs(Math.abs(z - a) - r * 0.985) > 1e-6) zs.delete(z); }
  for (const g of [c.glass.ws, c.glass.rw].filter(Boolean).flat()) zs.add(g);
  zs.add(h - 0.03); zs.add(h - 0.1); zs.add(-h + 0.03); zs.add(-h + 0.09);
  const Z = [...zs].sort((a, b) => b - a).filter((z, i, a) => !i || a[i - 1] - z > 0.012);
  const pos = [], nrm = [], grid = Z.map((z) => { const s = section(c, z), ring = []; for (let k = 0; k < 9; k++) ring.push([s[k][0], s[k][1], z]); for (let k = 7; k >= 0; k--) ring.push([-s[k][0], s[k][1], z]); return ring.map((p) => pos.push(p) - 1); });
  const quads = []; for (let i = 1; i < grid.length; i++) for (let k = 0; k < 16; k++) quads.push([grid[i - 1][k], grid[i - 1][k + 1], grid[i][k + 1], grid[i][k]]);
  // Nose and tail panels.
  const caps = []; for (const [g, s] of [[grid[0], 1], [grid.at(-1), -1]]) for (let k = 0; k < 8; k++) { const q = [g[k], g[k + 1], g[15 - k], g[16 - k]]; caps.push(s > 0 ? q : q.slice().reverse()); }
  const sub = (a, b) => [a[0] - b[0], a[1] - b[1], a[2] - b[2]], cross = (a, b) => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
  const face = (q) => { const f = cross(sub(pos[q[2]], pos[q[0]]), sub(pos[q[3]], pos[q[1]])), m = Math.hypot(...f) || 1; return f.map((v) => v / m); };
  for (let i = 0; i < pos.length; i++) nrm.push([0, 0, 0]);
  const all = [...quads, ...caps].map((q) => { let f = face(q); const cy = q.reduce((s, i) => s + pos[i][1], 0) / 4, cx = q.reduce((s, i) => s + pos[i][0], 0) / 4, cz = q.reduce((s, i) => s + pos[i][2], 0) / 4; if (f[0] * cx + f[1] * (cy - 0.6) + f[2] * cz * 0.3 < 0) { q = q.slice().reverse(); f = f.map((v) => -v); } const area = Math.hypot(...cross(sub(pos[q[2]], pos[q[0]]), sub(pos[q[3]], pos[q[1]]))); for (const i of q) for (let k = 0; k < 3; k++) nrm[i][k] += f[k] * Math.min(area, 0.1); return { q, f }; });
  const M = { P: [], N: [], U: [], I: [] }, seen = new Map();
  const put = (p, nn, u, key) => { if (key && seen.has(key)) return seen.get(key); const m = Math.hypot(...nn) || 1; M.P.push(...p); M.N.push(nn[0] / m, nn[1] / m, nn[2] / m); M.U.push(...u); const id = M.P.length / 3 - 1; if (key) seen.set(key, id); return id; };
  for (const { q, f } of all) {
    const v = Math.abs(f[0]) > 0.62 ? 'side' : f[2] > 0.72 ? 'front' : f[2] < -0.72 ? 'rear' : Math.abs(f[1]) > 0.3 ? 'top' : f[2] > 0 ? 'front' : 'rear';
    const id = q.map((i) => { const p = pos[i]; return put(p, nrm[i], v === 'side' ? l.side(p[2], p[1]) : v === 'top' ? l.top(p[2], p[0]) : l[v](p[0], p[1]), i + v); });
    M.I.push(id[0], id[1], id[2], id[0], id[2], id[3]);
  }
  const quad = (p, nn, u) => { const a = p.map((x, i) => put(x, Array.isArray(nn[0]) ? nn[i] : nn, u[i])); const f = cross(sub(p[1], p[0]), sub(p[2], p[0])), m = Array.isArray(nn[0]) ? nn[0] : nn; if (f[0] * m[0] + f[1] * m[1] + f[2] * m[2] >= 0) M.I.push(a[0], a[1], a[2], a[0], a[2], a[3]); else M.I.push(a[0], a[2], a[1], a[0], a[3], a[2]); };
  const dk = [LAY.dark, LAY.dark, LAY.dark, LAY.dark];
  // Under the body: dark floor and the inner side of the wheel arches.
  const xi = c.W / 2 - 0.26, f0 = c.floor + 0.02; quad([[-c.W / 2 + 0.06, f0 + 0.03, h - 0.16], [c.W / 2 - 0.06, f0 + 0.03, h - 0.16], [c.W / 2 - 0.06, f0 + 0.03, -h + 0.16], [-c.W / 2 + 0.06, f0 + 0.03, -h + 0.16]], [0, -1, 0], dk);
  for (const s of [1, -1]) for (const a of c.axles) { const r = c.wheel * ARCH + 0.02, N = 8; quad([[xi * s, f0, a + r], [xi * s, f0, a - r], [xi * s, c.wheel + r, a - r], [xi * s, c.wheel + r, a + r]], [s, 0, 0], dk); for (let i = 0; i < N; i++) { const A = (t) => { const q = (i + t) / N * Math.PI; return [a + Math.cos(q) * r * 0.985, c.wheel + Math.sin(q) * r * 0.985]; }, [z0, y0] = A(0), [z1, y1] = A(1); quad([[xi * s, y0, z0], [(c.W / 2 - 0.035) * s, y0, z0], [(c.W / 2 - 0.035) * s, y1, z1], [xi * s, y1, z1]], [0, -1, 0], dk); } }
  // Wheels: tread, bulging sidewall and a dished rim.
  const [wx, wy, ww] = LAY.wheel, R = c.wheel, K = 14;
  for (const s of [1, -1]) for (const a of c.axles) { const xo = (c.W / 2 - 0.035) * s, ring = [[xo - 0.2 * s, R], [xo - 0.02 * s, R], [xo, R * 0.9], [xo - 0.012 * s, R * 0.7], [xo - 0.05 * s, R * 0.62], [xo - 0.035 * s, 0]]; for (let i = 0; i < K; i++) for (let j = 1; j < ring.length; j++) { const pt = (t, [x, r]) => [x, R + Math.sin(t) * r, a + Math.cos(t) * r], uv = (t, r) => [wx + ww / 2 + Math.cos(t) * (r / R) * ww * 0.49, wy + ww / 2 - Math.sin(t) * (r / R) * ww * 0.49], t0 = (i / K) * 2 * Math.PI, t1 = ((i + 1) / K) * 2 * Math.PI, A = ring[j - 1], B = ring[j]; const out = (t) => j === 1 ? [0, Math.sin(t), Math.cos(t)] : j === 2 ? [s, Math.sin(t) * 0.8, Math.cos(t) * 0.8] : [s, 0, 0];
        if (j === ring.length - 1) { const ids = [put(pt(t0, A), out(t0), uv(t0, A[1])), put(pt(t1, A), out(t1), uv(t1, A[1])), put(pt(0, B), [s, 0, 0], uv(0, 0))]; M.I.push(...(s > 0 ? [ids[1], ids[0], ids[2]] : ids)); }
        else { const id = [put(pt(t0, A), out(t0), j === 1 ? LAY.dark : uv(t0, A[1])), put(pt(t1, A), out(t1), j === 1 ? LAY.dark : uv(t1, A[1])), put(pt(t1, B), out(t1), j === 1 ? LAY.dark : uv(t1, B[1])), put(pt(t0, B), out(t0), j === 1 ? LAY.dark : uv(t0, B[1]))]; M.I.push(...(s > 0 ? [id[1], id[0], id[3], id[1], id[3], id[2]] : [id[0], id[1], id[2], id[0], id[2], id[3]])); } } }
  // Mirrors, in body colour with rounded edges.
  const mz = c.glass.side[0] - 0.12, my = beltAt(c, mz) + 0.09, body = l.side(mz - 0.5, my - 0.3);
  for (const s of [1, -1]) { const x0 = (c.W / 2 - 0.06) * s, x1 = x0 + 0.21 * s, hy = 0.075; const Q = [[x0, my - 0.03, mz + 0.03], [x1, my - hy * 0.7, mz + 0.02], [x1, my + hy, mz + 0.02], [x0, my + hy * 0.9, mz + 0.04]], B = [[x0, my - 0.03, mz - 0.07], [x1 - 0.01 * s, my - hy * 0.7, mz - 0.08], [x1 - 0.01 * s, my + hy, mz - 0.08], [x0, my + hy * 0.9, mz - 0.07]], b4 = [body, body, body, body];
    quad(Q, [0.2 * s, 0.1, 1], b4); quad(B, [0, 0, -1], dk); quad([Q[3], Q[2], B[2], B[3]], [0, 1, 0.2], b4); quad([Q[0], Q[1], B[1], B[0]], [0, -1, 0], dk); quad([Q[1], Q[2], B[2], B[1]], [s, 0, 0], b4); }
  const D = { P: [], N: [], U: [], I: [] }, ids = new Map();
  for (const i of M.I) { const k = [...M.P.slice(i * 3, i * 3 + 3), ...M.N.slice(i * 3, i * 3 + 3), ...M.U.slice(i * 2, i * 2 + 2)].map((v) => v.toFixed(3)).join(); if (!ids.has(k)) { ids.set(k, ids.size); D.P.push(...M.P.slice(i * 3, i * 3 + 3)); D.N.push(...M.N.slice(i * 3, i * 3 + 3)); D.U.push(...M.U.slice(i * 2, i * 2 + 2)); } D.I.push(ids.get(k)); }
  return D;
}

/** Paint one colour of a car on a 1024 px tile. */
export function paintCar(x, c, color) {
  const l = layout(c), h = c.L / 2, P = (pts, fill) => { x.beginPath(); pts.forEach(([a, b], i) => (i ? x.lineTo(a, b) : x.moveTo(a, b))); x.closePath(); x.fillStyle = fill; x.fill(); };
  const line = (pts, w = 2, s = 'rgba(8,9,10,.78)') => { x.beginPath(); pts.forEach(([a, b], i) => (i ? x.lineTo(a, b) : x.moveTo(a, b))); x.lineWidth = w; x.strokeStyle = s; x.lineJoin = 'round'; x.stroke(); };
  x.fillStyle = color; x.fillRect(0, 0, 1024, 1024);
  const S = l.side, T = l.top, black = '#15171a', plastic = '#26282b';
  // soft shading towards the sills
  for (const [bx, by, bw, bh] of [LAY.side, LAY.front, LAY.rear]) { const g = x.createLinearGradient(0, by, 0, by + bh); g.addColorStop(0.45, 'rgba(0,0,0,0)'); g.addColorStop(0.72, 'rgba(0,0,0,.10)'); g.addColorStop(1, 'rgba(0,0,0,.42)'); x.fillStyle = g; x.fillRect(bx - 4, by - 4, bw + 8, bh + 8); }
  const steps = (a, b, n = 24) => Array.from({ length: n + 1 }, (_, i) => a + ((b - a) * i) / n);
  const glass = (pts, y0, y1) => { const g = x.createLinearGradient(0, y0, 0, y1); g.addColorStop(0, '#39434c'); g.addColorStop(0.5, '#1d2328'); g.addColorStop(1, '#101316'); P(pts, g); };
  // --- side ---
  const edge = (z) => section(c, z)[5][1], [g0, g1] = c.glass.side;
  const upper = steps(g0, g1).map((z) => S(z, Math.max(beltAt(c, z) + 0.02, edge(z) - 0.035))), lower = steps(g1, g0).map((z) => S(z, beltAt(c, z) + 0.025));
  P([...steps(g0 - 0.02, g1 - 0.05).map((z) => S(z, Math.max(beltAt(c, z), edge(z) - 0.012))), ...steps(g1 - 0.05, g0 - 0.02).map((z) => S(z, beltAt(c, z) - 0.002))], black);
  glass([...upper, ...lower], S(0, edge(0))[1], S(0, beltAt(c, 0))[1]);
  // seats and headrests seen through the glass
  x.save(); x.beginPath(); [...upper, ...lower].forEach(([a, b], i) => (i ? x.lineTo(a, b) : x.moveTo(a, b))); x.clip(); x.fillStyle = 'rgba(0,0,0,.4)'; for (const z of [0.05, g1 * 0.62]) { const [a, b] = S(z, beltAt(c, z) + 0.27); x.beginPath(); x.roundRect(a, b, 46, 90, 14); x.fill(); } P([S(g0, 2), S(g0 - 0.55, 2), S(g0 - 1.0, 0.8), S(g0 - 0.6, 0.8)], 'rgba(200,215,225,.13)'); x.restore();
  for (const z of c.glass.pillars) P([S(z + 0.055, 2), S(z - 0.055, 2), S(z - 0.055, beltAt(c, z)), S(z + 0.055, beltAt(c, z))].map(([a, b]) => [a, Math.max(b, S(z, edge(z) - 0.02)[1])]), black);
  const sill = c.floor + 0.12, door = c.glass.doors;
  for (const [i, z] of door.entries()) { const r = c.wheel * ARCH + 0.03, last = i === door.length - 1 && door.length > 2, ax = c.axles[1]; line(last ? [S(z, beltAt(c, z)), S(z - 0.02, 0.86), ...[0.9, 0.7, 0.45, 0.2, 0].map((t) => S(ax + Math.cos(t) * r, c.wheel + Math.sin(t) * r)), S(ax + r, sill)] : [S(z, beltAt(c, z)), S(z + 0.02, 0.6), S(z - (i ? 0 : 0.05), sill)], 2.2); }
  line([S(door[0] - 0.05, sill), S(door.at(-1) < c.axles[1] + 0.4 ? c.axles[1] + c.wheel * 1.25 : door.at(-1), sill)], 2.4);
  for (const z of door.slice(1)) { const [a, b] = S(z + 0.25, beltAt(c, z) - 0.115); x.fillStyle = 'rgba(0,0,0,.35)'; x.beginPath(); x.roundRect(a - 2, b, 44, 13, 6); x.fill(); x.fillStyle = color; x.beginPath(); x.roundRect(a, b - 1, 40, 8, 4); x.fill(); x.fillStyle = 'rgba(255,255,255,.25)'; x.fillRect(a + 3, b, 34, 2); }
  if (c.glass.slide) { const [a, b] = c.glass.slide; line([S(a, 1.6), S(a, sill), S(b, sill), S(b, 1.6), S(a, 1.6)], 2.2); line([S(a, 1.02), S(-h + 0.12, 1.02)], 4, 'rgba(10,10,12,.7)'); }
  // crease along the doors, catching the light
  line(steps(h - 0.5, -h + 0.3).map((z) => S(z, beltAt(c, z) - 0.17)), 3, 'rgba(255,255,255,.16)'); line(steps(h - 0.5, -h + 0.3).map((z) => S(z, beltAt(c, z) - 0.19)), 3, 'rgba(0,0,0,.16)');
  const trim = c.cladding || c.plastic ? plastic : 'rgba(20,21,23,.55)'; P([...steps(h, -h).map((z) => S(z, c.floor + (c.cladding ? 0.17 : 0.07))), S(-h, 0), S(h, 0)], trim);
  for (const a of c.axles) { const r = c.wheel * ARCH, [cx, cy] = S(a, c.wheel); x.beginPath(); x.ellipse(cx, cy, (r + (c.cladding ? 0.075 : 0.02)) * l.sx, (r + (c.cladding ? 0.075 : 0.02)) * l.sy, 0, 0, 7); x.fillStyle = c.cladding ? plastic : 'rgba(0,0,0,.5)'; x.fill(); }
  { const [a, b] = S(c.axles[1] + 0.02, beltAt(c, c.axles[1]) - 0.2); x.strokeStyle = 'rgba(0,0,0,.45)'; x.lineWidth = 1.6; x.beginPath(); x.roundRect(a, b, 40, 36, 8); x.stroke(); }
  line([S(h - 0.42, beltAt(c, h - 0.42)), S(h - 0.5, 0.5), S(h - 0.62, c.floor)], 1.8, 'rgba(0,0,0,.5)'); line([S(-h + 0.34, beltAt(c, -h + 0.34) - 0.18), S(-h + 0.42, 0.45), S(-h + 0.5, c.floor)], 1.8, 'rgba(0,0,0,.5)');
  // lights wrap around the corners: same shapes on the side and on the end views
  const lampY = beltAt(c, h - 0.18) - 0.07, tailY = c.boxy ? 1.02 : beltAt(c, -h + 0.1) - 0.02;
  const headlight = (pts) => { P(pts, '#1a1d20'); const xs = pts.map((p) => p[0]), ys = pts.map((p) => p[1]), a = Math.min(...xs), b = Math.max(...xs), y0 = Math.min(...ys), y1 = Math.max(...ys); x.save(); x.beginPath(); pts.forEach(([p, q], i) => (i ? x.lineTo(p, q) : x.moveTo(p, q))); x.clip(); const g = x.createLinearGradient(0, y0, 0, y1); g.addColorStop(0, '#f1f5f7'); g.addColorStop(0.5, '#9aa7af'); g.addColorStop(1, '#c9d2d6'); x.fillStyle = g; x.fillRect(a + 3, y0 + 3, b - a - 6, y1 - y0 - 6); for (const t of [0.35, 0.68]) { const r = (y1 - y0) * 0.33, px = a + (b - a) * t, py = (y0 + y1) / 2; const q = x.createRadialGradient(px - 2, py - 3, 1, px, py, r); q.addColorStop(0, '#fff'); q.addColorStop(0.5, '#6f7b83'); q.addColorStop(1, '#2a3036'); x.fillStyle = q; x.beginPath(); x.arc(px, py, r, 0, 7); x.fill(); } x.restore(); line([...pts, pts[0]], 2, 'rgba(0,0,0,.6)'); };
  const taillight = (pts) => { const ys = pts.map((p) => p[1]), y0 = Math.min(...ys), y1 = Math.max(...ys), g = x.createLinearGradient(0, y0, 0, y1); g.addColorStop(0, '#8c0f12'); g.addColorStop(0.35, '#d0221f'); g.addColorStop(0.6, '#7d0c0f'); g.addColorStop(0.62, '#e0d2c8'); g.addColorStop(0.74, '#d8c9bd'); g.addColorStop(0.76, '#a31416'); g.addColorStop(1, '#6d0a0c'); P(pts, g); line([...pts, pts[0]], 2, 'rgba(0,0,0,.55)'); };
  headlight([S(h, lampY + 0.03), S(h - 0.46, lampY + 0.09), S(h - 0.34, lampY - 0.07), S(h, lampY - 0.11)]);
  const th = c.boxy ? 0.4 : 0.2; taillight([S(-h, tailY), S(-h + 0.26, tailY - 0.01), S(-h + 0.2, tailY - th), S(-h, tailY - th - 0.02)]);
  // --- top: bonnet lines, windscreen, roof, rear window ---
  const wAt = (z, k) => section(c, z)[k][0], [a0, a1] = c.glass.ws; const band = (za, zb, inset) => [...steps(za, zb, 6).map((z) => T(z, wAt(z, 5) - inset)), ...steps(zb, za, 6).map((z) => T(z, -(wAt(z, 5) - inset)))];
  P(band(a0 + 0.05, a1 - 0.02, -0.01), black); { const g = x.createLinearGradient(T(a0, 0)[0], 0, T(a1, 0)[0], 0); g.addColorStop(0, '#12161a'); g.addColorStop(0.35, '#222a30'); g.addColorStop(1, '#46525c'); P(band(a0 - 0.02, a1 + 0.05, 0.075), g); }
  for (const y of [0.1, -0.55]) line([T(a0 - 0.03, y), T(a0 - 0.12, y + 0.55)], 3, '#08090a'); { const [mx, my] = T(a1 + 0.1, 0); x.fillStyle = '#0b0c0e'; x.beginPath(); x.roundRect(mx - 4, my - 16, 16, 32, 5); x.fill(); }
  if (c.glass.rw) { const [r0, r1] = c.glass.rw; P(band(r0 + 0.03, r1 - 0.02, -0.005), black); P(band(r0 - 0.03, r1 + 0.03, 0.08), '#1b2126'); x.globalAlpha = 0.35; for (let i = 1; i < 7; i++) { const z = lerp(i / 7, r0 - 0.04, r1 + 0.04); line([T(z, wAt(z, 5) - 0.12), T(z, -wAt(z, 5) + 0.12)], 1, '#7a5a44'); } x.globalAlpha = 1; }
  for (const s of [1, -1]) { line(steps(h - 0.2, a0 + 0.02, 8).map((z) => T(z, (wAt(z, 5) + 0.02) * s)), 2, 'rgba(0,0,0,.55)'); line([T(h - 0.35, 0.34 * s), T(a0 + 0.1, 0.5 * s)], 5, 'rgba(255,255,255,.10)'); if (!c.boxy) line([T(a1 - 0.05, (wAt(a1, 6) - 0.02) * s), T(c.glass.rw[0] + 0.08, (wAt(c.glass.rw[0], 6) - 0.02) * s)], c.cladding ? 9 : 3, c.cladding ? '#1c1e20' : 'rgba(0,0,0,.4)'); }
  if (c.boxy) for (const k of [0, -0.5, -1, -1.5]) line([T(k, 0.7), T(k, -0.7)], 6, 'rgba(0,0,0,.09)'); if (c.glass.rw && c.L > 4.6) line([T(c.glass.rw[1] - 0.05, 0.62), T(-h + 0.08, 0.66), T(-h + 0.08, -0.66), T(c.glass.rw[1] - 0.05, -0.62)], 2);
  // --- front ---
  const F = l.front, W = c.W / 2; const gy = lampY - 0.02;
  for (const s of [1, -1]) headlight([F(s * W * 0.98, gy + 0.1), F(s * W * 0.5, gy + 0.03), F(s * W * 0.54, gy - 0.09), F(s * W * 0.98, gy - 0.1)]);
  P([F(-W * 0.48, gy + 0.05), F(W * 0.48, gy + 0.05), F(W * 0.44, gy - 0.11), F(-W * 0.44, gy - 0.11)], '#101214'); for (let i = 0; i < 5; i++) line([F(-W * 0.45, gy + 0.03 - i * 0.03), F(W * 0.45, gy + 0.03 - i * 0.03)], 1.4, 'rgba(120,126,130,.6)');
  { const [bx, by] = F(0, gy - 0.03); x.fillStyle = '#c4c9cc'; x.beginPath(); x.arc(bx, by, 11, 0, 7); x.fill(); x.fillStyle = '#30363a'; x.beginPath(); x.arc(bx, by, 7, 0, 7); x.fill(); }
  P([F(-W * 0.72, c.floor + 0.2), F(W * 0.72, c.floor + 0.2), F(W * 0.62, c.floor + 0.05), F(-W * 0.62, c.floor + 0.05)], '#121416'); for (const s of [1, -1]) { const [bx, by] = F(s * W * 0.8, c.floor + 0.15); x.fillStyle = '#1a1c1f'; x.beginPath(); x.roundRect(bx - 20, by - 14, 40, 28, 8); x.fill(); x.fillStyle = '#cfd6d9'; x.beginPath(); x.arc(bx, by, 9, 0, 7); x.fill(); }
  const plate = ([bx, by], txt) => { x.fillStyle = '#e9ebea'; x.fillRect(bx - 58, by - 12, 116, 25); x.fillStyle = '#1f4fa3'; x.fillRect(bx - 58, by - 12, 11, 25); x.fillStyle = '#16181a'; x.font = 'bold 21px sans-serif'; x.textAlign = 'center'; x.textBaseline = 'middle'; x.fillText(txt, bx + 5, by + 2); line([[bx - 58, by - 12], [bx + 58, by - 12], [bx + 58, by + 13], [bx - 58, by + 13], [bx - 58, by - 12]], 1.6, '#111'); };
  plate(F(0, c.floor + 0.25), '0000 RLD');
  // --- rear ---
  const Rr = l.rear, ry = tailY; for (const s of [1, -1]) taillight([Rr(s * W, ry), Rr(s * W * (c.boxy ? 0.86 : 0.62), ry - 0.01), Rr(s * W * (c.boxy ? 0.86 : 0.68), ry - th), Rr(s * W, ry - th)]);
  if (c.boxy) { line([Rr(0, 1.75), Rr(0, 0.42)], 2.6); for (const s of [1, -1]) { P([Rr(s * 0.08, 1.58), Rr(s * 0.68, 1.58), Rr(s * 0.7, 1.14), Rr(s * 0.08, 1.14)], '#1a1f24'); } line([Rr(-0.8, 1.7), Rr(0.8, 1.7), Rr(0.84, 0.42), Rr(-0.84, 0.42), Rr(-0.8, 1.7)], 2); }
  else line([Rr(-W * 0.72, ry + 0.1), Rr(-W * 0.66, ry - 0.36), Rr(W * 0.66, ry - 0.36), Rr(W * 0.72, ry + 0.1)], 2);
  if (c.glass.rw) { const [r0, r1] = c.glass.rw, win = (i) => [...steps(r0 - 0.03 * i, r1 + 0.03 * i, 6).map((z) => Rr(wAt(z, 5) - 0.02 - 0.07 * i, curve(c.top, z))), ...steps(r1 + 0.03 * i, r0 - 0.03 * i, 6).map((z) => Rr(-(wAt(z, 5) - 0.02 - 0.07 * i), curve(c.top, z)))]; P(win(0), black); P(win(1), '#1b2126'); line([Rr(0.05, curve(c.top, r1 + 0.05)), Rr(-0.4, curve(c.top, r1 + 0.09))], 4, '#08090a'); }
  P([Rr(-W * 0.9, c.floor + 0.18), Rr(W * 0.9, c.floor + 0.18), Rr(W * 0.8, 0), Rr(-W * 0.8, 0)], c.cladding || c.plastic ? plastic : '#1d1f22'); plate(Rr(0, c.boxy ? 0.62 : ry - 0.2), '0000 RLD');
  { const [bx, by] = Rr(0, ry - 0.06); x.fillStyle = '#c4c9cc'; x.beginPath(); x.arc(bx, by, 9, 0, 7); x.fill(); } for (const s of [1, -1]) { const [bx, by] = Rr(s * W * 0.82, c.floor + 0.24); x.fillStyle = '#8f1512'; x.fillRect(bx - 18, by - 5, 36, 9); }
  // --- wheel ---
  const [wx, wy, ww] = LAY.wheel, cx = wx + ww / 2, cy = wy + ww / 2, R = ww * 0.49; x.fillStyle = '#17181a'; x.fillRect(wx - 6, wy - 6, ww + 12, 1024 - wy + 6); x.fillStyle = '#1f2022'; x.beginPath(); x.arc(cx, cy, R, 0, 7); x.fill(); for (const r of [0.96, 0.86, 0.76]) { x.strokeStyle = 'rgba(90,92,95,.4)'; x.lineWidth = 1.5; x.beginPath(); x.arc(cx, cy, R * r, 0, 7); x.stroke(); }
  x.fillStyle = '#0c0d0e'; x.beginPath(); x.arc(cx, cy, R * 0.7, 0, 7); x.fill(); x.strokeStyle = '#b4b9bc'; x.lineWidth = 7; x.beginPath(); x.arc(cx, cy, R * 0.665, 0, 7); x.stroke();
  const sp = c.plastic ? 7 : 5; for (let i = 0; i < sp; i++) { x.save(); x.translate(cx, cy); x.rotate((i / sp) * 2 * Math.PI); const g = x.createLinearGradient(-9, 0, 9, 0); g.addColorStop(0, '#7f8589'); g.addColorStop(0.5, '#d3d7d9'); g.addColorStop(1, '#7a8084'); x.fillStyle = g; x.beginPath(); x.moveTo(-8, 0); x.lineTo(-13, -R * 0.66); x.lineTo(13, -R * 0.66); x.lineTo(8, 0); x.fill(); x.restore(); } x.fillStyle = '#a9aeb1'; x.beginPath(); x.arc(cx, cy, R * 0.15, 0, 7); x.fill(); x.fillStyle = '#3d4246'; x.beginPath(); x.arc(cx, cy, R * 0.07, 0, 7); x.fill();
  // a little dust, low down
  for (let i = 0; i < 900; i++) { const px = Math.random() * 1016, t = Math.random() ** 3; x.fillStyle = `rgba(150,138,118,${0.05 + Math.random() * 0.07})`; x.beginPath(); x.arc(LAY.side[0] + px, LAY.side[1] + LAY.side[3] - t * 170, 1 + Math.random() * 4, 0, 7); x.fill(); }
}
