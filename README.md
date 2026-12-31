# RealDrive

**Carreteras reales para Assetto Corsa. Gratis y open source.**

### 👉 [Abrir RealDrive: eric-2812.github.io/Realdrive](https://eric-2812.github.io/Realdrive/)

Dibuja una carretera o una zona en el mapa, y RealDrive genera un circuito de Assetto Corsa con el relieve real, las calles, los cruces, los edificios y los árboles de OpenStreetMap. Descargas un `.zip`, lo arrastras a Content Manager y a conducir.

Todo se genera en tu navegador: no hay servidor, ni cuenta, ni pagos, ni colas de espera.

*English below.*

---

## Cómo se usa

1. **Dibuja**
   - **Carretera**: haz clic donde empieza y donde acaba. Los puntos se ajustan a la carretera real (OSRM). Añade puntos intermedios para elegir el camino, arrástralos para moverlos y haz clic derecho para quitarlos.
   - **Zona**: haz clic en dos esquinas (o "Usar vista del mapa"), hasta 50 km². Se genera toda la red de calles de dentro. Arrastra la bandera a donde quieras salir. En zonas grandes el terreno tiene menos detalle y se incluyen como máximo 20.000 edificios, los más cercanos a la bandera.
   - También puedes **arrastrar un archivo** al mapa: `.gpx`, `.kml`, `.geojson` o un proyecto `.realdrive.json` guardado antes.
2. **Ponle nombre.**
3. **Elige qué incluir**: relieve real, calles cercanas, edificios, árboles, coches aparcados y mobiliario urbano. En modo Carretera eliges también el ancho de la carretera y cuánto terreno se genera a cada lado.
4. **Genera**: verás el resultado en 3D (puedes "recorrer la carretera") y descargas el `.zip`.

### Instalarlo en Assetto Corsa

- **Con Content Manager**: arrastra el `.zip` a la ventana de Content Manager y pulsa *Install*.
- **Sin Content Manager**: descomprime el `.zip` dentro de la carpeta de Assetto Corsa (la que tiene `AssettoCorsa.exe`). El circuito queda en `content/tracks/rd_<nombre>`.
- **En Chrome/Edge** también puedes pulsar *Instalar directamente en Assetto Corsa* y elegir la carpeta del juego.

Después búscalo en modo Práctica.

## Qué genera

