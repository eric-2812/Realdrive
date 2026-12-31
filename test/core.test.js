import { test } from 'node:test';
import assert from 'node:assert/strict';
import { buildTrack, resample, roadStyle } from '../src/core/builder.js';
import { readKn5, writeKn5 } from '../src/core/kn5.js';
import { MATERIALS, packageTrack, slugify } from '../src/core/acpack.js';
import { readFileSync } from 'node:fs';
import { addBuilding } from '../src/core/buildings.js';
import { encodeDDSDXT5 } from '../src/core/dxt.js';
import { RELIEF } from '../src/core/facades.js';
import { MeshSet } from '../src/core/mesh.js';
import { parseModels, stampModel } from '../src/core/models.js';
import { Dem, decodeTerrarium, tilesForBox } from '../src/core/dem.js';
import { makeProjection } from '../src/core/geo.js';

const bin = readFileSync(new URL('../public/models/models.bin', import.meta.url));
const models = parseModels(bin.buffer.slice(bin.byteOffset, bin.byteOffset + bin.length));

// Rolling hills around a point in the Pyrenees.
const LAT = 42.5, LON = 1.5;
const hills = {
  heightAt(lat, lon) {
    const y = (lat - LAT) * 111000, x = (lon - LON) * 82000;
    return 800 + 30 * Math.sin(x / 300) + 20 * Math.cos(y / 250);
  },
};
const proj = makeProjection(LAT, LON);
const ll = (x, z) => proj.toLatLon(x, z);

const osm = {
  roads: [
    { id: 1, tags: { highway: 'residential' }, pts: [ll(-300, 50), ll(300, 50)] },
    { id: 2, tags: { highway: 'track', surface: 'gravel' }, pts: [ll(0, -300), ll(0, 300)] },
  ],
  buildings: [{ id: 10, tags: { building: 'house' }, pts: [ll(50, 80), ll(62, 80), ll(62, 92), ll(50, 92), ll(50, 80)] }],
  forests: [{ id: 20, tags: { landuse: 'forest' }, pts: [ll(-200, -200), ll(-100, -200), ll(-100, -100), ll(-200, -100)] }],
  trees: [ll(120, 120)],
};
const fakeTextures = Object.fromEntries([...new Set(Object.values(MATERIALS).flatMap((m) => Object.values(m.maps)))].concat(["detail_grass","detail_soil","detail_hard","detail_litter"]).map((t) => [`rd_${t}.dds`, new Uint8Array([137, 80, 78, 71, 1, 2, 3])]));

function collectNodes(node, out = []) {
  out.push(node);
  for (const c of node.children || []) collectNodes(c, out);
  return out;
}

test('roadStyle reads OSM tags', () => {
  assert.equal(roadStyle({ highway: 'primary' }).mat, 'asphalt_lines');
  assert.equal(roadStyle({ highway: 'track' }).surface, 'DIRT');
  assert.equal(roadStyle({ highway: 'residential', surface: 'gravel' }).mat, 'dirt');
  assert.equal(roadStyle({ highway: 'primary', width: '10' }).width, 10);
  assert.equal(roadStyle({ highway: 'primary', lanes: '4' }).width, 13.2);
});

test('resample keeps end points and spacing', () => {
  const r = resample([[0, 0], [10, 0], [10, 10]], 2);
  assert.deepEqual(r[0], [0, 0]);
  assert.deepEqual(r.at(-1), [10, 10]);
  assert.equal(r.length, 11);
});

test('slugify makes safe folder names', () => {
  assert.equal(slugify('Coll de la Botella! (Andorra)'), 'rd_coll_de_la_botella_andorra');
  assert.equal(slugify('Ñandú Montaña'), 'rd_nandu_montana');
});

test('terrarium decoding', () => {
  const rgba = new Uint8Array(256 * 256 * 4);
  rgba[0] = 128; rgba[1] = 10; rgba[2] = 128; // 128*256 + 10 + 0.5 - 32768 = 10.5
  assert.equal(decodeTerrarium(rgba)[0], 10.5);
  const dem = new Dem(12);
  const [t] = tilesForBox({ south: 42.49, west: 1.49, north: 42.5, east: 1.5 }, 12);
  const h = new Float32Array(256 * 256).fill(123);
  dem.addTile(12, t.x, t.y, h);
  assert.equal(dem.heightAt(42.495, 1.495), 123);
});

test('road mode builds a drivable corridor with spawns', () => {
  const route = [ll(-400, 0), ll(0, 10), ll(400, -20)];
  const t = buildTrack({ route, dem: hills, osm, models }, { corridor: 120, terrainCell: 6 });
  assert.ok(t.stats.mainKm > 0.75 && t.stats.mainKm < 0.85, 'route length ' + t.stats.mainKm);
  const surfaces = new Set(t.meshes.map((m) => m.surface));
  for (const s of ['ROAD', 'GRASS', 'DIRT']) assert.ok(surfaces.has(s), 'has ' + s);
  assert.equal(t.spawns.grid.length, 8);
  for (const m of t.meshes) {
    assert.ok(m.positions.length / 3 <= 65536);
    for (const i of m.indices) assert.ok(i < m.positions.length / 3);
  }
  // Every road and terrain triangle faces up.
  for (const m of t.meshes.filter((m) => m.surface === 'ROAD' || m.surface === 'GRASS' || m.surface === 'DIRT')) {
    for (let i = 0; i < m.normals.length; i += 3) assert.ok(m.normals[i + 1] > 0.2, 'normal up in ' + m.material);
  }
  // The road surface is above the terrain right beneath it.
  const road = t.meshes.find((m) => m.surface === 'ROAD');
  const grass = t.meshes.filter((m) => m.surface === 'GRASS');
  const yAt = (meshes, x, z) => {
    for (const m of meshes) {
      const p = m.positions;
      for (let i = 0; i < m.indices.length; i += 3) {
        const [a, b, c] = [m.indices[i] * 3, m.indices[i + 1] * 3, m.indices[i + 2] * 3];
        const d = (p[b + 2] - p[c + 2]) * (p[a] - p[c]) + (p[c] - p[b]) * (p[a + 2] - p[c + 2]);
        const l1 = ((p[b + 2] - p[c + 2]) * (x - p[c]) + (p[c] - p[b]) * (z - p[c + 2])) / d;
        const l2 = ((p[c + 2] - p[a + 2]) * (x - p[c]) + (p[a] - p[c]) * (z - p[c + 2])) / d;
        const l3 = 1 - l1 - l2;
        if (l1 >= 0 && l2 >= 0 && l3 >= 0) return l1 * p[a + 1] + l2 * p[b + 1] + l3 * p[c + 1];
      }
    }
    return null;
  };
  let checked = 0;
  for (let i = 0; i < road.positions.length; i += 3 * 4) {
    const x = road.positions[i + 3], z = road.positions[i + 5]; // an edge vertex
    const cx = (road.positions[i + 3] + road.positions[i + 6]) / 2, cz = (road.positions[i + 5] + road.positions[i + 8]) / 2;
    const yr = yAt([road], cx, cz), yg = yAt(grass, cx, cz);
    if (yr !== null && yg !== null) {
      assert.ok(yr > yg + 0.02, `road ${yr.toFixed(2)} above ground ${yg.toFixed(2)} at ${x.toFixed(0)},${z.toFixed(0)}`);
      checked++;
    }
  }
  assert.ok(checked > 20, 'checked ' + checked);
});

