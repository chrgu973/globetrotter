// Builds data/shapes.json for Guess the Country (run from the repo root:
// node tools/shapes/build.cjs). Plain Node, no packages: d3 and
// topojson-client come from vendor/.
//
// For every country in data/countries.json (outline from the 1:50m world, the
// same merge as shared/map.js):
//   parts: which polygons of the merged outline to draw (null = all). Far-away
//          bits are left out so the familiar shape is not tiny next to them
//          (French Guiana for France, Alaska and Hawaii for the USA, Svalbard
//          for Norway): starting from the biggest polygon, a polygon is kept
//          when it lies within 15% of the main polygon's size (at least
//          300 km) of a kept one, or is at least a quarter of the main one
//          (both halves of Malaysia).
//   like:  countries of the same continent with the most similar silhouette,
//          most similar first: overlap (intersection over union) of the shapes
//          drawn the same way, fitted into a 48 x 48 grid.
// skip: countries with no recognisable outline at this scale (missing, a
//       handful of points, or a scatter of atolls).

const fs = require('fs');
const path = require('path');
const ROOT = path.join(__dirname, '..', '..');
const d3 = require(path.join(ROOT, 'vendor/d3.min.js'));
const topojson = require(path.join(ROOT, 'vendor/topojson-client.min.js'));

const topo = JSON.parse(fs.readFileSync(path.join(ROOT, 'data/countries-50m.json')));
const { countries } = JSON.parse(fs.readFileSync(path.join(ROOT, 'data/countries.json')));
const mapSrc = fs.readFileSync(path.join(ROOT, 'shared/map.js'), 'utf8');
const ID_FIXES = new Function(`return ${mapSrc.match(/const ID_FIXES = (\{[\s\S]*?\});/)[1]}`)();
const obj = topo.objects.countries;
for (const g of obj.geometries) {
  const id = g.id ?? g.properties?.name;
  g.id = ID_FIXES[id] ?? ID_FIXES[g.properties?.name] ?? id;
}

const R_KM = 6371;
const GRID = 48;
const MIN_POINTS = 13; // fewer points than this: no real outline
const MIN_MAIN_SHARE = 0.18; // the biggest island spans less than this of the whole: scattered dots

const polygon = (coordinates) => ({ type: 'Polygon', coordinates });
const sample = (ring, n = 120) => ring.filter((_, i) => i % Math.max(1, Math.floor(ring.length / n)) === 0);
const km = (a, b) => d3.geoDistance(a, b) * R_KM;

function gapKm(a, b) {
  const pa = sample(a[0]);
  const pb = sample(b[0]);
  let best = Infinity;
  for (const p of pa) for (const q of pb) best = Math.min(best, km(p, q));
  return best;
}

function sizeKm(poly) {
  const pts = sample(poly[0], 80);
  let best = 0;
  for (let i = 0; i < pts.length; i++) for (let j = i + 1; j < pts.length; j++) best = Math.max(best, km(pts[i], pts[j]));
  return best;
}

/** Indices of the polygons to draw. */
function keptParts(polys) {
  const order = polys.map((p, i) => ({ i, area: d3.geoArea(polygon(p)) })).sort((a, b) => b.area - a.area);
  const main = polys[order[0].i];
  const reach = Math.max(300, sizeKm(main) * 0.15);
  const big = order[0].area * 0.25;
  const kept = [order[0].i];
  let grew = true;
  while (grew) {
    grew = false;
    for (const { i, area } of order) {
      if (kept.includes(i)) continue;
      if (area >= big || kept.some((k) => gapKm(polys[k], polys[i]) < reach)) {
        kept.push(i);
        grew = true;
      }
    }
  }
  return kept.sort((a, b) => a - b);
}

/** How much of the drawn shape's extent the biggest polygon spans (1: one piece). */
function mainShare(feature) {
  const polys = feature.coordinates;
  if (polys.length === 1) return 1;
  const main = polys.reduce((a, b) => (d3.geoArea(polygon(b)) > d3.geoArea(polygon(a)) ? b : a));
  const all = { type: 'MultiPoint', coordinates: polys.flatMap((p) => sample(p[0], 40)) };
  const pts = all.coordinates;
  let extent = 0;
  for (let i = 0; i < pts.length; i++) for (let j = i + 1; j < pts.length; j++) extent = Math.max(extent, km(pts[i], pts[j]));
  return extent ? Math.min(1, sizeKm(main) / extent) : 1;
}

