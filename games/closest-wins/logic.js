// Closest Wins: pure game rules (no DOM, no network), so they can be tested
// in Node. The host device owns the state and runs these functions.

import { haversineKm } from '../../shared/geo.js';

export const AVATARS = ['🦊', '🐼', '🐸', '🦁', '🐧', '🐙', '🦄', '🐢', '🐨', '🐯', '🦉', '🐳', '🐝', '🦖', '🐰', '🐵'];
// One pin colour per player, in join order.
export const COLORS = ['#e63946', '#1d70d6', '#2a9d8f', '#f4a100', '#8e44ad', '#ff5fa2', '#3d405b', '#6ab04c', '#f3722c', '#00a8b5', '#b5179e', '#8d6e63'];
export const MAX_PLAYERS = COLORS.length;
export const NAME_MAX = 16;

export const TARGETS = [3, 5, 7];
export const TIMERS = [10, 20, 30, 0]; // seconds, 0 = no timer
export const LEVELS = ['easy', 'hard'];
// Map regions (shared/map.js REGIONS). "world" asks cities from every
// continent; "sweden" has its own, smaller towns (also with Stockholm etc.).
export const REGION_IDS = ['europe', 'asia', 'africa', 'north-america', 'south-america', 'oceania', 'world', 'sweden'];
const CONTINENTS = new Set(['europe', 'asia', 'africa', 'north-america', 'south-america', 'oceania']);
export const DEFAULT_SETTINGS = { target: 3, timer: 20, level: 'easy', region: 'europe' };

/** Extra time the host waits after the timer for pins still on their way. */
export const GRACE_MS = 1500;

export function newGame(settings = DEFAULT_SETTINGS, hostId = null) {
  return {
    hostId,
    phase: 'lobby', // lobby | round | reveal | over
    settings: { ...settings },
    players: [], // { id, name, avatar, color, score }
    used: [], // city ids already asked in this room
    roundNo: 0,
    round: null, // { n, cityId, startedAt, durationMs, eligible: [ids], pins: { id: {lat, lon} } }
    reveal: null, // { n, cityId, eligible, results: [{ id, lat, lon, km }], winners: [ids], tiebreak: bool }
    tiebreak: null, // ids playing the next (or current) tiebreak round
    winnerId: null,
  };
}

export function cleanName(name) {
  return Array.from(String(name ?? '').replace(/\s+/g, ' ').trim()).slice(0, NAME_MAX).join('');
}

/** Adds a player, or updates name/avatar of a returning one. Returns false if the room is full. */
export function addPlayer(state, { id, name, avatar }) {
  const clean = cleanName(name) || 'Player';
  const av = Number.isInteger(avatar) && avatar >= 0 && avatar < AVATARS.length ? avatar : 0;
  const existing = state.players.find((p) => p.id === id);
  const taken = (n) => state.players.some((p) => p.id !== id && p.name.toLowerCase() === n.toLowerCase());
  let unique = clean;
  for (let i = 2; taken(unique); i++) unique = `${clean} ${i}`;
  if (existing) {
    existing.name = unique;
    existing.avatar = av;
    return true;
  }
  if (state.players.length >= MAX_PLAYERS) return false;
  const usedColors = new Set(state.players.map((p) => p.color));
  const color = COLORS.findIndex((_, i) => !usedColors.has(i));
  state.players.push({ id, name: unique, avatar: av, color, score: 0 });
  return true;
}

export function removePlayer(state, id) {
  state.players = state.players.filter((p) => p.id !== id);
}

/** Easy: only easy cities. Hard: all of them. Region "world": every continent. */
export function cityPool(cities, level, region = 'europe') {
  const inMap = region === 'world' ? (c) => CONTINENTS.has(c.region) : (c) => c.region === region;
  return cities.filter((c) => inMap(c) && (level === 'hard' || c.level === 'easy'));
}

