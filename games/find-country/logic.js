// Find the Country: pure game rules (no DOM, no network), so they can be
// tested in Node. A country is named; every player taps it on the map.
// Every right answer gets a point; after the last country the most points win.

import * as R from '../../shared/rounds.js';

export { AVATARS, COLORS, MAX_PLAYERS, NAME_MAX, cleanName, addPlayer, removePlayer } from '../../shared/players.js';
export { waitingFor, timeIsUp, finishReveal, playAgain, publicState, GRACE_MS } from '../../shared/rounds.js';

export const ROUNDS = 10; // countries per game (fewer if the map has fewer)
export const TIMERS = [10, 20, 30, 0]; // seconds, 0 = no timer
// Easy: big, well-known countries. Medium: all countries. Hard: all
// countries, no borders on the map.
export const LEVELS = ['easy', 'medium', 'hard'];
export const REGION_IDS = ['europe', 'asia', 'africa', 'north-america', 'south-america', 'oceania', 'world'];
export const DEFAULT_SETTINGS = { level: 'easy', region: 'europe', timer: 0 };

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
  const pool = countryPool(countries, level, region).map((c) => ({ id: c.iso2 }));
  const pick = R.pickItem(state, pool, random);
  R.beginRound(state, pick.id, now);
  return pick.id;
}

/** An answer: the tapped country's map id (null: the sea) and where the tap was. */
export const validAnswer = (a) =>
  (a.mapId === null || (typeof a.mapId === 'string' && a.mapId.length <= 12)) &&
  Number.isFinite(a.lat) &&
  Number.isFinite(a.lon) &&
  Math.abs(a.lat) <= 90 &&
  Math.abs(a.lon) <= 180;

export function answer(state, id, n, mapId, lat, lon) {
  return R.submitAnswer(state, id, n, { mapId, lat, lon }, validAnswer);
}

/**
 * Ends the round: a point for every right answer. After the last country
 * (total), the players with the most points win (several on a tie).
 */
export function endRound(state, country, total) {
  const results = Object.entries(state.round.answers).map(([id, a]) => ({
    id,
    mapId: a.mapId,
    lat: a.lat,
    lon: a.lon,
    correct: a.mapId === country.mapId,
  }));
  const right = results.filter((x) => x.correct).map((x) => x.id);
  for (const p of state.players) if (right.includes(p.id)) p.score += 1;
  if (state.roundNo >= total) state.winners = R.leaders(state);
  R.closeRound(state, { results, winners: right, last: state.roundNo >= total });
}
