// Closest Wins: a city is named, everyone drops a pin on their own device,
// the closest pin gets a point. First to N points wins.
//
// Modes:
//   host     - this device owns the game state (logic.js) and broadcasts it.
//              The host also plays.
//   player   - joined with a room code; sends pins, renders the host's state.
//   practice - alone and offline, 10 cities, lowest total distance.
//
// Every mode renders from the same public state (logic.publicState), so the
// host sees exactly what the players see.

import '../../shared/pwa.js';
import { loadWorld, createMap, REGIONS } from '../../shared/map.js';
import { openRoom, randomRoomCode, normalizeRoomCode, isValidRoomCode, deviceId } from '../../shared/room.js';
import { countryName } from '../../shared/countries.js';
import { formatKm } from '../../shared/geo.js';
import { getBest, saveBest } from '../../shared/score.js';
import qrcode from '../../vendor/qrcode.mjs';
import * as L from './logic.js';

const GAME = 'closest-wins';
const PRACTICE_ROUNDS = 10;
const SESSION_MAX_AGE = 12 * 3600 * 1000;
const KEYS = {
  profile: 'globetrotter.profile',
  settings: 'closestwins.settings',
  practice: 'closestwins.practice',
  host: 'closestwins.host',
  player: 'closestwins.player',
};

// --- Small helpers --------------------------------------------------------

const $ = (id) => document.getElementById(id);

function el(tag, props = {}, ...children) {
  const e = document.createElement(tag);
  for (const [k, v] of Object.entries(props)) {
    if (v === undefined || v === null || v === false) continue;
    if (k === 'class') e.className = v;
    else if (k === 'style') e.style.cssText = v;
    else if (k.startsWith('on')) e.addEventListener(k.slice(2), v);
    else e.setAttribute(k, v === true ? '' : v);
  }
  e.append(...children.flat().filter((c) => c !== null && c !== undefined && c !== false));
  return e;
}

function load(key, fallback = null) {
  try {
    return JSON.parse(localStorage.getItem(key)) ?? fallback;
  } catch {
    return fallback;
  }
}

function store(key, value) {
  try {
    if (value === null) localStorage.removeItem(key);
    else localStorage.setItem(key, JSON.stringify(value));
  } catch {
    /* storage full or blocked: the game still works */
  }
}

let toastTimer;
function toast(message, ms = 3000) {
  const t = $('toast');
  t.textContent = message;
  t.hidden = false;
  clearTimeout(toastTimer);
  if (ms) toastTimer = setTimeout(() => (t.hidden = true), ms);
}
function hideToast() {
  clearTimeout(toastTimer);
  $('toast').hidden = true;
}

// --- Data -------------------------------------------------------------------

const profile = load(KEYS.profile, {});
const me = {
  id: deviceId(),
  name: typeof profile.name === 'string' ? profile.name : '',
  avatar: Number.isInteger(profile.avatar) ? profile.avatar : Math.floor(Math.random() * L.AVATARS.length),
};

let world;
let cities = [];
let cityById = {};
const dataReady = Promise.all([
  fetch(new URL('../../data/cities.json', import.meta.url))
    .then((r) => r.json())
    .then((d) => {
      cities = d.cities;
      cityById = Object.fromEntries(cities.map((c) => [c.id, c]));
    }),
  loadWorld().then((w) => (world = w)),
]);
dataReady.catch(() => toast('Could not load the map. Check your connection and reload.', 0));

// --- Session state ------------------------------------------------------------

function freshSession() {
  return {
    mode: null, // 'host' | 'player' | 'practice'
    room: null,
    code: null,
    state: null, // full game state (host and practice only)
    view: null, // public state that everything renders from
    present: [], // presence list: [{ id, role }]
    deadline: null, // performance.now() when the timer runs out
    pin: null, // my pin this round: { n, lonLat, sent, sentAt }
    shownRound: null,
    shownReveal: null,
    timeUp: false,
    endTimer: null,
    tick: null,
    joinTimer: null,
    hostSeen: false,
    hostGoneTimer: null,
    hostGoneShown: false,
    lastHello: 0,
    lastHere: 0,
    lastSeen: {}, // host: id -> Date.now() of the last message from that player
    practiceLog: [], // [{ city, km }]
  };
}
let S = freshSession();
let map = null;
let currentScreen = null;

const SCREENS = ['menu', 'profile', 'practice', 'lobby', 'play', 'over'];
function show(name) {
  for (const s of SCREENS) $(`s-${s}`).hidden = s !== name;
  currentScreen = name;
  if (name === 'play') ensureMap();
}

