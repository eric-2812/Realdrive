// Free aerial imagery sources. The best open source for the country is used, with
// Esri World Imagery as the worldwide fallback.

export const SOURCES = {
  pnoa: {
    name: 'PNOA (IGN España)',
    credit: 'Ortofoto PNOA © Instituto Geográfico Nacional de España (CC BY 4.0, scne.es)',
    personalOnly: false,
    maxZoom: 19,
    url: (z, x, y) =>
      `https://www.ign.es/wmts/pnoa-ma?SERVICE=WMTS&REQUEST=GetTile&VERSION=1.0.0&LAYER=OI.OrthoimageCoverage&STYLE=default&FORMAT=image/jpeg&TILEMATRIXSET=GoogleMapsCompatible&TILEMATRIX=${z}&TILEROW=${y}&TILECOL=${x}`,
  },
  ignfr: {
    name: 'IGN France (BD ORTHO)',
    credit: 'Orthophotos © IGN France (Licence Ouverte Etalab 2.0)',
    personalOnly: false,
    maxZoom: 19,
    url: (z, x, y) =>
      `https://data.geopf.fr/wmts?SERVICE=WMTS&REQUEST=GetTile&VERSION=1.0.0&LAYER=ORTHOIMAGERY.ORTHOPHOTOS&STYLE=normal&FORMAT=image/jpeg&TILEMATRIXSET=PM&TILEMATRIX=${z}&TILEROW=${y}&TILECOL=${x}`,
  },
  naip: {
    name: 'USGS NAIP',
    credit: 'Imagery: USGS The National Map (public domain)',
    personalOnly: false,
    maxZoom: 16,
    url: (z, x, y) => `https://basemap.nationalmap.gov/arcgis/rest/services/USGSImageryOnly/MapServer/tile/${z}/${y}/${x}`,
  },
  esri: {
    name: 'Esri World Imagery',
    credit: 'Imagery © Esri, Maxar, Earthstar Geographics and the GIS user community (personal use)',
    personalOnly: true,
    maxZoom: 19,
    url: (z, x, y) => `https://server.arcgisonline.com/ArcGIS/rest/services/World_Imagery/MapServer/tile/${z}/${y}/${x}`,
  },
};

/** Best source for an ISO country code (from reverse geocoding). */
export function sourceForCountry(code) {
  const c = String(code || '').toLowerCase();
  if (c === 'es') return 'pnoa';
  if (c === 'fr') return 'ignfr';
  if (c === 'us') return 'naip';
  return 'esri';
}

/**
 * Texture size per 256 m terrain chunk, so the whole track stays a sensible size:
 * about 100 megapixels in total (≈ 65 MB once compressed).
 */
export function photoSize(chunkCount) {
  if (chunkCount <= 100) return 1024; // 25 cm per pixel
  if (chunkCount <= 400) return 512; // 50 cm
  return 256; // 1 m
}

/** Zoom level whose resolution matches `metresPerPixel` at `lat`, capped by the source. */
export function photoZoom(lat, metresPerPixel, maxZoom) {
  const z = Math.ceil(Math.log2((156543.03392 * Math.cos((lat * Math.PI) / 180)) / metresPerPixel));
  return Math.max(10, Math.min(maxZoom, z));
}
