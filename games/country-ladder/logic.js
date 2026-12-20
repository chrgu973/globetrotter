// Country Ladder: pure game rules (no DOM, no network), so they can be tested
// in Node. Hitster style: every player has their own ladder of countries,
// sorted by population or area (index 0 = lowest). Each round a new country
// card comes up and everyone places it in their own ladder: a gap (slot)
// between two countries. Right = 1 point and the card stays. Wrong: on Easy
// and Medium the card is moved to its right place, on Hard it is removed.
// After the last card the most points win (ties share).

import * as R from '../../shared/rounds.js';
import { countryPool, REGION_IDS } from '../../shared/country-pool.js';

export { AVATARS, COLORS, MAX_PLAYERS, NAME_MAX, cleanName, addPlayer, removePlayer } from '../../shared/players.js';
export { EASY, REGION_IDS, countryPool } from '../../shared/country-pool.js';
export { waitingFor, timeIsUp, finishReveal, playAgain, publicState, GRACE_MS } from '../../shared/rounds.js';

export const ROUNDS = 10; // cards per game (fewer if the pool is small)
export const TIMERS = [20, 30, 45, 0]; // seconds, 0 = no timer
export const KINDS = ['population', 'area'];
// Easy: well-known countries. Medium: all countries. Hard: all countries,
// and a wrong card is removed from your ladder.
export const LEVELS = ['easy', 'medium', 'hard'];
export const DEFAULT_SETTINGS = { kind: 'population', level: 'easy', region: 'world', timer: 0 };

export const keepsWrongCards = (level) => level !== 'hard';

export function cleanSettings(s = {}) {
  return {
    kind: KINDS.includes(s.kind) ? s.kind : DEFAULT_SETTINGS.kind,
    level: LEVELS.includes(s.level) ? s.level : DEFAULT_SETTINGS.level,
    region: REGION_IDS.includes(s.region) ? s.region : DEFAULT_SETTINGS.region,
    timer: TIMERS.includes(s.timer) ? s.timer : DEFAULT_SETTINGS.timer,
  };
}

export function newGame(settings = DEFAULT_SETTINGS, hostId = null) {
  return R.newGame(cleanSettings(settings), hostId);
}

/** The number a ladder is sorted by. */
export const valueOf = (country, kind) => (kind === 'area' ? country.areaKm2 : country.population);

/** Cards in one game: one starts every ladder, then up to ROUNDS to place. */
export const roundsFor = (countries, { level, region }) => Math.min(ROUNDS, countryPool(countries, level, region).length - 1);

/**
 * Starts the next round. The first round of a game also picks the start card
 * that every ladder begins with. Players without a ladder (joined late) get
 * one with just the start card.
 */
export function startRound(state, countries, now, random = Math.random) {
  const { level, region } = state.settings;
  const pool = countryPool(countries, level, region).map((c) => ({ id: c.iso2 }));
  if (state.roundNo === 0) state.board = { start: R.pickItem(state, pool, random).id, ladders: {} };
  for (const p of state.players) state.board.ladders[p.id] ??= [state.board.start];
  // Never a card that is already in the start ladder.
  const pick = R.pickItem(state, pool.filter((x) => x.id !== state.board.start), random);
  R.beginRound(state, pick.id, now);
  return pick.id;
}

/** An answer: the gap to put the card in (0 = below the lowest). */
export const validAnswer = (a) => Number.isInteger(a.slot) && a.slot >= 0 && a.slot <= 100;

export function answer(state, id, n, slot) {
  return R.submitAnswer(state, id, n, { slot }, validAnswer);
}

/**
 * The right gaps for a card in a ladder (ascending values): every slot from
 * `lo` to `hi` is right (more than one when values are equal).
 */
export function rightSlots(ladder, card, value) {
  const v = value(card);
  const lo = ladder.filter((id) => value(id) < v).length;
  const hi = ladder.filter((id) => value(id) <= v).length;
  return { lo, hi };
}

/**
 * Ends the round. byIso: iso2 -> country. For every player in the round:
 * { id, slot (null: no answer), correct, at: where the card belongs, kept }.
 */
export function endRound(state, byIso, total) {
  const { itemId: card, eligible, answers } = state.round;
  const { kind, level } = state.settings;
  const value = (iso) => valueOf(byIso[iso], kind);
  const results = [];
  for (const id of eligible) {
    const ladder = state.board.ladders[id];
    if (!ladder) continue;
    const { lo, hi } = rightSlots(ladder, card, value);
    const slot = answers[id]?.slot ?? null;
    const correct = slot !== null && slot >= lo && slot <= hi;
    const at = correct ? slot : lo;
    const kept = correct || keepsWrongCards(level);
    if (kept) ladder.splice(at, 0, card);
    if (correct) state.players.find((p) => p.id === id).score += 1;
    results.push({ id, slot, correct, at, kept });
  }
  const last = state.roundNo >= total;
  if (last) state.winners = R.leaders(state);
  R.closeRound(state, { results, last });
}