/** The map for the current game's region (rebuilt when the host picks another map). */
function ensureMap() {
  const region = S.view?.settings.region ?? 'europe';
  if (map?.region === region) return;
  map?.destroy();
  map = createMap($('map'), { world, region, onTap: onMapTap });
  S.shownRound = S.shownReveal = null; // redraw pins on the new map
}

const playerById = (id) => S.view?.players.find((p) => p.id === id);
const colorOf = (id) => L.COLORS[playerById(id)?.color ?? 0];
const avatarOf = (id) => L.AVATARS[playerById(id)?.avatar ?? 0];
const nameOf = (id) => (id === me.id ? 'You' : (playerById(id)?.name ?? '?'));
// Presence can lag behind for a moment, so the host also counts anyone it
// heard from recently (players send "here" every few seconds).
const SEEN_MS = 12000;
const isOnline = (id) =>
  id === me.id ||
  S.mode === 'practice' ||
  S.present.some((p) => p.id === id) ||
  Date.now() - (S.lastSeen[id] ?? 0) < SEEN_MS;

function listNames(ids) {
  const names = ids.map(nameOf);
  return names.length <= 1 ? names.join('') : `${names.slice(0, -1).join(', ')} and ${names.at(-1)}`;
}

function leaveSession() {
  clearInterval(S.tick);
  clearTimeout(S.endTimer);
  clearTimeout(S.joinTimer);
  clearTimeout(S.hostGoneTimer);
  S.room?.close();
  S = freshSession();
  hideToast();
  releaseWakeLock();
  map?.clearOverlay();
}

// --- Wake lock: keep the screen on while playing ------------------------------

let wakeLockSentinel = null;
async function requestWakeLock() {
  try {
    wakeLockSentinel = (await navigator.wakeLock?.request('screen')) ?? null;
  } catch {
    /* not supported or not allowed */
  }
}
function releaseWakeLock() {
  wakeLockSentinel?.release().catch(() => {});
  wakeLockSentinel = null;
}
document.addEventListener('visibilitychange', () => {
  if (document.visibilityState !== 'visible' || !S.mode) return;
  requestWakeLock();
  if (S.mode === 'player') hello(true); // the phone may have slept: ask for the latest state
});

// --- Menu -----------------------------------------------------------------------

function showMenu() {
  leaveSession();
  const box = $('resume');
  box.replaceChildren();
  const h = load(KEYS.host);
  if (h?.code && h.state && Date.now() - h.savedAt < SESSION_MAX_AGE) {
    box.append(el('button', { class: 'btn btn-primary btn-big', type: 'button', onclick: () => startHosting(h) }, `Continue hosting room ${h.code}`));
  }
  const p = load(KEYS.player);
  if (p?.code && me.name && Date.now() - p.savedAt < SESSION_MAX_AGE) {
    box.append(el('button', { class: 'btn btn-primary btn-big', type: 'button', onclick: () => joinRoom(p.code) }, `Rejoin room ${p.code}`));
  }
  show('menu');
}

document.addEventListener('click', (e) => {
  const go = e.target.closest('[data-go]')?.dataset.go;
  if (go === 'menu') showMenu();
  else if (go === 'host') openProfile('host');
  else if (go === 'join') openProfile('join');
  else if (go === 'practice') openPractice();
  if (e.target.closest('[data-action="leave"]')) confirmLeave();
});

function confirmLeave() {
  if (S.mode === 'host') {
    const others = S.view?.players.length > 1;
    if (others && !confirm('End the game for everyone?')) return;
    S.room?.send('closed', {});
    store(KEYS.host, null);
  } else if (S.mode === 'player') {
    if (S.view && S.view.phase !== 'lobby' && !confirm('Leave the game?')) return;
    S.room?.send('leave', { id: me.id });
    store(KEYS.player, null);
  } else if (S.mode === 'practice' && currentScreen === 'play') {
    if (!confirm('Stop practising?')) return;
  }
  showMenu();
}

// --- Name and avatar --------------------------------------------------------

let profileKind = 'join';

function openProfile(kind, code = '') {
  profileKind = kind;
  $('profile-title').textContent = kind === 'host' ? 'Host a game' : 'Join a game';
  $('code-field').hidden = kind === 'host';
  if (code) $('in-code').value = code;
  $('in-name').value = me.name;
  setJoining(false);
  profileError('');
  renderAvatarGrid();
  show('profile');
}

