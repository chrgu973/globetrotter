// Flag Quiz: pure game rules (no DOM, no network), so they can be tested in
// Node. A flag is shown; name the country. Rounds, answers and scoring:
// shared/quiz.js.
// Level: Easy = well-known countries, pick from 6; Medium = all countries,
// pick from 6 with look-alike flags; Hard = all countries, type the name.
// Flag: whole, zoomed in (the part that sets it apart), or without colours.
// Flags that look the same (data/flags.json: Chad and Romania; without
// colours also Italy and Nigeria…) are never options together, and typing
// either one counts as right.

import * as Q from '../../shared/quiz.js';
import * as R from '../../shared/rounds.js';
import { countryPool, EASY, REGION_IDS } from '../../shared/country-pool.js';

export * from '../../shared/quiz.js';
export { REGION_IDS } from '../../shared/country-pool.js';

export const OPTIONS = 6;
export const LEVELS = ['easy', 'medium', 'hard'];
export const LOOKS = ['whole', 'zoom', 'gray'];
export const DEFAULT_SETTINGS = { region: 'world', level: 'easy', look: 'whole', timer: 0, mode: 'normal' };

/** Hard: type the country's name. */
export const typesAnswer = ({ level }) => level === 'hard';

/** Settings from storage or an old save, made valid. */
export function cleanSettings(s = {}) {
  return {
    region: REGION_IDS.includes(s.region) ? s.region : DEFAULT_SETTINGS.region,
    level: LEVELS.includes(s.level) ? s.level : DEFAULT_SETTINGS.level,
    look: LOOKS.includes(s.look) ? s.look : DEFAULT_SETTINGS.look,
    timer: Q.TIMERS.includes(s.timer) ? s.timer : DEFAULT_SETTINGS.timer,
    mode: Q.MODES.includes(s.mode) ? s.mode : DEFAULT_SETTINGS.mode,
  };
}

export function newGame(settings = DEFAULT_SETTINGS, hostId = null) {
  return R.newGame(cleanSettings(settings), hostId);
}

/** The countries asked: Easy the well-known ones, else all, of the continent or the world. */
export const flagPool = (countries, { level, region }) =>
  countryPool(countries, level === 'easy' ? 'easy' : 'medium', region).map((c) => ({ id: c.iso2, iso2: c.iso2 }));

export const roundsFor = (countries, settings) => Q.roundsOf(flagPool(countries, settings).length, settings.mode);

/**
 * Does b's flag look just like a's (the one asked) in this look? Whole:
 * identical flags. Without colours: also the same layout in similar shades.
 * Zoomed: b shows the same thing somewhere as a's zoomed part.
 */
export function looksSame(flags, a, b, look) {
  if (a === b) return true;
  const pair = (list) => list.some(([x, y]) => (x === a && y === b) || (x === b && y === a));
  if (pair(flags.same)) return true;
  if (look === 'gray') return pair(flags.sameGray);
  if (look === 'zoom') return flags.flags[a]?.sameZoom.includes(b) ?? false;
  return false;
}

/**
 * 6 options: the answer and others from the same continent, never one that
 * looks the same. Easy: as well-known as the answer. Medium: flags most like
 * it first (Nordic crosses next to Sweden, tricolours next to France).
 */
export function optionsFor(iso2, countries, flags, { level, look }, random = Math.random) {
  const target = countries.find((c) => c.iso2 === iso2);
  const near = countries.filter((c) => c.continent === target.continent && !looksSame(flags, iso2, c.iso2, look));
  const ok = new Set(near.map((c) => c.iso2));
  const same = near.filter((c) => EASY.has(c.iso2) === EASY.has(iso2)).map((c) => c.iso2);
  const rest = near.filter((c) => EASY.has(c.iso2) !== EASY.has(iso2)).map((c) => c.iso2);
  if (level === 'easy') return Q.optionsFrom(iso2, [same, rest], OPTIONS, random);
  const like = (look === 'gray' ? flags.flags[iso2].likeGray : flags.flags[iso2].like).filter((o) => ok.has(o)).slice(0, 7);
  return Q.optionsFrom(iso2, [like, same, rest], OPTIONS, random);
}

/** Starts the next round with a flag not asked before in this room. */
export function startRound(state, countries, flags, now, random = Math.random) {
  const s = state.settings;
  return Q.startQuizRound(
    state,
    flagPool(countries, s),
    now,
    typesAnswer(s) ? null : (pick) => optionsFor(pick.iso2, countries, flags, s, random),
    random,
  );
}

/** A point for the right country, or one whose flag looks just the same. */
export const endRound = (state, flags, iso2, total) =>
  Q.endQuizRound(state, iso2, total, (x) => looksSame(flags, iso2, x, state.settings.look));
