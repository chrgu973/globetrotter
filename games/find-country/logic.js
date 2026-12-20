// Find the Country: pure game rules (no DOM, no network), so they can be
// tested in Node. A country is named; every player taps it on the map.
// Every right answer gets a point; after the last country the most points win.
// The first tap is the answer (no "Lock in": on Hard a highlighted guess would
// show the borders). With a timer, every answer's time is kept too and the
// fastest total time breaks a tie. Solo games can run a stopwatch instead.

import * as R from '../../shared/rounds.js';

export { AVATARS, COLORS, MAX_PLAYERS, NAME_MAX, cleanName, addPlayer, removePlayer } from '../../shared/players.js';
export { waitingFor, timeIsUp, finishReveal, playAgain, publicState, GRACE_MS } from '../../shared/rounds.js';

export const ROUNDS = 10; // countries per game (fewer if the map has fewer)
export const TIMERS = [10, 20, 30, 0]; // seconds, 0 = no timer
// Easy: big, well-known countries. Medium: all countries. Hard: all
// countries, no borders on the map.
export const LEVELS = ['easy', 'medium', 'hard'];
export const REGION_IDS = ['europe', 'asia', 'africa', 'north-america', 'south-america', 'oceania', 'world'];
export const DEFAULT_SETTINGS = { level: 'easy', region: 'europe', timer: 0, clock: false };
const MAX_MS = 3600 * 1000;

export const showsBorders = (level) => level !== 'hard';

// Big countries that reach well into a neighbouring map are asked there too.
const ALSO_ON = { europe: ['TR'], asia: ['RU'] };

// Easy: the big and well-known countries of each continent.
export const EASY = new Set([
  // Europe
  'GB', 'IE', 'FR', 'ES', 'PT', 'DE', 'IT', 'NL', 'BE', 'CH', 'AT', 'PL', 'CZ', 'DK', 'NO', 'SE', 'FI', 'IS',
  'GR', 'UA', 'RU', 'RO', 'HU', 'HR', 'BG', 'TR',
  // Asia
  'CN', 'IN', 'JP', 'SA', 'IR', 'IQ', 'AF', 'PK', 'KZ', 'MN', 'TH', 'VN', 'ID', 'PH', 'KR', 'MY', 'MM', 'NP',
  'IL', 'YE', 'BD', 'LK',
  // Africa
  'EG', 'MA', 'DZ', 'LY', 'TN', 'NG', 'ZA', 'KE', 'ET', 'CD', 'MG', 'TZ', 'SD', 'NA', 'AO', 'ML', 'NE', 'TD',
  'SO', 'GH', 'CM', 'ZM', 'ZW', 'MZ', 'BW',
  // North America
  'CA', 'US', 'MX', 'CU', 'JM', 'HT', 'DO', 'GT', 'HN', 'NI', 'CR', 'PA',
  // South America
  'BR', 'AR', 'CL', 'PE', 'CO', 'VE', 'BO', 'EC', 'PY', 'UY',
  // Oceania
  'AU', 'NZ', 'PG', 'FJ', 'SB', 'VU', 'WS', 'TO',
]);

/** Settings from storage or an old save, made valid. */
export function cleanSettings(s = {}) {
  return {
    level: LEVELS.includes(s.level) ? s.level : DEFAULT_SETTINGS.level,
    region: REGION_IDS.includes(s.region) ? s.region : DEFAULT_SETTINGS.region,
    timer: TIMERS.includes(s.timer) ? s.timer : DEFAULT_SETTINGS.timer,
    clock: s.clock === true, // solo: stopwatch
  };
}

export function newGame(settings = DEFAULT_SETTINGS, hostId = null) {
  return R.newGame(cleanSettings(settings), hostId);
}

/** Countries on this map; on Easy only the well-known ones. */
export function countryPool(countries, level, region) {
  const onMap = (c) => region === 'world' || c.continent === region || ALSO_ON[region]?.includes(c.iso2);
  return countries.filter((c) => onMap(c) && (level !== 'easy' || EASY.has(c.iso2)));
}

/** How many countries one game asks. */
export const roundsFor = (countries, { level, region }) => Math.min(ROUNDS, countryPool(countries, level, region).length);

/** Starts the next round with a country not asked before in this room. */
export function startRound(state, countries, now, random = Math.random) {
  const { level, region } = state.settings;
  if (state.roundNo === 0) for (const p of state.players) p.timeMs = 0; // a new game
  const pool = countryPool(countries, level, region).map((c) => ({ id: c.iso2 }));
  const pick = R.pickItem(state, pool, random);
  R.beginRound(state, pick.id, now);
  return pick.id;
}

/**
 * An answer: the tapped country's map id (null: the sea), where the tap was,
 * and ms from the question appearing on that phone to the tap.
 */
export const validAnswer = (a) =>
  (a.mapId === null || (typeof a.mapId === 'string' && a.mapId.length <= 12)) &&
  Number.isFinite(a.lat) &&
  Number.isFinite(a.lon) &&
  Math.abs(a.lat) <= 90 &&
  Math.abs(a.lon) <= 180 &&
  (a.ms === undefined || (Number.isFinite(a.ms) && a.ms >= 0 && a.ms <= MAX_MS));

export function answer(state, id, n, mapId, lat, lon, ms) {
  return R.submitAnswer(state, id, n, { mapId, lat, lon, ms }, validAnswer);
}

/** Hosted games with a timer keep every player's time. */
export const isTimed = (settings) => !!settings.timer;

/** The winners: most points; in a timed game the fastest of them. */
export function winnersOf(state) {
  const top = R.leaders(state);
  if (!isTimed(state.settings)) return top;
  const fastest = Math.min(...state.players.filter((p) => top.includes(p.id)).map((p) => p.timeMs ?? 0));
  return state.players.filter((p) => top.includes(p.id) && (p.timeMs ?? 0) === fastest).map((p) => p.id);
}

/** Order for the final list: winners' rule (points, then time when timed). */
export const compareFn = (settings) => (a, b) => b.score - a.score || (isTimed(settings) ? (a.timeMs ?? 0) - (b.timeMs ?? 0) : 0);

/** Solo best: one number, more right first, then less time (tenths of a second). */
export const soloRank = (score, ms) => score * 100000 - Math.min(99999, Math.round(ms / 100));
export const fromSoloRank = (rank) => {
  const score = Math.ceil(rank / 100000);
  return { score, ms: (score * 100000 - rank) * 100 };
};

/**
 * Ends the round: a point for every right answer. After the last country
 * (total), the players with the most points win (several on a tie).
 */
export function endRound(state, country, total) {
  const { durationMs, eligible, answers } = state.round;
  const timed = isTimed(state.settings) && durationMs !== null;
  const results = Object.entries(answers).map(([id, a]) => ({
    id,
    mapId: a.mapId,
    lat: a.lat,
    lon: a.lon,
    correct: a.mapId === country.mapId,
    ms: timed ? Math.min(a.ms ?? durationMs, durationMs) : (a.ms ?? null),
  }));
  const right = results.filter((x) => x.correct).map((x) => x.id);
  for (const p of state.players) {
    if (right.includes(p.id)) p.score += 1;
    // No answer in time: the whole round counts.
    if (timed && eligible.includes(p.id)) p.timeMs = (p.timeMs ?? 0) + (results.find((x) => x.id === p.id)?.ms ?? durationMs);
  }
  if (state.roundNo >= total) state.winners = winnersOf(state);
  R.closeRound(state, { results, winners: right, last: state.roundNo >= total });
}
