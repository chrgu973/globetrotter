// Picture Quiz: pure game rules (no DOM, no network), so they can be tested
// in Node. An illustrated scene of a country is shown; guess the country.
// Easy: the well-known pictures, pick one of 4 countries. Medium: all
// pictures, pick one of 6. Hard: all pictures, type the name. The first
// answer counts. Hosted: every right answer
// gets a point, most points after 10 pictures wins; with a timer the fastest
// total time breaks a tie. Solo: normal, time trial (10 s a picture) or
// training (look at every picture, then see the answer; no score).

import * as R from '../../shared/rounds.js';
import { EASY } from '../../shared/country-pool.js';

export { AVATARS, COLORS, MAX_PLAYERS, NAME_MAX, cleanName, addPlayer, removePlayer } from '../../shared/players.js';
export { waitingFor, timeIsUp, finishReveal, playAgain, publicState, GRACE_MS } from '../../shared/rounds.js';
export { matchCountries, suggestCountries, normalizeName } from '../../shared/countries.js';

export const ROUNDS = 10; // pictures per game
export const TIMERS = [10, 20, 30, 0]; // seconds per picture (hosted), 0 = no timer
export const TRIAL_SECONDS = 10; // solo time trial
export const OPTIONS = { easy: 4, medium: 6 }; // answers to pick from (Hard: type)
export const LEVELS = ['easy', 'medium', 'hard'];
export const MODES = ['normal', 'trial', 'training']; // solo only
export const DEFAULT_SETTINGS = { level: 'easy', timer: 0, mode: 'normal' };
const MAX_MS = 3600 * 1000;

/** Hard: type the country's name. */
export const typesAnswer = (level) => level === 'hard';

/** Settings from storage or an old save, made valid. */
export function cleanSettings(s = {}) {
  return {
    level: LEVELS.includes(s.level) ? s.level : DEFAULT_SETTINGS.level,
    timer: TIMERS.includes(s.timer) ? s.timer : DEFAULT_SETTINGS.timer,
    mode: MODES.includes(s.mode) ? s.mode : DEFAULT_SETTINGS.mode,
  };
}

export function newGame(settings = DEFAULT_SETTINGS, hostId = null) {
  return R.newGame(cleanSettings(settings), hostId);
}

/** Easy: the well-known pictures. Medium and Hard: all of them. */
export const picturePool = (pictures, level) => (level === 'easy' ? pictures.filter((p) => p.level !== 'hard') : pictures);

/** How many pictures one game shows (training: all of the level's). */
export const roundsFor = (pictures, { level, mode }) =>
  mode === 'training' ? picturePool(pictures, level).length : Math.min(ROUNDS, picturePool(pictures, level).length);

const shuffle = (list, random) => {
  const a = [...list];
  for (let i = a.length - 1; i > 0; i--) {
    const j = Math.floor(random() * (i + 1));
    [a[i], a[j]] = [a[j], a[i]];
  }
  return a;
};

/**
 * The right country and others from the same continent (no Afghanistan next
 * to the United States), in random order. Easy: 4, Medium: 6. The others are
 * as well-known as the answer where possible: no tiny Caribbean islands next
 * to Canada, and Montenegro not the only small country among big ones.
 */
export function optionsFor(iso2, countries, level = 'easy', random = Math.random) {
  const target = countries.find((c) => c.iso2 === iso2);
  const near = countries.filter((c) => c.iso2 !== iso2 && c.continent === target.continent);
  const same = near.filter((c) => EASY.has(c.iso2) === EASY.has(iso2));
  const rest = near.filter((c) => EASY.has(c.iso2) !== EASY.has(iso2));
  const others = [...shuffle(same, random), ...shuffle(rest, random)].slice(0, OPTIONS[level] - 1).map((c) => c.iso2);
  return shuffle([iso2, ...others], random);
}

/** Starts the next round with a picture not shown before in this room. */
export function startRound(state, pictures, countries, now, random = Math.random) {
  const { level } = state.settings;
  if (state.roundNo === 0) for (const p of state.players) p.timeMs = 0; // a new game
  const pick = R.pickItem(state, picturePool(pictures, level), random);
  R.beginRound(state, pick.id, now);
  // Everyone gets the same options, so they are public (on the board).
  state.board = { options: typesAnswer(level) ? null : optionsFor(pick.iso2, countries, level, random) };
  return pick;
}

/**
 * An answer: the country (iso2; null: no guess, e.g. "Show the answer" in
 * training) and ms from the picture appearing on that phone to the answer.
 */
export const validAnswer = (a) =>
  (a.iso2 === null || (typeof a.iso2 === 'string' && /^[A-Z]{2}$/.test(a.iso2))) &&
  (a.ms === undefined || (Number.isFinite(a.ms) && a.ms >= 0 && a.ms <= MAX_MS));

export function answer(state, id, n, iso2, ms) {
  return R.submitAnswer(state, id, n, { iso2, ms }, validAnswer);
}

/** Hosted games with a timer keep every player's time. */
export const isTimed = (settings) => !!settings.timer && settings.mode !== 'trial';

/** The winners: most points; in a timed game the fastest of them. */
export function winnersOf(state) {
  const top = R.leaders(state);
  if (!isTimed(state.settings)) return top;
  const fastest = Math.min(...state.players.filter((p) => top.includes(p.id)).map((p) => p.timeMs ?? 0));
  return state.players.filter((p) => top.includes(p.id) && (p.timeMs ?? 0) === fastest).map((p) => p.id);
}

/** Order for the final list: winners' rule (points, then time when timed). */
export const compareFn = (settings) => (a, b) => b.score - a.score || (isTimed(settings) ? (a.timeMs ?? 0) - (b.timeMs ?? 0) : 0);

/**
 * Ends the round: a point for every right answer. After the last picture
 * (total), the players with the most points win (several on a tie).
 */
export function endRound(state, picture, total) {
  const { durationMs, eligible, answers } = state.round;
  const timed = isTimed(state.settings) && durationMs !== null;
  const results = Object.entries(answers).map(([id, a]) => ({
    id,
    iso2: a.iso2,
    correct: a.iso2 === picture.iso2,
    ms: timed ? Math.min(a.ms ?? durationMs, durationMs) : (a.ms ?? null),
  }));
  const right = results.filter((x) => x.correct).map((x) => x.id);
  for (const p of state.players) {
    if (right.includes(p.id)) p.score += 1;
    // No answer in time: the whole round counts.
    if (timed && eligible.includes(p.id)) p.timeMs = (p.timeMs ?? 0) + (results.find((x) => x.id === p.id)?.ms ?? durationMs);
  }
  if (state.roundNo >= total) state.winners = winnersOf(state);
  R.closeRound(state, { results, winners: right, iso2: picture.iso2, last: state.roundNo >= total });
}