/** The same projection as games/guess-country/game.js: Mercator turned to the shape. */
const projectionFor = (feature) => d3.geoMercator().rotate([-d3.geoCentroid(feature)[0], 0]);

/** The shape fitted into GRID x GRID cells: a Uint8Array of 0/1. */
function raster(feature) {
  const projection = projectionFor(feature).fitExtent([[0.5, 0.5], [GRID - 0.5, GRID - 0.5]], feature);
  const rings = [];
  let ring = null;
  d3.geoPath(projection, {
    moveTo: (x, y) => rings.push((ring = [[x, y]])),
    lineTo: (x, y) => ring.push([x, y]),
    closePath: () => {},
    arc: () => {},
  })(feature);
  const cells = new Uint8Array(GRID * GRID);
  for (let y = 0; y < GRID; y++) {
    const cy = y + 0.5;
    for (let x = 0; x < GRID; x++) {
      const cx = x + 0.5;
      let inside = false;
      for (const r of rings) {
        for (let i = 0, j = r.length - 1; i < r.length; j = i++) {
          const [xi, yi] = r[i];
          const [xj, yj] = r[j];
          if (yi > cy !== yj > cy && cx < ((xj - xi) * (cy - yi)) / (yj - yi) + xi) inside = !inside;
        }
      }
      cells[y * GRID + x] = inside ? 1 : 0;
    }
  }
  return cells;
}

function iou(a, b) {
  let both = 0;
  let any = 0;
  for (let i = 0; i < a.length; i++) {
    both += a[i] & b[i];
    any += a[i] | b[i];
  }
  return any ? both / any : 0;
}

const shapes = {};
const skip = [];
const cells = {};
for (const c of countries) {
  const geoms = obj.geometries.filter((g) => g.id === c.mapId);
  if (!geoms.length) {
    skip.push(c.iso2);
    continue;
  }
  const polys = topojson.merge(topo, geoms).coordinates;
  const parts = keptParts(polys);
  const feature = { type: 'MultiPolygon', coordinates: parts.map((i) => polys[i]) };
  const points = feature.coordinates.reduce((n, p) => n + p[0].length, 0);
  const grid = raster(feature);
  const spread = mainShare(feature);
  if (process.env.DEBUG) console.log(c.iso2, c.name.padEnd(24), 'points', points, 'spread', spread.toFixed(2));
  if (points < MIN_POINTS || spread < MIN_MAIN_SHARE) {
    skip.push(c.iso2);
    continue;
  }
  shapes[c.iso2] = { parts: parts.length === polys.length ? null : parts };
  cells[c.iso2] = grid;
}

const isos = Object.keys(shapes);
const continent = Object.fromEntries(countries.map((c) => [c.iso2, c.continent]));
for (const a of isos) {
  shapes[a].like = isos
    .filter((b) => b !== a && continent[b] === continent[a])
    .map((b) => [b, iou(cells[a], cells[b])])
    .sort((x, y) => y[1] - x[1])
    .slice(0, 12)
    .map(([b]) => b);
}

const out = {
  source:
    'Built by tools/shapes/build.cjs from data/countries-50m.json (Natural Earth 1:50m) and data/countries.json. ' +
    'parts: polygons drawn (null = all); like: same continent, most similar silhouettes first; skip: no usable outline.',
  skip,
  shapes,
};
const lines = Object.entries(shapes).map(([k, v]) => `    ${JSON.stringify(k)}: ${JSON.stringify(v)}`);
fs.writeFileSync(
  path.join(ROOT, 'data/shapes.json'),
  `{\n  "source": ${JSON.stringify(out.source)},\n  "skip": ${JSON.stringify(skip)},\n  "shapes": {\n${lines.join(',\n')}\n  }\n}\n`,
);
console.log(`${isos.length} shapes, skipped: ${skip.join(' ')}`);
for (const [k, v] of Object.entries(shapes)) if (v.parts) console.log(`${k}: drew ${v.parts.length} parts`);
