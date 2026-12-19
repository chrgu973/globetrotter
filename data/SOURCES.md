# Data sources

| File | Source | Version / date | Licence |
| --- | --- | --- | --- |
| `countries-50m.json` | Natural Earth 1:50m admin 0 countries, via [world-atlas](https://github.com/topojson/world-atlas) | world-atlas 2.0.2 | Public domain (Natural Earth), ISC (world-atlas) |
| `water-50m.json` | Natural Earth 1:50m `ne_50m_lakes` and `ne_50m_rivers_lake_centerlines` ([natural-earth-vector](https://github.com/nvkelso/natural-earth-vector), `geojson/`) | December 2026 | Public domain |
| `cities.json` | City centre coordinates from OpenStreetMap / GeoNames, rounded to 0.01° (about 1 km) | December 2026 | ODbL (OSM), CC BY 4.0 (GeoNames) |

## water-50m.json

TopoJSON with two objects: `lakes` (no properties) and `rivers` (`r` = Natural Earth scalerank; 0-3 are the big rivers, drawn wider).
Built with topojson-server + topojson-simplify: keep 50% of the points (`quantile(topology, 0.5)`), then quantize to 3e4. About 250 KB.

## cities.json

`{ id, name, iso2, lat, lon, level, region }`

- `name`: common English name.
- `iso2`: country code; display names come from `Intl.DisplayNames` (`XK` = Kosovo). Hong Kong uses `CN`.
- `level`: `easy` = capitals and very famous cities; `hard` adds other big cities and small capitals.
- `region`: `europe`, `asia`, `africa`, `north-america`, `south-america`, `oceania` (Turkey and all of European Russia are in `europe`; Caucasus and Siberia in `asia`). The World map uses every city.
- Every city lies inside its region's map bounds (`REGIONS` in `shared/map.js`). `games/closest-wins/logic.test.js` checks this.