test('area mode builds roads, buildings and trees', () => {
  const [n, w] = ll(-350, -350), [s, e] = ll(350, 350);
  const t = buildTrack({ box: { south: s, west: w, north: n, east: e }, dem: hills, osm }, { start: ll(0, 50) });
  assert.equal(t.stats.buildings, 1);
  assert.ok(t.stats.trees > 50, 'trees ' + t.stats.trees);
  assert.ok(t.meshes.some((m) => m.surface === 'WALL'));
  // Walls face outwards.
  const wall = t.meshes.find((m) => m.surface === 'WALL');
  let cx = 0, cz = 0;
  const vc = wall.positions.length / 3;
  for (let i = 0; i < vc; i++) { cx += wall.positions[i * 3]; cz += wall.positions[i * 3 + 2]; }
  cx /= vc; cz /= vc;
  for (let i = 0; i < vc; i++) {
    const dx = wall.positions[i * 3] - cx, dz = wall.positions[i * 3 + 2] - cz;
    assert.ok(dx * wall.normals[i * 3] + dz * wall.normals[i * 3 + 2] > 0, 'wall normal points out');
  }
  // The grid sits on the residential road (z = 50) near the requested start.
  const g = t.spawns.grid[0];
  assert.ok(Math.abs(g[14] - 50) < 3, 'start on the road, z=' + g[14]);
});

test('KN5 round trip and track package', () => {
  const route = [ll(-200, 0), ll(200, 0)];
  const t = buildTrack({ route, dem: hills, osm }, { corridor: 80 });
  const pkg = packageTrack(t, { name: 'Test Road' }, { textures: fakeTextures });
  assert.equal(pkg.id, 'rd_test_road');
  const kn5 = pkg.files['content/tracks/rd_test_road/rd_test_road.kn5'];
  assert.ok(kn5 instanceof Uint8Array);
  const model = readKn5(kn5);
  assert.equal(model.version, 5);
  const nodes = collectNodes(model.root);
  const names = nodes.map((n) => n.name);
  for (const n of ['AC_START_0', 'AC_PIT_0', 'AC_HOTLAP_START_0', 'AC_TIME_0_L', 'AC_TIME_0_R']) assert.ok(names.includes(n), n);
  assert.ok(names.some((n) => /^\d+ROAD$/.test(n)));
  assert.ok(names.some((n) => /^\d+GRASS$/.test(n)));
  assert.equal(new Set(names).size, names.length, 'node names are unique');
  const meshes = nodes.filter((n) => n.mesh);
  assert.equal(meshes.length, t.meshes.length);
  for (const m of meshes) {
    assert.ok(m.material < model.materials.length);
    const tex = model.materials[m.material].samplers[0].texture;
    assert.ok(model.textures.some((x) => x.name === tex), 'texture present ' + tex);
  }
  // Geometry survives the round trip.
  assert.deepEqual(Array.from(meshes[0].mesh.indices), Array.from(t.meshes[0].indices));
  assert.ok(Math.abs(meshes[0].mesh.positions[1] - t.meshes[0].positions[1]) < 1e-4);
  // Spawn faces along the route (+X here), so its forward row is +X.
  const start = nodes.find((n) => n.name === 'AC_START_0').matrix;
  assert.ok(start[8] > 0.99, 'forward row points east: ' + start.slice(8, 11));
  const ui = JSON.parse(pkg.files['content/tracks/rd_test_road/ui/ui_track.json']);
  assert.equal(ui.name, 'Test Road');
  assert.equal(ui.pitboxes, '8');
  assert.match(pkg.files['content/tracks/rd_test_road/data/surfaces.ini'], /KEY=ROAD/);
});

test('writeKn5 writes a minimal file that reads back', () => {
  const bytes = writeKn5({
    textures: [{ name: 't.png', data: new Uint8Array([1, 2, 3]) }],
    materials: [{ name: 'm', shader: 'ksPerPixel', properties: [{ name: 'ksDiffuse', a: 0.5 }], samplers: [{ name: 'txDiffuse', slot: 0, texture: 't.png' }] }],
    root: {
      name: 'root',
      children: [
        { name: '1ROAD', material: 0, mesh: { positions: new Float32Array([0, 0, 0, 1, 0, 0, 0, 0, 1]), normals: new Float32Array([0, 1, 0, 0, 1, 0, 0, 1, 0]), uvs: new Float32Array([0, 0, 1, 0, 0, 1]), indices: new Uint16Array([0, 2, 1]) } },
        { name: 'AC_START_0', matrix: [1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, 5, 6, 7, 1], children: [] },
      ],
    },
  });
  const m = readKn5(bytes);
  assert.equal(m.materials[0].properties[0].a, 0.5);
  assert.equal(m.root.children[0].name, '1ROAD');
  assert.deepEqual(m.root.children[1].matrix.slice(12), [5, 6, 7, 1]);
  assert.deepEqual(Array.from(m.root.children[0].mesh.uvs), [0, 0, 1, 0, 0, 1]);
});

