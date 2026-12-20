// Rounds for games where every player answers the same question on their own
// device (or alone, in a solo game). Pure (no DOM, no network).
//
// State: { hostId, phase: lobby | round | reveal | over, settings, players,
//          used: [item ids asked], roundNo, round, reveal, tiebreak, winners }
// round: { n, itemId, startedAt, durationMs, eligible: [ids], answers: { id: answer } }
// board: game-specific public data (Country Ladder: everyone's ladder), or null.
// Each game adds its own startRound (which item to ask) and endRound (scoring).

/** Extra time the host waits after the timer for answers still on their way. */
export const GRACE_MS = 1500;

export function newGame(settings, hostId = null) {
  return {
    hostId,
    phase: 'lobby',
    settings: { ...settings },
    players: [], // { id, name, avatar, color, score }
    used: [],
    roundNo: 0,
    round: null,
    reveal: null,
    tiebreak: null, // ids playing the next (or current) tiebreak round
    winners: [],
    board: null,
  };
}

/** An item from the pool not asked before in this room (the pool restarts when used up). */
export function pickItem(state, pool, random = Math.random) {
  let choices = pool.filter((x) => !state.used.includes(x.id));
  if (!choices.length) {
    state.used = state.used.filter((id) => !pool.some((x) => x.id === id));
    choices = pool;
  }
  const item = choices[Math.floor(random() * choices.length)];
  state.used.push(item.id);
  return item;
}

export function beginRound(state, itemId, now) {
  state.roundNo += 1;
  state.round = {
    n: state.roundNo,
    itemId,
    startedAt: now,
    durationMs: state.settings.timer ? state.settings.timer * 1000 : null,
    eligible: state.tiebreak ? [...state.tiebreak] : state.players.map((p) => p.id),
    answers: {},
  };
  state.reveal = null;
  state.phase = 'round';
}

/** Records an answer. Only the first answer per player and round counts. */
export function submitAnswer(state, id, n, answer, isValid = () => true) {
  const r = state.round;
  if (state.phase !== 'round' || !r || r.n !== n) return false;
  if (!r.eligible.includes(id) || r.answers[id]) return false;
  if (!answer || typeof answer !== 'object' || !isValid(answer)) return false;
  r.answers[id] = answer;
  return true;
}

/** Eligible players who are connected and have not answered yet. */
export function waitingFor(state, presentIds) {
  const r = state.round;
  if (!r) return [];
  const present = new Set(presentIds);
  return r.eligible.filter((id) => present.has(id) && !r.answers[id]);
}

export function timeIsUp(state, now) {
  const r = state.round;
  return !!(r && r.durationMs !== null && now >= r.startedAt + r.durationMs + GRACE_MS);
}

/** Ends the round: the caller's results go into state.reveal. */
export function closeRound(state, reveal) {
  const r = state.round;
  state.reveal = { n: r.n, itemId: r.itemId, eligible: r.eligible, ...reveal };
  state.round = null;
  state.phase = 'reveal';
}

/** After the reveal: game over if there are winners, else the caller starts the next round. */
export function finishReveal(state) {
  if (state.winners.length) state.phase = 'over';
  return state.phase;
}

/** Back to the lobby with the same players, scores reset. */
export function playAgain(state) {
  for (const p of state.players) p.score = 0;
  Object.assign(state, { phase: 'lobby', roundNo: 0, round: null, reveal: null, tiebreak: null, winners: [] });
}

/** Players with the top score. */
export function leaders(state) {
  const top = Math.max(0, ...state.players.map((p) => p.score));
  return state.players.filter((p) => p.score === top).map((p) => p.id);
}

/** What the host broadcasts: never other players' answers during a round. */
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
      itemId: r.itemId,
      eligible: r.eligible,
      locked: Object.keys(r.answers),
      remainingMs: r.durationMs === null ? null : Math.max(0, r.startedAt + r.durationMs - now),
    },
    reveal: state.reveal,
    tiebreak: state.tiebreak,
    winners: state.winners,
    board: state.board ?? null,
  };
}
