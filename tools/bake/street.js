// Street furniture modelled by code, and the two atlases it is painted with.
// Every model stands on the origin; signs, lamps and bins face +Z (lamps reach over +Z).

/** Collects triangles with explicit normals; uv in pixels of a 1024 px atlas, top-down. */
class Mesh {
  constructor() { this.P = []; this.N = []; this.U = []; this.I = []; }
  v(p, n, u) { const l = Math.hypot(...n) || 1; this.P.push(...p); this.N.push(n[0] / l, n[1] / l, n[2] / l); this.U.push(...u); return this.P.length / 3 - 1; }
  /** Quad p0..p3 facing n. */
  quad(p, n, u) {
    const each = Array.isArray(n[0]), m = each ? n[0].map((_, k) => n.reduce((s, q) => s + q[k], 0)) : n, i = p.map((q, k) => this.v(q, each ? n[k] : n, u[k]));
    const a = p[0], b = p[1], c = p[2], ux = b[0] - a[0], uy = b[1] - a[1], uz = b[2] - a[2], vx = c[0] - a[0], vy = c[1] - a[1], vz = c[2] - a[2];
    const f = (uy * vz - uz * vy) * m[0] + (uz * vx - ux * vz) * m[1] + (ux * vy - uy * vx) * m[2]; if (f >= 0) this.I.push(i[0], i[1], i[2], i[0], i[2], i[3]); else this.I.push(i[0], i[2], i[1], i[0], i[3], i[2]);
  }
  /** Box with a rectangle of the atlas per side: r = {f, s, t} (front/back, sides, top). taper narrows the bottom. */
  box(x0, x1, y0, y1, z0, z1, r, taper = 0) {
    const R = ([x, y, w, h]) => [[x, y + h], [x + w, y + h], [x + w, y], [x, y]], q = (x, y, z) => { const k = y === y0 ? taper : 0; return [x + (x === x0 ? k : -k), y, z + (z === z0 ? k : -k)]; };
    const f = R(r.f), s = R(r.s || r.f), t = R(r.t || r.s || r.f);
    this.quad([q(x0, y0, z1), q(x1, y0, z1), q(x1, y1, z1), q(x0, y1, z1)], [0, 0, 1], f); this.quad([q(x1, y0, z0), q(x0, y0, z0), q(x0, y1, z0), q(x1, y1, z0)], [0, 0, -1], R(r.b || r.f));
    this.quad([q(x1, y0, z1), q(x1, y0, z0), q(x1, y1, z0), q(x1, y1, z1)], [1, 0, 0], s); this.quad([q(x0, y0, z0), q(x0, y0, z1), q(x0, y1, z1), q(x0, y1, z0)], [-1, 0, 0], s);
    this.quad([q(x0, y1, z1), q(x1, y1, z1), q(x1, y1, z0), q(x0, y1, z0)], [0, 1, 0], t); if (y0 > 0.05) this.quad([q(x0, y0, z0), q(x1, y0, z0), q(x1, y0, z1), q(x0, y0, z1)], [0, -1, 0], t);
  }
  /** Tube through points with a radius each; `sides` faces; swatch rectangle w = around, h = along. */
  tube(pts, sides, [x, y, w, h], cap = true) {
    const rings = pts.map((p, i) => { const a = pts[Math.max(0, i - 1)], b = pts[Math.min(pts.length - 1, i + 1)]; let d = [b[0] - a[0], b[1] - a[1], b[2] - a[2]]; const l = Math.hypot(...d) || 1; d = d.map((v) => v / l); const ref = Math.abs(d[0]) < 0.9 ? [1, 0, 0] : [0, 0, 1]; const cr = (p, q) => [p[1] * q[2] - p[2] * q[1], p[2] * q[0] - p[0] * q[2], p[0] * q[1] - p[1] * q[0]]; let e = cr(d, ref); const m = Math.hypot(...e); e = e.map((v) => v / m); const g = cr(d, e); return Array.from({ length: sides + 1 }, (_, k) => { const t = (k / sides) * 2 * Math.PI, n = [0, 1, 2].map((j) => Math.cos(t) * e[j] + Math.sin(t) * g[j]); return this.v(n.map((v, j) => p[j] + v * p[3]), n, [x + (w * k) / sides, y + (h * i) / (pts.length - 1)]); }); });
    for (let i = 1; i < rings.length; i++) for (let k = 0; k < sides; k++) { const [a, b, c, d] = [rings[i - 1][k], rings[i - 1][k + 1], rings[i][k + 1], rings[i][k]]; this.I.push(a, c, b, a, d, c); }
    if (cap) { const p = pts.at(-1), q = pts.at(-2), n = [p[0] - q[0], p[1] - q[1], p[2] - q[2]], c = this.v(p.slice(0, 3), n, [x + w / 2, y + h / 2]), ids = rings.at(-1).map((i) => this.v(this.P.slice(i * 3, i * 3 + 3), n, [x + w / 2, y + h / 2])); for (let k = 0; k < sides; k++) this.I.push(c, ids[k + 1], ids[k]); }
  }
  /** Surface of revolution around Y from [radius, y] pairs. */
  lathe(prof, sides, [x, y, w, h], cx = 0, cz = 0) {
    const L = prof.map((p, i) => (i ? Math.hypot(p[0] - prof[i - 1][0], p[1] - prof[i - 1][1]) : 0)), T = L.reduce((s, v) => s + v, 0); let run = 0;
    for (let i = 1; i < prof.length; i++) { const [r0, y0] = prof[i - 1], [r1, y1] = prof[i], n = [y1 - y0, r0 - r1], u0 = run / T; run += L[i]; const u1 = run / T; const ring = (r, yy, u) => Array.from({ length: sides + 1 }, (_, k) => { const t = (k / sides) * 2 * Math.PI, c = Math.cos(t), s = Math.sin(t); return this.v([cx + c * r, yy, cz + s * r], [c * n[0], n[1], s * n[0]], [x + (w * k) / sides, y + h * (1 - u)]); }); const A = ring(r0, y0, u0), B = ring(r1, y1, u1); for (let k = 0; k < sides; k++) this.I.push(A[k], B[k + 1], A[k + 1], A[k], B[k], B[k + 1]); }
  }
}
// Swatches of the "street" atlas (px): painted metals, then whole faces.
const SW = { steel: [0, 0, 128, 128], green: [128, 0, 128, 128], grey: [256, 0, 128, 128], black: [384, 0, 128, 128], post: [512, 0, 64, 256], concrete: [576, 0, 128, 128], yellow: [704, 0, 64, 128], red: [768, 0, 64, 128], wood: [0, 904, 1024, 100] };
const CONT = ['#2f6a3f', '#c9a81f', '#23558f', '#5b5f61'], face = (i) => [i * 256, 256, 256, 256], side = (i) => [i * 256, 512, 192, 256], lid = (i) => [i * 256, 768, 256, 128];
export const SIGNS = ['stop', 'yield', 'zebra', 's50', 's30', 'nopark', 'noentry', 'parking', 'bendL', 'bendR', 'chevR', 'chevL', 'backO', 'backT', 'backC', 'backS'];
const BACK = { stop: 'backO', yield: 'backT', zebra: 'backS', s50: 'backC', s30: 'backC', nopark: 'backC', noentry: 'backC', parking: 'backS', bendL: 'backT', bendR: 'backT', chevR: 'backS', chevL: 'backS' };
const tile = (n) => { const i = SIGNS.indexOf(n); return [(i % 4) * 256 + 1, (i >> 2) * 256 + 1, 254, 254]; };
const R4 = ([x, y, w, h], flip) => (flip ? [[x + w, y + h], [x, y + h], [x, y], [x + w, y]] : [[x, y + h], [x + w, y + h], [x + w, y], [x, y]]);