function renderAvatarGrid() {
  $('avatar-grid').replaceChildren(
    ...L.AVATARS.map((a, i) =>
      el('button', {
        type: 'button',
        'aria-pressed': String(i === me.avatar),
        'aria-label': `Animal ${i + 1}`,
        onclick: () => {
          me.avatar = i;
          renderAvatarGrid();
        },
      }, a),
    ),
  );
}

function profileError(message) {
  $('profile-error').textContent = message;
}

function setJoining(busy) {
  const b = $('btn-profile-go');
  b.disabled = busy;
  b.textContent = busy ? 'Joining…' : profileKind === 'host' ? 'Create room' : 'Join';
}

$('in-code').addEventListener('input', (e) => {
  const v = normalizeRoomCode(e.target.value);
  if (v !== e.target.value) e.target.value = v;
});

$('profile-form').addEventListener('submit', (e) => {
  e.preventDefault();
  const name = L.cleanName($('in-name').value);
  if (!name) return profileError('Type your name first.');
  me.name = name;
  store(KEYS.profile, { name: me.name, avatar: me.avatar });
  document.activeElement?.blur(); // closes the on-screen keyboard
  if (profileKind === 'host') return startHosting(null);
  const code = normalizeRoomCode($('in-code').value);
  if (!isValidRoomCode(code)) return profileError('The room code is 4 letters.');
  joinRoom(code);
});

// --- Host -----------------------------------------------------------------

function loadSettings() {
  const s = load(KEYS.settings, {});
  return {
    target: L.TARGETS.includes(s.target) ? s.target : L.DEFAULT_SETTINGS.target,
    timer: L.TIMERS.includes(s.timer) ? s.timer : L.DEFAULT_SETTINGS.timer,
    level: L.LEVELS.includes(s.level) ? s.level : L.DEFAULT_SETTINGS.level,
    region: L.REGION_IDS.includes(s.region) ? s.region : L.DEFAULT_SETTINGS.region,
  };
}

async function startHosting(saved) {
  await dataReady;
  leaveSession();
  S.mode = 'host';
  if (saved) {
    S.code = saved.code;
    S.state = saved.state;
  } else {
    S.code = randomRoomCode();
    S.state = L.newGame(loadSettings(), me.id);
  }
  S.state.hostId = me.id;
  S.state.settings.region ??= 'europe'; // games saved before there were other maps
  L.addPlayer(S.state, me);
  S.room = openRoom({
    game: GAME,
    code: S.code,
    presence: { id: me.id, role: 'host' },
    onMessage: hostMessage,
    onPresence: hostPresence,
    onStatus: (status) => {
      connectionStatus(status);
      if (status === 'SUBSCRIBED') publish();
    },
  });
  S.tick = setInterval(tick, 250);
  requestWakeLock();
  publish();
}

/** Host and practice: derive the public state, broadcast it and render it. */
function publish() {
  S.view = structuredClone(L.publicState(S.state, Date.now()));
  if (S.mode === 'host') {
    S.room?.send('state', S.view);
    store(KEYS.host, { code: S.code, state: S.state, savedAt: Date.now() });
  }
  syncDeadline();
  render();
}

function hostMessage(type, d) {
  if (!d || typeof d.id !== 'string' || d.id === me.id) return;
  const st = S.state;
  const wasOnline = isOnline(d.id);
  S.lastSeen[d.id] = Date.now();
  if (type === 'here') {
    if (!wasOnline) render();
  } else if (type === 'hello') {
    if (!L.addPlayer(st, d)) {
      S.room.send('full', { id: d.id });
      return;
    }
    publish();
  } else if (type === 'pin') {
    if (L.placePin(st, d.id, d.n, d.lat, d.lon)) {
      publish();
      maybeEndEarly();
    } else if (st.round?.pins[d.id]) {
      publish(); // a resent pin: confirm it again
    }
  } else if (type === 'leave' && st.phase === 'lobby') {
    L.removePlayer(st, d.id);
    publish();
  }
}

function hostPresence(list) {
  const before = new Set(S.present.map((p) => p.id));
  S.present = list;
  // Someone new or back: send them the state.
  if (list.some((p) => p.id !== me.id && !before.has(p.id))) publish();
  else render();
  maybeEndEarly();
}

/** The round ends early once every connected player has pinned. */
function maybeEndEarly() {
  const st = S.state;
  if (st?.phase !== 'round' || S.endTimer) return;
  const online = st.players.map((p) => p.id).filter(isOnline);
  if (Object.keys(st.round.pins).length && L.waitingFor(st, online).length === 0) {
    S.endTimer = setTimeout(() => {
      S.endTimer = null;
      endRoundNow();
    }, 800);
  }
}

