// Picture Quiz: pure game rules (no DOM, no network), so they can be tested
// in Node. An illustrated scene of a country is shown; guess the country.
// Easy: the well-known pictures, pick one of 4 countries. Medium: all
// pictures, pick one of 6. Hard: all pictures, type the name. Rounds,
// answers and scoring: shared/quiz.js.

import * as Q from '../../shared/quiz.js';
import * as R from '../../shared/rounds.js';
import { EASY } from '../../shared/country-pool.js';

export * from '../../shared/quiz.js';

export const OPTIONS = { easy: 4, medium: 6 }; // answers to pick from (Hard: type)
export const LEVELS = ['easy', 'medium', 'hard'];
export const DEFAULT_SETTINGS = { level: 'easy', timer: 0, mode: 'normal' };

/** Hard: type the country's name. */
export const typesAnswer = ({ level }) => level === 'hard';

/** Settings from storage or an old save, made valid. */
export function cleanSettings(s = {}) {
  return {
    level: LEVELS.includes(s.level) ? s.level : DEFAULT_SETTINGS.level,
    timer: Q.TIMERS.includes(s.timer) ? s.timer : DEFAULT_SETTINGS.timer,
    mode: Q.MODES.includes(s.mode) ? s.mode : DEFAULT_SETTINGS.mode,
  };
}

export function newGame(settings = DEFAULT_SETTINGS, hostId = null) {
  return R.newGame(cleanSettings(settings), hostId);
}

/** Easy: the well-known pictures. Medium and Hard: all of them. */
export const picturePool = (pictures, level) => (level === 'easy' ? pictures.filter((p) => p.level !== 'hard') : pictures);

/** How many pictures one game shows (training: all of the level's). */
export const roundsFor = (pictures, { level, mode }) => Q.roundsOf(picturePool(pictures, level).length, mode);

/**
 * The right country and others from the same continent (no Afghanistan next
 * to the United States), in random order. Easy: 4, Medium: 6. The others are
 * as well-known as the answer where possible: no tiny Caribbean islands next
 * to Canada, and Montenegro not the only small country among big ones.
 */
export function optionsFor(iso2, countries, level = 'easy', random = Math.random) {
  const target = countries.find((c) => c.iso2 === iso2);
  const near = countries.filter((c) => c.continent === target.continent);
  const same = near.filter((c) => EASY.has(c.iso2) === EASY.has(iso2)).map((c) => c.iso2);
  const rest = near.filter((c) => EASY.has(c.iso2) !== EASY.has(iso2)).map((c) => c.iso2);
  return Q.optionsFrom(iso2, [same, rest], OPTIONS[level], random);
}

/** Starts the next round with a picture not shown before in this room. */
export function startRound(state, pictures, countries, now, random = Math.random) {
  const { level } = state.settings;
  return Q.startQuizRound(
    state,
    picturePool(pictures, level),
    now,
    typesAnswer(state.settings) ? null : (pick) => optionsFor(pick.iso2, countries, level, random),
    random,
  );
}

export const endRound = (state, picture, total) => Q.endQuizRound(state, picture.iso2, total);
