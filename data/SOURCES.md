# Data sources

| File | Source | Version / date | Licence |
| --- | --- | --- | --- |
| `countries-50m.json` | Natural Earth 1:50m admin 0 countries, via [world-atlas](https://github.com/topojson/world-atlas) | world-atlas 2.0.2 | Public domain (Natural Earth), ISC (world-atlas) |
| `cities-europe.json` | City centre coordinates from OpenStreetMap / GeoNames, rounded to 0.01° (about 1 km) | December 2026 | ODbL (OSM), CC BY 4.0 (GeoNames) |

## cities-europe.json

`{ id, name, iso2, lat, lon, level }`

- `name`: common English name.
- `iso2`: country code; display names come from `Intl.DisplayNames` (`XK` = Kosovo).
- `level`: `easy` = capitals and very famous cities; `hard` adds other big cities and micro-state capitals.
- All cities lie inside the Europe map bounds (lon -24 to 40, lat 35 to 71). `games/closest-wins/logic.test.js` checks this.
