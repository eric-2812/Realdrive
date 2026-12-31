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

import { RELIEF } from './facades.js';
import { writeKn5 } from './kn5.js';

const shading = (ambient, diffuse, specular = 0.05, exp = 8) => [
  { name: 'ksAmbient', a: ambient },
  { name: 'ksDiffuse', a: diffuse },
  { name: 'ksSpecular', a: specular },
  { name: 'ksSpecularEXP', a: exp },
  { name: 'ksEmissive', c: [0, 0, 0] },
  { name: 'ksAlphaRef', a: 0 },
];

// Texture names are the files in public/tex; on disk in the KN5 they are "rd_<name>.dds".
const plain = (tex, props) => ({ maps: { txDiffuse: tex }, properties: props });
const bumpy = (tex, props) => ({
  maps: { txDiffuse: tex, txNormal: tex + '_n' },
  shader: 'ksPerPixelNM',
  properties: [...props, { name: 'fresnelC', a: 0 }, { name: 'fresnelEXP', a: 5 }, { name: 'fresnelMaxLevel', a: 0 }, { name: 'isAdditive', a: 0 }, { name: 'nmObjectSpace', a: 0 }],
});
/**
 * ksMultilayer: colour = txDiffuse x (detail textures weighted by txMask) x magicMult.
 * Details repeat every 1/mult metres in world space and average mid grey, so with
 * magicMult 2 the big texture keeps its colour and gains fine grain up close.
 */
const layered = (diffuse, mask, details, repeats, props) => ({
  maps: { txDiffuse: diffuse, txMask: mask, txDetailR: details[0], txDetailG: details[1], txDetailB: details[2], txDetailA: details[3] },
  shader: 'ksMultilayer',
  properties: [...props, ...['multR', 'multG', 'multB', 'multA'].map((name, i) => ({ name, a: 1 / repeats[i] })), { name: 'magicMult', a: 2 }],
});
const road = (tex, detail, repeat, spec) => layered(tex, 'mask_r', [detail, detail, detail, detail], [repeat, repeat, repeat, repeat], shading(0.42, 0.42, spec, 14));
/** Mirrors the sky at grazing angles, like glass and car paint. */
const glossy = (tex, props, face = 0.06, max = 0.5, exp = 4) => ({ maps: { txDiffuse: tex }, shader: 'ksPerPixelReflection', properties: [...props, { name: 'fresnelC', a: face }, { name: 'fresnelEXP', a: exp }, { name: 'fresnelMaxLevel', a: max }, { name: 'isAdditive', a: 0 }] });
const cutout = (tex, props) => ({ maps: { txDiffuse: tex }, shader: 'ksPerPixelAT', alphaTested: true, cutout: true, properties: props });
const overlay = (tex, props) => ({ maps: { txDiffuse: tex }, blend: true, cutout: true, properties: props });
const wall = shading(0.44, 0.46, 0.03, 8);
const leaf = shading(0.5, 0.36, 0, 1);

/** Materials used by the builder. */
export const MATERIALS = {
  grass: plain('grass', shading(0.42, 0.42, 0.02, 4)),
  asphalt_lines: road('road_main', 'detail_asphalt', 2.2, 0.07),
  asphalt: road('road_minor', 'detail_asphalt', 2.2, 0.06),
  dirt: road('road_dirt', 'detail_gravel', 2.6, 0.02),
  verge: overlay('verge', shading(0.42, 0.42, 0.02, 4)),
  paint: overlay('paint', shading(0.44, 0.44, 0.1, 20)),
  sidewalk: plain('sidewalk', shading(0.43, 0.44, 0.04, 8)),
  kerb: plain('kerb', shading(0.43, 0.44, 0.04, 8)),
  concrete: plain('concrete', shading(0.42, 0.44, 0.04, 8)),
  roof_flat: plain('roof_flat', shading(0.42, 0.43, 0.03, 8)),
  roof_tiles: plain('roof_tiles_a', shading(0.42, 0.44, 0.05, 10)),
  roof_tiles_b: plain('roof_tiles_b', shading(0.42, 0.44, 0.05, 10)),
  fac_brick: bumpy('fac_brick', wall),
  fac_stone: bumpy('fac_stone', wall),
  fac_industrial: bumpy('fac_industrial', shading(0.42, 0.45, 0.15, 16)),
  gnd_res: bumpy('gnd_res', wall),
  gnd_shop: plain('gnd_shop', shading(0.42, 0.45, 0.12, 20)),
  fac_office: plain('fac_office', shading(0.4, 0.42, 0.28, 30)),
  rail: plain('rail', shading(0.42, 0.45, 0.3, 30)),
  guardrail: plain('guardrail', shading(0.4, 0.45, 0.35, 24)),
  lamp: plain('lamp', shading(0.38, 0.42, 0.3, 20)),
  lamp_glass: plain('lamp_glass', shading(0.6, 0.5, 0.2, 20)),
  railing: cutout('railing', shading(0.4, 0.42, 0.2, 16)),
  backdrop: plain('backdrop', shading(0.45, 0.45, 0, 4)),
  backdrop_near: plain('backdrop_near', shading(0.45, 0.45, 0, 4)),
  scarp_wall: plain('scarp_wall', shading(0.42, 0.44, 0.02, 4)),
  scarp_rock: plain('scarp_rock', shading(0.42, 0.44, 0.02, 4)),
  tree_pine: cutout('tree_pine', leaf),
  tree_fir: cutout('tree_fir', leaf),
  tree_oak: cutout('tree_oak', leaf),
  tree_broad: cutout('tree_broad', leaf),
  tree_street: cutout('tree_street', leaf),
  bush: cutout('bush', leaf),
  street: glossy('street', shading(0.42, 0.44, 0.2, 24), 0.02, 0.18),
  signs: cutout('signs', shading(0.46, 0.46, 0.15, 24)),
  tuft: cutout('tuft', leaf),
  contact: overlay('contact', shading(0.3, 0.3, 0, 1)),
  awning: plain('awning', shading(0.44, 0.44, 0.02, 6)),
  manhole: overlay('manhole', shading(0.42, 0.42, 0.25, 24)),
};
for (const n of ['hatch', 'suv', 'sedan', 'van']) MATERIALS['car_' + n] = glossy('car_' + n, shading(0.38, 0.42, 0.5, 60), 0.07, 0.55);
for (const n of ['oak', 'pine', 'broad', 'street', 'fir']) {
  MATERIALS['leaf_tree_' + n] = cutout('leaf_tree_' + n, leaf);
  MATERIALS['bark_tree_' + n] = plain('bark_tree_' + n, shading(0.44, 0.44, 0.01, 4));
}
MATERIALS.leaf_bush = cutout('leaf_bush', leaf);
for (const n of ['cabinet', 'aircon', 'planter', 'planter_b', 'rock_a', 'rock_b', 'rock_c', 'rock_d']) MATERIALS['prop_' + n] = plain('prop_' + n, shading(0.42, 0.44, 0.04, 8));
for (const n of ['fac_res_a', 'fac_res_b', 'fac_res_c', 'fac_res_d', 'fac_house_a', 'fac_house_b', 'fac_house_c']) MATERIALS[n] = plain(n, wall);
// Window panes set back in the wall: the same picture, on a surface that reflects.
for (const n of Object.keys(RELIEF)) MATERIALS[n + '_in'] = glossy(n, shading(0.4, 0.42, 0.3, 40), 0.05, 0.6);

