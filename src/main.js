import './style.css';
import { MapEditor } from './ui/map.js';
import { applyI18n, getLang, setLang, t } from './ui/i18n.js';
import { fetchOsm } from './data/overpass.js';
import { REACH } from './core/backdrop.js';
import { fetchElevation, fetchFarElevation } from './data/terrain.js';
import { fetchHires, hiresForCountry } from './data/hires.js';
import { CATASTRO_CREDIT, fetchCatastroGaps } from './data/catastro.js';
import { reverseGeocode, searchPlace } from './data/geocode.js';
import { importFile } from './data/fileimport.js';
import { SOURCES, photoSize, photoZoom, sourceForCountry } from './data/imagery.js';
import { slugify } from './core/acpack.js';

// The 3D preview, textures and zip code are heavy (three.js, JSZip): load them only when building.
const loadBuildTools = () =>
  Promise.all([import('./ui/viewer.js'), import('./ui/textures.js'), import('./ui/images.js'), import('./core/acpack.js'), import('jszip')]).then(
    ([viewerMod, texMod, imgMod, packMod, zipMod]) => ({ ...viewerMod, ...texMod, ...imgMod, ...packMod, JSZip: zipMod.default }),
  );

const MAX_AREA_KM2 = 50;
const BIG_AREA_KM2 = 12;
const MAX_ROUTE_KM = 80;

const $ = (s) => document.querySelector(s);
const ui = {
  hint: $('#mode-hint'),
  status: $('#sel-status'),
  log: $('#log'),
  build: $('#btn-build'),
  result: $('#result'),
  name: $('#opt-name'),
  corridor: $('#opt-corridor'),
  width: $('#opt-width'),
  elevation: $('#opt-elevation'),
  side: $('#opt-side'),
  buildings: $('#opt-buildings'),
  trees: $('#opt-trees'),
  props: $('#opt-props'),
  photo: $('#opt-photo'),
  snap: $('#opt-snap'),
};

let viewer = null;
let last = null; // {pkg, zipBlob}
let job = null; // {abort, worker}
let placeName = '';
let routeStatus = '';

// --- Language ---------------------------------------------------------------------
function refreshLang() {
  applyI18n();
  if (placeName) ui.name.placeholder = placeName;
  for (const b of document.querySelectorAll('[data-lang]')) b.setAttribute('aria-pressed', String(b.dataset.lang === getLang()));
  if (job) ui.build.textContent = t('cancel');
  updateMode();
  updateStatus();
}
for (const b of document.querySelectorAll('[data-lang]')) b.addEventListener('click', () => {
  setLang(b.dataset.lang);
  refreshLang();
});

// --- Map editor --------------------------------------------------------------------
const editor = new MapEditor($('#map'), {
  labels: { map: t('layerMap'), satellite: t('layerSat'), terrain: t('layerTerrain') },
  onChange: () => {
    updateStatus();
  },
  onRouteStatus: (s) => {
    routeStatus = s;
    updateStatus();
  },
});

function updateMode() {
  const road = editor.mode === 'road';
  for (const b of document.querySelectorAll('[data-mode]')) b.setAttribute('aria-selected', String(b.dataset.mode === editor.mode));
  ui.hint.textContent = road ? t('hintRoad') : t('hintArea');
  $('#btn-reverse').hidden = !road;
  $('#btn-view').hidden = road;
  $('#snap-row').hidden = !road;
  $('#corridor-row').hidden = !road;
  $('#width-row').hidden = !road;
  $('#side-row').hidden = !road;
}

function selectionProblem() {
  const s = editor.summary();
  if (editor.mode === 'road' && s.km > MAX_ROUTE_KM) return t('tooLongRoute', MAX_ROUTE_KM);
  if (editor.mode === 'area' && s.km2 > MAX_AREA_KM2) return t('tooBigArea', MAX_AREA_KM2);
  return null;
}