test('DDS encoder writes a header and full mip chain', async () => {
  const { encodeDDS } = await import('../src/core/dds.js');
  const rgba = new Uint8Array(8 * 4 * 4).fill(200);
  const dds = encodeDDS(rgba, 8, 4);
  const v = new DataView(dds.buffer);
  assert.equal(String.fromCharCode(...dds.subarray(0, 4)), 'DDS ');
  assert.equal(v.getUint32(12, true), 4);
  assert.equal(v.getUint32(16, true), 8);
  assert.equal(v.getUint32(28, true), 4); // 8x4, 4x2, 2x1, 1x1
  assert.equal(dds.length, 128 + (32 + 8 + 2 + 1) * 4);
});

test('tunnels go straight through hills; bridges stay level', () => {
  // A 120 m high hill centred at x = 0, and a valley at x = 600.
  const dem = {
    heightAt(lat, lon) {
      const [x] = proj.toXZ(lat, lon);
      return 500 + 120 * Math.exp(-((x / 250) ** 2)) - 40 * Math.exp(-(((x - 600) / 60) ** 2));
    },
  };
  const route = [ll(-700, 0), ll(800, 0)];
  const roads = [
    { id: 5, tags: { highway: 'primary', tunnel: 'yes' }, pts: [ll(-400, 0), ll(400, 0)] },
    { id: 6, tags: { highway: 'primary', bridge: 'yes' }, pts: [ll(520, 0), ll(680, 0)] },
  ];
  const t = buildTrack({ route, dem, osm: { roads } }, { corridor: 100, sideRoads: false, buildings: false, trees: false });
  const main = t.allRoads.find((r) => r.main);
  const hAt = (x) => {
    let best = 0, bd = Infinity;
    main.pts.forEach((p, i) => { const dd = Math.abs(p[0] - x); if (dd < bd) { bd = dd; best = main.h[i]; } });
    return best;
  };
  // Inside the tunnel the road stays near portal level, far below the hilltop.
  assert.ok(hAt(0) < hAt(-400) + 25, `tunnel middle ${hAt(0).toFixed(1)} vs portal ${hAt(-400).toFixed(1)}`);
  // ...while the natural ground there is ~120 m higher than at the portals.
  assert.ok(dem.heightAt(...ll(0, 0)) - dem.heightAt(...ll(-400, 0)) > 100);
  // The bridge doesn't dip into the valley.
  assert.ok(hAt(600) > hAt(520) - 8, `bridge ${hAt(600).toFixed(1)} vs abutment ${hAt(520).toFixed(1)}`);
  assert.ok(t.meshes.some((m) => m.material === 'concrete' && m.surface === 'WALL'), 'tunnel walls');
  assert.ok(t.meshes.some((m) => m.material === 'rail'), 'bridge railings');
  // Max grade on the main road stays drivable.
  for (let i = 1; i < main.pts.length; i++) {
    const run = Math.hypot(main.pts[i][0] - main.pts[i - 1][0], main.pts[i][1] - main.pts[i - 1][1]);
    assert.ok(Math.abs(main.h[i] - main.h[i - 1]) / run < 0.21);
  }
});

test('DXT1 compression keeps photos recognisable', async () => {
  const { compressDXT1, decodeDXT1, encodeDDSDXT1 } = await import('../src/core/dxt.js');
  const w = 64, h = 64, rgba = new Uint8Array(w * h * 4);
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
    const i = (y * w + x) * 4;
    rgba[i] = x * 4; rgba[i + 1] = y * 4; rgba[i + 2] = 128 + Math.round(60 * Math.sin(x / 5)); rgba[i + 3] = 255;
  }
  const back = decodeDXT1(compressDXT1(rgba, w, h), w, h);
  let err = 0;
  for (let i = 0; i < rgba.length; i += 4) err += Math.abs(back[i] - rgba[i]) + Math.abs(back[i + 1] - rgba[i + 1]) + Math.abs(back[i + 2] - rgba[i + 2]);
  assert.ok(err / (w * h * 3) < 6, 'mean error ' + (err / (w * h * 3)).toFixed(2));
  const dds = encodeDDSDXT1(rgba, w, h);
  assert.equal(String.fromCharCode(...dds.subarray(84, 88)), 'DXT1');
  // 64², 32², 16², 8², 4², 2², 1² -> blocks: 256 + 64 + 16 + 4 + 1 + 1 + 1
  assert.equal(dds.length, 128 + (256 + 64 + 16 + 4 + 1 + 1 + 1) * 8);
});

test('photo mode gives each terrain chunk (and flat roofs) its own photo texture', () => {
  const [n, w] = ll(-300, -300), [s, e] = ll(300, 300);
  // One house (tiled roof) and one block of flats (its flat roof keeps the photo).
  const flats = { id: 11, tags: { building: 'apartments', 'building:levels': '5' }, pts: [ll(100, 80), ll(125, 80), ll(125, 100), ll(100, 100), ll(100, 80)] };
  const t = buildTrack({ box: { south: s, west: w, north: n, east: e }, dem: hills, osm: { ...osm, buildings: [...osm.buildings, flats] } }, { photo: true, trees: false });
  assert.ok(t.meshes.some((m) => /^roof_tiles/.test(m.material)), 'the house has roof tiles');
  assert.ok(t.photoChunks.length >= 4);
  const grass = t.meshes.filter((m) => m.surface === 'GRASS');
  assert.ok(grass.every((m) => /^photo_-?\d+_-?\d+$/.test(m.material)));
  for (const m of grass) for (const u of m.uvs) assert.ok(u >= -1e-6 && u <= 1 + 1e-6, 'uv inside the chunk texture');
  assert.ok(t.meshes.some((m) => m.surface === null && m.material.startsWith('photo_')), 'roof uses the photo');
  const textures = { ...fakeTextures };
  for (const c of t.photoChunks) for (const k of ['photo', 'mask']) textures[`rd_${k}_${c.cx}_${c.cz}.dds`] = new Uint8Array([1]);
  const pkg = packageTrack(t, { name: 'Photo', imageryCredit: 'Test imagery' }, { textures });
  const model = readKn5(pkg.files['content/tracks/rd_photo/rd_photo.kn5']);
  assert.ok(model.textures.some((x) => x.name.startsWith('rd_photo_')));
  assert.match(pkg.files['README_REALDRIVE.txt'], /Test imagery/);
  const csp = pkg.files['content/tracks/rd_photo/extension/ext_config.ini'];
  assert.match(csp, /\[GRASS_FX\]/);
  assert.match(csp, /GRASS_MATERIALS = rd_photo_/);
  assert.match(csp, /MASK_MAIN_THRESHOLD = 0.5/);
  assert.doesNotMatch(csp.split('OCCLUDING_MATERIALS')[1].split('\n')[0], /photo/);
});