/** Starts the next round with a city not asked before in this room. */
export function startRound(state, cities, now, random = Math.random) {
  const pool = cityPool(cities, state.settings.level, state.settings.region ?? 'europe');
  let choices = pool.filter((c) => !state.used.includes(c.id));
  if (!choices.length) {
    state.used = state.used.filter((id) => !pool.some((c) => c.id === id));
    choices = pool;
  }
  const city = choices[Math.floor(random() * choices.length)];
  state.used.push(city.id);
  state.roundNo += 1;
  state.round = {
    n: state.roundNo,
    cityId: city.id,
    startedAt: now,
    durationMs: state.settings.timer ? state.settings.timer * 1000 : null,
    eligible: state.tiebreak ? [...state.tiebreak] : state.players.map((p) => p.id),
    pins: {},
  };
  state.reveal = null;
  state.phase = 'round';
  return city;
}

/** Records a pin. Only the first pin per player counts. */
export function placePin(state, id, n, lat, lon) {
  const r = state.round;
  if (state.phase !== 'round' || !r || r.n !== n) return false;
  if (!r.eligible.includes(id) || r.pins[id]) return false;
  if (!Number.isFinite(lat) || !Number.isFinite(lon) || Math.abs(lat) > 90 || Math.abs(lon) > 180) return false;
  r.pins[id] = { lat, lon };
  return true;
}

/** Eligible players who are connected and have not pinned yet. */
export function waitingFor(state, presentIds) {
  const r = state.round;
  if (!r) return [];
  const present = new Set(presentIds);
  return r.eligible.filter((id) => present.has(id) && !r.pins[id]);
}

export function timeIsUp(state, now) {
  const r = state.round;
  return !!(r && r.durationMs !== null && now >= r.startedAt + r.durationMs + GRACE_MS);
}

/**
 * Ends the round: distances, a point to the closest (all of them on an exact
 * tie in whole km), then checks for a winner. Several players reaching the
 * target together play a tiebreak round; tiebreak rounds give no points.
 */
export function endRound(state, city) {
  const r = state.round;
  const results = Object.entries(r.pins)
    .map(([id, p]) => ({ id, lat: p.lat, lon: p.lon, km: Math.round(haversineKm(p, city)) }))
    .sort((a, b) => a.km - b.km);
  const best = results.length ? results[0].km : null;
  const winners = results.filter((x) => x.km === best).map((x) => x.id);
  const wasTiebreak = !!state.tiebreak;

  if (wasTiebreak) {
    if (winners.length === 1) {
      state.winnerId = winners[0];
      state.tiebreak = null;
    } else if (winners.length > 1) {
      state.tiebreak = winners;
    } // nobody pinned: same players again
  } else {
    for (const p of state.players) if (winners.includes(p.id)) p.score += 1;
    const top = Math.max(0, ...state.players.map((p) => p.score));
    if (top >= state.settings.target) {
      const leaders = state.players.filter((p) => p.score === top).map((p) => p.id);
      if (leaders.length === 1) state.winnerId = leaders[0];
      else state.tiebreak = leaders;
    }
  }

  state.reveal = { n: r.n, cityId: r.cityId, eligible: r.eligible, results, winners, tiebreak: wasTiebreak };
  state.round = null;
  state.phase = 'reveal';
}

/** After the reveal: game over if someone won, else the caller starts the next round. */
export function finishReveal(state) {
  if (state.winnerId) state.phase = 'over';
  return state.phase;
}

/** Back to the lobby with the same players, scores reset. */
export function playAgain(state) {
  for (const p of state.players) p.score = 0;
  Object.assign(state, { phase: 'lobby', roundNo: 0, round: null, reveal: null, tiebreak: null, winnerId: null });
}

/** What the host broadcasts: never other players' pins during a round. */
export function publicState(state, now) {
  const r = state.round;
  return {
    hostId: state.hostId ?? null,
    phase: state.phase,
    settings: state.settings,
    players: state.players,
    roundNo: state.roundNo,
    round: r && {
      n: r.n,
      cityId: r.cityId,
      eligible: r.eligible,
      locked: Object.keys(r.pins),
      remainingMs: r.durationMs === null ? null : Math.max(0, r.startedAt + r.durationMs - now),
    },
    reveal: state.reveal,
    tiebreak: state.tiebreak,
    winnerId: state.winnerId,
  };
}
