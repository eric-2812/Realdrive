// Assembles an Assetto Corsa track folder from a built track.
//
// Output layout (inside the zip):
//   content/tracks/<id>/<id>.kn5
//   content/tracks/<id>/map.png
//   content/tracks/<id>/data/surfaces.ini
//   content/tracks/<id>/data/map.ini
//   content/tracks/<id>/ui/ui_track.json, preview.png, outline.png
//
// That layout installs by dragging the zip onto Content Manager, or by extracting it
// into the Assetto Corsa root folder.

import { writeKn5 } from './kn5.js';

const shading = (ambient, diffuse, specular = 0.05, exp = 8) => [
  { name: 'ksAmbient', a: ambient },
  { name: 'ksDiffuse', a: diffuse },
  { name: 'ksSpecular', a: specular },
  { name: 'ksSpecularEXP', a: exp },
  { name: 'ksEmissive', c: [0, 0, 0] },
  { name: 'ksAlphaRef', a: 0 },
];

/** Materials used by the builder, with the texture each one samples. */
export const MATERIALS = {
  grass: { texture: 'rd_grass.dds', properties: shading(0.42, 0.4, 0.02, 4) },
  asphalt_lines: { texture: 'rd_asphalt_lines.dds', properties: shading(0.4, 0.4, 0.08, 12) },
  asphalt: { texture: 'rd_asphalt.dds', properties: shading(0.4, 0.4, 0.08, 12) },
  dirt: { texture: 'rd_dirt.dds', properties: shading(0.42, 0.42, 0.02, 4) },
  wall_a: { texture: 'rd_wall_a.dds', properties: shading(0.42, 0.45, 0.05, 8) },
  wall_b: { texture: 'rd_wall_b.dds', properties: shading(0.42, 0.45, 0.05, 8) },
  wall_c: { texture: 'rd_wall_c.dds', properties: shading(0.42, 0.45, 0.05, 8) },
  roof_flat: { texture: 'rd_roof_flat.dds', properties: shading(0.4, 0.4, 0.05, 8) },
  roof_tiles: { texture: 'rd_roof_tiles.dds', properties: shading(0.4, 0.4, 0.05, 8) },
  concrete: { texture: 'rd_concrete.dds', properties: shading(0.38, 0.42, 0.05, 8) },
  rail: { texture: 'rd_rail.dds', properties: shading(0.42, 0.45, 0.3, 30) },
  fac_res_a: { texture: 'rd_fac_res_a.dds', properties: shading(0.42, 0.45, 0.04, 8) },
  fac_res_b: { texture: 'rd_fac_res_b.dds', properties: shading(0.42, 0.45, 0.04, 8) },
  fac_brick: { texture: 'rd_fac_brick.dds', properties: shading(0.42, 0.45, 0.03, 6) },
  fac_office: { texture: 'rd_fac_office.dds', properties: shading(0.4, 0.42, 0.25, 30) },
  fac_industrial: { texture: 'rd_fac_industrial.dds', properties: shading(0.42, 0.45, 0.15, 16) },
  fac_house_a: { texture: 'rd_fac_house_a.dds', properties: shading(0.42, 0.45, 0.03, 6) },
  fac_house_b: { texture: 'rd_fac_house_b.dds', properties: shading(0.42, 0.45, 0.03, 6) },
  fac_house_c: { texture: 'rd_fac_house_c.dds', properties: shading(0.42, 0.45, 0.03, 6) },
  fac_stone: { texture: 'rd_fac_stone.dds', properties: shading(0.42, 0.45, 0.03, 6) },
  gnd_shop: { texture: 'rd_gnd_shop.dds', properties: shading(0.42, 0.45, 0.12, 20) },
  gnd_res: { texture: 'rd_gnd_res.dds', properties: shading(0.42, 0.45, 0.05, 8) },
  sidewalk: { texture: 'rd_sidewalk.dds', properties: shading(0.42, 0.45, 0.04, 6) },
  kerb: { texture: 'rd_kerb.dds', properties: shading(0.42, 0.45, 0.04, 6) },
  guardrail: { texture: 'rd_guardrail.dds', properties: shading(0.4, 0.45, 0.35, 24) },
  lamp: { texture: 'rd_lamp.dds', properties: shading(0.35, 0.4, 0.3, 20) },
  tree_broad: { texture: 'rd_tree_broad.dds', shader: 'ksPerPixelAT', alphaTested: true, properties: shading(0.5, 0.35, 0, 1) },
  tree_conifer: { texture: 'rd_tree_conifer.dds', shader: 'ksPerPixelAT', alphaTested: true, properties: shading(0.5, 0.35, 0, 1) },
  tree: { texture: 'rd_tree.dds', shader: 'ksPerPixelAT', alphaTested: true, properties: shading(0.5, 0.35, 0, 1) },
};