// Height of the terrain mesh under (x, z), searching triangles through a grid bucket.
function terrainLookup(meshes) {
  const cells = new Map();
  const B = 8;
  for (const m of meshes) {
    const p = m.positions;
    for (let i = 0; i < m.indices.length; i += 3) {
      const t = [m.indices[i] * 3, m.indices[i + 1] * 3, m.indices[i + 2] * 3];
      const xs = t.map((k) => p[k]), zs = t.map((k) => p[k + 2]);
      for (let gx = Math.floor(Math.min(...xs) / B); gx <= Math.floor(Math.max(...xs) / B); gx++)
        for (let gz = Math.floor(Math.min(...zs) / B); gz <= Math.floor(Math.max(...zs) / B); gz++) {
          const k = gx + ',' + gz;
          if (!cells.has(k)) cells.set(k, []);
          cells.get(k).push([p, ...t]);
        }
    }
  }
  return (x, z) => {
    let best = null;
    for (const [p, a, b, c] of cells.get(Math.floor(x / B) + ',' + Math.floor(z / B)) || []) {
      const d = (p[b + 2] - p[c + 2]) * (p[a] - p[c]) + (p[c] - p[b]) * (p[a + 2] - p[c + 2]);
      if (Math.abs(d) < 1e-9) continue;
      const l1 = ((p[b + 2] - p[c + 2]) * (x - p[c]) + (p[c] - p[b]) * (z - p[c + 2])) / d;
      const l2 = ((p[c + 2] - p[a + 2]) * (x - p[c]) + (p[a] - p[c]) * (z - p[c + 2])) / d;
      const l3 = 1 - l1 - l2;
      if (l1 >= -1e-6 && l2 >= -1e-6 && l3 >= -1e-6) {
        const y = l1 * p[a + 1] + l2 * p[b + 1] + l3 * p[c + 1];
        if (best === null || y > best) best = y;
      }
    }
    return best;
  };
}

test('terrain never covers the road, even across a 60% side slope', () => {
  const steep = { heightAt: (lat, lon) => 0.6 * proj.toXZ(lat, lon)[1] + 8 * Math.sin(proj.toXZ(lat, lon)[0] / 40) };
  const route = [ll(-300, 0), ll(-100, 10), ll(100, -10), ll(300, 0)];
  const t = buildTrack({ route, dem: steep, osm: { roads: [] } }, { corridor: 80, buildings: false, trees: false });
  const ground = terrainLookup(t.meshes.filter((m) => m.surface === 'GRASS'));
  let checked = 0, worst = -Infinity;
  for (const m of t.meshes.filter((m) => m.surface === 'ROAD')) {
    const p = m.positions;
    // every road vertex except the outer shoulder edge (which deliberately dips)
    for (let i = 0; i < p.length; i += 3) {
      const g = ground(p[i], p[i + 2]);
      if (g === null) continue;
      const sect = (i / 3) % 4;
      if (sect === 0 || sect === 3) continue;
      worst = Math.max(worst, g - p[i + 1]);
      checked++;
    }
  }
  assert.ok(checked > 300, 'checked ' + checked);
  assert.ok(worst < 0, `terrain pokes ${worst.toFixed(3)} m above the road`);
  console.log('    deepest terrain-to-road gap', worst.toFixed(3), 'm over', checked, 'road vertices');
});

test('houses get pitched roofs; buildings and trees sit on the terrain mesh', () => {
  const [n, w] = ll(-200, -200), [s, e] = ll(200, 200);
  const house = { id: 77, tags: { building: 'house' }, pts: [ll(40, 60), ll(52, 60), ll(52, 68), ll(40, 68), ll(40, 60)] };
  const t = buildTrack({ box: { south: s, west: w, north: n, east: e }, dem: hills, osm: { ...osm, buildings: [house] }, models }, { start: ll(0, 50) });
  const roof = t.meshes.find((m) => m.material === 'roof_tiles');
  assert.ok(roof, 'tiled pitched roof');
  const ys = [];
  for (let i = 1; i < roof.positions.length; i += 3) ys.push(roof.positions[i]);
  assert.ok(Math.max(...ys) - Math.min(...ys) > 2, 'roof has a ridge');
  assert.ok(t.meshes.some((m) => m.material.startsWith('fac_house')), 'house facade');
  const ground = terrainLookup(t.meshes.filter((m) => m.surface === 'GRASS'));
  for (const m of t.meshes.filter((m) => m.material.startsWith('tree_'))) {
    // each quad starts with its two base vertices; the trunk is halfway between them
    for (let i = 0; i < m.positions.length; i += 12) {
      const x = (m.positions[i] + m.positions[i + 3]) / 2, z = (m.positions[i + 2] + m.positions[i + 5]) / 2;
      const g = ground(x, z);
      if (g !== null) assert.ok(Math.abs(m.positions[i + 1] + 0.2 - g) < 0.15, `tree base ${m.positions[i + 1].toFixed(2)} vs mesh ${g.toFixed(2)}`);
    }
  }
});

test('multipolygon rings are joined from pieces', async () => {
  const { assembleRings, parseOverpass } = await import('../src/data/overpass.js');
  const rings = assembleRings([[[0, 0], [0, 1]], [[1, 1], [0, 1]], [[1, 1], [1, 0], [0, 0]]]);
  assert.equal(rings.length, 1);
  assert.equal(rings[0].length, 5);
  const g = (pts) => pts.map(([lat, lon]) => ({ lat, lon }));
  const o = parseOverpass({ elements: [{ type: 'relation', id: 5, tags: { building: 'yes', type: 'multipolygon' }, members: [
    { type: 'way', role: 'outer', geometry: g([[0, 0], [0, 1], [1, 1], [1, 0], [0, 0]]) },
    { type: 'way', role: 'inner', geometry: g([[0.4, 0.4], [0.4, 0.6], [0.6, 0.6], [0.4, 0.4]]) },
  ] }] });
  assert.equal(o.buildings.length, 1);
  assert.equal(o.buildings[0].holes.length, 1);
});