function updateStatus() {
  const sel = editor.selection();
  const s = editor.summary();
  let text = t('nothing');
  if (sel) text = editor.mode === 'road' ? t('routeKm', s.km, s.points) : t('areaKm', s.km2);
  if (editor.mode === 'road' && routeStatus === 'loading') text = t('routeLoading');
  const problem = sel && selectionProblem();
  const failed = editor.mode === 'road' && routeStatus === 'failed' && editor.waypoints.length >= 2;
  const big = sel && !problem && editor.mode === 'area' && s.km2 > BIG_AREA_KM2;
  ui.status.textContent = problem || (failed ? `${text}. ${t('routeFailed')}` : big ? `${text}. ${t('bigArea')}` : text);
  ui.status.classList.toggle('warn', !!problem || failed);
  const routing = editor.mode === 'road' && routeStatus === 'loading';
  if (!job) ui.build.disabled = !sel || !!problem || routing;
}

for (const b of document.querySelectorAll('[data-mode]')) b.addEventListener('click', () => {
  editor.setMode(b.dataset.mode);
  updateMode();
});
$('#btn-undo').addEventListener('click', () => editor.undo());
$('#btn-reverse').addEventListener('click', () => editor.reverse());
$('#btn-clear').addEventListener('click', () => editor.clear());
$('#btn-view').addEventListener('click', () => editor.useView());
ui.snap.addEventListener('change', () => editor.setSnap(ui.snap.checked));

const showCorridor = () => {
  $('#out-corridor').textContent = `${ui.corridor.value} m`;
  editor.setCorridor(+ui.corridor.value);
};
const showWidth = () => ($('#out-width').textContent = `${ui.width.value} m`);
ui.corridor.addEventListener('input', showCorridor);
ui.width.addEventListener('input', showWidth);

// --- Search ---------------------------------------------------------------------------
const results = $('#search-results');
$('#search').addEventListener('submit', async (e) => {
  e.preventDefault();
  const q = $('#search-input').value.trim();
  if (!q) return;
  results.hidden = false;
  results.innerHTML = '<li>…</li>';
  try {
    const found = await searchPlace(q);
    results.innerHTML = '';
    if (!found.length) results.innerHTML = '<li>—</li>';
    for (const place of found) {
      const li = document.createElement('li');
      li.tabIndex = 0;
      li.textContent = place.name;
      const go = () => {
        editor.flyTo(place);
        placeName = place.name.split(',')[0];
        if (!ui.name.value) ui.name.placeholder = placeName;
        results.hidden = true;
      };
      li.addEventListener('click', go);
      li.addEventListener('keydown', (ev) => ev.key === 'Enter' && go());
      results.appendChild(li);
    }
  } catch (err) {
    results.innerHTML = '';
    const li = document.createElement('li');
    li.textContent = `${t('error')}: ${err.message}`;
    results.appendChild(li);
  }
});
document.addEventListener('click', (e) => {
  if (!e.target.closest('#search')) results.hidden = true;
});

// --- Tabs ------------------------------------------------------------------------------
function showTab(tab) {
  for (const b of document.querySelectorAll('[data-tab]')) b.setAttribute('aria-selected', String(b.dataset.tab === tab));
  $('#map').hidden = tab !== 'map';
  $('#viewer').hidden = tab !== '3d';
  if (tab === 'map') editor.map.invalidateSize();
  if (tab === '3d') viewer?.resize();
}
for (const b of document.querySelectorAll('[data-tab]')) b.addEventListener('click', () => showTab(b.dataset.tab));

// --- Log ----------------------------------------------------------------------------------
function log(text, cls = '') {
  const li = document.createElement('li');
  li.textContent = text;
  if (cls) li.className = cls;
  ui.log.appendChild(li);
  return li;
}

