# Data sources

| File | Source | Version / date | Licence |
| --- | --- | --- | --- |
| `countries-50m.json` | Natural Earth 1:50m admin 0 countries, via [world-atlas](https://github.com/topojson/world-atlas) | world-atlas 2.0.2 | Public domain (Natural Earth), ISC (world-atlas) |
| `water-50m.json` | Natural Earth 1:50m `ne_50m_lakes` and `ne_50m_rivers_lake_centerlines` ([natural-earth-vector](https://github.com/nvkelso/natural-earth-vector), `geojson/`) | December 2026 | Public domain |
| `sweden-10m.json` | Natural Earth 1:10m: admin 0 countries via world-atlas 2.0.2, `ne_10m_lakes`, `ne_10m_rivers_lake_centerlines` | December 2026 | Public domain (Natural Earth), ISC (world-atlas) |
| `cities.json` | City centre coordinates from OpenStreetMap / GeoNames, rounded to 0.01° (about 1 km) | December 2026 | ODbL (OSM), CC BY 4.0 (GeoNames) |
| `countries.json` | Natural Earth 1:50m admin 0 countries (`ne_50m_admin_0_countries`, v5) and 1:10m populated places (capitals); population: [World Bank](https://data.worldbank.org/indicator/SP.POP.TOTL) `SP.POP.TOTL`; area: CIA World Factbook (final edition, via [factbook.json](https://github.com/factbook/factbook.json)) | December 2026 | Public domain (Natural Earth, Factbook), CC BY 4.0 (World Bank) |
| `peaks.json` | Compiled by hand from well-known summit coordinates and heights (Wikipedia / GeoNames), rounded to 0.01° | December 2026 | CC BY-SA 4.0 (Wikipedia), CC BY 4.0 (GeoNames) |

## countries.json

`{ iso2, iso3, mapId, name, aliases, continent, capital, population, populationYear, lat, lon }`

- 197 countries: the 193 UN members plus Kosovo, Palestine, Taiwan and Vatican City. `mapId` = the feature id in `countries-50m.json` (Kosovo `XK`).
- `population` = World Bank `SP.POP.TOTL`, most recent value (2025), downloaded December 2026. Taiwan and Vatican City are not in the World Bank data: CIA World Factbook estimates (Taiwan 2025, Vatican City 2024). `populationYear` says which year. A snapshot, not live data.
- `areaKm2` = CIA World Factbook "Area: total" (land + inland water) in km², from the last edition (the Factbook closed in February 2026). Palestine = Gaza Strip + West Bank. Vatican City: 0.44 (the Factbook rounds the total to 0). France includes its overseas regions (643,801). The World Bank "surface area" was not used: for some countries it includes coastal waters (Canada 15.6 million km²).
- `capital` from Natural Earth populated places (`adm0cap`), with fixes for the official capital: Pretoria, Yamoussoukro, Sucre, Naypyidaw, Andorra la Vella, Copenhagen, Bogotá, Porto-Novo, Astana, Dodoma, Yaren, Ngerulmud, Washington, D.C. Palestine has `null` (disputed).
- `continent` from Natural Earth, with Seychelles and Mauritius in Africa, Maldives in Asia, Cyprus in Europe.
- `lat`/`lon` = Natural Earth label point (Kiribati moved to Tarawa so it lies on the Oceania map). Tuvalu has no outline at 1:50m; it is found by its point only.
- Display names come from `Intl.DisplayNames` with a few overrides in `shared/countries.js`.

## peaks.json

`{ id, name, iso2, iso2b?, lat, lon, m, level, region }`

- 128 peaks, at least 10 on Easy per continent. `iso2b` = second country for border peaks (Everest: Nepal / China). `m` = height in metres. No Swedish peaks (the Sweden map is cities only).
- `level`: `easy` = famous peaks; `hard` adds the rest. Medium and Hard both use all peaks.
- Checked against `countries-50m.json`: 124 of 128 lie inside their own country; Stromboli and Krakatoa are islands missing at 1:50m, Sugarloaf Mountain and Tavurvur are on the coast.

## water-50m.json

TopoJSON with two objects: `lakes` (no properties) and `rivers` (`r` = Natural Earth scalerank; 0-3 are the big rivers, drawn wider).
Built with topojson-server + topojson-simplify: keep 50% of the points (`quantile(topology, 0.5)`), then quantize to 3e4. About 250 KB.

## sweden-10m.json

Detailed data for the Sweden map, which zooms in much further than the continent maps.
TopoJSON with `countries` (world-atlas ids), `lakes` and `rivers` (`r` = scalerank), all clipped to the box 25°W-50°E, 49°N-74°N (planar clip in lon/lat; the cut edges are far outside the visible map).
Built with topojson-server + topojson-simplify: keep 60% of the points, then quantize to 5e4. About 490 KB. Polygons turned inside out by the clip (d3 reads ring direction on the sphere) are flipped back.

## cities.json

`{ id, name, iso2, lat, lon, level, region, area? }`

- `name`: common English name.
- `iso2`: country code; display names come from `Intl.DisplayNames` (`XK` = Kosovo). Hong Kong uses `CN`.
- `level`: `easy` = capitals and very famous cities; `hard` adds other big cities and small capitals.
- `region`: `europe`, `asia`, `africa`, `north-america`, `south-america`, `oceania` (Turkey and all of European Russia are in `europe`; Caucasus and Siberia in `asia`). The World map uses every continent's cities.
- `sweden`: towns for the Sweden map only (ids start with `se-`; Stockholm, Gothenburg etc. appear again here, as Easy). `area` = province (landskap), shown as a hint on Easy.
- Every city lies inside its region's map bounds (`REGIONS` in `shared/map.js`). `games/closest-wins/logic.test.js` checks this.

## pictures.json and pictures/

Picture Quiz scenes: the 123 illustrations from the earlier GeoMaster app (github.com/chrgu973/GeoMaster, `public/images`, AI-generated isometric scenes; the small ✦ in the corner is the generator's mark and is kept).

`{ id, iso2, level }`

- Converted with sharp: 2048 px JPG/PNG resized to 800 x 800 WebP (quality 72), about 35 KB each, 4.1 MB in all.
- `id`: `img-001` to `img-123` in a fixed shuffled order, so a file name says nothing about the country.
- `level`: the old app's difficulty (`easy` 49, `medium` 35, `hard` 39). Easy games use the easy and medium pictures, Medium and Hard use all.
- One picture per country. "Madagaskar" in the old data is Madagascar (`MG`).

## flags.json

Flag Quiz data, computed from the flag-icons SVGs (`vendor/flags/4x3`) by rendering every flag small with sharp and comparing them. Scripts: `tools/flags/` (rerun when a flag is added).

`{ zoomWindow, same: [[a, b]], sameGray: [[a, b]], flags: { iso2: { zoom: [left, top], like: [], likeGray: [], sameZoom: [] } } }`

- `same`: flags that look identical (64 x 48 px, the most different 8 x 8 block differs by less than 30 of 255): Chad/Romania, Indonesia/Monaco.
- `sameGray`: identical without colours: the same layout (the same edges, within 1 px, in every block) in similar shades (most different block under 70), plus `same`. 60 pairs, e.g. Italy/Nigeria, Austria/Netherlands, Germany/Armenia.
- `zoom`: top-left corner (share of width and height) of the zoomed window (`zoomWindow` = 0.45 of the flag). Chosen where the flag differs most from every other flag, compared at any position, plus some detail, near the middle when it is a tie.
- `sameZoom`: flags that show the asked flag's zoomed part somewhere (most different block under 36), e.g. Poland: Austria, Czechia, Kuwait…
- `like`, `likeGray`: the 10 most similar flags of the same continent, for Medium's options. `like`: same edges (stripes, crosses, circles) plus the same set of colours (9 colour classes). `likeGray`: same edges plus similar grey shades.

## shapes.json

Guess the Country data, computed from `countries-50m.json` (the same outlines and id fixes as the maps) by `tools/shapes/build.cjs` (rerun when a country or the map data changes).

`{ skip: [iso2], shapes: { iso2: { parts: null | [index], like: [iso2] } } }`

- `parts`: which polygons of the country's merged outline are drawn (null = all). Starting from the biggest polygon, a polygon is kept when it lies within 15% of the main polygon's size (at least 300 km) of a kept one, or is at least a quarter of the main one. So France is drawn without French Guiana, the USA without Alaska and Hawaii, Norway without Svalbard, but Malaysia with both halves and Indonesia with all its islands.
- `skip`: no recognisable outline at 1:50m: missing (Tuvalu), fewer than 13 points (Vatican City, Monaco, Barbados…), or a scatter of islands where the biggest spans less than 18% of the whole (Bahamas, Kiribati, Maldives…). 21 countries, never asked.
- `like`: the 12 countries of the same continent with the most similar silhouette, most similar first, for Medium's options: both drawn the same way (Mercator turned to the country, fitted into 48 x 48 cells) and compared by overlap (intersection over union).