test('OSM download: split into pieces, retries busy servers, survives missing extras', async () => {
  const { splitSelection, runQuery, fetchOsm, ENDPOINTS } = await import('../src/data/overpass.js');
  // 50 km² box -> pieces of at most ~6 km²
  const pieces = splitSelection({ box: { south: 41.37, west: 2.125, north: 41.432, east: 2.21 } });
  assert.ok(pieces.length >= 8 && pieces.length <= 12, 'pieces ' + pieces.length);
  // 15 km route -> 3 stretches that share their end points
  const route = Array.from({ length: 151 }, (_, i) => [42.5, 1.5 + i * 0.0012]);
  const rp = splitSelection({ route, corridor: 200 });
  assert.equal(rp.length, 3);
  assert.deepEqual(rp[0].route.at(-1), rp[1].route[0]);
  // Two busy servers, then success.
  let calls = 0;
  const flaky = async () => (++calls <= 2 ? { ok: false, status: 502 } : { ok: true, json: async () => ({ elements: [] }) });
  const retries = [];
  await runQuery('x', { fetchImpl: flaky, onRetry: (n, host) => retries.push(host), pause: async () => {} });
  assert.equal(calls, 3);
  assert.equal(retries.length, 2);
  // Everything down: a clear error after three rounds over every server.
  calls = 0;
  await assert.rejects(runQuery('x', { fetchImpl: async () => { calls++; throw new TypeError('Failed to fetch'); }, pause: async () => {} }), (e) => e.code === 'OSM_BUSY');
  assert.equal(calls, ENDPOINTS.length * 3);
  // Buildings fail but roads arrive: the download still succeeds, flagged.
  const road = { type: 'way', id: 1, tags: { highway: 'primary' }, geometry: [{ lat: 0, lon: 0 }, { lat: 0, lon: 0.001 }] };
  const statuses = [];
  const run = async (q) => {
    if (q.includes('building')) { const e = new Error('busy'); e.code = 'OSM_BUSY'; throw e; }
    return { elements: [road] };
  };
  const out = await fetchOsm({ box: { south: 0, west: 0, north: 0.01, east: 0.01 } }, { buildings: true, trees: true }, { run, onStatus: (s) => statuses.push(s) });
  assert.equal(out.roads.length, 1);
  assert.ok(statuses.some((s) => s.extrasFailed));
});

test('high-resolution elevation: ArcGrid parsing and layered DEM fallback', async () => {
  const { parseArcGrid } = await import('../src/data/hires.js');
  const { LayeredDem } = await import('../src/core/dem.js');
  const text = '--wcs\nContent-Type: application/asc\n\nncols 3\nnrows 2\nxllcorner 1.0\nyllcorner 41.0\ncellsize 0.01\nNODATA_value -9999\n 10.5 11.5 12.5\n 20.5 21.5 -9999\n--wcs--\n';
  const g = parseArcGrid(text);
  assert.equal(g.w, 3);
  assert.equal(g.h, 2);
  assert.ok(Math.abs(g.north - 41.02) < 1e-9 && Math.abs(g.east - 1.03) < 1e-9);
  assert.equal(g.data[5], -9999);
  const base = { heightAt: () => 999 };
  const dem = new LayeredDem(base, [g]);
  assert.ok(dem.fine);
  // Top-left cell centre: row 0 is the north row.
  assert.ok(Math.abs(dem.heightAt(41.015, 1.005) - 10.5) < 1e-6);
  // Next to the no-data cell: falls back to the base DEM.
  assert.equal(dem.heightAt(41.005, 1.025), 999);
  // Outside the raster: base.
  assert.equal(dem.heightAt(42, 2), 999);
});

test('towns get pavements cut at junctions; drops get guardrails', () => {
  // A main street with a cross street and a row of buildings along it.
  const town = {
    roads: [
      { id: 1, tags: { highway: 'residential' }, pts: [ll(-150, 0), ll(150, 0)] },
      { id: 2, tags: { highway: 'residential' }, pts: [ll(0, -150), ll(0, 150)] },
    ],
    buildings: Array.from({ length: 12 }, (_, k) => {
      const x = -140 + k * 24;
      return { id: 100 + k, tags: { building: 'apartments' }, pts: [ll(x, 12), ll(x + 14, 12), ll(x + 14, 26), ll(x, 26), ll(x, 12)] };
    }),
    forests: [], trees: [],
  };
  const [n, w] = ll(-180, -180), [s, e] = ll(180, 180);
  const t = buildTrack({ box: { south: s, west: w, north: n, east: e }, dem: { heightAt: () => 0 }, osm: town, models }, { trees: false });
  const walk = t.meshes.filter((m) => m.material === 'sidewalk');
  assert.ok(walk.length && t.stats.sidewalks >= 4, 'pavements: ' + t.stats.sidewalks);
  assert.ok(t.stats.lamps > 5, 'lamps ' + t.stats.lamps);
  // No pavement inside the cross street's carriageway (|x| < width/2 around x = 0).
  for (const m of walk) for (let i = 0; i < m.positions.length; i += 3) {
    const x = m.positions[i], z = m.positions[i + 2];
    if (Math.abs(z) > 8) assert.ok(Math.abs(x) > 2.5, `pavement crosses the side street at x=${x.toFixed(1)}, z=${z.toFixed(1)}`);
  }
  // Pavement is raised above the road.
  const road = t.meshes.find((m) => m.surface === 'ROAD' && m.material.startsWith('asphalt'));
  assert.ok(Math.max(...walk[0].positions.filter((_, i) => i % 3 === 1)) > Math.max(...road.positions.filter((_, i) => i % 3 === 1)));

  // A rural road along the edge of a slope that drops 6 m on one side.
  const cliff = { heightAt: (lat, lon) => { const z = proj.toXZ(lat, lon)[1]; return z > 6 ? -0.5 * (z - 6) : 0; } };
  const t2 = buildTrack({ route: [ll(-200, 0), ll(200, 0)], dem: cliff, osm: { roads: [] } }, { corridor: 60, buildings: false, trees: false });
  assert.ok(t2.stats.guardrailKm > 0.3, 'guardrail km ' + t2.stats.guardrailKm);
  const rail = t2.meshes.find((m) => m.material === 'guardrail');
  // only on the drop side (z > 0)
  for (let i = 2; i < rail.positions.length; i += 3) assert.ok(rail.positions[i] > 0, 'rail on the drop side');
});

