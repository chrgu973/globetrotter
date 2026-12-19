# Data sources

| File | Source | Version / date | Licence |
| --- | --- | --- | --- |
| `countries-50m.json` | Natural Earth 1:50m admin 0 countries, via [world-atlas](https://github.com/topojson/world-atlas) | world-atlas 2.0.2 | Public domain (Natural Earth), ISC (world-atlas) |
| `water-50m.json` | Natural Earth 1:50m `ne_50m_lakes` and `ne_50m_rivers_lake_centerlines` ([natural-earth-vector](https://github.com/nvkelso/natural-earth-vector), `geojson/`) | December 2026 | Public domain |
| `sweden-10m.json` | Natural Earth 1:10m: admin 0 countries via world-atlas 2.0.2, `ne_10m_lakes`, `ne_10m_rivers_lake_centerlines` | December 2026 | Public domain (Natural Earth), ISC (world-atlas) |
| `cities.json` | City centre coordinates from OpenStreetMap / GeoNames, rounded to 0.01° (about 1 km) | December 2026 | ODbL (OSM), CC BY 4.0 (GeoNames) |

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
