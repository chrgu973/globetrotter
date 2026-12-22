// Guess the Country: a country's outline is shown, name the country.
// Easy: well-known countries, pick from 6. Medium: all countries, pick from 6
// similar shapes. Hard: type the name. Hint: a small globe shows the
// continent. In the reveal the map zooms out (the neighbours appear) and the
// globe shows where the country is.
// Play screen, hosting and solo modes: shared/quiz-game.js. Rules: logic.js.

import '../../shared/pwa.js';
import { $, toast, segField, el } from '../../shared/dom.js';
import { fixCountryIds } from '../../shared/map.js';
import { createQuizGame, levelField, timerField, modeField } from '../../shared/quiz-game.js';
import * as L from './logic.js';

const d3 = globalThis.d3;
const topojson = globalThis.topojson;

let countries = [];
let byIso = {};
let shapes = null;
let world = null;

const getJson = (path) => fetch(new URL(path, import.meta.url)).then((r) => r.json());
const ready = Promise.all([getJson('../../data/countries.json'), getJson('../../data/shapes.json'), getJson('../../data/countries-50m.json')]).then(
  ([c, s, topo]) => {
    countries = c.countries;
    byIso = Object.fromEntries(countries.map((x) => [x.iso2, x]));
    shapes = s;
    world = prepareWorld(topo);
  },
);
ready.catch(() => toast('Could not load the map. Check your connection and reload.', 0));

const total = (settings) => L.roundsFor(countries, shapes, settings);

// --- Map data -------------------------------------------------------------------

// Where the globe looks for each continent (lon, lat).
const CONTINENT_VIEW = {
  europe: [18, 50],
  asia: [88, 32],
  africa: [18, 2],
  'north-america': [-92, 30],
  'south-america': [-60, -18],
  oceania: [150, -15],
};

/** Outlines as drawn: the parts in data/shapes.json (no far-away islands), continents for the globe. */
function prepareWorld(topo) {
  fixCountryIds(topo);
  const geoms = topo.objects.countries.geometries;
  const byMap = new Map();
  for (const g of geoms) byMap.set(g.id, [...(byMap.get(g.id) ?? []), g]);
  const continentOf = new Map(countries.map((c) => [c.mapId, c.continent]));
  const continents = Object.fromEntries(
    Object.keys(CONTINENT_VIEW).map((id) => [id, topojson.merge(topo, geoms.filter((g) => continentOf.get(g.id) === id))]),
  );
  const cache = {};
  const outline = (iso2) => {
    if (!cache[iso2]) {
      const polys = topojson.merge(topo, byMap.get(byIso[iso2].mapId) ?? []).coordinates;
      const parts = shapes.shapes[iso2]?.parts;
      cache[iso2] = { type: 'MultiPolygon', coordinates: parts ? parts.map((i) => polys[i]) : polys };
    }
    return cache[iso2];
  };
  const land = topojson.feature(topo, topo.objects.countries);
  return {
    land,
    outline,
    // For the small globe: all land as one outline, every 12th point, no tiny islands.
    coarse: {
      land: coarse(topojson.merge(topo, geoms)),
      continents: Object.fromEntries(Object.entries(continents).map(([id, f]) => [id, coarse(f)])),
    },
  };
}

/**
 * A lighter outline: every n-th point of each ring. Rings left with fewer than
 * 4 points are dropped, and so is a polygon that turned inside out (thinned, a
 * small island can wind the other way, and would then cover the whole globe).
 */
function coarse(multi, n = 12) {
  const ring = (r) => [...r.filter((_, i) => i % n === 0), r[r.length - 1]];
  const coordinates = multi.coordinates
    .map((poly) => poly.map(ring).filter((r) => r.length >= 4))
    .filter((poly) => poly.length && d3.geoArea({ type: 'Polygon', coordinates: poly }) < 2 * Math.PI);
  return { type: 'MultiPolygon', coordinates };
}

// --- Settings -------------------------------------------------------------------

const REGION_NAMES = {
  europe: 'Europe',
  asia: 'Asia',
  africa: 'Africa',
  'north-america': 'North America',
  'south-america': 'South America',
  oceania: 'Oceania',
  world: 'World',
};
const regionField = (value, onPick, enabled) =>
  segField('Countries from', L.REGION_IDS.map((r) => [r, REGION_NAMES[r]]), value, onPick, enabled, 'seg seg-grid');

const LEVEL_NOTES = {
  easy: 'Well-known countries. Pick from 6.',
  medium: 'All countries. Pick from 6 with similar shapes!',
  hard: 'All countries. Type the country’s name!',
};

/** Only for the whole world: on a continent you know the continent already. */
const hintField = (s, onPick, enabled) => {
  if (s.region !== 'world') return null;
  const f = segField('Hint', [['globe', '🌍 Globe'], ['none', 'Off']], s.hint, onPick, enabled);
  if (s.hint === 'globe') f.append(el('p', { class: 'muted small field-note' }, 'A small globe shows the continent.'));
  return f;
};

// --- The outline ------------------------------------------------------------------

let shown = { iso2: null, reveal: false };

/**
 * The outline as big as fits. Drawn once at the zoomed-out scale of the reveal
 * (the country in the middle 40%) and scaled up for the question, so the
 * reveal can zoom out smoothly while the neighbours appear.
 */
