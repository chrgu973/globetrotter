// Country Ladder: pure game rules (no DOM, no network), so they can be tested
// in Node. Countries are put in order by population or area (index 0 of a
// ladder = lowest). A card goes into a gap (slot) between two countries.
//
// Hosted game (turns, Hitster style): one shared ladder. Players take turns
// in order; the player whose turn it is gets a new card and places it. Right:
// the card stays and the next player goes. Wrong (or no answer in time): that
// player is out of the round and the card is thrown away. The last player
// left wins the round and gets a point. The next round starts with a new
// ladder, and the next player in the list goes first. First to the target
// points wins. If the cards run out, everyone still in gets the point.
//
// Solo game: your own ladder, 10 cards, a point for every right card. A wrong
// card moves to its right place (Easy, Medium) or is thrown away (Hard).
//
// Every turn (or solo card) is one round of shared/rounds.js.

import * as R from '../../shared/rounds.js';
import { countryPool, REGION_IDS } from '../../shared/country-pool.js';

export { AVATARS, COLORS, MAX_PLAYERS, NAME_MAX, cleanName, addPlayer, removePlayer } from '../../shared/players.js';
export { EASY, REGION_IDS, countryPool } from '../../shared/country-pool.js';
export { waitingFor, timeIsUp, finishReveal, playAgain, publicState, GRACE_MS } from '../../shared/rounds.js';

export const ROUNDS = 10; // solo: cards per game (fewer if the pool is small)
export const TIMERS = [20, 30, 45, 0]; // seconds per turn, 0 = no timer
export const TARGETS = [2, 3, 5]; // hosted: points to win
export const KINDS = ['population', 'area'];
// Easy: well-known countries. Medium: all countries. Hard (solo): all
// countries, and a wrong card is thrown away.
export const LEVELS = ['easy', 'medium', 'hard'];
export const DEFAULT_SETTINGS = { kind: 'population', level: 'easy', region: 'world', timer: 0, target: 3, solo: false };

export const keepsWrongCards = (level) => level !== 'hard';

export function cleanSettings(s = {}) {
  return {
    kind: KINDS.includes(s.kind) ? s.kind : DEFAULT_SETTINGS.kind,
    level: LEVELS.includes(s.level) ? s.level : DEFAULT_SETTINGS.level,
    region: REGION_IDS.includes(s.region) ? s.region : DEFAULT_SETTINGS.region,
    timer: TIMERS.includes(s.timer) ? s.timer : DEFAULT_SETTINGS.timer,
    target: TARGETS.includes(s.target) ? s.target : DEFAULT_SETTINGS.target,
    solo: s.solo === true,
  };
}

export function newGame(settings = DEFAULT_SETTINGS, hostId = null) {
  return R.newGame(cleanSettings(settings), hostId);
}

/** The number a ladder is sorted by. */
export const valueOf = (country, kind) => (kind === 'area' ? country.areaKm2 : country.population);

/** Solo: cards in one game (one more starts the ladder). */
export const roundsFor = (countries, { level, region }) => Math.min(ROUNDS, countryPool(countries, level, region).length - 1);

/** An answer: the gap to put the card in (0 = below the lowest). */
export const validAnswer = (a) => Number.isInteger(a.slot) && a.slot >= 0 && a.slot <= 300;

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

const poolIds = (state, countries) => countryPool(countries, state.settings.level, state.settings.region).map((c) => ({ id: c.iso2 }));

/** Starts the next round: a solo card, or the next turn of a hosted game. */
export function startRound(state, countries, now, random = Math.random) {
  return state.settings.solo ? startSoloCard(state, countries, now, random) : startTurn(state, countries, now, random);
}

export function endRound(state, countries) {
  const byIso = Object.fromEntries(countries.map((c) => [c.iso2, c]));
  return state.settings.solo ? endSoloCard(state, byIso, roundsFor(countries, state.settings)) : endTurn(state, countries, byIso);
}

// --- Hosted: turns on one shared ladder -----------------------------------------

/**
 * board: { round: k (1, 2, …), ladder: [iso2 ascending], order: [ids in turn
 * order this round], alive: [ids still in], out: [ids out, in order],
 * turn: id whose turn it is, roundOver, roundWinners }
 */
function startLadderRound(state, countries, random) {
  const k = (state.board?.round ?? 0) + 1;
  const ids = state.players.map((p) => p.id);
  const first = (k - 1) % ids.length; // round 1: player 1 starts, round 2: player 2, …
  const order = [...ids.slice(first), ...ids.slice(0, first)];
  const start = R.pickItem(state, poolIds(state, countries), random).id;
  state.board = { round: k, ladder: [start], order, alive: [...order], out: [], turn: order[0], roundOver: false, roundWinners: [] };
}

export function startTurn(state, countries, now, random = Math.random) {
  if (state.roundNo === 0) state.board = null; // a new game (also after "Play again")
  if (!state.board || state.board.roundOver) startLadderRound(state, countries, random);
  const b = state.board;
  const pool = poolIds(state, countries).filter((x) => !b.ladder.includes(x.id));
  const card = R.pickItem(state, pool, random).id;
  R.beginRound(state, card, now);
  state.round.eligible = [b.turn]; // only the player whose turn it is answers
  return card;
}

/** After a turn: right = the card stays; wrong = out, card thrown away. */
export function endTurn(state, countries, byIso) {
  const b = state.board;
  const { itemId: card, answers } = state.round;
  const id = b.turn;
  const value = (iso) => valueOf(byIso[iso], state.settings.kind);
  const { lo, hi } = rightSlots(b.ladder, card, value);
  const slot = answers[id]?.slot ?? null;
  const correct = slot !== null && slot >= lo && slot <= hi;
  const i = b.alive.indexOf(id);
  if (correct) {
    b.ladder.splice(slot, 0, card);
    b.turn = b.alive[(i + 1) % b.alive.length];
  } else {
    b.alive.splice(i, 1);
    b.out.push(id);
    b.turn = b.alive[i % b.alive.length];
  }
  // The round ends with one player left, or when the cards run out.
  const cardsLeft = poolIds(state, countries).some((x) => !b.ladder.includes(x.id));
  if (b.alive.length <= 1 || !cardsLeft) {
    b.roundOver = true;
    b.roundWinners = [...b.alive];
    for (const p of state.players) if (b.alive.includes(p.id)) p.score += 1;
    const target = state.settings.target;
    const top = Math.max(...state.players.map((p) => p.score));
    if (top >= target) state.winners = state.players.filter((p) => p.score === top).map((p) => p.id);
  }
  R.closeRound(state, {
    results: [{ id, slot, correct, at: correct ? slot : lo, kept: correct }],
    roundOver: b.roundOver,
    roundWinners: b.roundWinners,
    outOfCards: b.roundOver && b.alive.length > 1,
    last: state.winners.length > 0,
  });
}

// --- Solo: your own ladder ------------------------------------------------------

function startSoloCard(state, countries, now, random) {
  const pool = poolIds(state, countries);
  if (state.roundNo === 0 || !state.board?.ladders) state.board = { start: R.pickItem(state, pool, random).id, ladders: {} };
  for (const p of state.players) state.board.ladders[p.id] ??= [state.board.start];
  // Never a card that is already in the start ladder.
  const pick = R.pickItem(state, pool.filter((x) => x.id !== state.board.start), random);
  R.beginRound(state, pick.id, now);
  return pick.id;
}

/**
 * Ends a solo card. For every player in it: { id, slot (null: no answer),
 * correct, at: where the card belongs, kept }.
 */
export function endSoloCard(state, byIso, total) {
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