| | |
|---|---|
| Foto aérea real | El suelo y las azoteas llevan la ortofoto real de la zona (hasta 25 cm por píxel), comprimida en DXT1. Se usa la mejor fuente abierta del país: PNOA (España, CC BY 4.0), IGN (Francia, Licence Ouverte), USGS NAIP (EE. UU., dominio público); en el resto del mundo, Esri World Imagery (solo uso personal). |
| Relieve LIDAR | En España, Francia y EE. UU. se usa el relieve oficial de alta resolución: IGN MDT05 (5 m), IGN RGE ALTI (1–2 m) y USGS 3DEP (1–3 m). En el resto, Terrain Tiles. En el Garraf, Terrain Tiles se desviaba de media 6 m (hasta 27 m). |
| Terreno | Malla adaptativa: fina (~1,5 m) junto a carreteras y edificios y gruesa en el resto, sin grietas. El terreno nunca queda por encima del asfalto. Relieve real (Terrain Tiles de AWS: SRTM, NED y otros), aplanada bajo las carreteras y con taludes suaves a los lados. Superficie física `GRASS`. |
| Suelo de cerca | La foto aérea se mezcla con texturas de detalle (hierba, tierra, suelo duro, hojarasca) según lo que se ve en ella, con el shader `ksMultilayer`. Los taludes casi verticales llevan muro de piedra o roca. |
| Horizonte | El paisaje sigue unos 9 km más allá del circuito, con relieve real y foto aérea. Solo visual. |
| Carreteras | Asfalto con rodadas, parches y grietas, y grano fino de cerca; caminos de tierra (`DIRT`); anchos según `width`/`lanes` de OSM. Las líneas son pintura aparte: se cortan en los cruces, hay líneas de detención y pasos de cebra donde OSM los tiene. |
| Túneles y puentes | Detectados con las etiquetas `tunnel`/`bridge` de OSM: el túnel va recto bajo la montaña, con paredes y techo; los puentes llevan barandillas. |
| Edificios del Catastro | En España, donde OpenStreetMap no tiene edificios se completan con el Catastro (INSPIRE): huella oficial y número real de plantas de cada parte del edificio. |
| Calles | Aceras con bordillo que llegan hasta las fachadas, solo donde hay edificios (cortadas en los cruces, respetando `sidewalk` de OSM), y farolas. En carretera, arcén de grava. Quitamiedos de acero donde el terreno cae junto a la carretera y donde OSM los tiene (`barrier=guard_rail`). |
| Custom Shaders Patch | `extension/ext_config.ini` con hierba 3D (Grass FX) que crece solo donde la foto aérea es verde, charcos con lluvia (RainFX) y farolas que se encienden de noche. Sin CSP se ignora. |
| Edificios | Huellas reales de OSM (también multipolígonos con patios), altura por `height`/`building:levels` o por tipo. Fachadas por tipo (viviendas, ladrillo, oficinas acristaladas, naves, piedra, casas) horneadas desde modelos 3D, con ventanas distintas entre sí; cerca de la carretera, ventanas y puertas hundidas de verdad en el muro, con cristal que refleja, toldos, bajantes, antenas y aires acondicionados; balcones con barandilla, cornisas, aleros y chimeneas en 3D; planta baja con escaparates o portales; tejados de teja a dos o cuatro aguas o piramidales (según `roof:shape`) y apoyados en el terreno. Paredes con colisión. |
| Árboles | Se plantan donde se ven en la foto aérea, además de los árboles sueltos de OSM. Cinco especies y arbustos, según `leaf_type`, latitud y altitud, apoyados en la malla del terreno. Junto a la carretera son modelos 3D con tronco, ramas y hojas; a lo lejos, imágenes de esos mismos modelos. Matas de hierba en los arcenes y arbustos y rocas en los taludes. |
| Calle | Coches aparcados (con colisión, nunca en la parrilla de salida), farolas, señales de stop, ceda, paso de cebra y curva, paneles direccionales en curvas cerradas, hitos, contenedores, papeleras, bancos, bolardos, tapas de alcantarilla y muros de contención. Se puede desactivar. |
| Salida | Parrilla y boxes (`AC_START_n`, `AC_PIT_n`), vuelta rápida y línea de tiempo. |
| Extras | `ui_track.json`, imagen de vista previa, contorno, minimapa (`map.png` + `map.ini`) y `surfaces.ini`. |

El modelo se escribe directamente en formato **KN5** (versión 5) con texturas DDS con mipmaps, sin necesidad de ksEditor ni Blender.

## Estado

Proyecto joven. El formato KN5 que se genera está verificado (se vuelve a leer en los tests), pero conviene reportar cualquier circuito que no cargue bien en el juego. Cosas que aún no hace:

- Línea de IA (`fast_lane.ai`): de momento no hay rivales de IA, solo Práctica / conducción libre.
- Exportar a BeamNG.

## Desarrollo

```bash
npm install
npm run dev      # servidor local en http://localhost:5173
npm test         # tests del generador y del escritor KN5
npm run build    # web estática en dist/
```

La web es estática: `dist/` se puede publicar en cualquier sitio (hay un workflow para GitHub Pages en `.github/workflows/pages.yml`; actívalo en *Settings → Pages → Source: GitHub Actions*).

Estructura:

