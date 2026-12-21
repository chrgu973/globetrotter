// Host a game, join one, or play solo: everything round-based games share.
//
//   host   - this device owns the game state and broadcasts it (room.js,
//            Supabase Realtime). The host also plays. The state is saved, so
//            "Continue hosting" works after a reload.
//   player - joined with a room code; sends hello / answer / here (heartbeat)
//            and renders the host's state.
//   solo   - the same rules on this device only, no network.
//
// Every mode renders from the same public state (rounds.publicState), so the
// host sees exactly what the players see.
//
// The start page (index.html, hub.js) is the menu: Host, Join or Solo first,
// then the game. It opens a game page with
//   ?host=CODE  host room CODE (a new game, or the saved one after a reload)
//   ?join=CODE  join room CODE (name and animal from the start page)
//   (nothing)   the game's solo setup
// A room outlives a game: the host can change the game (lobby or game over),
// and every player's phone follows it to the new game page, with the same room
// code, players and colours (the player list is kept in loadRoom/saveRoom).
//
// The page needs the screens s-solo, s-lobby, s-play, s-over (see
// games/closest-wins/index.html for the markup and ids) and a #toast. Buttons
// with data-action="leave" are wired here.
//
// const party = createParty({
//   game: 'closest-wins',          // room channel name
//   key: 'closestwins',            // localStorage prefix
//   title: 'Closest Wins',         // for the "how to join" hint
//   ready,                         // promise: data loaded
//   newGame(settings, hostId),     // -> state (rounds.newGame + game settings)
//   startRound(state, now),        // picks the next item, rounds.beginRound
//   endRound(state),               // scoring, rounds.closeRound, sets winners
//   validAnswer(answer),           // checks an answer from a player
//   loadSettings(saved),           // -> clean host settings
//   fixSettings(settings),         // optional: after the host changed one
//   settingsFields({ settings, set, enabled }), // -> lobby setting elements
//   openSolo(),                    // shows the game's solo setup screen (also party.showMenu())
//   soloDone(state), onSoloDone(), // solo end and result screen
//   soloChip(),                    // text in the score bar in a solo game
//   renderPlay(),                  // play screen (round and reveal)
//   onShow(name), onNewGame(),     // optional hooks
//   overSubtitle(view),
//   clockText(),                   // optional: shown in #timer when there is no countdown (stopwatch)
//   scoreText(player), compare(a, b), // optional: final list text and order
//   isOut(id),                     // optional: greyed out in the score bar (default: not in this round)

// });
// party.start();

import { openRoom, normalizeRoomCode, isValidRoomCode, deviceId, loadRoom, saveRoom, ROOM_MAX_AGE } from './room.js';
import { AVATARS, COLORS, cleanName, addPlayer, removePlayer, carryPlayers, playerCards } from './players.js';
import { waitingFor, timeIsUp, submitAnswer, publicState, finishReveal, playAgain } from './rounds.js';
import { $, el, load, store, toast, hideToast, hint, bigButton } from './dom.js';
import { gameById, gameTiles, gameUrl, hubUrl } from './games.js';
import qrcode from '../vendor/qrcode.mjs';

const SAVE_VERSION = 2; // saved host games from older versions are not resumed
// Presence can lag behind for a moment, so the host also counts anyone it
// heard from recently (players send "here" every few seconds).
const SEEN_MS = 12000;