test('Spanish Cadastre building parts are parsed and only fill OSM gaps', async () => {
  const { parseBuildingParts, fetchCatastroGaps, selectionCells } = await import('../src/data/catastro.js');
  const part = (id, floors, ring) => `<gml:featureMember><bu-ext2d:BuildingPart gml:id="${id}"><gml:patches><gml:PolygonPatch><gml:exterior><gml:LinearRing><gml:posList srsDimension="2" count="5">${ring}</gml:posList></gml:LinearRing></gml:exterior></gml:PolygonPatch></gml:patches><bu-ext2d:numberOfFloorsAboveGround>${floors}</bu-ext2d:numberOfFloorsAboveGround></bu-ext2d:BuildingPart></gml:featureMember>`;
  const xml = part('A_part1', 3, '41.3550 1.8450 41.3552 1.8450 41.3552 1.8453 41.3550 1.8453 41.3550 1.8450') +
    part('A_part2', 0, '41.3550 1.8460 41.3551 1.8460 41.3551 1.8461 41.3550 1.8461 41.3550 1.8460') +
    part('B_part1', 1, '41.3540 1.8440 41.35405 1.8440 41.35405 1.84407 41.3540 1.84407 41.3540 1.8440');
  const parts = parseBuildingParts(xml);
  assert.equal(parts.length, 2, 'underground part skipped');
  assert.equal(parts[0].tags['building:levels'], '3');
  assert.deepEqual(parts[0].pts[0], [41.355, 1.845]);
  assert.equal(parts[1].tags.building, 'house');
  // Cells: a cell with plenty of OSM buildings is not queried; a duplicate is dropped.
  const box = { south: 41.3535, west: 1.8435, north: 41.3555, east: 1.8465 };
  assert.ok(selectionCells({ box }).length >= 1);
  const osmB = [{ id: 1, pts: [[41.3549, 1.8449], [41.3553, 1.8449], [41.3553, 1.8454], [41.3549, 1.8454], [41.3549, 1.8449]] }];
  let calls = 0;
  const out = await fetchCatastroGaps({ box }, osmB, { fetchImpl: async () => { calls++; return { ok: true, text: async () => xml }; } });
  assert.ok(calls >= 1);
  assert.equal(out.buildings.length, 1, 'the part inside an OSM building is not duplicated');
  assert.equal(out.buildings[0].id, 'B_part1');
  // A dropped request is tried again instead of leaving a hole with no houses.
  let n = 0;
  const again = await fetchCatastroGaps({ box }, osmB, { retryMs: 1, fetchImpl: async () => { if (n++ === 0) throw new TypeError('Failed to fetch'); return { ok: true, text: async () => xml }; } });
  assert.equal(again.failed, 0);
  assert.equal(again.buildings.length, out.buildings.length);
  // A service that refuses everything is left alone soon, and the gap is reported.
  let refused = 0;
  const down = await fetchCatastroGaps({ box: { south: 41.3, west: 1.8, north: 41.33, east: 1.84 } }, [], { retryMs: 1, fetchImpl: async () => { refused++; return { ok: false, status: 403 }; } });
  assert.ok(refused <= 16, 'requests ' + refused);
  assert.equal(down.failed, down.cells);
});

test('roads meet at junctions: same height where they overlap, no gaps', async () => {
  const { mergeWays } = await import('../src/core/builder.js');
  // A ridge the main road cuts through (grade limit), and a side road from the ridge top.
  const ridge = { heightAt: (lat, lon) => { const [x, z] = proj.toXZ(lat, lon); return 18 * Math.exp(-((x / 35) ** 2)) + 0.05 * z; } };
  const side = { id: 9, tags: { highway: 'residential' }, pts: [ll(5, 120), ll(3, 60), ll(0, 8)] };
  const t = buildTrack({ route: [ll(-400, 0), ll(400, 0)], dem: ridge, osm: { roads: [side] } }, { corridor: 150, buildings: false, trees: false, roadside: false });
  const meshes = t.meshes.filter((m) => m.surface === 'ROAD');
  // Every point inside both carriageways must have (almost) one height.
  const cellsH = [];
  for (let x = -4; x <= 4; x += 0.5) for (let z = 1; z <= 6; z += 0.25) {
    const hs = [];
    for (const m of meshes) {
      const p = m.positions;
      for (let i = 0; i < m.indices.length; i += 3) {
        const [a, b, c] = [m.indices[i] * 3, m.indices[i + 1] * 3, m.indices[i + 2] * 3];
        const d = (p[b + 2] - p[c + 2]) * (p[a] - p[c]) + (p[c] - p[b]) * (p[a + 2] - p[c + 2]);
        if (Math.abs(d) < 1e-9) continue;
        const l1 = ((p[b + 2] - p[c + 2]) * (x - p[c]) + (p[c] - p[b]) * (z - p[c + 2])) / d;
        const l2 = ((p[c + 2] - p[a + 2]) * (x - p[c]) + (p[a] - p[c]) * (z - p[c + 2])) / d;
        if (l1 >= 0 && l2 >= 0 && 1 - l1 - l2 >= 0) hs.push(l1 * p[a + 1] + l2 * p[b + 1] + (1 - l1 - l2) * p[c + 1]);
      }
    }
    if (hs.length > 1) cellsH.push(Math.max(...hs) - Math.min(...hs));
  }
  assert.ok(cellsH.length > 10, 'junction overlap found');
  assert.ok(Math.max(...cellsH) < 0.12, `step at the junction ${Math.max(...cellsH).toFixed(2)} m`);
  // The side road reaches into the main road.
  const sideRoad = t.allRoads.find((r) => !r.main);
  const end = sideRoad.pts.reduce((a, p) => (Math.abs(p[1]) < Math.abs(a[1]) ? p : a));
  assert.ok(Math.abs(end[1]) < t.allRoads.find((r) => r.main).width / 2, 'side road ends on the main road');
  // Split OSM ways that continue each other are merged.
  const a = { id: 1, tags: { highway: 'residential' }, pts: [[0, 0], [0, 1]] };
  const b = { id: 2, tags: { highway: 'residential' }, pts: [[0, 2], [0, 1]] };
  const c = { id: 3, tags: { highway: 'primary' }, pts: [[0, 2], [1, 2]] };
  const merged = mergeWays([a, b, c], (w) => w.tags.highway);
  assert.equal(merged.length, 2);
  assert.equal(merged[0].pts.length, 3);
});