/** Material for an aerial-photo terrain chunk ("photo_<cx>_<cz>"). */
export function materialSpec(name) {
  if (MATERIALS[name]) return MATERIALS[name];
  if (/^photo_-?\d+_-?\d+$/.test(name)) return { texture: `rd_${name}.dds`, properties: shading(0.45, 0.45, 0.02, 4) };
  return null;
}

export const SURFACES = [
  { key: 'ROAD', friction: 0.99, damping: 0, dirt: 0, valid: 1, sinH: 0, sinL: 0 },
  { key: 'GRASS', friction: 0.6, damping: 0.1, dirt: 1, valid: 0, sinH: 0.03, sinL: 0.5 },
  { key: 'DIRT', friction: 0.78, damping: 0.02, dirt: 1, valid: 1, sinH: 0.01, sinL: 0.8 },
];

export function slugify(name) {
  const s = String(name || 'track')
    .normalize('NFD')
    .replace(/[̀-ͯ]/g, '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '_')
    .replace(/^_+|_+$/g, '')
    .slice(0, 40);
  return 'rd_' + (s || 'track');
}

/**
 * Custom Shaders Patch track config (extension/ext_config.ini). Without CSP the game
 * ignores it. Grass FX grows 3D grass on the terrain; on aerial photos only where the
 * photo is green, so fields get grass and car parks don't.
 */
export function cspConfig(materialNames) {
  const terrain = materialNames.filter((n) => n === 'rd_grass' || n.startsWith('rd_photo_'));
  const roads = materialNames.filter((n) => /^rd_(asphalt|dirt|sidewalk|kerb|concrete)/.test(n));
  const photo = terrain.some((n) => n.startsWith('rd_photo_'));
  if (!terrain.length) return null;
  return `; RealDrive: settings for Custom Shaders Patch (ignored without CSP)
[ABOUT]
AUTHOR = RealDrive
VERSION = 1.0

[GRASS_FX]
GRASS_MATERIALS = ${terrain.join(', ')}
OCCLUDING_MATERIALS = ${roads.join(', ')}
${photo ? `; aerial photo: grass only where the picture is green
MASK_MAIN_THRESHOLD = 0.5
MASK_MIN_LUMINANCE = 0.02
MASK_MAX_LUMINANCE = 0.6` : `; plain grass texture: grass everywhere on it
MASK_MAIN_THRESHOLD = -1
MASK_MIN_LUMINANCE = -1
MASK_MAX_LUMINANCE = 1`}
SHAPE_SIZE = 1.0
SHAPE_TIDY = 0.0
SHAPE_CUT = 0.2
SHAPE_WIDTH = 1.0
`;
}

function surfacesIni() {
  return SURFACES.map(
    (s, i) => `[SURFACE_${i}]
KEY=${s.key}
FRICTION=${s.friction}
DAMPING=${s.damping}
WAV=
WAV_PITCH=0
FF_EFFECT=NULL
DIRT_ADDITIVE=${s.dirt}
IS_VALID_TRACK=${s.valid}
BLACK_FLAG_TIME=0
SIN_HEIGHT=${s.sinH}
SIN_LENGTH=${s.sinL}
IS_PITLANE=0
VIBRATION_GAIN=0
VIBRATION_LENGTH=0
`,
  ).join('\n');
}

/** Map image geometry shared by map.png and data/map.ini. */
export function mapLayout(outline, maxSize = 1024, margin = 20) {
  let x0 = Infinity, x1 = -Infinity, z0 = Infinity, z1 = -Infinity;
  for (const line of outline) for (const [x, z] of line) {
    x0 = Math.min(x0, x); x1 = Math.max(x1, x);
    z0 = Math.min(z0, z); z1 = Math.max(z1, z);
  }
  if (!isFinite(x0)) { x0 = z0 = -50; x1 = z1 = 50; }
  const scale = Math.max((x1 - x0) / (maxSize - 2 * margin), (z1 - z0) / (maxSize - 2 * margin), 0.05);
  const width = Math.ceil((x1 - x0) / scale + 2 * margin);
  const height = Math.ceil((z1 - z0) / scale + 2 * margin);
  // AC: pixel = (world + OFFSET) / SCALE_FACTOR
  return { width, height, scale, xOffset: -x0 + margin * scale, zOffset: -z0 + margin * scale, margin };
}

function mapIni(layout) {
  return `[PARAMETERS]
WIDTH=${layout.width}
HEIGHT=${layout.height}
MARGIN=${layout.margin}
SCALE_FACTOR=${layout.scale.toFixed(6)}
X_OFFSET=${layout.xOffset.toFixed(4)}
Z_OFFSET=${layout.zOffset.toFixed(4)}
DRAWING_SIZE=10
`;
}

/**
 * Build the KN5 node tree and material list.
 * @returns {{root, materials, textureNames}}
 */
export function buildScene(track, id) {
  const used = [...new Set(track.meshes.map((m) => m.material))];
  const materials = used.map((name) => {
    const spec = materialSpec(name);
    if (!spec) throw new Error('Unknown material ' + name);
    return {
      name: 'rd_' + name,
      shader: spec.shader || 'ksPerPixel',
      alphaTested: !!spec.alphaTested,
      blendMode: 0,
      depthMode: 0,
      properties: spec.properties,
      samplers: [{ name: 'txDiffuse', slot: 0, texture: spec.texture }],
    };
  });
  const children = [];
  let phys = 0;
  let vis = 0;
  for (const m of track.meshes) {
    // Physics meshes are recognised by name: a number followed by the surface key.
    const name = m.surface ? `${++phys}${m.surface}` : `${m.material}_${++vis}`;
    children.push({
      name,
      mesh: m,
      material: used.indexOf(m.material),
      castShadows: true,
      transparent: false,
    });
  }
  const sp = track.spawns;
  if (sp) {
    sp.grid.forEach((mat, i) => {
      children.push({ name: `AC_START_${i}`, matrix: mat, children: [] });
      children.push({ name: `AC_PIT_${i}`, matrix: mat, children: [] });
    });
    children.push({ name: 'AC_HOTLAP_START_0', matrix: sp.hotlap, children: [] });
    children.push({ name: 'AC_TIME_0_L', matrix: sp.timeL, children: [] });
    children.push({ name: 'AC_TIME_0_R', matrix: sp.timeR, children: [] });
  }
  return {
    root: { name: id, children },
    materials,
    textureNames: used.map((n) => materialSpec(n).texture),
  };
}

/**
 * @param {object} track    result of buildTrack()
 * @param {object} meta     {name, description, country, city, author}
 * @param {object} assets   {textures: {fileName: Uint8Array}, preview, outline, map: Uint8Array (PNG)}
 * @returns {{id, files: Object<string, Uint8Array|string>, kn5Size}}
 */
export function packageTrack(track, meta, assets) {
  const id = slugify(meta.name);
  const scene = buildScene(track, id);
  const textures = scene.textureNames.map((name) => {
    const data = assets.textures[name];
    if (!data) throw new Error('Missing texture ' + name);
    return { name, data };
  });
  const kn5 = writeKn5({ textures, materials: scene.materials, root: scene.root });
  const base = `content/tracks/${id}/`;
  const layout = mapLayout(track.outline);
  const lengthM = Math.round(track.stats.mainKm ? track.stats.mainKm * 1000 : track.spawns?.length || 0);
  const ui = {
    name: meta.name || id,
    description:
      meta.description ||
      `Real-world roads generated with RealDrive from OpenStreetMap data (© OpenStreetMap contributors) and open elevation data.` +
        (meta.credits?.length ? ' ' + meta.credits.join('. ') + '.' : meta.imageryCredit ? ` Aerial imagery: ${meta.imageryCredit}.` : ''),
    tags: ['realdrive', 'openstreetmap', track.stats.mainKm ? 'point to point' : 'open world', 'real road'],
    geotags: [track.center[0].toFixed(5), track.center[1].toFixed(5)],
    country: meta.country || '',
    city: meta.city || '',
    length: String(lengthM),
    width: String(Math.round(track.spawns?.width || 7)),
    pitboxes: String(track.spawns?.grid.length || 1),
    run: 'forward',
    author: meta.author || 'RealDrive',
    version: '1.0',
    url: 'https://github.com/eric-2812/Realdrive',
    year: new Date().getFullYear(),
  };
  const files = {
    [base + id + '.kn5']: kn5,
    [base + 'data/surfaces.ini']: surfacesIni(),
    [base + 'data/map.ini']: mapIni(layout),
    [base + 'ui/ui_track.json']: JSON.stringify(ui, null, 2),
    'README_REALDRIVE.txt': readme(id, meta.name, meta.credits?.length ? meta.credits : meta.imageryCredit ? [`Aerial imagery: ${meta.imageryCredit}`] : []),
  };
  const csp = cspConfig(scene.materials.map((m) => m.name));
  if (csp) files[base + 'extension/ext_config.ini'] = csp;
  if (assets.map) files[base + 'map.png'] = assets.map;
  if (assets.preview) files[base + 'ui/preview.png'] = assets.preview;
  if (assets.outline) files[base + 'ui/outline.png'] = assets.outline;
  return { id, files, kn5Size: kn5.length, layout };
}

function readme(id, name, credits = []) {
  return `RealDrive - ${name || id}
=============================================

Install (pick one):

  A) Content Manager: drag this .zip onto the Content Manager window and click Install.
  B) Manual: extract this .zip into your Assetto Corsa folder
     (the one that contains AssettoCorsa.exe). The track ends up in
     content/tracks/${id}

Then pick the track "${name || id}" in Practice mode.

Map data (c) OpenStreetMap contributors, ODbL. Elevation: Terrain Tiles
(Mapzen / AWS Open Data; sources include SRTM, NED, ETOPO1 and others).${credits.map((c) => `\n${c}.`).join('')}
Made with RealDrive - free and open source: https://github.com/eric-2812/Realdrive
`;
}
