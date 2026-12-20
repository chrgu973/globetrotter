// Players in a hosted game: names, animal avatars and colours.
// Pure (no DOM, no network), so it can be tested in Node.

export const AVATARS = ['🦊', '🐼', '🐸', '🦁', '🐧', '🐙', '🦄', '🐢', '🐨', '🐯', '🦉', '🐳', '🐝', '🦖', '🐰', '🐵'];
// One colour per player, in join order.
export const COLORS = ['#e63946', '#1d70d6', '#2a9d8f', '#f4a100', '#8e44ad', '#ff5fa2', '#3d405b', '#6ab04c', '#f3722c', '#00a8b5', '#b5179e', '#8d6e63'];
export const MAX_PLAYERS = COLORS.length;
export const NAME_MAX = 16;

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

/**
 * A new game in the same room: the players of the last game, in the same
 * order, with their colours, and no points. Bad records are skipped.
 */
export function carryPlayers(state, players) {
  for (const p of Array.isArray(players) ? players : []) {
    if (!p || typeof p.id !== 'string' || state.players.some((q) => q.id === p.id)) continue;
    if (!addPlayer(state, p)) break;
    const added = state.players.at(-1);
    if (Number.isInteger(p.color) && p.color >= 0 && p.color < COLORS.length && !state.players.some((q) => q !== added && q.color === p.color)) {
      added.color = p.color;
    }
  }
}

/** What carryPlayers needs. */
export const playerCards = (state) => state.players.map(({ id, name, avatar, color }) => ({ id, name, avatar, color }));
