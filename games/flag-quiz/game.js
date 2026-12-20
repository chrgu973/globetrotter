// Flag Quiz: a flag is shown (whole, zoomed in or without colours), name the
// country. Easy: well-known countries, pick from 6. Medium: all countries,
// pick from 6 look-alikes. Hard: type the name.
// Play screen, hosting and solo modes: shared/quiz-game.js. Rules: logic.js.

import '../../shared/pwa.js';
import { $, toast, segField, el } from '../../shared/dom.js';
import { createQuizGame, levelField, timerField, modeField } from '../../shared/quiz-game.js';
import * as L from './logic.js';

let countries = [];
let byIso = {};
let flags = null;
const getJson = (path) => fetch(new URL(path, import.meta.url)).then((r) => r.json());
const ready = Promise.all([
  getJson('../../data/countries.json').then((d) => (countries = d.countries)),
  getJson('../../data/flags.json').then((d) => (flags = d)),
]).then(() => {
  byIso = Object.fromEntries(countries.map((c) => [c.iso2, c]));
});
ready.catch(() => toast('Could not load the flags. Check your connection and reload.', 0));

const total = (settings) => L.roundsFor(countries, settings);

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
  medium: 'All countries. Pick from 6 flags that look alike!',
  hard: 'All countries. Type the country’s name!',
};
const LOOK_NOTES = {
  whole: '',
  zoom: 'Only the part of the flag that sets it apart.',
  gray: 'No colours to help you!',
};
const lookField = (value, onPick, enabled) => {
  const f = segField('Flag', [['whole', 'Whole'], ['zoom', '🔍 Zoomed in'], ['gray', 'No colours']], value, onPick, enabled);
  if (LOOK_NOTES[value]) f.append(el('p', { class: 'muted small field-note' }, LOOK_NOTES[value]));
  return f;
};

// --- The flag ---------------------------------------------------------------------

let shownKey = null;

/**
 * The flag as asked (zoomed in or grey); in the reveal it zooms out and gets
 * its colours back, so the whole flag is seen.
 */
function showQuestion(iso2, reveal, onVisible) {
  const look = party.view?.settings.look ?? 'whole';
  const key = `${iso2}|${reveal}`;
  if (key === shownKey) return;
  const stage = $('flag-stage');
  const img = $('flag-img');
  const isNew = !shownKey?.startsWith(`${iso2}|`);
  shownKey = key;
  stage.classList.toggle('instant', isNew);
  stage.classList.toggle('gray', look === 'gray' && !reveal);
  const zoomed = look === 'zoom' && !reveal;
  const [left, top] = flags.flags[iso2].zoom;
  const w = flags.zoomWindow;
  // Scale 1/w around the point that keeps the window [left, left + w] in view.
  stage.style.setProperty('--zoom', zoomed ? String(1 / w) : '1');
  stage.style.setProperty('--ox', `${((left / (1 - w)) * 100).toFixed(1)}%`);
  stage.style.setProperty('--oy', `${((top / (1 - w)) * 100).toFixed(1)}%`);
  if (!isNew) return;
  stage.classList.add('loading');
  img.onload = () => {
    stage.classList.remove('loading');
    onVisible();
  };
  img.src = new URL(`../../vendor/flags/4x3/${iso2.toLowerCase()}.svg`, import.meta.url).href;
}

const party = createQuizGame({
  game: 'flag-quiz',
  key: 'flagquiz',
  title: 'Flag Quiz',
  noun: 'flag',
  icon: '🚩',
  question: 'Which country’s flag is this?',
  ready,
  countries: () => countries,
  rules: {
    newGame: L.newGame,
    cleanSettings: L.cleanSettings,
    rounds: total,
    typesAnswer: L.typesAnswer,
    startRound: (state, now) => L.startRound(state, countries, flags, now),
    endRound: (state) => L.endRound(state, flags, state.round.itemId, total(state.settings)),
  },
  hostFields: ({ settings: s, set, enabled }) => [
    regionField(s.region, set('region'), enabled),
    levelField(s.level, set('level'), enabled, LEVEL_NOTES[s.level]),
    lookField(s.look, set('look'), enabled),
    timerField(s.timer, set('timer'), enabled),
  ],
  soloFields: (s, set) => [
    regionField(s.region, set('region'), true),
    levelField(s.level, set('level'), true, s.mode === 'training' ? (s.level === 'easy' ? 'Well-known countries.' : 'All countries.') : LEVEL_NOTES[s.level]),
    lookField(s.look, set('look'), true),
    modeField(s.mode, set('mode'), 'flag'),
  ],
  bestKey: ({ region, level, look, mode }) => `flag-quiz.${region}.${level}.${look}.${mode}`,
  itemIso: (iso2) => (byIso[iso2] ? iso2 : null),
  showQuestion,
  rightNote: (answer, right, { look }) =>
    `${byIso[answer].name}’s flag looks just the same${look === 'gray' ? ' without colours' : look === 'zoom' ? ' there' : ''}, so it counts!`,
});

party.start();
