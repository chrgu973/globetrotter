// Picture Quiz: an illustrated scene of a country is shown, guess the
// country. Easy: pick one of 4. Medium: pick one of 6. Hard: type the name.
// Play screen, hosting and solo modes: shared/quiz-game.js. Rules: logic.js.

import '../../shared/pwa.js';
import { $, toast } from '../../shared/dom.js';
import { createQuizGame, levelField, timerField, modeField } from '../../shared/quiz-game.js';
import * as L from './logic.js';

let countries = [];
let pictures = [];
let byId = {};
const getJson = (path) => fetch(new URL(path, import.meta.url)).then((r) => r.json());
const ready = Promise.all([
  getJson('../../data/countries.json').then((d) => (countries = d.countries)),
  getJson('../../data/pictures.json').then((d) => (pictures = d.pictures)),
]).then(() => {
  byId = Object.fromEntries(pictures.map((p) => [p.id, p]));
});
ready.catch(() => toast('Could not load the pictures. Check your connection and reload.', 0));

const LEVEL_NOTES = {
  easy: 'Well-known pictures. Pick the country from 4.',
  medium: 'All pictures. Pick the country from 6.',
  hard: 'All pictures. Type the country’s name!',
};

/** The picture, faded in when it has loaded. */
function showQuestion(id, reveal, onVisible) {
  const img = $('pic-img');
  if (img.dataset.id === id) return;
  img.dataset.id = id;
  img.classList.add('loading');
  img.onload = () => {
    img.classList.remove('loading');
    onVisible();
  };
  img.src = new URL(`../../data/pictures/${id}.webp`, import.meta.url).href;
}

const party = createQuizGame({
  game: 'picture-quiz',
  key: 'picturequiz',
  title: 'Picture Quiz',
  noun: 'picture',
  icon: '🖼️',
  ready,
  countries: () => countries,
  rules: {
    newGame: L.newGame,
    cleanSettings: L.cleanSettings,
    rounds: (settings) => L.roundsFor(pictures, settings),
    typesAnswer: L.typesAnswer,
    startRound: (state, now) => L.startRound(state, pictures, countries, now),
    endRound: (state) => L.endRound(state, byId[state.round.itemId], L.roundsFor(pictures, state.settings)),
  },
  hostFields: ({ settings: s, set, enabled }) => [
    levelField(s.level, set('level'), enabled, LEVEL_NOTES[s.level]),
    timerField(s.timer, set('timer'), enabled),
  ],
  soloFields: (s, set) => [
    levelField(
      s.level,
      set('level'),
      true,
      s.mode === 'training' ? (s.level === 'easy' ? 'The well-known pictures.' : 'All pictures.') : LEVEL_NOTES[s.level],
    ),
    modeField(s.mode, set('mode'), 'picture'),
  ],
  bestKey: ({ level, mode }) => `picture-quiz.${level}.${mode}`,
  itemIso: (id) => byId[id]?.iso2,
  showQuestion,
});

party.start();