function endRoundNow() {
  const st = S.state;
  if (st?.phase !== 'round') return;
  clearTimeout(S.endTimer);
  S.endTimer = null;
  L.endRound(st, cityById[st.round.cityId]);
  publish();
}

function nextRound() {
  if (S.mode === 'practice' && S.state.roundNo >= PRACTICE_ROUNDS) return showPracticeResult();
  if (L.finishReveal(S.state) === 'over') return publish();
  L.startRound(S.state, cities, Date.now());
  publish();
}

function tick() {
  if (S.state?.phase === 'round' && L.timeIsUp(S.state, Date.now())) endRoundNow();
  if (S.mode === 'host') maybeEndEarly(); // a silent player may just have timed out
  if (S.mode === 'player') {
    resendPinIfNeeded();
    if (S.view && Date.now() - S.lastHere > 5000) {
      S.lastHere = Date.now();
      S.room?.send('here', { id: me.id });
    }
  }
  updateTimer();
}

// --- Player ---------------------------------------------------------------

async function joinRoom(code) {
  await dataReady;
  leaveSession();
  if (!me.name) return openProfile('join', code);
  S.mode = 'player';
  S.code = code;
  if (currentScreen === 'profile') setJoining(true);
  S.room = openRoom({
    game: GAME,
    code,
    presence: { id: me.id, role: 'player' },
    onMessage: playerMessage,
    onPresence: playerPresence,
    onStatus: (status) => {
      connectionStatus(status);
      if (status === 'SUBSCRIBED') hello(true);
    },
  });
  S.tick = setInterval(tick, 250);
  S.joinTimer = setTimeout(() => {
    if (S.view) return;
    leaveSession();
    openProfile('join', code);
    profileError(`No game found with code ${code}. Check the code, and that the host has the game open.`);
  }, 9000);
}

function hello(force = false) {
  if (!force && Date.now() - S.lastHello < 2000) return;
  S.lastHello = Date.now();
  S.room?.send('hello', { id: me.id, name: me.name, avatar: me.avatar });
}

function playerMessage(type, d) {
  if (type === 'state') {
    if (!d || !Array.isArray(d.players) || typeof d.phase !== 'string') return;
    const first = !S.view;
    S.view = d;
    clearTimeout(S.joinTimer);
    if (first) requestWakeLock();
    store(KEYS.player, { code: S.code, savedAt: Date.now() });
    if (!d.players.some((p) => p.id === me.id)) hello();
    syncDeadline();
    resendPinIfNeeded();
    render();
  } else if (type === 'full' && d?.id === me.id) {
    const code = S.code;
    leaveSession();
    store(KEYS.player, null);
    openProfile('join', code);
    profileError('Sorry, that room is full.');
  } else if (type === 'closed') {
    store(KEYS.player, null);
    showMenu();
    toast('The host ended the game.');
  }
}

function playerPresence(list) {
  S.present = list;
  const hostHere = list.some((p) => p.role === 'host');
  if (hostHere && !S.hostSeen) hello(true); // the host is (back) online: get the state
  S.hostSeen = hostHere;
  clearTimeout(S.hostGoneTimer);
  if (hostHere && S.hostGoneShown) {
    S.hostGoneShown = false;
    hideToast();
  } else if (!hostHere && S.view) {
    S.hostGoneTimer = setTimeout(() => {
      S.hostGoneShown = true;
      toast('The host is offline. Waiting…', 0);
    }, 4000);
  }
  render();
}

function resendPinIfNeeded() {
  const r = S.view?.round;
  const p = S.pin;
  if (S.view?.phase !== 'round' || !r || !p || p.n !== r.n || !p.sent || r.locked.includes(me.id)) return;
  if (Date.now() - p.sentAt < 2000) return;
  p.sentAt = Date.now();
  S.room?.send('pin', { id: me.id, n: r.n, lat: p.lonLat[1], lon: p.lonLat[0] });
}

function connectionStatus(status) {
  if (status === 'CHANNEL_ERROR' || status === 'TIMED_OUT') toast('Connection problem. Trying again…', 4000);
}

// --- Practice -------------------------------------------------------------

function practiceSettings() {
  const s = load(KEYS.practice, {});
  return {
    level: L.LEVELS.includes(s.level) ? s.level : 'easy',
    region: L.REGION_IDS.includes(s.region) ? s.region : 'europe',
  };
}

