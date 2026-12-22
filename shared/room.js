// Live rooms for multiplayer games, built on Supabase Realtime.
//
// Only Realtime "broadcast" (messages) and "presence" (who is connected) are
// used: nothing is stored on the server. One device, the host, owns the game
// state and broadcasts it; the other devices send their moves to the host.
//
// Needs the global `supabase` (vendor/supabase.min.js, classic <script> tag).

import { SUPABASE_URL, SUPABASE_KEY } from './config.js';

let sharedClient;

export function createRealtimeClient(createClient = globalThis.supabase?.createClient) {
  if (!createClient) throw new Error('Supabase library is not loaded');
  return createClient(SUPABASE_URL, SUPABASE_KEY, {
    auth: { persistSession: false, autoRefreshToken: false },
    realtime: { params: { eventsPerSecond: 20 } },
  });
}

/**
 * Joins the room channel `room:${code}`. A room outlives a game: the host can
 * change the game and everyone stays in the same room.
 *  presence:   this device's metadata, must include a unique `id`
 *  onMessage:  (type, data) for messages from other devices
 *  onPresence: (list of presence metadata) whenever someone connects or leaves
 *  onStatus:   ('SUBSCRIBED' | 'CHANNEL_ERROR' | 'TIMED_OUT' | 'CLOSED')
 */
export function openRoom({ code, presence, onMessage, onPresence, onStatus, client }) {
  const sb = client ?? (sharedClient ??= createRealtimeClient());
  const channel = sb.channel(`room:${code}`, {
    config: { broadcast: { self: false }, presence: { key: presence.id } },
  });
  let meta = presence;
  let joined = false;

  channel.on('broadcast', { event: 'msg' }, ({ payload }) => {
    if (payload && typeof payload.type === 'string') onMessage?.(payload.type, payload.data);
  });
  channel.on('presence', { event: 'sync' }, () => {
    // One entry per device: the newest. A page that was just left (the host
    // changing the game) can linger for a while next to the new one.
    const list = Object.values(channel.presenceState())
      .map((metas) => metas.reduce((a, b) => ((b?.at ?? 0) >= (a?.at ?? 0) ? b : a), null))
      .filter(Boolean);
    onPresence?.(list);
  });
  const track = () => channel.track({ ...meta, at: Date.now() });
  channel.subscribe(async (status) => {
    joined = status === 'SUBSCRIBED';
    if (joined) await track();
    onStatus?.(status);
  });

  return {
    /** Sends to everyone else in the room. Returns false while not connected. */
    send(type, data) {
      if (!joined) return false;
      channel.send({ type: 'broadcast', event: 'msg', payload: { type, data } });
      return true;
    },
    async setPresence(next) {
      meta = next;
      if (joined) await track();
    },
    close() {
      joined = false;
      sb.removeChannel(channel);
    },
  };
}

/**
 * Looks for a room's host without joining: resolves { game } (the game the
 * host has open) or null when no host shows up within timeoutMs.
 */
export function findRoom(code, { timeoutMs = 8000, client } = {}) {
  const sb = client ?? (sharedClient ??= createRealtimeClient());
  return new Promise((resolve) => {
    const channel = sb.channel(`room:${code}`, { config: { presence: { key: `look-${Math.random().toString(36).slice(2)}` } } });
    let done = false;
    const finish = (result) => {
      if (done) return;
      done = true;
      clearTimeout(timer);
      sb.removeChannel(channel);
      resolve(result);
    };
    const timer = setTimeout(() => finish(null), timeoutMs);
    channel.on('presence', { event: 'sync' }, () => {
      const host = Object.values(channel.presenceState())
        .flat()
        .filter((m) => m?.role === 'host' && typeof m.game === 'string')
        .sort((a, b) => (b.at ?? 0) - (a.at ?? 0))[0];
      if (host) finish({ game: host.game });
    });
    channel.subscribe((status) => {
      if (status === 'CHANNEL_ERROR' || status === 'TIMED_OUT') finish(null);
    });
  });
}

// --- The room this device is in (survives page changes and reloads) ---------
// { role: 'host' | 'player', code, game, players?, savedAt }. The host keeps
// the player list here, so the players stay when it changes the game.

const ROOM_KEY = 'globetrotter.room';
export const ROOM_MAX_AGE = 12 * 3600 * 1000;

export function loadRoom() {
  try {
    const r = JSON.parse(localStorage.getItem(ROOM_KEY));
    return r && isValidRoomCode(r.code) && Date.now() - r.savedAt < ROOM_MAX_AGE ? r : null;
  } catch {
    return null;
  }
}

export function saveRoom(room) {
  try {
    if (room) localStorage.setItem(ROOM_KEY, JSON.stringify({ ...room, savedAt: Date.now() }));
    else localStorage.removeItem(ROOM_KEY);
  } catch {
    /* storage blocked: the room still works until a reload */
  }
}

// 4 letters without I and O (they look like 1 and 0).
const CODE_LETTERS = 'ABCDEFGHJKLMNPQRSTUVWXYZ';

export function randomRoomCode() {
  let code = '';
  for (let i = 0; i < 4; i++) code += CODE_LETTERS[Math.floor(Math.random() * CODE_LETTERS.length)];
  return code;
}

export function normalizeRoomCode(input) {
  return String(input ?? '').trim().toUpperCase().replace(/[^A-Z]/g, '').slice(0, 4);
}

export function isValidRoomCode(code) {
  return /^[A-HJ-NP-Z]{4}$/.test(code);
}

/** A stable id for this device (kept in localStorage). */
export function deviceId() {
  const KEY = 'globetrotter.deviceId';
  let id = localStorage.getItem(KEY);
  if (!id) {
    id = globalThis.crypto?.randomUUID?.() ?? `d${Date.now().toString(36)}${Math.random().toString(36).slice(2, 10)}`;
    localStorage.setItem(KEY, id);
  }
  return id;
}