export function createParty(cfg) {
  const KEYS = {
    profile: 'globetrotter.profile',
    settings: `${cfg.key}.settings`,
    host: `${cfg.key}.host`,
  };

  const profile = load(KEYS.profile, {});
  const me = {
    id: deviceId(),
    name: cleanName(profile.name),
    avatar: Number.isInteger(profile.avatar) ? profile.avatar : Math.floor(Math.random() * AVATARS.length),
  };

  function freshSession() {
    return {
      mode: null, // 'host' | 'player' | 'solo'
      room: null,
      code: null,
      state: null, // full game state (host and solo only)
      view: null, // public state that everything renders from
      present: [], // presence list: [{ id, role }]
      deadline: null, // performance.now() when the timer runs out
      answer: null, // my answer this round: { n, value, sent, sentAt }
      timeUpRound: null, // the round whose timer ran out on this device
      endTimer: null,
      tick: null,
      joinTimer: null,
      hostSeen: false,
      hostGoneTimer: null,
      hostGoneShown: false,
      lastHello: 0,
      lastHere: 0,
      lastSeen: {}, // host: id -> Date.now() of the last message from that player
      onlineKey: '', // host: who is online, to redraw when it changes
      leaving: false, // on the way to another page: ignore the room
    };
  }
  let S = freshSession();
  let currentScreen = null;

  function show(name) {
    for (const s of document.querySelectorAll('section.screen')) s.hidden = s.id !== `s-${name}`;
    currentScreen = name;
    cfg.onShow?.(name);
  }

  const playerById = (id) => S.view?.players.find((p) => p.id === id);
  const colorOf = (id) => COLORS[playerById(id)?.color ?? 0];
  const avatarOf = (id) => AVATARS[playerById(id)?.avatar ?? 0];
  const nameOf = (id) => (id === me.id ? 'You' : (playerById(id)?.name ?? '?'));
  const isOnline = (id) =>
    id === me.id ||
    S.mode === 'solo' ||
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
    cfg.onNewGame?.();
  }

  // --- Wake lock: keep the screen on while playing --------------------------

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

  // --- Leaving -----------------------------------------------------------------

  /** Solo: back to this game's solo setup. */
  function showMenu() {
    leaveSession();
    cfg.openSolo();
  }

  /** To another page (the start page or another game). */
  function goTo(url) {
    leaveSession();
    S.leaving = true;
    location.href = url;
  }

  document.addEventListener('click', (e) => {
    if (e.target.closest('[data-action="leave"]')) confirmLeave();
  });

  function confirmLeave() {
    const others = S.view?.players.length > 1;
    if (S.mode === 'host') {
      const playing = S.state?.phase === 'round' || S.state?.phase === 'reveal';
      if (playing) {
        // Everyone stays in the room: back to the lobby (another game, other settings).
        if (others && !confirm('Stop this game? Everyone goes back to the lobby.')) return;
        clearTimeout(S.endTimer);
        S.endTimer = null;
        playAgain(S.state);
        return publish();
      }
      if (others && !confirm('End the game for everyone?')) return;
      S.room?.send('closed', {});
      store(KEYS.host, null);
      saveRoom(null);
      goTo(hubUrl());
    } else if (S.mode === 'player') {
      if (S.view && S.view.phase !== 'lobby' && !confirm('Leave the game?')) return;
      S.room?.send('leave', { id: me.id, game: cfg.game });
      saveRoom(null);
      goTo(hubUrl());
    } else if (S.mode === 'solo' && currentScreen === 'play') {
      if (confirm('Stop this game?')) showMenu();
    } else {
      showMenu();
    }
  }

  // --- Change game (host) ------------------------------------------------------

  const pickScreen = el(
    'section',
    { class: 'screen screen-form', id: 's-pick', hidden: true },
    el('header', { class: 'bar' }, el('button', { class: 'btn btn-quiet', type: 'button', onclick: closePick }, '‹ Back')),
    el('div', { class: 'form-body' }, el('h2', {}, 'Change game'), el('p', { class: 'lead', id: 'pick-lead' }), el('div', { id: 'pick-games' })),
  );
  document.body.append(pickScreen);

  function closePick() {
    show(S.view?.phase === 'over' ? 'over' : 'lobby');
    render();
  }

  function openPick() {
    $('pick-lead').textContent = `Everyone in room ${S.code} moves to the new game.`;
    $('pick-games').replaceChildren(gameTiles({ current: cfg.game, onPick: (g) => switchGame(g.id) }));
    show('pick');
  }

  async function switchGame(id) {
    if (S.mode !== 'host' || !gameById(id) || id === cfg.game) return;
    const { room, code } = S;
    saveRoom({ role: 'host', code, game: id, players: playerCards(S.state) });
    store(KEYS.host, null); // coming back to this game later starts a new one
    S.leaving = true;
    // Tell the players (a message, and the host's presence for phones that miss it).
    const timeout = new Promise((r) => setTimeout(r, 1000));
    await Promise.race([room.setPresence({ id: me.id, role: 'host', game: id }).catch(() => {}), timeout]);
    room.send('switch', { game: id });
    await new Promise((r) => setTimeout(r, 400)); // let the message go out
    goTo(gameUrl(id, `?host=${code}`));
  }

  /** Player: the host is playing another game now. */
  function followHost(game) {
    if (S.leaving || !gameById(game) || game === cfg.game) return;
    saveRoom({ role: 'player', code: S.code, game });
    goTo(gameUrl(game, `?join=${S.code}`));
  }

  // --- Host -------------------------------------------------------------------

  async function startHosting(code) {
    await cfg.ready;
    leaveSession();
    S.mode = 'host';
    S.code = code;
    const saved = load(KEYS.host);
    if (saved?.v === SAVE_VERSION && saved.code === code && saved.state && Date.now() - saved.savedAt < ROOM_MAX_AGE) {
      S.state = saved.state; // a reload: carry on
    } else {
      S.state = cfg.newGame(cfg.loadSettings(load(KEYS.settings, {})), me.id);
      const room = loadRoom();
      if (room?.role === 'host' && room.code === code) carryPlayers(S.state, room.players);
    }
    S.state.hostId = me.id;
    addPlayer(S.state, me);
    S.room = openRoom({
      code: S.code,
      presence: { id: me.id, role: 'host', game: cfg.game },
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

  /** Host and solo: derive the public state, broadcast it and render it. */
  function publish() {
    if (S.leaving) return; // changing the game: this page's state is done
    S.view = { ...structuredClone(publicState(S.state, Date.now())), game: cfg.game };
    if (S.mode === 'host') {
      S.room?.send('state', S.view);
      store(KEYS.host, { v: SAVE_VERSION, code: S.code, state: S.state, savedAt: Date.now() });
      saveRoom({ role: 'host', code: S.code, game: cfg.game, players: playerCards(S.state) });
    }
    syncDeadline();
    render();
  }

  function hostMessage(type, d) {
    if (S.leaving || !d || typeof d.id !== 'string' || d.id === me.id) return;
    const st = S.state;
    const wasOnline = isOnline(d.id);
    S.lastSeen[d.id] = Date.now();
    if (d.game !== cfg.game) {
      // A phone still on the last game's page: tell it where the game is now.
      S.room.send('switch', { game: cfg.game });
      if (!wasOnline) render();
      return;
    }
    if (type === 'here') {
      if (!wasOnline) render();
    } else if (type === 'hello') {
      if (!addPlayer(st, d)) {
        S.room.send('full', { id: d.id });
        return;
      }
      publish();
    } else if (type === 'answer') {
      if (submitAnswer(st, d.id, d.n, d.value, cfg.validAnswer)) {
        publish();
        maybeEndEarly();
      } else if (st.round?.answers[d.id]) {
        publish(); // a resent answer: confirm it again
      }
    } else if (type === 'leave' && st.phase === 'lobby') {
      removePlayer(st, d.id);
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

  /** The round ends early once every connected player has answered. */
  function maybeEndEarly() {
    const st = S.state;
    if (st?.phase !== 'round' || S.endTimer) return;
    const online = st.players.map((p) => p.id).filter(isOnline);
    if (Object.keys(st.round.answers).length && waitingFor(st, online).length === 0) {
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
    cfg.endRound(st);
    publish();
  }

  /** Host and solo, after the reveal: next round, or the end. */
  function next() {
    if (S.mode === 'solo' && cfg.soloDone(S.state)) return cfg.onSoloDone();
    if (finishReveal(S.state) === 'over') return publish();
    cfg.startRound(S.state, Date.now());
    publish();
  }

  function tick() {
    if (S.state?.phase === 'round' && timeIsUp(S.state, Date.now())) endRoundNow();
    if (S.mode === 'host') {
      maybeEndEarly(); // a silent player may just have timed out
      // Someone went quiet or came back: redraw (offline marks, "Skip" buttons).
      const key = (S.view?.players ?? []).filter((p) => isOnline(p.id)).map((p) => p.id).join();
      if (key !== S.onlineKey) {
        S.onlineKey = key;
        render();
      }
    }
    if (S.mode === 'player') {
      resendAnswerIfNeeded();
      if (S.view && Date.now() - S.lastHere > 5000) {
        S.lastHere = Date.now();
        S.room?.send('here', { id: me.id, game: cfg.game });
      }
    }
    updateTimer();
  }

  // --- Player -----------------------------------------------------------------

  async function joinRoom(code) {
    await cfg.ready;
    leaveSession();
    S.mode = 'player';
    S.code = code;
    S.room = openRoom({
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
    // Generous: after "Change game" the host's phone may still be loading the new game.
    S.joinTimer = setTimeout(() => {
      if (S.view) return;
      saveRoom(null);
      goTo(hubUrl(`?room=${code}&msg=notfound`));
    }, 20000);
  }

  function hello(force = false) {
    if (!force && Date.now() - S.lastHello < 2000) return;
    S.lastHello = Date.now();
    S.room?.send('hello', { id: me.id, name: me.name, avatar: me.avatar, game: cfg.game });
  }

  function playerMessage(type, d) {
    if (S.leaving) return;
    if (type === 'switch') {
      followHost(d?.game);
    } else if (type === 'state') {
      if (!d || !Array.isArray(d.players) || typeof d.phase !== 'string') return;
      if (d.game !== cfg.game) return followHost(d.game);
      const first = !S.view;
      S.view = d;
      clearTimeout(S.joinTimer);
      if (first) requestWakeLock();
      saveRoom({ role: 'player', code: S.code, game: cfg.game });
      if (!d.players.some((p) => p.id === me.id)) hello();
      syncDeadline();
      resendAnswerIfNeeded();
      render();
    } else if (type === 'full' && d?.id === me.id) {
      saveRoom(null);
      goTo(hubUrl(`?room=${S.code}&msg=full`));
    } else if (type === 'closed') {
      saveRoom(null);
      goTo(hubUrl('?msg=ended'));
    }
  }

  function playerPresence(list) {
    if (S.leaving) return;
    S.present = list;
    const host = list.find((p) => p.role === 'host');
    if (host?.game && host.game !== cfg.game) return followHost(host.game);
    const hostHere = !!host;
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

  function resendAnswerIfNeeded() {
    const r = S.view?.round;
    const a = S.answer;
    if (S.view?.phase !== 'round' || !r || !a || a.n !== r.n || !a.sent || r.locked.includes(me.id)) return;
    if (Date.now() - a.sentAt < 2000) return;
    a.sentAt = Date.now();
    S.room?.send('answer', { id: me.id, n: r.n, value: a.value, game: cfg.game });
  }

  function connectionStatus(status) {
    if (status === 'CHANNEL_ERROR' || status === 'TIMED_OUT') toast('Connection problem. Trying again…', 4000);
  }

  // --- Solo -------------------------------------------------------------------

  /** A solo game. No timer, unless the game asks for one (a time trial: seconds per question). */
  async function startSolo(settings, { timer = 0 } = {}) {
    await cfg.ready;
    leaveSession();
    S.mode = 'solo';
    S.state = cfg.newGame({ ...settings, timer }, me.id);
    addPlayer(S.state, me);
    S.tick = setInterval(tick, 250);
    cfg.startRound(S.state, Date.now());
    publish();
  }

  // --- Answers ----------------------------------------------------------------

  function isLocked() {
    const r = S.view?.round;
    return !!r && (r.locked.includes(me.id) || (S.answer?.n === r.n && S.answer.sent));
  }

  function canAnswer() {
    const r = S.view?.round;
    if (S.view?.phase !== 'round' || !r?.eligible.includes(me.id) || isLocked()) return false;
    return S.deadline === null || performance.now() < S.deadline;
  }

  /** My (not yet locked) answer for this round, or null. */
  function myAnswer() {
    const r = S.view?.round;
    return r && S.answer?.n === r.n ? S.answer.value : null;
  }

  /** Picks or changes my answer (shown, not sent until lockIn). */
  function setAnswer(value) {
    if (!canAnswer()) return false;
    S.answer = { n: S.view.round.n, value, sent: false, sentAt: 0 };
    return true;
  }

  function lockIn() {
    const r = S.view?.round;
    const a = S.answer;
    if (!r || !a || a.n !== r.n || a.sent) return;
    a.sent = true;
    a.sentAt = Date.now();
    if (S.mode === 'player') {
      S.room?.send('answer', { id: me.id, n: r.n, value: a.value, game: cfg.game });
      render();
    } else {
      submitAnswer(S.state, me.id, r.n, a.value, cfg.validAnswer);
      if (S.mode === 'solo') return endRoundNow();
      publish();
      maybeEndEarly();
    }
  }

  // --- Timer ------------------------------------------------------------------

  function syncDeadline() {
    const r = S.view?.round;
    S.deadline = S.view?.phase === 'round' && r.remainingMs !== null ? performance.now() + r.remainingMs : null;
  }

  function updateTimer() {
    const t = $('timer');
    if (S.view?.phase !== 'round' || S.deadline === null) {
      const clock = S.view?.phase === 'round' || S.view?.phase === 'reveal' ? cfg.clockText?.() : null;
      t.hidden = !clock;
      t.classList.remove('low');
      if (clock) t.textContent = clock;
      return;
    }
    const left = Math.max(0, Math.ceil((S.deadline - performance.now()) / 1000));
    t.hidden = false;
    t.textContent = `${left} s`;
    t.classList.toggle('low', left <= 5);
    const n = S.view.round.n;
    if (left === 0 && S.timeUpRound !== n) {
      S.timeUpRound = n;
      if (S.answer && !S.answer.sent && S.answer.n === n) lockIn(); // time's up: send the answer as it is
      else if (currentScreen === 'play') cfg.renderPlay();
    }
  }

  /**
   * Time is up in the round on screen. Tied to the round number, so it never
   * carries over into the next round: the play screen is drawn before
   * updateTimer runs, and a leftover "time's up" hid the next round's answers
   * for everyone once one round had run out of time.
   */
  function timeIsUpNow() {
    return S.view?.phase === 'round' && S.timeUpRound === S.view.round.n;
  }

  // --- Rendering --------------------------------------------------------------

  function render() {
    const v = S.view;
    if (!v || !S.mode) return;
    // The host is picking another game: stay there (players may join meanwhile).
    if (currentScreen === 'pick' && (v.phase === 'lobby' || v.phase === 'over') && S.mode === 'host') return;
    if (v.phase === 'lobby') {
      // Round numbers restart in a new game: forget the last game's rounds.
      S.answer = null;
      S.timeUpRound = null;
      cfg.onNewGame?.();
      show('lobby');
      renderLobby();
    } else if (v.phase === 'round' || v.phase === 'reveal') {
      if (currentScreen !== 'play') show('play');
      cfg.renderPlay();
      renderScorebar();
      updateTimer();
    } else if (v.phase === 'over') {
      S.timeUpRound = null; // a new game numbers its rounds from 1 again
      show('over');
      renderOver();
    }
  }

  const joinUrl = () => hubUrl(`?room=${S.code}`);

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
      { class: isOnline(p.id) ? '' : 'offline', style: `--c:${COLORS[p.color]}` },
      el('span', { class: 'av' }, AVATARS[p.avatar]),
      el('span', { class: 'nm' }, p.name),
      tags.length ? el('span', { class: 'tag' }, tags.join(' · ')) : null,
      ...extra,
    );
  }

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
      ? 'Scan the QR code, or open Globetrotter, tap "Join a game" and type the code.'
      : 'You are in! The host starts the game.';
    const g = gameById(cfg.game);
    const row = $('lobby-game');
    // Built once, so a tap on "Change game" is not lost when the lobby redraws.
    if (row.dataset.host !== String(host)) {
      row.dataset.host = String(host);
      row.replaceChildren(
        el('span', { class: 'lg-icon', 'aria-hidden': 'true' }, g.icon),
        el('span', { class: 'lg-name' }, g.name),
        host ? el('button', { class: 'btn btn-secondary', type: 'button', id: 'btn-change-game', onclick: openPick }, 'Change game') : null,
      );
    }
    $('lobby-count').textContent = `(${v.players.length})`;
    $('lobby-players').replaceChildren(...v.players.map((p) => playerRow(p)));

    const set = (key) => (val) => {
      S.state.settings[key] = val;
      cfg.fixSettings?.(S.state.settings);
      store(KEYS.settings, S.state.settings);
      publish();
    };
    $('lobby-settings').replaceChildren(...cfg.settingsFields({ settings: v.settings, set, enabled: host }));

    const start = $('btn-start');
    start.hidden = !host;
    start.disabled = v.players.length < 2;
    start.onclick = () => {
      if (S.state.phase !== 'lobby') return;
      cfg.startRound(S.state, Date.now());
      publish();
    };
    $('lobby-waiting').textContent = host
      ? v.players.length < 2
        ? 'Waiting for at least one more player…'
        : ''
      : 'Waiting for the host to start…';
  }

  function renderScorebar() {
    const v = S.view;
    const bar = $('scorebar');
    if (S.mode === 'solo') {
      bar.replaceChildren(el('span', { class: 'chip', style: '--c:#fff' }, cfg.soloChip()));
      return;
    }
    const r = v.phase === 'round' ? v.round : null;
    bar.replaceChildren(
      ...v.players.map((p) => {
        const out = cfg.isOut ? cfg.isOut(p.id) : r && !r.eligible.includes(p.id);
        const done = r && (r.locked.includes(p.id) || (p.id === me.id && isLocked()));
        return el(
          'span',
          {
            class: `chip${p.id === me.id ? ' me' : ''}${out || !isOnline(p.id) ? ' out' : ''}`,
            style: `--c:${COLORS[p.color]}`,
            title: p.name,
          },
          el('span', { class: 'av' }, AVATARS[p.avatar]),
          String(p.score),
          done ? el('span', { class: 'done', 'aria-label': 'answered' }, '✓') : null,
        );
      }),
    );
  }

  function renderOver() {
    const v = S.view;
    const winners = v.winners ?? [];
    const solo = winners.length === 1 ? playerById(winners[0]) : null;
    $('over-hero').textContent = solo ? AVATARS[solo.avatar] : '🏆';
    $('over-title').textContent = solo
      ? solo.id === me.id
        ? 'You win! 🏆'
        : `${solo.name} wins! 🏆`
      : winners.length > 1
        ? `${listNames(winners)} win! 🏆`
        : 'Game over';
    $('over-sub').textContent = cfg.overSubtitle(v);
    const won = new Set(winners);
    const order = cfg.compare ?? ((a, b) => b.score - a.score);
    const sorted = [...v.players].sort((a, b) => won.has(b.id) - won.has(a.id) || order(a, b));
    $('over-list').replaceChildren(
      ...sorted.map((p) => {
        const row = playerRow(p, [el('span', { class: 'score' }, cfg.scoreText?.(p) ?? String(p.score))]);
        if (won.has(p.id)) row.classList.add('win');
        return row;
      }),
    );
    $('over-actions').replaceChildren(
      ...(S.mode === 'host'
        ? [
            bigButton('Play again', () => {
              playAgain(S.state);
              publish();
            }),
            bigButton('Change game', openPick, 'btn-secondary'),
            el('button', { class: 'btn btn-secondary btn-big', type: 'button', 'data-action': 'leave' }, 'End game'),
          ]
        : [hint('Waiting for the host…'), el('button', { class: 'btn btn-secondary btn-big', type: 'button', 'data-action': 'leave' }, 'Leave')]),
    );
  }

  /** ?host=CODE hosts, ?join=CODE joins, else the solo setup. The URL stays, so a reload carries on. */
  function start() {
    const q = new URLSearchParams(location.search);
    const code = (key) => {
      const c = normalizeRoomCode(q.get(key));
      return isValidRoomCode(c) ? c : null;
    };
    const room = code('room'); // join links from older versions
    if (room) return location.replace(hubUrl(`?room=${room}`));
    const host = code('host');
    const join = code('join');
    if ((host || join) && !me.name) return location.replace(hubUrl(host ? '#host' : `?room=${join}`));
    if (host) startHosting(host);
    else if (join) joinRoom(join);
    else showMenu();
  }

  return {
    me,
    get mode() {
      return S.mode;
    },
    get view() {
      return S.view;
    },
    get state() {
      return S.state;
    },
    get timeUp() {
      return timeIsUpNow();
    },
    get currentScreen() {
      return currentScreen;
    },
    start,
    show,
    showMenu,
    startSolo,
    setAnswer,
    myAnswer,
    lockIn,
    isLocked,
    canAnswer,
    endRoundNow,
    next,
    isOnline,
    playerById,
    colorOf,
    avatarOf,
    nameOf,
    listNames,
  };
}
