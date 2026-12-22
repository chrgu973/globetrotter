# Guess the Country data

Builds `data/shapes.json` (which parts of each country's outline to draw, countries without a usable outline, similar shapes per continent) from `data/countries-50m.json` and `data/countries.json`. Not part of the site; run it when a country or the map data changes. Plain Node, no packages (d3 and topojson-client come from `vendor/`). From the repo root:

```
node tools/shapes/build.cjs
```

Rules and thresholds: comments at the top of `build.cjs`, summary in `data/SOURCES.md` (shapes.json).
