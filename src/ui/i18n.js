// Interface text in Spanish and English.

const STRINGS = {
  es: {
    tagline: 'Carreteras reales para Assetto Corsa. Gratis y open source.',
    step1: 'Dibuja',
    step2: 'Ponle nombre',
    step3: 'Elige qué incluir',
    step4: 'Genera y juega',
    search: 'Busca un lugar, carretera o lat, lon',
    modeRoad: 'Carretera',
    modeArea: 'Zona',
    hintRoad: 'Haz clic donde empieza y donde acaba. Añade puntos intermedios para elegir el camino. Arrastra un punto para moverlo, clic derecho para quitarlo.',
    hintArea: 'Haz clic en dos esquinas para marcar la zona. Arrastra la bandera a donde quieras empezar.',
    undo: 'Deshacer',
    reverse: 'Invertir',
    clear: 'Borrar',
    useView: 'Usar vista del mapa',
    snap: 'Seguir carreteras reales',
    dropHint: 'También puedes arrastrar aquí un archivo GPX, KML, GeoJSON o un proyecto .realdrive.json.',
    dropHere: 'Suelta el archivo para cargarlo',
    name: 'Nombre del circuito',
    namePlaceholder: 'Mi carretera',
    corridor: 'Ancho a cada lado de la carretera',
    roadWidth: 'Ancho de la carretera',
    sideRoads: 'Calles y cruces cercanos',
    buildings: 'Edificios',
    trees: 'Árboles y bosques',
    elevation: 'Relieve real (colinas y pendientes)',
    build: 'Generar circuito',
    building: 'Generando…',
    cancel: 'Cancelar',
    download: 'Descargar .zip para Assetto Corsa',
    installFolder: 'Instalar directamente en Assetto Corsa',
    tour: 'Recorrer la carretera',
    saveProject: 'Guardar proyecto',
    tabMap: 'Mapa',
    tab3d: 'Vista 3D',
    howInstall: 'Cómo instalarlo',
    install1: '<b>Content Manager:</b> arrastra el .zip a la ventana de Content Manager y pulsa Instalar.',
    install2: '<b>Sin Content Manager:</b> descomprime el .zip dentro de la carpeta de Assetto Corsa (donde está AssettoCorsa.exe).',
    install3: 'Elige el circuito en modo Práctica.',
    nothing: 'Dibuja una carretera o una zona en el mapa para empezar.',
    routeKm: (km, n) => `${km.toFixed(1).replace('.', ',')} km, ${n} puntos`,
    areaKm: (a) => `${a.toFixed(2).replace('.', ',')} km²`,
    routeLoading: 'Buscando la carretera…',
    routeFailed: 'No se pudo seguir la carretera; se usan líneas rectas.',
    tooBigArea: (max) => `Zona demasiado grande. Máximo ${max} km².`,
    tooLongRoute: (max) => `Carretera demasiado larga. Máximo ${max} km.`,
    stOsm: 'Descargando datos de OpenStreetMap…',
    stOsmDone: (r, b) => `OpenStreetMap: ${r} carreteras, ${b} edificios.`,
    stDem: (d, n) => `Descargando relieve: ${d}/${n}`,
    stBuild: {
      roads: 'Preparando carreteras…',
      terrain: 'Modelando el terreno…',
      ribbons: 'Asfaltando…',
      buildings: 'Levantando edificios…',
      trees: 'Plantando árboles…',
      spawns: 'Colocando la parrilla de salida…',
    },
    stPack: 'Empaquetando para Assetto Corsa…',
    cancelled: 'Cancelado.',
    stDone: (s) => `Listo: ${s.roadKm.toFixed(1).replace('.', ',')} km de carretera, ${s.buildings} edificios, ${s.trees} árboles, ${Math.round(s.triangles / 1000)}k triángulos.`,
    stZip: (mb) => `Archivo: ${mb.toFixed(1).replace('.', ',')} MB`,
    installed: (id) => `Instalado en content/tracks/${id}. Abre Assetto Corsa y búscalo en Práctica.`,
    pickAcFolder: 'Elige la carpeta de Assetto Corsa (la que contiene AssettoCorsa.exe).',
    notAcFolder: 'Esa carpeta no parece la de Assetto Corsa (no tiene "content").',
    error: 'Error',
    credits: 'Datos © colaboradores de OpenStreetMap. Relieve: Terrain Tiles (AWS Open Data). Rutas: OSRM.',
    source: 'Código fuente',
    license: 'licencia MIT.',
    layerMap: 'Mapa',
    layerSat: 'Satélite',
    layerTerrain: 'Relieve',
    bigArea: 'Zona grande: tardará más, el terreno tendrá menos detalle y se incluyen como máximo 20.000 edificios (los más cercanos a la bandera).',
    osmBusy: 'Los servidores de OpenStreetMap están ocupados. Vuelve a intentarlo en un minuto.',
    nothingHere: 'No hay carreteras en la zona elegida. Elige otra zona con calles.',
    noAffil: 'No afiliado a Kunos Simulazioni.',
  },
  en: {
    tagline: 'Real roads for Assetto Corsa. Free and open source.',
    step1: 'Draw it',
    step2: 'Name it',
    step3: 'Pick what to include',
    step4: 'Build and play',
    search: 'Search a place, road or lat, lon',
    modeRoad: 'Road',
    modeArea: 'Area',
    hintRoad: 'Click where it starts and where it ends. Add points in between to pick the way. Drag a point to move it, right-click to remove it.',
    hintArea: 'Click two corners to mark the area. Drag the flag to where you want to start.',
    undo: 'Undo',
    reverse: 'Reverse',
    clear: 'Clear',
    useView: 'Use map view',
    snap: 'Follow real roads',
    dropHint: 'You can also drop a GPX, KML, GeoJSON file or a .realdrive.json project here.',
    dropHere: 'Drop the file to load it',
    name: 'Track name',
    namePlaceholder: 'My road',
    corridor: 'Width each side of the road',
    roadWidth: 'Road width',
    sideRoads: 'Nearby streets and junctions',
    buildings: 'Buildings',
    trees: 'Trees and forests',
    elevation: 'Real terrain (hills and slopes)',
    build: 'Build track',
    building: 'Building…',
    cancel: 'Cancel',
    download: 'Download .zip for Assetto Corsa',
    installFolder: 'Install straight into Assetto Corsa',
    tour: 'Drive along the road',
    saveProject: 'Save project',
    tabMap: 'Map',
    tab3d: '3D view',
    howInstall: 'How to install',
    install1: '<b>Content Manager:</b> drag the .zip onto the Content Manager window and click Install.',
    install2: '<b>Without Content Manager:</b> extract the .zip into your Assetto Corsa folder (where AssettoCorsa.exe is).',
    install3: 'Pick the track in Practice mode.',
    nothing: 'Draw a road or an area on the map to start.',
    routeKm: (km, n) => `${km.toFixed(1)} km, ${n} points`,
    areaKm: (a) => `${a.toFixed(2)} km²`,
    routeLoading: 'Finding the road…',
    routeFailed: 'Could not follow the road; using straight lines.',
    tooBigArea: (max) => `Area too large. Maximum ${max} km².`,
    tooLongRoute: (max) => `Road too long. Maximum ${max} km.`,
    stOsm: 'Downloading OpenStreetMap data…',
    stOsmDone: (r, b) => `OpenStreetMap: ${r} roads, ${b} buildings.`,
    stDem: (d, n) => `Downloading terrain: ${d}/${n}`,
    stBuild: {
      roads: 'Preparing roads…',
      terrain: 'Shaping the terrain…',
      ribbons: 'Laying asphalt…',
      buildings: 'Raising buildings…',
      trees: 'Planting trees…',
      spawns: 'Placing the starting grid…',
    },
    stPack: 'Packing for Assetto Corsa…',
    cancelled: 'Cancelled.',
    stDone: (s) => `Done: ${s.roadKm.toFixed(1)} km of road, ${s.buildings} buildings, ${s.trees} trees, ${Math.round(s.triangles / 1000)}k triangles.`,
    stZip: (mb) => `File: ${mb.toFixed(1)} MB`,
    installed: (id) => `Installed to content/tracks/${id}. Open Assetto Corsa and find it in Practice.`,
    pickAcFolder: 'Pick your Assetto Corsa folder (the one with AssettoCorsa.exe).',
    notAcFolder: 'That folder does not look like Assetto Corsa (no "content" folder).',
    error: 'Error',
    credits: 'Data © OpenStreetMap contributors. Terrain: Terrain Tiles (AWS Open Data). Routing: OSRM.',
    source: 'Source code',
    license: 'MIT licence.',
    layerMap: 'Map',
    layerSat: 'Satellite',
    layerTerrain: 'Terrain',
    bigArea: 'Large area: it takes longer, the terrain gets less detail and at most 20,000 buildings are included (the ones nearest the flag).',
    osmBusy: 'OpenStreetMap servers are busy. Try again in a minute.',
    nothingHere: 'There are no roads in the chosen area. Pick an area with streets.',
    noAffil: 'Not affiliated with Kunos Simulazioni.',
  },
};

let lang = (() => {
  try {
    const saved = localStorage.getItem('rd-lang');
    if (saved && STRINGS[saved]) return saved;
  } catch {}
  return (navigator.language || 'es').toLowerCase().startsWith('es') ? 'es' : 'en';
})();

export const t = (key, ...args) => {
  const v = STRINGS[lang][key] ?? STRINGS.en[key] ?? key;
  return typeof v === 'function' ? v(...args) : v;
};

export const getLang = () => lang;

export function setLang(l) {
  lang = STRINGS[l] ? l : 'en';
  try {
    localStorage.setItem('rd-lang', lang);
  } catch {}
  applyI18n();
}

export function applyI18n(root = document) {
  document.documentElement.lang = lang;
  for (const el of root.querySelectorAll('[data-i18n]')) el.textContent = t(el.dataset.i18n);
  for (const el of root.querySelectorAll('[data-i18n-html]')) el.innerHTML = t(el.dataset.i18nHtml);
  for (const el of root.querySelectorAll('[data-i18n-placeholder]')) el.placeholder = t(el.dataset.i18nPlaceholder);
}