test('road paint stops at junctions; zebra crossings come from the map', () => {
  const [n, w] = ll(-150, -150), [s, e] = ll(150, 150);
  const roads = [
    { id: 1, tags: { highway: 'primary', width: '8' }, pts: [ll(-150, 0), ll(0, 0), ll(150, 0)] },
    { id: 2, tags: { highway: 'residential', width: '6' }, pts: [ll(0, 0), ll(0, 150)] },
  ];
  const t = buildTrack({ box: { south: s, west: w, north: n, east: e }, dem: { heightAt: () => 0 }, osm: { roads, buildings: [], forests: [], trees: [], crossings: [ll(60, 0)] } }, { trees: false });
  const paint = t.meshes.filter((m) => m.material === 'paint');
  assert.ok(paint.length, 'there is paint');
  let side = 0, zebra = 0;
  for (const m of paint) for (let i = 0; i < m.indices.length; i += 3) {
    let x = 0, z = 0;
    for (let k = 0; k < 3; k++) { x += m.positions[m.indices[i + k] * 3] / 3; z += m.positions[m.indices[i + k] * 3 + 2] / 3; }
    // The edge line on the side road's side must be open across its mouth (6 m wide).
    if (Math.abs(x) < 2.4 && Math.abs(Math.abs(z) - 3.8) < 0.1 && z * proj.toXZ(...ll(0, 150))[1] > 0) side++;
    if (Math.abs(x - 60) < 2.1 && Math.abs(z) < 3.5) zebra++;
  }
  assert.equal(side, 0, 'no edge line across the side road');
  assert.ok(zebra >= 10, 'zebra bars at the crossing');
  assert.equal(t.stats.zebras, 1);
  assert.ok(t.stats.stopLines >= 1);
});

test('plants and ground types are read from the photo; cut-out mips keep their leaves', async () => {
  const { detectPlants } = await import('../src/core/vegetation.js');
  const { detailMask } = await import('../src/core/groundmask.js');
  const { encodeDDS } = await import('../src/core/dds.js');
  // Bright sand with one dark green crown, 6 m across, at (30, 20) m; 64 m = 256 px.
  const S = 256, img = new Uint8ClampedArray(S * S * 4);
  for (let y = 0; y < S; y++) for (let x = 0; x < S; x++) img.set(Math.hypot(x / 4 - 30, y / 4 - 20) < 3 ? [48, 66, 38, 255] : [205, 185, 150, 255], (y * S + x) * 4);
  const found = detectPlants(img, S, 64);
  assert.ok(found.length >= 1 && found.length <= 6, 'found ' + found.length);
  for (const [x, z] of found) assert.ok(Math.hypot(x - 30, z - 20) < 4, 'on the crown');
  const mask = detailMask(img, S, 32);
  for (let i = 0; i < mask.length; i += 4) assert.equal(mask[i] + mask[i + 1] + mask[i + 2] + mask[i + 3], 255);
  assert.ok(mask[1] > 180, 'sand is soil');
  assert.ok(mask[(10 * 32 + 15) * 4 + 3] > 150, 'the crown is woodland');
  // Thin leaves: 1 px in 4 visible. Averaging alone would leave nothing above the threshold.
  const leaf = new Uint8Array(64 * 64 * 4);
  for (let y = 0; y < 64; y += 2) for (let x = 0; x < 64; x += 2) leaf.set([40, 90, 30, 255], (y * 64 + x) * 4);
  const dds = encodeDDS(leaf, 64, 64, { cutout: true });
  let seen = 0;
  for (let i = 0, p = 128 + 64 * 64 * 4; i < 32 * 32; i++) if (dds[p + i * 4 + 3] >= 77) seen++;
  assert.ok(seen / 1024 >= 0.25, 'visible in the next mip: ' + seen);
});

test('the land goes on past the selection, just below the track', () => {
  const [n, w] = ll(-200, -200), [s, e] = ll(200, 200);
  const t = buildTrack({ box: { south: s, west: w, north: n, east: e }, dem: hills, farDem: hills, osm: { roads: osm.roads, buildings: [], forests: [], trees: [] } }, { photo: true, trees: false });
  const far = t.meshes.filter((m) => m.material.startsWith('backdrop'));
  assert.ok(far.length >= 2 && far.every((m) => m.surface === null), 'visual only');
  assert.deepEqual(t.backdrop.map((b) => b.name), ['backdrop_near', 'backdrop']);
  let reach = 0;
  for (const m of far) {
    for (const u of m.uvs) assert.ok(u >= 0 && u <= 1);
    for (let i = 0; i < m.positions.length; i += 3) reach = Math.max(reach, Math.abs(m.positions[i]));
  }
  assert.ok(reach > 8000, 'reaches the horizon: ' + reach);
});

test('3D models: library parses, stamps upright, and every material can be exported', () => {
  assert.ok(Object.keys(models).length > 40);
  for (const [name, parts] of Object.entries(models)) for (const p of parts) {
    assert.ok(MATERIALS[p.material], `${name}: no material ${p.material}`);
    assert.ok(p.I.length % 3 === 0 && Math.max(...p.I) < p.P.length / 3, name);
    assert.ok([...p.P, ...p.N, ...p.U].every(Number.isFinite), name);
  }
  const set = new MeshSet();
  stampModel(set, models.car_suv_0, '0,0', 100, 5, -50, Math.PI / 2);
  const [m] = set.finish();
  let front = -Infinity, low = Infinity;
  for (let i = 0; i < m.positions.length; i += 3) { front = Math.max(front, m.positions[i] - 100); low = Math.min(low, m.positions[i + 1]); }
  assert.ok(front > 2.1 && front < 2.3, 'a quarter turn points the car east: ' + front);
  assert.ok(low >= 4.99, 'stands on the ground');
});