// Europe keeps the key it had before there were other maps.
const practiceKey = ({ level, region }) =>
  region === 'europe' ? `closest-wins.practice.${level}` : `closest-wins.practice.${region}.${level}`;

function openPractice() {
  const ps = practiceSettings();
  const set = (key) => (val) => {
    store(KEYS.practice, { ...ps, [key]: val });
    openPractice();
  };
  $('practice-settings').replaceChildren(
    mapField(ps.region, set('region'), true),
    levelField(ps.level, set('level'), true),
  );
  const best = getBest(practiceKey(ps));
  $('practice-best').textContent = best === null ? '' : `Your best here: ${formatKm(best)} in total`;
  show('practice');
}

$('btn-practice-start').addEventListener('click', () => startPractice());

async function startPractice() {
  await dataReady;
  leaveSession();
  S.mode = 'practice';
  S.state = L.newGame({ target: Infinity, timer: 0, ...practiceSettings() }, me.id);
  L.addPlayer(S.state, me);
  S.tick = setInterval(tick, 250);
  L.startRound(S.state, cities, Date.now());
  publish();
}

function showPracticeResult() {
  const key = practiceKey(S.state.settings);
  const total = S.practiceLog.reduce((sum, x) => sum + x.km, 0);
  const isBest = saveBest(key, total, { lowerIsBetter: true });
  const best = getBest(key);
  $('over-hero').textContent = isBest ? '🏆' : '🎯';
  $('over-title').textContent = formatKm(total);
  $('over-sub').textContent = isBest
    ? `New best! Total distance for ${PRACTICE_ROUNDS} cities.`
    : `Total distance for ${PRACTICE_ROUNDS} cities. Your best: ${formatKm(best)}`;
  $('over-list').replaceChildren(
    ...S.practiceLog.map((x) => el('li', {}, el('span', { class: 'nm' }, x.city), el('span', { class: 'score' }, formatKm(x.km)))),
  );
  $('over-actions').replaceChildren(
    el('button', { class: 'btn btn-primary btn-big', type: 'button', onclick: startPractice }, 'Play again'),
    el('button', { class: 'btn btn-secondary btn-big', type: 'button', onclick: showMenu }, 'Menu'),
  );
  show('over');
}

// --- Pins -----------------------------------------------------------------

function canPin() {
  const r = S.view?.round;
  if (S.view?.phase !== 'round' || !r?.eligible.includes(me.id) || isLocked()) return false;
  return S.deadline === null || performance.now() < S.deadline;
}

function isLocked() {
  const r = S.view?.round;
  return !!r && (r.locked.includes(me.id) || (S.pin?.n === r.n && S.pin.sent));
}

function onMapTap({ lonLat }) {
  if (!canPin()) return;
  S.pin = { n: S.view.round.n, lonLat, sent: false, sentAt: 0 };
  drawRoundMarkers();
  renderBottom();
}

function lockIn() {
  const r = S.view?.round;
  const p = S.pin;
  if (!r || !p || p.n !== r.n || p.sent) return;
  p.sent = true;
  p.sentAt = Date.now();
  const [lon, lat] = p.lonLat;
  if (S.mode === 'player') {
    S.room?.send('pin', { id: me.id, n: r.n, lat, lon });
    render();
  } else {
    L.placePin(S.state, me.id, r.n, lat, lon);
    if (S.mode === 'practice') return endRoundNow();
    publish();
    maybeEndEarly();
  }
}

function syncDeadline() {
  const r = S.view?.round;
  S.deadline = S.view?.phase === 'round' && r.remainingMs !== null ? performance.now() + r.remainingMs : null;
}

function updateTimer() {
  const t = $('timer');
  if (S.view?.phase !== 'round' || S.deadline === null) {
    t.hidden = true;
    return;
  }
  const left = Math.max(0, Math.ceil((S.deadline - performance.now()) / 1000));
  t.hidden = false;
  t.textContent = `${left} s`;
  t.classList.toggle('low', left <= 5);
  if (left === 0 && !S.timeUp) {
    S.timeUp = true;
    if (S.pin && !S.pin.sent && S.pin.n === S.view.round.n) lockIn(); // time's up: send the pin as it is
    else if (currentScreen === 'play') renderBottom();
  }
}

// --- Rendering ------------------------------------------------------------

