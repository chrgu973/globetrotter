// Closest Wins: pure game rules (no DOM, no network), so they can be tested
// in Node. The host device owns the state and runs these functions.
// Players and rounds come from shared/players.js and shared/rounds.js.

import { haversineKm } from '../../shared/geo.js';
import * as R from '../../shared/rounds.js';

export { AVATARS, COLORS, MAX_PLAYERS, NAME_MAX, cleanName, addPlayer, removePlayer } from '../../shared/players.js';
export { waitingFor, timeIsUp, finishReveal, playAgain, publicState, GRACE_MS } from '../../shared/rounds.js';

export const TARGETS = [3, 5, 7];
export const TIMERS = [10, 20, 30, 0]; // seconds, 0 = no timer
// Easy: famous places, with the country. Medium: all places, with the
// country. Hard: all places, the country is shown only at the reveal.
export const LEVELS = ['easy', 'medium', 'hard'];
export const KINDS = ['cities', 'peaks'];
// Map regions (shared/map.js REGIONS). "world" asks places from every
// continent; "sweden" has its own, smaller towns (also with Stockholm etc.).
export const REGION_IDS = ['europe', 'asia', 'africa', 'north-america', 'south-america', 'oceania', 'world', 'sweden'];
const CONTINENTS = new Set(['europe', 'asia', 'africa', 'north-america', 'south-america', 'oceania']);
export const DEFAULT_SETTINGS = { target: 3, timer: 20, level: 'easy', region: 'europe', kind: 'cities' };

/** Maps that have places of this kind (there are no Swedish peaks). */
export const regionsFor = (kind) => (kind === 'peaks' ? REGION_IDS.filter((r) => r !== 'sweden') : REGION_IDS);

/** Settings from storage or an old save, made valid. */
export function cleanSettings(s = {}) {
  const kind = KINDS.includes(s.kind) ? s.kind : DEFAULT_SETTINGS.kind;
  return {
    target: TARGETS.includes(s.target) ? s.target : DEFAULT_SETTINGS.target,
    timer: TIMERS.includes(s.timer) ? s.timer : DEFAULT_SETTINGS.timer,
    level: LEVELS.includes(s.level) ? s.level : DEFAULT_SETTINGS.level,
    region: regionsFor(kind).includes(s.region) ? s.region : DEFAULT_SETTINGS.region,
    kind,
  };
}

export function newGame(settings = DEFAULT_SETTINGS, hostId = null) {
  return R.newGame({ ...DEFAULT_SETTINGS, ...settings }, hostId);
}

/** Show the country while pinning? Not on Hard. */
export const showsCountry = (level) => level !== 'hard';

/** Easy: only easy places. Medium and Hard: all of them. Region "world": every continent. */
export function placePool(places, level, region = 'europe') {
  const inMap = region === 'world' ? (c) => CONTINENTS.has(c.region) : (c) => c.region === region;
  return places.filter((c) => inMap(c) && (level !== 'easy' || c.level === 'easy'));
}

/** data: { cities, peaks }. Starts the next round with a place not asked before in this room. */
export function startRound(state, data, now, random = Math.random) {
  const { kind = 'cities', level, region = 'europe' } = state.settings;
  const place = R.pickItem(state, placePool(data[kind] ?? [], level, region), random);
  R.beginRound(state, place.id, now);
  return place;
}

/** A pin from a player: { lat, lon } on the globe. */
export const validPin = (a) =>
  Number.isFinite(a.lat) && Number.isFinite(a.lon) && Math.abs(a.lat) <= 90 && Math.abs(a.lon) <= 180;

/** Records a pin. Only the first pin per player counts. */
export function placePin(state, id, n, lat, lon) {
  return R.submitAnswer(state, id, n, { lat, lon }, validPin);
}

/**
 * Ends the round: distances, a point to the closest (all of them on an exact
 * tie in whole km), then checks for a winner. Several players reaching the
 * target together play a tiebreak round; tiebreak rounds give no points.
 */
export function endRound(state, place) {
  const results = Object.entries(state.round.answers)
    .map(([id, p]) => ({ id, lat: p.lat, lon: p.lon, km: Math.round(haversineKm(p, place)) }))
    .sort((a, b) => a.km - b.km);
  const best = results.length ? results[0].km : null;
  const winners = results.filter((x) => x.km === best).map((x) => x.id);
  const wasTiebreak = !!state.tiebreak;

  if (wasTiebreak) {
    if (winners.length === 1) {
      state.winners = [winners[0]];
      state.tiebreak = null;
    } else if (winners.length > 1) {
      state.tiebreak = winners;
    } // nobody pinned: same players again
  } else {
    for (const p of state.players) if (winners.includes(p.id)) p.score += 1;
    const top = Math.max(0, ...state.players.map((p) => p.score));
    if (top >= state.settings.target) {
      const leaders = R.leaders(state);
      if (leaders.length === 1) state.winners = leaders;
      else state.tiebreak = leaders;
    }
  }
  R.closeRound(state, { results, winners, tiebreak: wasTiebreak });
}