test('window relief: holes stay inside their bay and the wall is closed around them', () => {
  for (const [name, { floor, cells }] of Object.entries(RELIEF)) for (const c of cells.flat()) {
    if (c.hole) { const [x0, x1, y0, y1, d] = c.hole; assert.ok(x0 > 0 && x1 < 3.6 && x0 < x1 && y0 >= 0 && y1 < floor && y0 < y1 && d > 0, name); }
  }
  const set = new MeshSet(), square = [[0, 0], [20, 0], [20, 12], [0, 12]];
  const windows = { balconies: 0, windows: 500, reach: 42 };
  addBuilding({ outer: square, tags: { building: 'apartments', height: '16' }, seed: 0.3, meshes: set, heightAt: () => 0, photoChunks: new Map(), triUp: (b, ...t) => b.tri(...t), chunkOf: () => '0,0', roadDistance: (x, z) => Math.max(0, z + 4), budget: windows, models });
  assert.ok(windows.windows < 500, 'some windows got depth');
  const list = set.finish(), panes = list.filter((m) => /_in$/.test(m.material));
  assert.ok(panes.length, 'panes are a separate, reflective material');
  // Panes sit behind the wall they belong to, and the back of the building (z = 12) has none.
  for (const m of panes) for (let i = 0; i < m.positions.length; i += 3) {
    const x = m.positions[i], z = m.positions[i + 2], depth = Math.min(x, 20 - x, z);
    assert.ok(depth > 0.02 && 12 - z > 0.45, `pane at ${x}, ${z}`);
  }
  // Frame + pane area = wall area on that side (seen from the front nothing is missing).
  const flat = (ms) => ms.reduce((s, m) => { for (let i = 0; i < m.indices.length; i += 3) { const [a, b, c] = [0, 1, 2].map((k) => m.indices[i + k] * 3), P = m.positions; if (P[a + 2] > 0.6 || P[b + 2] > 0.6 || P[c + 2] > 0.6 || P[a + 2] < -0.001) continue; s += Math.abs((P[b] - P[a]) * (P[c + 1] - P[a + 1]) - (P[c] - P[a]) * (P[b + 1] - P[a + 1])) / 2; } return s; }, 0);
  const walls = list.filter((m) => m.surface === 'WALL' && /^(fac|gnd)_/.test(m.material)), height = Math.max(...walls.flatMap((m) => [...m.positions].filter((_, i) => i % 3 === 1))) - Math.min(...walls.flatMap((m) => [...m.positions].filter((_, i) => i % 3 === 1)));
  assert.ok(Math.abs(flat(walls) - 20 * height) < 0.5, `${flat(walls)} vs ${20 * height}`);
});

test('streets get parked cars, signs and lamps, never on another road or on the grid', () => {
  const [s, w] = ll(-300, 300), [n, e] = ll(300, -300);
  const houses = Array.from({ length: 30 }, (_, k) => { const x = -290 + k * 20, z = k % 2 ? 9 : -9, d = z > 0 ? 10 : -10; return { id: 900 + k, tags: { building: 'apartments' }, pts: [ll(x, z), ll(x + 18, z), ll(x + 18, z + d), ll(x, z + d), ll(x, z)] }; });
  const input = { box: { south: s, west: w, north: n, east: e }, dem: { heightAt: () => 0 }, models, osm: { roads: [{ id: 1, tags: { highway: 'residential', width: '9' }, pts: [ll(-300, 0), ll(300, 0)] }, { id: 2, tags: { highway: 'secondary' }, pts: [ll(0, -300), ll(0, 300)] }], buildings: houses, forests: [], trees: [] } };
  const t = buildTrack(input, { trees: false, start: ll(-150, 0) });
  assert.ok(t.stats.cars > 5, 'cars ' + t.stats.cars);
  assert.ok(t.stats.lamps > 5 && t.stats.signs > 0);
  const boxes = t.meshes.filter((m) => m.hidden);
  assert.ok(boxes.length && boxes.every((m) => m.surface === 'WALL'));
  for (const m of boxes) for (let i = 0; i < m.positions.length; i += 24 * 1) {
    const x = m.positions[i], z = m.positions[i + 2];
    assert.ok(Math.abs(x) > 3.4, 'no car across the main road');
    for (const g of t.spawns.grid) assert.ok(Math.hypot(g[12] - x, g[14] - z) > 3, 'grid is clear');
  }
  const bare = buildTrack(input, { trees: false, props: false, start: ll(-150, 0) });
  assert.equal(bare.stats.cars, 0);
  assert.ok(!bare.meshes.some((m) => /^(car_|signs|tuft)/.test(m.material)));
});

test('DXT5 keeps colour and smooth alpha', () => {
  const w = 8, h = 8, px = new Uint8ClampedArray(w * h * 4);
  for (let i = 0; i < w * h; i++) px.set([200, 100, 40, (i % 8) * 36], i * 4);
  const dds = encodeDDSDXT5(px, w, h);
  assert.equal(String.fromCharCode(...dds.subarray(84, 88)), 'DXT5');
  assert.equal(dds.length, 128 + 16 * (4 + 1 + 1 + 1));
  // First block: alpha 0..108 across the row, decoded by hand.
  const a0 = dds[128], a1 = dds[129], pal = [a0, a1, ...Array.from({ length: 6 }, (_, k) => ((6 - k) * a0 + (k + 1) * a1) / 7)];
  let bits = 0n;
  for (let i = 5; i >= 0; i--) bits = (bits << 8n) | BigInt(dds[130 + i]);
  for (let i = 0; i < 16; i++) assert.ok(Math.abs(pal[Number((bits >> BigInt(3 * i)) & 7n)] - (i % 4) * 36) < 9);
});