// --- Build ----------------------------------------------------------------------------------
/** The library of 3D models (trees, cars, street furniture). A track without it still works. */
let modelsPromise = null;
function loadModels() {
  modelsPromise ??= fetch(new URL('models/models.bin', document.baseURI)).then((r) => {
    if (!r.ok) throw new Error('HTTP ' + r.status);
    return r.arrayBuffer();
  }).catch((err) => {
    modelsPromise = null; // try again next time
    console.warn('3D models not loaded:', err.message);
    return null;
  });
  return modelsPromise;
}
/** Start a worker that belongs to the current job, so cancelling stops it. */
function startWorker(worker) {
  job.workers.add(worker);
  return worker;
}
function stopWorker(worker) {
  worker.terminate();
  job?.workers.delete(worker);
}
/** Send a message to a worker and wait for its answer. */
function ask(worker, payload, transfer = [], onProgress = () => {}) {
  return new Promise((resolve, reject) => {
    job.abort.signal.addEventListener('abort', () => reject(new DOMException('Aborted', 'AbortError')), { once: true });
    worker.onmessage = (e) => {
      if (e.data.progress) onProgress(e.data.progress);
      else if (e.data.error) reject(new Error(e.data.error));
      else resolve(e.data);
    };
    worker.onerror = (e) => reject(new Error(e.message || 'Worker failed'));
    worker.postMessage(payload, transfer);
  });
}
const trackWorker = () => startWorker(new Worker(new URL('./worker.js', import.meta.url), { type: 'module' }));
const imageryWorker = () => startWorker(new Worker(new URL('./imagery-worker.js', import.meta.url), { type: 'module' }));
const textureWorker = () => startWorker(new Worker(new URL('./texture-worker.js', import.meta.url), { type: 'module' }));

/** Every buffer inside an elevation object, to hand it over without copying. */
const elevationBuffers = (el) => (el ? [...el.tiles, ...(el.far?.tiles || [])].map((x) => x.heights.buffer).concat((el.hires || []).map((r) => r.data.buffer)) : []);
const copyElevation = (el) => {
  const tiles = (list) => list.map((x) => ({ ...x, heights: x.heights.slice() }));
  return el && { zoom: el.zoom, tiles: tiles(el.tiles), hires: el.hires?.map((r) => ({ ...r, data: r.data.slice() })), far: el.far && { zoom: el.far.zoom, tiles: tiles(el.far.tiles) } };
};

const nextFrame = () => new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r)));