function render() {
  const v = S.view;
  if (!v || !S.mode) return;
  if (v.phase === 'lobby') {
    // Round numbers restart in a new game: forget the last game's rounds.
    S.shownRound = S.shownReveal = S.pin = null;
    show('lobby');
    renderLobby();
  } else if (v.phase === 'round' || v.phase === 'reveal') {
    if (currentScreen !== 'play') show('play');
    renderPlay();
  } else if (v.phase === 'over') {
    show('over');
    renderOver();
  }
}

function joinUrl() {
  return `${location.origin}${location.pathname}?room=${S.code}`;
}

function qrSvg(text) {
  const qr = qrcode(0, 'M');
  qr.addData(text);
  qr.make();
  return qr.createSvgTag({ cellSize: 4, margin: 2, scalable: true });
}

function playerRow(p, extra = []) {
  const tags = [];
  if (p.id === me.id) tags.push('you');
  if (p.id === S.view.hostId) tags.push('host');
  return el(
    'li',
    { class: isOnline(p.id) ? '' : 'offline', style: `--c:${L.COLORS[p.color]}` },
    el('span', { class: 'av' }, L.AVATARS[p.avatar]),
    el('span', { class: 'nm' }, p.name),
    tags.length ? el('span', { class: 'tag' }, tags.join(' · ')) : null,
    ...extra,
  );
}

function segField(label, options, value, onPick, enabled, cls = 'seg') {
  return el(
    'div',
    { class: 'field' },
    el('span', {}, label),
    el(
      'div',
      { class: cls, role: 'group', 'aria-label': label },
      options.map(([val, text]) =>
        el('button', { type: 'button', 'aria-pressed': String(val === value), disabled: !enabled, onclick: () => onPick(val) }, text),
      ),
    ),
  );
}

const mapField = (value, onPick, enabled) =>
  segField('Map', L.REGION_IDS.map((r) => [r, REGIONS[r].name]), value, onPick, enabled, 'seg seg-grid');

const levelField = (value, onPick, enabled) =>
  segField('Cities', [['easy', 'Easy'], ['hard', 'Hard']], value, onPick, enabled);

function renderLobby() {
  const v = S.view;
  const host = S.mode === 'host';
  $('lobby-code').textContent = S.code;
  const qrBox = $('lobby-qr');
  qrBox.hidden = !host;
  if (host && qrBox.dataset.code !== S.code) {
    qrBox.innerHTML = qrSvg(joinUrl());
    qrBox.dataset.code = S.code;
  }
  $('lobby-hint').textContent = host
    ? 'Scan the QR code, or open Closest Wins, tap "Join a game" and type the code.'
    : 'You are in! The host starts the game.';
  $('lobby-count').textContent = `(${v.players.length})`;
  $('lobby-players').replaceChildren(...v.players.map((p) => playerRow(p)));

  const set = (key) => (val) => {
    S.state.settings[key] = val;
    store(KEYS.settings, S.state.settings);
    publish();
  };
  $('lobby-settings').replaceChildren(
    mapField(v.settings.region ?? 'europe', set('region'), host),
    levelField(v.settings.level, set('level'), host),
    segField('First to', L.TARGETS.map((t) => [t, `${t} points`]), v.settings.target, set('target'), host),
    segField('Timer', L.TIMERS.map((t) => [t, t ? `${t} s` : 'Off']), v.settings.timer, set('timer'), host),
  );

  const start = $('btn-start');
  start.hidden = !host;
  start.disabled = v.players.length < 2;
  start.onclick = () => {
    if (S.state.phase !== 'lobby') return;
    L.startRound(S.state, cities, Date.now());
    publish();
  };
  $('lobby-waiting').textContent = host
    ? v.players.length < 2
      ? 'Waiting for at least one more player…'
      : ''
    : 'Waiting for the host to start…';
}