function drawShape(instant) {
  const svg = $('shape');
  const { width: w, height: h } = svg.getBoundingClientRect();
  if (!w || !h || !shown.iso2) return;
  const f = world.outline(shown.iso2);
  const rotate = [-d3.geoCentroid(f)[0], 0];
  const pad = Math.max(10, Math.min(w, h) * 0.06);
  const q = d3.geoMercator().rotate(rotate).fitExtent([[pad, pad], [w - pad, h - pad]], f);
  const r = d3.geoMercator().rotate(rotate).fitExtent([[w * 0.3, h * 0.3], [w * 0.7, h * 0.7]], f);
  r.clipExtent([[-2, -2], [w + 2, h + 2]]);
  const path = d3.geoPath(r).digits(1);

  if (!svg.firstChild) {
    svg.innerHTML = '<rect class="sea hidden"/><g class="zoom"><path class="land hidden"/><path class="target"/></g>';
  }
  svg.setAttribute('viewBox', `0 0 ${w} ${h}`);
  const sea = svg.querySelector('.sea');
  const g = svg.querySelector('.zoom');
  const land = svg.querySelector('.land');
  sea.setAttribute('width', w);
  sea.setAttribute('height', h);
  svg.querySelector('.target').setAttribute('d', path(f));

  // The question's view as a transform of the reveal's: q(x) = k * (r(x) - tr) + tq.
  const k = q.scale() / r.scale();
  const [tq, tr] = [q.translate(), r.translate()];
  const zoomedIn = `translate(${tq[0] - k * tr[0]}px, ${tq[1] - k * tr[1]}px) scale(${k})`;

  g.classList.toggle('instant', instant);
  if (!shown.reveal) {
    land.setAttribute('d', '');
    land.classList.add('hidden');
    sea.classList.add('hidden');
    g.style.transform = zoomedIn;
    return;
  }
  land.setAttribute('d', path(world.land));
  if (instant) {
    g.style.transform = 'none';
    land.classList.remove('hidden');
    sea.classList.remove('hidden');
    return;
  }
  g.style.transform = zoomedIn;
  g.getBoundingClientRect(); // start the zoom from the question's view
  g.style.transform = 'none';
  land.classList.remove('hidden');
  sea.classList.remove('hidden');
}

/** Question (hint on): the continent. Reveal: where the country is. */
function drawGlobe() {
  const svg = $('globe');
  const settings = party.view?.settings;
  const show = !!shown.iso2 && (shown.reveal || (!!settings && L.showsGlobe(settings)));
  svg.toggleAttribute('hidden', !show); // an SVG element has no .hidden property
  if (!show) return;
  const box = $('pic').getBoundingClientRect();
  const size = Math.round(Math.max(64, Math.min(110, Math.min(box.width, box.height) * 0.28)));
  svg.style.setProperty('--globe', `${size}px`);
  svg.setAttribute('viewBox', `0 0 ${size} ${size}`);
  const c = byIso[shown.iso2];
  const center = shown.reveal ? [c.lon, c.lat] : CONTINENT_VIEW[c.continent];
  const p = d3.geoOrthographic().rotate([-center[0], -center[1]]).fitExtent([[1, 1], [size - 1, size - 1]], { type: 'Sphere' });
  const path = d3.geoPath(p).digits(1);
  const [x, y] = p([c.lon, c.lat]);
  svg.innerHTML = [
    `<path class="sphere" d="${path({ type: 'Sphere' })}"/>`,
    `<path class="land" d="${path(world.coarse.land)}"/>`,
    shown.reveal
      ? `<path class="country" d="${path(world.outline(shown.iso2))}"/><circle class="spot" cx="${x}" cy="${y}" r="${Math.max(4, size * 0.06)}"/>`
      : `<path class="continent" d="${path(world.coarse.continents[c.continent])}"/>`,
  ].join('');
}

function showQuestion(iso2, reveal, onVisible) {
  const isNew = shown.iso2 !== iso2;
  if (!isNew && shown.reveal === reveal) return;
  shown = { iso2, reveal };
  $('shape').dataset.iso = iso2; // for tests (a flag's file name tells it just the same)
  drawShape(isNew);
  drawGlobe();
  if (isNew) onVisible();
}

// The picture area changes size (keyboard, rotation): draw again, without animation.
new ResizeObserver(() => {
  if (!world || !shown.iso2) return;
  drawShape(true);
  drawGlobe();
}).observe($('pic'));

const party = createQuizGame({
  game: 'guess-country',
  key: 'guesscountry',
  title: 'Guess the Country',
  noun: 'shape',
  icon: '🧩',
  question: 'Which country has this shape?',
  ready,
  countries: () => countries,
  rules: {
    newGame: L.newGame,
    cleanSettings: L.cleanSettings,
    rounds: total,
    typesAnswer: L.typesAnswer,
    startRound: (state, now) => L.startRound(state, countries, shapes, now),
    endRound: (state) => L.endRound(state, state.round.itemId, total(state.settings)),
  },
  hostFields: ({ settings: s, set, enabled }) =>
    [
      regionField(s.region, set('region'), enabled),
      levelField(s.level, set('level'), enabled, LEVEL_NOTES[s.level]),
      hintField(s, set('hint'), enabled),
      timerField(s.timer, set('timer'), enabled),
    ].filter(Boolean),
  soloFields: (s, set) =>
    [
      regionField(s.region, set('region'), true),
      levelField(s.level, set('level'), true, s.mode === 'training' ? (s.level === 'easy' ? 'Well-known countries.' : 'All countries.') : LEVEL_NOTES[s.level]),
      hintField(s, set('hint'), true),
      modeField(s.mode, set('mode'), 'shape'),
    ].filter(Boolean),
  bestKey: (s) => `guess-country.${s.region}.${s.level}${L.showsGlobe(s) ? '.globe' : ''}.${s.mode}`,
  itemIso: (iso2) => (byIso[iso2] ? iso2 : null),
  showQuestion,
});

party.start();