async function build() {
  if (job) {
    job.abort.abort();
    job.workers.forEach((w) => w.terminate());
    return;
  }
  const sel = editor.selection();
  if (!sel || selectionProblem()) return;
  job = { abort: new AbortController(), workers: new Set() };
  const signal = job.abort.signal;
  ui.build.textContent = t('cancel');
  ui.result.hidden = true;
  ui.log.innerHTML = '';
  last = null;
  try {
    const route = sel.route || null;
    const corridor = +ui.corridor.value;
    const dataSel = route ? { route, corridor } : { box: sel.box };
    // The country decides the elevation and aerial photo sources (open national data where there is some).
    const mid = route ? route[Math.floor(route.length / 2)] : [(sel.box.south + sel.box.north) / 2, (sel.box.west + sel.box.east) / 2];
    const wherePromise = reverseGeocode(mid[0], mid[1]);
    const credits = [];
    // Roads are always fetched: even a lone road needs them to find its bridges and tunnels.
    const li = log(t('stOsm'));
    let retryLi = null;
    const osm = await fetchOsm(dataSel, { buildings: ui.buildings.checked, trees: ui.trees.checked }, {
      signal,
      onStatus: (st) => {
        if (st.stage) li.textContent = t(st.stage === 'roads' ? 'stOsmRoads' : 'stOsmExtras', st.done, st.total);
        else if (st.retry) {
          retryLi = retryLi || log('');
          retryLi.textContent = t('osmRetry', st.retry);
        } else if (st.extrasFailed) log(t('osmNoExtras'), 'err');
      },
    });
    retryLi?.remove();
    li.textContent = t('stOsmDone', osm.roads.length, osm.buildings.length);
    // An area with no streets can't become a track: stop before downloading the terrain.
    if (!route && !osm.roads.length) throw new Error('There are no roads in the selection.');
    // Spain: fill the places where OSM has no buildings with the official Cadastre.
    if (ui.buildings.checked && (await wherePromise).code === 'es') {
      const cli = log(t('stCatastro', 0, '…'));
      try {
        const cat = await fetchCatastroGaps(dataSel, osm.buildings, { signal, onProgress: (d, n) => (cli.textContent = t('stCatastro', d, n)) });
        osm.buildings.push(...cat.buildings);
        if (cat.buildings.length) credits.push(CATASTRO_CREDIT);
        if (cat.buildings.length || !cat.failed) cli.textContent = t('stCatastroDone', cat.buildings.length);
        else cli.remove();
        if (cat.failed) log(t('catastroPartial', cat.failed, cat.cells));
      } catch (err) {
        if (err.name === 'AbortError' || signal.aborted) throw err;
        cli.textContent = t('catastroPartial', 1, 1);
      }
    }
    let elevation = null;
    if (ui.elevation.checked) {
      const li = log(t('stDem', 0, '…'));
      elevation = await fetchElevation(dataSel, { signal, onProgress: (d, n) => (li.textContent = t('stDem', d, n)) });
      // The hills around, for the horizon. Nice to have: the track is fine without it.
      const farPromise = fetchFarElevation(dataSel, REACH, { signal }).catch(() => null);
      // LiDAR elevation where the country publishes it (Spain, France, USA).
      const country = hiresForCountry((await wherePromise).code);
      if (country) {
        const hli = log(t('stHires', '', 0, '…'));
        try {
          const hires = await fetchHires(dataSel, country, { signal, onProgress: (d, n) => (hli.textContent = t('stHires', '', d, n)) });
          if (hires.rasters.length) {
            elevation.hires = hires.rasters;
            credits.push(hires.credit);
            hli.textContent = t('stHiresDone', hires.name, hires.res);
          } else hli.textContent = t('hiresFailed');
        } catch (err) {
          if (err.name === 'AbortError' || signal.aborted) throw err;
          hli.textContent = t('hiresFailed');
        }
      }
      elevation.far = await farPromise;
    }
    if (signal.aborted) throw new DOMException('Aborted', 'AbortError');
    const toolsPromise = loadBuildTools();
    const stageLi = log('');
    const usePhoto = ui.photo.checked && typeof OffscreenCanvas !== 'undefined';
    const opts = {
      photo: usePhoto,
      corridor,
      routeWidth: +ui.width.value,
      sideRoads: ui.side.checked,
      buildings: ui.buildings.checked,
      trees: ui.trees.checked,
      props: ui.props.checked,
      start: sel.start,
    };
    const buildPayload = { route, box: sel.box || null, osm, elevation, opts, models: await loadModels() };
    const onStage = (stage) => (stageLi.textContent = t('stBuild')[stage] || stage);
    // The elevation tiles are transferred to the worker; keep a copy in case we rebuild without photos.
    const elevationCopy = usePhoto ? copyElevation(elevation) : null;
    const builder = trackWorker();
    let { track } = await ask(builder, { id: 1, ...buildPayload }, elevationBuffers(elevation), onStage);
    const where = await wherePromise;
    let previews = {};
    let imageryCredit = '';
    if (usePhoto) {
      const sourceKey = sourceForCountry(where.code);
      const src = SOURCES[sourceKey];
      const size = photoSize(track.photoChunks.length);
      const zoom = photoZoom(track.center[0], 256 / size, src.maxZoom);
      const photoLi = log(t('stPhoto', src.name, 0, track.photoChunks.length));
      try {
        const { result: photos } = await ask(
          imageryWorker(),
          { chunks: track.photoChunks, center: track.center, source: sourceKey, size, zoom, previewSize: track.photoChunks.length > 200 ? 128 : track.photoChunks.length > 50 ? 256 : 512, backdrop: track.backdrop, plants: opts.trees },
          [],
          ([d, n]) => (photoLi.textContent = t('stPhoto', src.name, d, n)),
        );
        if (photos.plants.length) {
          onStage('trees');
          const { planted } = await ask(builder, { id: 2, plants: photos.plants });
          track.meshes.push(...planted.meshes);
          track.stats.trees += planted.count;
          track.stats.triangles += planted.meshes.reduce((n, m) => n + m.indices.length / 3, 0);
        }
        if (signal.aborted) throw new DOMException('Aborted', 'AbortError');
        track.photoTextures = photos.textures;
        previews = photos.previews;
        imageryCredit = src.credit;
        credits.push(src.credit);
        if (photos.missing) log(t('photoMissing', photos.missing));
        if (src.personalOnly) log(t('photoPersonal'));
      } catch (err) {
        if (err.name === 'AbortError' || signal.aborted) throw err;
        console.error(err);
        photoLi.textContent = t('photoFailed');
        buildPayload.opts = { ...opts, photo: false };
        buildPayload.elevation = elevationCopy;
({ track } = await ask(trackWorker(), { id: 1, ...buildPayload }, elevationBuffers(elevationCopy), onStage));
        previews = {};
      }
    }
    if (signal.aborted) throw new DOMException('Aborted', 'AbortError');
    stageLi.textContent = t('stDone', track.stats);

    const tools = await toolsPromise;
    if (signal.aborted) throw new DOMException('Aborted', 'AbortError');
    if (!viewer) viewer = new tools.Viewer($('#viewer'));
    $('[data-tab="3d"]').disabled = false;
    showTab('3d');
    viewer.show(track, previews);
    // The game's versions of the textures, prepared while the preview appears.
    const photoTextures = track.photoTextures || {};
    const names = tools.texturesFor([...new Set(track.meshes.map((m) => m.material))]).filter((n) => !photoTextures[`rd_${n}.dds`]);
    const texturesPromise = ask(textureWorker(), { names, base: document.baseURI });
    texturesPromise.catch(() => {});
    await nextFrame();

    const packLi = log(t('stPack'));
    const name = ui.name.value.trim() || placeName || ui.name.placeholder || 'RealDrive';
    const [preview, outline, map] = await Promise.all([viewer.snapshot(), tools.outlineImage(track), tools.mapImage(track)]);
    const pkg = tools.packageTrack(track, { name, country: where.country, city: where.city, credits }, {
      textures: { ...(await texturesPromise).result, ...photoTextures },
      preview,
      outline,
      map,
    });
    const zip = new tools.JSZip();
    for (const [path, data] of Object.entries(pkg.files)) zip.file(path, data);
    const zipBlob = await zip.generateAsync({ type: 'blob', compression: 'DEFLATE', compressionOptions: { level: 6 } });
    last = { pkg, zipBlob, name };
    packLi.textContent = t('stZip', zipBlob.size / 1e6);
    packLi.className = 'ok';
    ui.result.hidden = false;
    $('#btn-install').hidden = !('showDirectoryPicker' in window);
  } catch (err) {
    if (err.name === 'AbortError' || signal.aborted) log(t('cancelled'), 'err');
    else {
      console.error(err);
      const msg = err.code === 'OSM_BUSY' ? t('osmBusy') : /^Nothing selected|no roads/i.test(err.message) ? t('nothingHere') : err.message;
      log(`${t('error')}: ${msg}`, 'err');
    }
  } finally {
    [...job.workers].forEach(stopWorker);
    job = null;
    ui.build.textContent = t('build');
    updateStatus();
  }
}
ui.build.addEventListener('click', build);