function renderPlay() {
  const v = S.view;
  const r = v.round;
  const rv = v.reveal;
  const n = v.phase === 'round' ? r.n : rv.n;
  const city = cityById[v.phase === 'round' ? r.cityId : rv.cityId];
  if (!city) return;
  $('city-name').textContent = city.name;
  // Hard: no country while pinning (it would be a big hint). Shown at the reveal.
  // Swedish towns carry their province, a better hint than "Sweden".
  const where = city.area ? `${city.area}, ${countryName(city.iso2)}` : countryName(city.iso2);
  $('city-country').textContent = v.phase === 'round' && v.settings.level === 'hard' ? '' : where;
  const tiebreak = v.phase === 'round' ? !!v.tiebreak : rv.tiebreak;
  $('round-label').textContent =
    S.mode === 'practice'
      ? `Round ${n} of ${PRACTICE_ROUNDS}`
      : tiebreak
        ? 'Tiebreak!'
        : `Round ${n} · first to ${v.settings.target}`;

  if (v.phase === 'round' && S.shownRound !== n) {
    S.shownRound = n;
    S.timeUp = false;
    if (S.pin?.n !== n) S.pin = null;
    map.setLines([]);
    map.reset();
  }
  if (v.phase === 'round') drawRoundMarkers();
  if (v.phase === 'reveal' && S.shownReveal !== n) {
    S.shownReveal = n;
    if (S.mode === 'practice') S.practiceLog.push({ city: city.name, km: rv.results[0]?.km ?? 0 });
    drawReveal(city, rv);
  }
  renderScorebar();
  renderBottom();
  updateTimer();
}

function drawRoundMarkers() {
  const r = S.view.round;
  const p = S.pin;
  map.setMarkers(
    p && p.n === r.n
      ? [{ id: 'me', kind: 'pin', lonLat: p.lonLat, color: colorOf(me.id), emoji: L.AVATARS[me.avatar] }]
      : [],
  );
}

function drawReveal(city, rv) {
  const answer = [city.lon, city.lat];
  const pins = rv.results.map((x) => ({ id: x.id, kind: 'pin', lonLat: [x.lon, x.lat], color: colorOf(x.id), emoji: avatarOf(x.id) }));
  map.setLines(rv.results.map((x) => ({ from: [x.lon, x.lat], to: answer, color: colorOf(x.id) })));
  map.setMarkers([...pins, { id: 'answer', kind: 'answer', lonLat: answer, label: city.name }]);
  map.fitLonLats([answer, ...pins.map((p) => p.lonLat)], { padding: 56 });
}

function renderScorebar() {
  const v = S.view;
  const bar = $('scorebar');
  if (S.mode === 'practice') {
    const total = S.practiceLog.reduce((sum, x) => sum + x.km, 0);
    bar.replaceChildren(el('span', { class: 'chip', style: '--c:#fff' }, `Total ${formatKm(total)}`));
    return;
  }
  const r = v.phase === 'round' ? v.round : null;
  bar.replaceChildren(
    ...v.players.map((p) => {
      const out = r && !r.eligible.includes(p.id);
      const done = r && (r.locked.includes(p.id) || (p.id === me.id && isLocked()));
      return el(
        'span',
        {
          class: `chip${p.id === me.id ? ' me' : ''}${out || !isOnline(p.id) ? ' out' : ''}`,
          style: `--c:${L.COLORS[p.color]}`,
          title: p.name,
        },
        el('span', { class: 'av' }, L.AVATARS[p.avatar]),
        String(p.score),
        done ? el('span', { class: 'done', 'aria-label': 'pin placed' }, '✓') : null,
      );
    }),
  );
}

const hint = (text, cls = '') => el('p', { class: `hint ${cls}` }, text);
const bigButton = (text, onclick, cls = 'btn-primary') => el('button', { class: `btn ${cls} btn-big`, type: 'button', onclick }, text);

