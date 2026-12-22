// Guess the Country: pure game rules (no DOM, no network), so they can be
// tested in Node. A country's outline is shown; name the country. Rounds,
// answers and scoring: shared/quiz.js.
// Level: Easy = well-known countries, pick from 6; Medium = all countries,
// pick from 6 with similar shapes; Hard = all countries, type the name.
// Hint (countries from the whole world): a small globe shows the continent.
// Outlines and similar shapes: data/shapes.json (tools/shapes/build.cjs).
// Countries without a usable outline at this scale (Tuvalu, Vatican City,
// scattered atolls) are never asked.

import * as Q from '../../shared/quiz.js';
import * as R from '../../shared/rounds.js';
import { countryPool, EASY, REGION_IDS } from '../../shared/country-pool.js';

export * from '../../shared/quiz.js';
export { REGION_IDS } from '../../shared/country-pool.js';

export const OPTIONS = 6;
export const LEVELS = ['easy', 'medium', 'hard'];
export const HINTS = ['globe', 'none'];
export const DEFAULT_SETTINGS = { region: 'world', level: 'easy', hint: 'globe', timer: 0, mode: 'normal' };

/** Hard: type the country's name. */
export const typesAnswer = ({ level }) => level === 'hard';

/** The globe hint only tells something when the countries come from the whole world. */
export const showsGlobe = ({ region, hint }) => region === 'world' && hint === 'globe';

/** Settings from storage or an old save, made valid. */
export function cleanSettings(s = {}) {
  return {
    region: REGION_IDS.includes(s.region) ? s.region : DEFAULT_SETTINGS.region,
    level: LEVELS.includes(s.level) ? s.level : DEFAULT_SETTINGS.level,
    hint: HINTS.includes(s.hint) ? s.hint : DEFAULT_SETTINGS.hint,
    timer: Q.TIMERS.includes(s.timer) ? s.timer : DEFAULT_SETTINGS.timer,
    mode: Q.MODES.includes(s.mode) ? s.mode : DEFAULT_SETTINGS.mode,
  };
}

export function newGame(settings = DEFAULT_SETTINGS, hostId = null) {
  return R.newGame(cleanSettings(settings), hostId);
}

/** The countries asked: Easy the well-known ones, else all, of the continent or the world; only those with an outline. */
export const shapePool = (countries, shapes, { level, region }) =>
  countryPool(countries, level === 'easy' ? 'easy' : 'medium', region)
    .filter((c) => shapes.shapes[c.iso2])
    .map((c) => ({ id: c.iso2, iso2: c.iso2 }));

export const roundsFor = (countries, shapes, settings) => Q.roundsOf(shapePool(countries, shapes, settings).length, settings.mode);

/**
 * 6 options: the answer and others from the same continent. Easy: as
 * well-known as the answer. Medium: the most similar shapes first.
 */
export function optionsFor(iso2, countries, shapes, { level }, random = Math.random) {
  const target = countries.find((c) => c.iso2 === iso2);
  const near = countries.filter((c) => c.continent === target.continent && c.iso2 !== iso2);
  const same = near.filter((c) => EASY.has(c.iso2) === EASY.has(iso2)).map((c) => c.iso2);
  const rest = near.filter((c) => EASY.has(c.iso2) !== EASY.has(iso2)).map((c) => c.iso2);
  if (level === 'easy') return Q.optionsFrom(iso2, [same, rest], OPTIONS, random);
  const like = (shapes.shapes[iso2]?.like ?? []).slice(0, 7);
  return Q.optionsFrom(iso2, [like, same, rest], OPTIONS, random);
}

/** Starts the next round with a country not asked before in this room. */
export function startRound(state, countries, shapes, now, random = Math.random) {
  const s = state.settings;
  return Q.startQuizRound(
    state,
    shapePool(countries, shapes, s),
    now,
    typesAnswer(s) ? null : (pick) => optionsFor(pick.iso2, countries, shapes, s, random),
    random,
  );
}

/** A point for the right country. */
export const endRound = (state, iso2, total) => Q.endQuizRound(state, iso2, total);