function saveBlob(blob, filename) {
  const a = document.createElement('a');
  a.href = URL.createObjectURL(blob);
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(a.href), 30000);
}

$('#btn-download').addEventListener('click', () => {
  if (last) saveBlob(last.zipBlob, `${last.pkg.id}.zip`);
});

$('#btn-install').addEventListener('click', async () => {
  if (!last) return;
  try {
    const li = log(t('pickAcFolder'));
    const root = await window.showDirectoryPicker({ id: 'assettocorsa', mode: 'readwrite' });
    try {
      await root.getDirectoryHandle('content');
    } catch {
      li.textContent = t('notAcFolder');
      li.className = 'err';
      return;
    }
    for (const [path, data] of Object.entries(last.pkg.files)) {
      if (!path.startsWith('content/')) continue;
      const parts = path.split('/');
      let dir = root;
      for (const p of parts.slice(0, -1)) dir = await dir.getDirectoryHandle(p, { create: true });
      const fh = await dir.getFileHandle(parts.at(-1), { create: true });
      const w = await fh.createWritable();
      await w.write(data);
      await w.close();
    }
    li.textContent = t('installed', last.pkg.id);
    li.className = 'ok';
  } catch (err) {
    if (err.name !== 'AbortError') log(`${t('error')}: ${err.message}`, 'err');
  }
});