/** name -> {material: Mesh}. */
export function streetModels() {
  const out = {};
  { // LED street lamp: flanged foot, tapered mast, swept arm, flat head.
    const m = new Mesh(), g = new Mesh(); m.lathe([[0.2, 0], [0.2, 0.03], [0.115, 0.05], [0.105, 0.95], [0.085, 1.0]], 8, SW.grey); m.tube([[0, 0.98, 0, 0.082], [0, 4, 0, 0.066], [0, 6.7, 0, 0.05], [0, 7.25, 0.12, 0.045], [0, 7.6, 0.5, 0.04], [0, 7.72, 1.05, 0.036]], 8, SW.grey, false);
    const y = 7.7; m.box(-0.13, 0.13, y - 0.035, y + 0.055, 1.0, 1.72, { f: SW.grey }, 0.0); m.box(-0.09, 0.09, y + 0.055, y + 0.09, 1.06, 1.5, { f: SW.grey }); m.box(-0.045, 0.045, 0.55, 0.85, 0.085, 0.112, { f: SW.black });
    g.quad([[-0.1, y - 0.045, 1.08], [0.1, y - 0.045, 1.08], [0.1, y - 0.045, 1.66], [-0.1, y - 0.045, 1.66]], [0, -1, 0], [[0, 1024], [1024, 1024], [1024, 0], [0, 0]]); out.lamp = { street: m, lamp_glass: g }; }
  { // Litter bin on a post.
    const m = new Mesh(); m.tube([[0, 0, -0.2, 0.03], [0, 1.12, -0.2, 0.03]], 6, SW.green); m.lathe([[0.02, 0.38], [0.15, 0.38], [0.19, 0.92], [0.205, 0.94], [0.205, 0.98], [0.17, 0.98], [0.165, 0.8]], 12, SW.green); m.lathe([[0.166, 0.82], [0.0, 0.82]].reverse(), 8, SW.black); m.box(-0.03, 0.03, 0.55, 0.8, -0.2, -0.16, { f: SW.green }); out.bin = { street: m }; }
  CONT.forEach((_, i) => { // Wheeled street container.
    const m = new Mesh(); m.box(-0.62, 0.62, 0.17, 1.13, -0.5, 0.5, { f: face(i), s: side(i), t: SW.black }, 0.09);
    // Curved lid: a barrel arc from back to front.
    const N = 5, arc = Array.from({ length: N + 1 }, (_, k) => { const t = (k / N) * Math.PI; return [1.13 + Math.sin(t) * 0.24, -Math.cos(t) * 0.53]; }), [lx, ly, lw, lh] = lid(i);
    for (let k = 0; k < N; k++) { const [y0, z0] = arc[k], [y1, z1] = arc[k + 1], n = (q) => [0, Math.sin((q / N) * Math.PI), -Math.cos((q / N) * Math.PI)]; m.quad([[-0.66, y0, z0], [0.66, y0, z0], [0.66, y1, z1], [-0.66, y1, z1]], [n(k), n(k), n(k + 1), n(k + 1)], [[lx, ly + (lh * k) / N], [lx + lw, ly + (lh * k) / N], [lx + lw, ly + (lh * (k + 1)) / N], [lx, ly + (lh * (k + 1)) / N]]); }
    for (const s of [1, -1]) for (let k = 1; k < N; k++) { const a = [0.66 * s, ...arc[0]], b = [0.66 * s, ...arc[k]], c = [0.66 * s, ...arc[k + 1]], u = [lx + lw / 2, ly + lh / 2]; const ids = [a, b, c].map((p) => m.v(p, [s, 0, 0], u)); m.I.push(...(s > 0 ? [ids[0], ids[1], ids[2]] : [ids[0], ids[2], ids[1]])); }
    m.box(-0.55, 0.55, 1.0, 1.05, 0.5, 0.56, { f: SW.black }); for (const x of [-0.45, 0.45]) for (const z of [-0.36, 0.36]) m.lathe([[0.0, 0], [0.085, 0.0], [0.085, 0.17], [0, 0.17]], 8, SW.black, x, z); out['container' + i] = { street: m }; });
  { // Slatted bench on cast-iron legs.
    const m = new Mesh(), W = 0.8, plank = (y0, y1, z0, z1, k) => m.box(-W, W, y0, y1, z0, z1, { f: [k * 40, 904 + (k % 2) * 50, 800, 48] });
    [[-0.17, -0.06], [-0.04, 0.07], [0.09, 0.2]].forEach(([a, b], k) => plank(0.43, 0.465, a, b, k)); plank(0.57, 0.68, -0.235, -0.2, 3); plank(0.72, 0.83, -0.265, -0.23, 4);
    for (const x of [-0.6, 0.6]) { m.box(x - 0.025, x + 0.025, 0, 0.43, 0.13, 0.18, { f: SW.black }); m.box(x - 0.025, x + 0.025, 0, 0.43, -0.2, -0.15, { f: SW.black }); m.box(x - 0.025, x + 0.025, 0.39, 0.43, -0.2, 0.18, { f: SW.black }); m.quad([[x - 0.025, 0.43, -0.2], [x + 0.025, 0.43, -0.2], [x + 0.025, 0.85, -0.27], [x - 0.025, 0.85, -0.27]], [0, 0, -1], R4([384, 0, 128, 128])); m.box(x - 0.02, x + 0.02, 0.62, 0.65, -0.21, 0.16, { f: SW.black }); m.box(x - 0.02, x + 0.02, 0.46, 0.62, 0.12, 0.16, { f: SW.black }); }
    out.bench = { street: m }; }
  { const m = new Mesh(); m.lathe([[0.075, 0], [0.075, 0.1], [0.055, 0.12], [0.055, 0.78], [0.07, 0.8], [0.07, 0.86], [0.045, 0.93], [0, 0.95]], 6, SW.black); out.bollard = { street: m }; }
  { // Road-edge marker post, triangular section like the real ones.
    const m = new Mesh(); m.box(-0.06, 0.06, 0, 1.02, -0.035, 0.035, { f: SW.post, s: SW.post, t: SW.black }); out.delineator = { street: m }; }
  for (const n of SIGNS) { if (!BACK[n]) continue;
    const m = new Mesh(), s = new Mesh(), chev = n.startsWith('chev'), w = chev ? 0.45 : n === 'zebra' || n === 'parking' ? 0.32 : BACK[n] === 'backT' ? 0.45 : 0.34, y = chev ? 0.95 : 2.55, z = 0.045;
    if (chev) for (const x of [-0.3, 0.3]) m.tube([[x, 0, 0, 0.03], [x, y + w, 0, 0.03]], 6, SW.steel); else m.tube([[0, 0, 0, 0.032], [0, y + w * 0.7, 0, 0.032]], 6, SW.steel);
    s.quad([[-w, y - w, z], [w, y - w, z], [w, y + w, z], [-w, y + w, z]], [0, 0, 1], R4(tile(n))); s.quad([[w, y - w, z - 0.012], [-w, y - w, z - 0.012], [-w, y + w, z - 0.012], [w, y + w, z - 0.012]], [0, 0, -1], R4(tile(BACK[n]))); out['sign_' + n] = { street: m, signs: s }; }
  { // Roof-top TV aerial.
    const m = new Mesh(); m.tube([[0, 0, 0, 0.022], [0, 2.4, 0, 0.018]], 4, SW.steel); m.tube([[0, 2.25, -0.7, 0.012], [0, 2.25, 0.5, 0.012]], 3, SW.steel); for (let i = 0; i < 7; i++) { const z = -0.65 + i * 0.18, w = 0.34 - i * 0.025; m.tube([[-w, 2.25, z, 0.008], [w, 2.25, z, 0.008]], 3, SW.steel, false); } out.aerial = { street: m }; }
  return out;
}