function renderBottom() {
  const v = S.view;
  const box = $('play-bottom');
  if (v.phase === 'round') {
    const r = v.round;
    const city = cityById[r.cityId];
    const items = [];
    if (!r.eligible.includes(me.id)) {
      items.push(hint(`Tiebreak! ${listNames(r.eligible)} play for the win.`));
    } else if (isLocked()) {
      const locked = new Set([...r.locked, me.id]);
      const left = r.eligible.filter((id) => !locked.has(id) && isOnline(id)).length;
      items.push(hint(left ? `📌 Locked in! Waiting for ${left} more…` : '📌 Locked in!', 'ok'));
    } else if (S.timeUp) {
      items.push(hint("⏰ Time's up!"));
    } else if (!S.pin || S.pin.n !== r.n) {
      items.push(hint(`Tap the map where you think ${city.name} is`));
    } else {
      items.push(bigButton('📌 Lock in', lockIn));
    }
    if (S.mode === 'host' && (isLocked() || !r.eligible.includes(me.id))) {
      items.push(el('button', { class: 'btn btn-quiet', type: 'button', style: 'width:100%', onclick: endRoundNow }, 'End round now'));
    }
    box.replaceChildren(...items);
    return;
  }

  // Reveal
  const rv = v.reveal;
  const items = [el('p', { class: 'headline' }, revealHeadline(v))];
  if (S.mode !== 'practice') {
    const pinned = new Set(rv.results.map((x) => x.id));
    const winners = new Set(rv.winners);
    items.push(
      el(
        'ol',
        { class: 'results' },
        rv.results.map((x) =>
          el(
            'li',
            { class: winners.has(x.id) ? 'win' : '', style: `--c:${colorOf(x.id)}` },
            el('span', { class: 'dot' }),
            el('span', { class: 'av' }, avatarOf(x.id)),
            el('span', { class: 'nm' }, nameOf(x.id)),
            el('span', { class: 'km' }, formatKm(x.km)),
            winners.has(x.id) ? el('span', { class: 'plus' }, rv.tiebreak ? '🏆' : '+1') : null,
          ),
        ),
        (rv.eligible ?? [])
          .filter((id) => !pinned.has(id) && playerById(id))
          .map((id) =>
            el(
              'li',
              { class: 'nopin', style: `--c:${colorOf(id)}` },
              el('span', { class: 'dot' }),
              el('span', { class: 'av' }, avatarOf(id)),
              el('span', { class: 'nm' }, nameOf(id)),
              el('span', { class: 'km' }, 'no pin'),
            ),
          ),
      ),
    );
  }
  if (S.mode === 'player') {
    items.push(hint('Waiting for the host…'));
  } else {
    const label =
      S.mode === 'practice'
        ? S.state.roundNo >= PRACTICE_ROUNDS ? 'See your result' : 'Next city'
        : v.winnerId ? 'See the winner 🏆' : v.tiebreak ? 'Start the tiebreak' : 'Next city';
    items.push(bigButton(label, nextRound));
  }
  box.replaceChildren(...items);
  box.scrollTop = 0;
}

function revealHeadline(v) {
  const rv = v.reveal;
  if (S.mode === 'practice') {
    const km = rv.results[0]?.km ?? 0;
    const praise = km < 25 ? '🎯 Bullseye!' : km < 100 ? '🌟 Great!' : km < 300 ? '👍 Good!' : '🧭 Keep going!';
    return `${praise} ${formatKm(km)} away`;
  }
  if (!rv.results.length) return 'No pins this round.';
  const w = rv.winners;
  let text;
  if (rv.tiebreak) {
    text = w.length === 1 ? `🏆 ${nameOf(w[0])} won the tiebreak!` : 'Still a tie! One more tiebreak.';
  } else if (w.length === 1) {
    text = w[0] === me.id ? '🎉 You were closest! +1' : `${nameOf(w[0])} was closest! +1`;
  } else {
    text = `Tie! ${listNames(w)} get a point each.`;
  }
  if (!rv.tiebreak && v.winnerId) text += ` ${nameOf(v.winnerId)} reached ${v.settings.target}!`;
  if (!rv.tiebreak && v.tiebreak) text += ` Tie at the top: tiebreak for ${listNames(v.tiebreak)}!`;
  return text;
}

function renderOver() {
  const v = S.view;
  const w = playerById(v.winnerId);
  $('over-hero').textContent = w ? L.AVATARS[w.avatar] : '🏆';
  $('over-title').textContent = w ? (w.id === me.id ? 'You win! 🏆' : `${w.name} wins! 🏆`) : 'Game over';
  $('over-sub').textContent = `First to ${v.settings.target} points`;
  const sorted = [...v.players].sort((a, b) => (b.id === v.winnerId) - (a.id === v.winnerId) || b.score - a.score);
  $('over-list').replaceChildren(
    ...sorted.map((p) => {
      const row = playerRow(p, [el('span', { class: 'score' }, String(p.score))]);
      if (p.id === v.winnerId) row.classList.add('win');
      return row;
    }),
  );
  $('over-actions').replaceChildren(
    ...(S.mode === 'host'
      ? [
          bigButton('Play again', () => {
            L.playAgain(S.state);
            publish();
          }),
          el('button', { class: 'btn btn-secondary btn-big', type: 'button', 'data-action': 'leave' }, 'End game'),
        ]
      : [hint('Waiting for the host…'), el('button', { class: 'btn btn-secondary btn-big', type: 'button', 'data-action': 'leave' }, 'Leave')]),
  );
}

// --- Start ----------------------------------------------------------------

const roomParam = normalizeRoomCode(new URLSearchParams(location.search).get('room'));
if (isValidRoomCode(roomParam)) {
  history.replaceState(null, '', location.pathname);
  openProfile('join', roomParam);
} else {
  showMenu();
}
