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
// The page needs the screens s-menu, s-profile, s-lobby, s-play, s-over (see
// games/closest-wins/index.html for the markup and ids) and a #toast. Buttons
// with data-go="menu|host|join|solo" and data-action="leave" are wired here.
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
//   openSolo(),                    // shows the game's solo setup screen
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

import { openRoom, randomRoomCode, normalizeRoomCode, isValidRoomCode, deviceId } from './room.js';
import { AVATARS, COLORS, cleanName, addPlayer, removePlayer } from './players.js';
import { waitingFor, timeIsUp, submitAnswer, publicState, finishReveal, playAgain } from './rounds.js';
import { $, el, load, store, toast, hideToast, hint, bigButton } from './dom.js';
import qrcode from '../vendor/qrcode.mjs';

const SESSION_MAX_AGE = 12 * 3600 * 1000;
const SAVE_VERSION = 2; // saved host games from older versions are not resumed
// Presence can lag behind for a moment, so the host also counts anyone it
// heard from recently (players send "here" every few seconds).
const SEEN_MS = 12000;

export function createParty(cfg) {
  const KEYS = {
    profile: 'globetrotter.profile',
    settings: `${cfg.key}.settings`,
    host: `${cfg.key}.host`,
    player: `${cfg.key}.player`,
  };

  const profile = load(KEYS.profile, {});
  const me = {
    id: deviceId(),
    name: typeof profile.name === 'string' ? profile.name : '',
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
      timeUp: false,
      timeUpRound: null,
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
    };
  }
  let S = freshSession();
  let currentScreen = null;

  const SCREENS = [...document.querySelectorAll('section.screen')].map((s) => s.id.slice(2));
  function show(name) {
    for (const s of SCREENS) $(`s-${s}`).hidden = s !== name;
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

  // --- Menu -------------------------------------------------------------------

  function showMenu() {
    leaveSession();
    const box = $('resume');
    box.replaceChildren();
    const h = load(KEYS.host);
    if (h?.v === SAVE_VERSION && h.code && h.state && Date.now() - h.savedAt < SESSION_MAX_AGE) {
      box.append(bigButton(`Continue hosting room ${h.code}`, () => startHosting(h)));
    }
    const p = load(KEYS.player);
    if (p?.code && me.name && Date.now() - p.savedAt < SESSION_MAX_AGE) {
      box.append(bigButton(`Rejoin room ${p.code}`, () => joinRoom(p.code)));
    }
    show('menu');
  }

  document.addEventListener('click', (e) => {
    const go = e.target.closest('[data-go]')?.dataset.go;
    if (go === 'menu') showMenu();
    else if (go === 'host') openProfile('host');
    else if (go === 'join') openProfile('join');
    else if (go === 'solo') cfg.openSolo();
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
    } else if (S.mode === 'solo' && currentScreen === 'play') {
      if (!confirm('Stop this game?')) return;
    }
    showMenu();
  }

  // --- Name and avatar ------------------------------------------------------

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
      ...AVATARS.map((a, i) =>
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
    const name = cleanName($('in-name').value);
    if (!name) return profileError('Type your name first.');
    me.name = name;
    store(KEYS.profile, { name: me.name, avatar: me.avatar });
    document.activeElement?.blur(); // closes the on-screen keyboard
    if (profileKind === 'host') return startHosting(null);
    const code = normalizeRoomCode($('in-code').value);
    if (!isValidRoomCode(code)) return profileError('The room code is 4 letters.');
    joinRoom(code);
  });

  // --- Host -------------------------------------------------------------------

  async function startHosting(saved) {
    await cfg.ready;
    leaveSession();
    S.mode = 'host';
    if (saved) {
      S.code = saved.code;
      S.state = saved.state;
    } else {
      S.code = randomRoomCode();
      S.state = cfg.newGame(cfg.loadSettings(load(KEYS.settings, {})), me.id);
    }
    S.state.hostId = me.id;
    addPlayer(S.state, me);
    S.room = openRoom({
      game: cfg.game,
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

  /** Host and solo: derive the public state, broadcast it and render it. */
  function publish() {
    S.view = structuredClone(publicState(S.state, Date.now()));
    if (S.mode === 'host') {
      S.room?.send('state', S.view);
      store(KEYS.host, { v: SAVE_VERSION, code: S.code, state: S.state, savedAt: Date.now() });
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
        S.room?.send('here', { id: me.id });
      }
    }
    updateTimer();
  }

  // --- Player -----------------------------------------------------------------

  async function joinRoom(code) {
    await cfg.ready;
    leaveSession();
    if (!me.name) return openProfile('join', code);
    S.mode = 'player';
    S.code = code;
    if (currentScreen === 'profile') setJoining(true);
    S.room = openRoom({
      game: cfg.game,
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
      resendAnswerIfNeeded();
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

  function resendAnswerIfNeeded() {
    const r = S.view?.round;
    const a = S.answer;
    if (S.view?.phase !== 'round' || !r || !a || a.n !== r.n || !a.sent || r.locked.includes(me.id)) return;
    if (Date.now() - a.sentAt < 2000) return;
    a.sentAt = Date.now();
    S.room?.send('answer', { id: me.id, n: r.n, value: a.value });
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
      S.room?.send('answer', { id: me.id, n: r.n, value: a.value });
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
    S.timeUp = left === 0 && S.timeUpRound === n;
    if (left === 0 && S.timeUpRound !== n) {
      S.timeUpRound = n;
      S.timeUp = true;
      if (S.answer && !S.answer.sent && S.answer.n === n) lockIn(); // time's up: send the answer as it is
      else if (currentScreen === 'play') cfg.renderPlay();
    }
  }

  // --- Rendering --------------------------------------------------------------

  function render() {
    const v = S.view;
    if (!v || !S.mode) return;
    if (v.phase === 'lobby') {
      // Round numbers restart in a new game: forget the last game's rounds.
      S.answer = null;
      cfg.onNewGame?.();
      show('lobby');
      renderLobby();
    } else if (v.phase === 'round' || v.phase === 'reveal') {
      if (currentScreen !== 'play') show('play');
      cfg.renderPlay();
      renderScorebar();
      updateTimer();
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
      ? `Scan the QR code, or open ${cfg.title}, tap "Join a game" and type the code.`
      : 'You are in! The host starts the game.';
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
            el('button', { class: 'btn btn-secondary btn-big', type: 'button', 'data-action': 'leave' }, 'End game'),
          ]
        : [hint('Waiting for the host…'), el('button', { class: 'btn btn-secondary btn-big', type: 'button', 'data-action': 'leave' }, 'Leave')]),
    );
  }

  /** Opens the join screen for ?room=CODE links, else the menu. */
  function start() {
    const roomParam = normalizeRoomCode(new URLSearchParams(location.search).get('room'));
    if (isValidRoomCode(roomParam)) {
      history.replaceState(null, '', location.pathname);
      openProfile('join', roomParam);
    } else {
      showMenu();
    }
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
      return S.timeUp;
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