export function paintStreet(x) {
  const grain = ([a, b, w, h], n, lo, hi) => { for (let i = 0; i < n; i++) { const v = lo + Math.random() * (hi - lo); x.fillStyle = v > 0 ? `rgba(255,255,255,${v})` : `rgba(0,0,0,${-v})`; x.fillRect(a + Math.random() * w, b + Math.random() * h, 1 + Math.random() * 5, 1 + Math.random() * 14); } };
  const fill = (r, c) => { x.fillStyle = c; x.fillRect(...r); };
  fill([0, 0, 1024, 1024], '#777'); for (const [k, c] of [['steel', '#9da2a5'], ['green', '#2e4a3b'], ['grey', '#5e6468'], ['black', '#1f2123'], ['concrete', '#a7a196'], ['yellow', '#c9a227'], ['red', '#9c2320']]) { fill(SW[k], c); grain(SW[k], 130, -0.1, 0.09); }
  fill([0, 896, 1024, 128], '#8a5f3a'); for (let i = 0; i < 900; i++) { const v = Math.random(); x.fillStyle = v < 0.6 ? `rgba(52,30,14,${Math.random() * 0.22})` : `rgba(226,180,128,${Math.random() * 0.16})`; x.fillRect(Math.random() * 1024 - 60, 896 + Math.random() * 128, 60 + Math.random() * 260, 1 + Math.random() * 1.6); } fill([0, 951, 1024, 4], 'rgba(30,18,8,.6)');
  { const [a, b, w, h] = SW.post; fill(SW.post, '#dfe0dc'); fill([a, b + 24, w, 60], '#17181a'); fill([a + 18, b + 34, 28, 40], '#d98a1c'); for (let i = 0; i < 40; i++) { x.fillStyle = `rgba(110,98,78,${Math.random() * 0.12})`; x.fillRect(a, b + h - Math.random() * 60, w, 6); } }
  CONT.forEach((c, i) => {
    for (const [a, b, w, h] of [face(i), side(i)]) { fill([a, b, 256, h], c); for (let k = 1; k < 5; k++) { const px = a + (w * k) / 5; const g = x.createLinearGradient(px - 9, 0, px + 9, 0); g.addColorStop(0, 'rgba(0,0,0,.3)'); g.addColorStop(0.5, 'rgba(255,255,255,.14)'); g.addColorStop(1, 'rgba(0,0,0,.24)'); x.fillStyle = g; x.fillRect(px - 9, b + 40, 18, h - 60); } fill([a, b, 256, 22], 'rgba(0,0,0,.28)'); const g = x.createLinearGradient(0, b, 0, b + h); g.addColorStop(0.4, 'rgba(0,0,0,0)'); g.addColorStop(1, 'rgba(30,24,16,.5)'); x.fillStyle = g; x.fillRect(a, b, 256, h); grain([a, b, w, h], 150, -0.12, 0.08); }
    { const [a, b] = face(i); fill([a + 84, b + 70, 88, 66], 'rgba(238,240,238,.9)'); x.fillStyle = c; x.font = 'bold 44px sans-serif'; x.textAlign = 'center'; x.textBaseline = 'middle'; x.fillText(['♳', '♴', '♺', '♲'][i], a + 128, b + 104); fill([a + 20, b + 200, 26, 10], '#c23a2a'); fill([a + 210, b + 200, 26, 10], '#c23a2a'); }
    { const [a, b, w, h] = lid(i); fill([a, b, w, h], c); fill([a, b, w, h], 'rgba(0,0,0,.18)'); for (let k = 1; k < 6; k++) fill([a + (w * k) / 6 - 3, b, 6, h], 'rgba(255,255,255,.08)'); grain([a, b, w, h], 90, -0.12, 0.1); } });
}
export function paintSigns(x) {
  x.clearRect(0, 0, 1024, 1024); const red = '#b8191e', blue = '#1b4f9c', white = '#eceeec', steel = '#93989b';
  const poly = (c, r, n, a, col) => { x.beginPath(); for (let i = 0; i < n; i++) { const t = a + (i / n) * 2 * Math.PI; x.lineTo(c[0] + Math.cos(t) * r, c[1] + Math.sin(t) * r); } x.closePath(); x.fillStyle = col; x.fill(); };
  const tri = (c, r, down, col) => { x.save(); x.lineJoin = 'round'; x.beginPath(); const s = down ? 1 : -1; for (const [a, b] of [[-0.98, -0.72], [0.98, -0.72], [0, 0.95]]) x.lineTo(c[0] + a * r * 0.92, c[1] + (b * r * 0.92 - 0.06 * r) * s); x.closePath(); x.fillStyle = col; x.strokeStyle = col; x.lineWidth = r * 0.12; x.fill(); x.stroke(); x.restore(); };
  const disc = (c, r, col) => { x.beginPath(); x.arc(c[0], c[1], r, 0, 7); x.fillStyle = col; x.fill(); }, sq = (c, r, col, rad = 16) => { x.beginPath(); x.roundRect(c[0] - r, c[1] - r, 2 * r, 2 * r, rad); x.fillStyle = col; x.fill(); };
  const text = (c, s, px, col, dy = 0) => { x.fillStyle = col; x.font = `bold ${px}px "DejaVu Sans Condensed", "Arial Narrow", sans-serif`; x.textAlign = 'center'; x.textBaseline = 'middle'; x.fillText(s, c[0], c[1] + dy); };
  const man = (c, k, col) => { x.save(); x.translate(...c); x.scale(k, k); x.fillStyle = col; x.strokeStyle = col; x.lineWidth = 9; x.lineCap = 'round'; x.beginPath(); x.arc(2, -44, 9, 0, 7); x.fill(); for (const l of [[[0, -30], [-4, 4]], [[-4, 4], [14, 26], [22, 50]], [[-4, 4], [-14, 28], [-32, 48]], [[0, -26], [20, -10], [30, -2]], [[0, -26], [-18, -10], [-20, 6]]]) { x.beginPath(); l.forEach((p) => x.lineTo(...p)); x.stroke(); } x.restore(); };
  const bend = (c, s) => { tri(c, 122, false, red); tri([c[0], c[1] + 6], 92, false, white); x.save(); x.translate(c[0], c[1] + 26); x.scale(s, 1); x.strokeStyle = x.fillStyle = '#16181a'; x.lineWidth = 15; x.beginPath(); x.moveTo(-16, 46); x.lineTo(-16, 8); x.quadraticCurveTo(-16, -16, 12, -22); x.stroke(); x.beginPath(); x.moveTo(40, -28); x.lineTo(6, -42); x.lineTo(12, -6); x.fill(); x.restore(); };
  const chev = (c, s) => { sq(c, 124, white, 10); sq(c, 117, '#1c4f9b', 8); x.save(); x.translate(...c); x.scale(s, 1); x.fillStyle = white; for (const o of [-46, 34]) { x.beginPath(); for (const [a, b] of [[-34, -104], [16, -104], [62, 0], [16, 104], [-34, 104], [12, 0]]) x.lineTo(a + o, b); x.fill(); } x.restore(); };
  const back = (c) => { x.save(); x.globalCompositeOperation = 'source-atop'; for (let i = 0; i < 90; i++) { x.fillStyle = `rgba(${Math.random() < 0.5 ? '0,0,0' : '255,255,255'},.07)`; x.fillRect(c[0] - 128 + Math.random() * 256, c[1] - 128 + Math.random() * 256, 4 + Math.random() * 60, 3); } x.fillStyle = 'rgba(60,64,66,.8)'; for (const y of [-34, 34]) x.fillRect(c[0] - 80, c[1] + y - 5, 160, 10); x.restore(); };
  const draw = { stop: (c) => { poly(c, 131, 8, Math.PI / 8, white); poly(c, 123, 8, Math.PI / 8, red); text(c, 'STOP', 78, white, 4); }, yield: (c) => { tri(c, 122, true, red); tri([c[0], c[1] - 5], 82, true, white); }, zebra: (c) => { sq(c, 124, white); sq(c, 118, blue, 12); tri([c[0], c[1] + 4], 96, false, white); man([c[0], c[1] + 20], 0.92, '#16181a'); for (let i = 0; i < 5; i++) { x.fillStyle = '#16181a'; x.fillRect(c[0] - 62 + i * 27, c[1] + 70, 15, 12); } },
    s50: (c) => limit(c, '50'), s30: (c) => limit(c, '30'), nopark: (c) => { disc(c, 124, red); disc(c, 100, blue); x.strokeStyle = red; x.lineWidth = 22; x.beginPath(); x.moveTo(c[0] - 72, c[1] - 72); x.lineTo(c[0] + 72, c[1] + 72); x.stroke(); }, noentry: (c) => { disc(c, 124, white); disc(c, 118, red); x.fillStyle = white; x.fillRect(c[0] - 84, c[1] - 20, 168, 40); }, parking: (c) => { sq(c, 124, white); sq(c, 118, blue, 12); text(c, 'P', 190, white, 10); },
    bendL: (c) => bend(c, -1), bendR: (c) => bend(c, 1), chevR: (c) => chev(c, 1), chevL: (c) => chev(c, -1), backO: (c) => { poly(c, 131, 8, Math.PI / 8, steel); back(c); }, backT: (c) => { tri(c, 122, false, steel); back(c); }, backC: (c) => { disc(c, 124, steel); back(c); }, backS: (c) => { sq(c, 124, steel); back(c); } };
  function limit(c, s) { disc(c, 124, red); disc(c, 96, white); text(c, s, 116, '#16181a', 6); }
  SIGNS.forEach((n, i) => { x.save(); const c = [(i % 4) * 256 + 128, (i >> 2) * 256 + 128]; x.beginPath(); x.rect(c[0] - 128, c[1] - 128, 256, 256); x.clip(); draw[n](c); x.restore(); });
}