/** Distance (m, from the middle of a 256 m chunk) past which small things aren't drawn. */
const lodOut = (name) => (name === 'tuft' ? 320 : /^(prop_|signs|street|car_|manhole|awning)/.test(name) && !/rock/.test(name) ? 750 : 0);

const PHOTO = /^photo_(-?\d+_-?\d+)$/;
/** Material for a name; "photo_<cx>_<cz>" is an aerial-photo terrain chunk. */
export function materialSpec(name) {
  if (MATERIALS[name]) return MATERIALS[name];
  const m = PHOTO.exec(name);
  if (!m) return null;
  return layered(name, 'mask_' + m[1], ['detail_grass', 'detail_soil', 'detail_hard', 'detail_litter'], [2.7, 3.1, 2.3, 3.7], shading(0.45, 0.45, 0.02, 4));
}

/** Every texture name needed by a set of materials. */
export function texturesFor(materials) {
  return [...new Set(materials.flatMap((m) => Object.values(materialSpec(m)?.maps || {})))];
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
  const roads = materialNames.filter((n) => /^rd_(asphalt|dirt|sidewalk|kerb|concrete|verge)/.test(n));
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

; rain: puddles on the asphalt, no shine on fields, slippery paint
[RAIN_FX]
PUDDLES_MATERIALS = ${roads.filter((n) => n.startsWith('rd_asphalt')).join(', ')}
SOAKING_MATERIALS = ${roads.filter((n) => n.startsWith('rd_asphalt')).join(', ')}
ROUGH_MATERIALS = ${[...terrain, ...materialNames.filter((n) => /^rd_(dirt|verge|scarp|tree_|leaf_|bark_|bush|tuft|backdrop|prop_rock)/.test(n))].join(', ')}
LINES_MATERIALS = rd_paint
${materialNames.includes('rd_lamp_glass') ? `
; street lamps light up at night
[LIGHT_SERIES_0]
MATERIALS = rd_lamp_glass
OFFSET = 0, -0.1, 0
DIRECTION = 0, -1, 0
COLOR = 1, 0.78, 0.5, 14
SPOT = 130
SPOT_SHARPNESS = 0.3
RANGE = 22
RANGE_GRADIENT_OFFSET = 0.2
FADE_AT = 260
FADE_SMOOTH = 60
` : ''}`;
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
  const SLOTS = ['txDiffuse', 'txNormal', 'txMask', 'txDetailR', 'txDetailG', 'txDetailB', 'txDetailA'];
  const materials = used.map((name) => {
    const spec = materialSpec(name);
    if (!spec) throw new Error('Unknown material ' + name);
    return {
      name: 'rd_' + name,
      shader: spec.shader || 'ksPerPixel',
      alphaTested: !!spec.alphaTested,
      blendMode: spec.blend ? 1 : 0,
      depthMode: 0,
      properties: spec.properties,
      samplers: SLOTS.filter((k) => spec.maps[k]).map((k, slot) => ({ name: k, slot, texture: `rd_${spec.maps[k]}.dds` })),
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
      castShadows: !m.hidden && !materialSpec(m.material).blend && !m.material.startsWith('backdrop'),
      transparent: !!materialSpec(m.material).blend,
      renderable: !m.hidden,
      lodOut: lodOut(m.material),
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
    textureNames: texturesFor(used).map((n) => `rd_${n}.dds`),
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
