// Rules shared by the "which country is it?" quizzes (Picture Quiz, Flag
// Quiz). Pure (no DOM, no network), so each game's logic tests run in Node.
// Something is shown; every player names the country, by picking an option
// or typing. The first answer counts. Hosted: every right answer gets a
// point, most points after the last question wins; with a timer the fastest
// total time breaks a tie. Solo: normal, time trial or training.

import * as R from './rounds.js';

export { AVATARS, COLORS, MAX_PLAYERS, NAME_MAX, cleanName, addPlayer, removePlayer } from './players.js';
export { waitingFor, timeIsUp, finishReveal, playAgain, publicState, GRACE_MS } from './rounds.js';
export { matchCountries, suggestCountries, normalizeName } from './countries.js';

export const ROUNDS = 10; // questions per game
export const TIMERS = [10, 20, 30, 0]; // seconds per question (hosted), 0 = no timer
export const TRIAL_SECONDS = 10; // solo time trial
export const MODES = ['normal', 'trial', 'training']; // solo only
const MAX_MS = 3600 * 1000;

export function shuffle(list, random = Math.random) {
  const a = [...list];
  for (let i = a.length - 1; i > 0; i--) {
    const j = Math.floor(random() * (i + 1));
    [a[i], a[j]] = [a[j], a[i]];
  }
  return a;
}

/**
 * n options: the answer and n - 1 others, taken from the groups in order
 * (each group shuffled first, so the best group is used up first), then all
 * of them in random order.
 */
export function optionsFrom(iso2, groups, n, random = Math.random) {
  const others = [];
  for (const group of groups) {
    for (const o of shuffle(group, random)) {
      if (others.length >= n - 1) break;
      if (o !== iso2 && !others.includes(o)) others.push(o);
    }
  }
  return shuffle([iso2, ...others], random);
}

/** How many questions one game asks (training: the whole pool). */
export const roundsOf = (poolSize, mode) => (mode === 'training' ? poolSize : Math.min(ROUNDS, poolSize));

/**
 * Starts the next round with an item ({ id, iso2 }) not asked before in this
 * room. Options (or null when typing) are the same for everyone, so they are
 * public, on the board.
 */
export function startQuizRound(state, pool, now, makeOptions, random = Math.random) {
  if (state.roundNo === 0) for (const p of state.players) p.timeMs = 0; // a new game
  const pick = R.pickItem(state, pool, random);
  R.beginRound(state, pick.id, now);
  state.board = { options: makeOptions ? makeOptions(pick) : null };
  return pick;
}

/**
 * An answer: the country (iso2; null: no guess, e.g. "Show the answer" in
 * training) and ms from the question appearing on that phone to the answer.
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
 * Ends the round: a point for every right answer (isRight: also a country
 * that looks just the same, in Flag Quiz). After the last question (total),
 * the players with the most points win (several on a tie).
 */
export function endQuizRound(state, iso2, total, isRight = (x) => x === iso2) {
  const { durationMs, eligible, answers } = state.round;
  const timed = isTimed(state.settings) && durationMs !== null;
  const results = Object.entries(answers).map(([id, a]) => ({
    id,
    iso2: a.iso2,
    correct: a.iso2 !== null && isRight(a.iso2),
    ms: timed ? Math.min(a.ms ?? durationMs, durationMs) : (a.ms ?? null),
  }));
  const right = results.filter((x) => x.correct).map((x) => x.id);
  for (const p of state.players) {
    if (right.includes(p.id)) p.score += 1;
    // No answer in time: the whole round counts.
    if (timed && eligible.includes(p.id)) p.timeMs = (p.timeMs ?? 0) + (results.find((x) => x.id === p.id)?.ms ?? durationMs);
  }
  if (state.roundNo >= total) state.winners = winnersOf(state);
  R.closeRound(state, { results, winners: right, iso2, last: state.roundNo >= total });
}
