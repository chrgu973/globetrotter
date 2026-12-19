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
 * Joins the room channel `${game}:${code}`.
 *  presence:   this device's metadata, must include a unique `id`
 *  onMessage:  (type, data) for messages from other devices
 *  onPresence: (list of presence metadata) whenever someone connects or leaves
 *  onStatus:   ('SUBSCRIBED' | 'CHANNEL_ERROR' | 'TIMED_OUT' | 'CLOSED')
 */
export function openRoom({ game, code, presence, onMessage, onPresence, onStatus, client }) {
  const sb = client ?? (sharedClient ??= createRealtimeClient());
  const channel = sb.channel(`${game}:${code}`, {
    config: { broadcast: { self: false }, presence: { key: presence.id } },
  });
  let meta = presence;
  let joined = false;

  channel.on('broadcast', { event: 'msg' }, ({ payload }) => {
    if (payload && typeof payload.type === 'string') onMessage?.(payload.type, payload.data);
  });
  channel.on('presence', { event: 'sync' }, () => {
    const list = Object.values(channel.presenceState())
      .map((metas) => metas[metas.length - 1])
      .filter(Boolean);
    onPresence?.(list);
  });
  channel.subscribe(async (status) => {
    joined = status === 'SUBSCRIBED';
    if (joined) await channel.track(meta);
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
      await channel.track(meta);
    },
    close() {
      joined = false;
      sb.removeChannel(channel);
    },
  };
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