$('#btn-tour').addEventListener('click', () => {
  showTab('3d');
  $('#stage').scrollIntoView({ block: 'nearest' }); // on phones the panel can be covering it
  viewer?.startTour();
});

function projectJson() {
  return {
    realdrive: 1,
    name: ui.name.value,
    selection: editor.toJSON(),
    options: {
      corridor: +ui.corridor.value,
      width: +ui.width.value,
      elevation: ui.elevation.checked,
      side: ui.side.checked,
      buildings: ui.buildings.checked,
      trees: ui.trees.checked,
      photo: ui.photo.checked,
      snap: ui.snap.checked,
    },
  };
}

$('#btn-save').addEventListener('click', () => {
  const json = JSON.stringify(projectJson(), null, 1);
  saveBlob(new Blob([json], { type: 'application/json' }), `${slugify(ui.name.value || placeName || 'track')}.realdrive.json`);
});

function loadProject(p) {
  const o = p.options || {};
  if (p.name) ui.name.value = p.name;
  if (o.corridor) ui.corridor.value = o.corridor;
  if (o.width) ui.width.value = o.width;
  for (const k of ['elevation', 'side', 'buildings', 'trees', 'photo', 'snap']) if (k in o) ui[k].checked = !!o[k];
  showCorridor();
  showWidth();
  editor.snap = ui.snap.checked;
  editor.load(p.selection || {});
  updateMode();
}

// --- Drag and drop ---------------------------------------------------------------------------
const drop = $('#drop');
let dragDepth = 0;
const hasFiles = (e) => [...(e.dataTransfer?.types || [])].includes('Files');
window.addEventListener('dragenter', (e) => {
  if (!hasFiles(e)) return;
  e.preventDefault();
  dragDepth++;
  drop.hidden = false;
});
window.addEventListener('dragover', (e) => {
  if (hasFiles(e)) e.preventDefault();
});
window.addEventListener('dragleave', () => {
  dragDepth = Math.max(0, dragDepth - 1);
  if (!dragDepth) drop.hidden = true;
});
window.addEventListener('drop', async (e) => {
  if (!hasFiles(e)) return;
  e.preventDefault();
  dragDepth = 0;
  drop.hidden = true;
  const file = e.dataTransfer.files[0];
  if (!file) return;
  try {
    const r = await importFile(file);
    showTab('map');
    if (r.project) loadProject(r.project);
    else if (r.route) {
      editor.loadRoute(r.route);
      updateMode();
    } else if (r.box) {
      editor.loadBox(r.box);
      updateMode();
    }
    if (!ui.name.value) ui.name.value = file.name.replace(/\.(realdrive\.json|gpx|kml|geojson|json)$/i, '');
  } catch (err) {
    ui.log.innerHTML = '';
    log(`${t('error')}: ${err.message}`, 'err');
  }
});

// --- Start -----------------------------------------------------------------------------------
showCorridor();
showWidth();
refreshLang();