- `src/core/` — generador puro (sin DOM): geometría (`builder.js`), escritor/lector KN5 (`kn5.js`), DDS (`dds.js`), empaquetado del circuito (`acpack.js`).
- `src/data/` — OpenStreetMap (Overpass), relieve, rutas (OSRM), búsqueda (Nominatim) e importación de archivos.
- `src/ui/` — mapa (Leaflet), vista 3D (three.js), texturas, idiomas.
- `src/worker.js`, `src/imagery-worker.js`, `src/texture-worker.js` — geometría, fotos aéreas y texturas, en Web Workers.
- `public/tex/` — texturas ya horneadas. `public/models/models.bin` — modelos 3D (árboles, coches, mobiliario, rocas). `tools/bake/` — cómo se hacen (three.js, meshoptimizer y Python).

## Datos y licencias

- Código: MIT.
- Mapas: © colaboradores de [OpenStreetMap](https://www.openstreetmap.org/copyright), ODbL. Los circuitos generados contienen datos de OSM, así que si los compartes mantén la atribución (ya va en el `README_REALDRIVE.txt` del zip y en la descripción del circuito).
- Relieve: [Terrain Tiles](https://registry.opendata.aws/terrain-tiles/) en AWS Open Data.
- Foto aérea: PNOA © IGN España (CC BY 4.0), © IGN France (Licence Ouverte Etalab 2.0), USGS The National Map (dominio público) y, fuera de esos países, Esri World Imagery (© Esri, Maxar, Earthstar Geographics; solo uso personal: no compartas en público circuitos hechos con ella). Puedes desactivar la foto aérea en el paso 3.
- Google Street View no se usa: no es gratuito y sus condiciones no permiten usar sus imágenes en otros juegos.
- Relieve de alta resolución: MDT05 © IGN España (CC BY 4.0), RGE ALTI® © IGN France (Licence Ouverte), USGS 3DEP (dominio público).
- Edificios en España: Dirección General del Catastro (INSPIRE).
- Rutas: [OSRM](https://project-osrm.org/) (servidor de demostración). Búsqueda: [Nominatim](https://nominatim.org/).
- Texturas y árboles: hechos a partir de materiales y modelos de [Poly Haven](https://polyhaven.com) (CC0, dominio público).

No afiliado a Kunos Simulazioni ni a DrivEarth.

---

## English

**Real roads for Assetto Corsa. Free and open source.** Try it: **https://eric-2812.github.io/Realdrive/**

Draw a road or an area on the map; RealDrive builds an Assetto Corsa track with the real terrain, streets, junctions, buildings and trees from OpenStreetMap, entirely in your browser. Download the `.zip` and drag it onto Content Manager (or extract it into your Assetto Corsa folder).

- **Road mode**: click start and end; points snap to real roads. Choose the road width and how much land to build on each side.
- **Area mode**: click two corners (up to 50 km²); every street inside is built. Drag the flag to pick the start. Large areas get coarser terrain and at most 20,000 buildings, nearest the flag first.
- **Drag and drop** a `.gpx`, `.kml`, `.geojson` or a saved `.realdrive.json` project onto the map.
- Writes KN5 v5 directly (DDS textures with mipmaps), with physics surfaces, start grid, pits, timing line, minimap and Content Manager previews.
- Tunnels and bridges come from OSM tags; tunnels get walls and a roof, bridges get railings.
- Detailed look: ground textures blended by what the photo shows, facades baked from 3D models, balconies, tiled roofs, road paint that stops at junctions, zebra crossings, trees planted where the photo shows them (3D models near the road), windows with real depth, parked cars, signs and street furniture, and real hills out to the horizon. Textures and trees are made from [Poly Haven](https://polyhaven.com) assets (CC0).
- Real aerial photos on the ground and flat roofs: open national orthophotos for Spain (PNOA), France (IGN) and the US (NAIP); Esri World Imagery elsewhere (personal use only).

Run it locally with `npm install && npm run dev`. Tests: `npm test`.

Not yet: AI line (`fast_lane.ai`), BeamNG export.

Map data © OpenStreetMap contributors (ODbL). Not affiliated with Kunos Simulazioni or DrivEarth.
