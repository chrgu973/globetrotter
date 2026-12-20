// The start page: how to play first (host, join or solo), then the game.
//
//   #solo  pick a game -> games/<id>/           (its solo setup)
//   #host  name and animal, then #pick a game -> games/<id>/?host=CODE
//   #join  room code, name and animal -> finds the host's game -> games/<id>/?join=CODE
//
// ?room=CODE (the QR code in the lobby) opens #join with the code filled in.
// ?msg=ended|full|notfound comes back from a game page.

import { AVATARS, cleanName } from './shared/players.js';
import { randomRoomCode, normalizeRoomCode, isValidRoomCode, findRoom, loadRoom, saveRoom } from './shared/room.js';
import { gameById, gameTiles, gameUrl } from './shared/games.js';
import { $, el, load, store, toast, bigButton } from './shared/dom.js';

const PROFILE_KEY = 'globetrotter.profile';
const profile = load(PROFILE_KEY, {});
const me = {
  name: cleanName(profile.name),
  avatar: Number.isInteger(profile.avatar) && profile.avatar >= 0 && profile.avatar < AVATARS.length ? profile.avatar : Math.floor(Math.random() * AVATARS.length),
};

function show(name) {
  for (const s of document.querySelectorAll('section.screen')) s.hidden = s.id !== `s-${name}`;
  window.scrollTo(0, 0);
}

// --- Screens --------------------------------------------------------------------

function route() {
  const page = location.hash.slice(1);
  if (page === 'solo') {
    $('solo-games').replaceChildren(gameTiles({ href: (g) => gameUrl(g.id), soon: true }));
    show('solo');
  } else if (page === 'host' || page === 'join') {
    openProfile(page);
  } else if (page === 'pick') {
    if (!me.name) return location.replace('#host');
    $('host-games').replaceChildren(gameTiles({ onPick: (g) => hostGame(g.id) }));
    show('pick');
  } else {
    showHome();
  }
}
window.addEventListener('hashchange', route);

function showHome() {
  const room = loadRoom();
  const game = gameById(room?.game);
  $('resume').replaceChildren(
    ...(room && game
      ? [
          bigButton(
            room.role === 'host' ? `Continue hosting room ${room.code}` : `Rejoin room ${room.code}`,
            () => (location.href = gameUrl(game.id, `?${room.role === 'host' ? 'host' : 'join'}=${room.code}`)),
          ),
        ]
      : []),
  );
  show('home');
}

// --- Name and animal --------------------------------------------------------------

let kind = 'join';

function openProfile(k) {
  kind = k;
  $('profile-title').textContent = k === 'host' ? 'Host a game' : 'Join a game';
  $('code-field').hidden = k === 'host';
  $('in-name').value = me.name;
  setBusy(false);
  renderAvatarGrid();
  show('profile');
}

function renderAvatarGrid() {
  $('avatar-grid').replaceChildren(
    ...AVATARS.map((a, i) =>
      el(
        'button',
        {
          type: 'button',
          'aria-pressed': String(i === me.avatar),
          'aria-label': `Animal ${i + 1}`,
          onclick: () => {
            me.avatar = i;
            renderAvatarGrid();
          },
        },
        a,
      ),
    ),
  );
}

const profileError = (message) => ($('profile-error').textContent = message);

function setBusy(busy) {
  const b = $('btn-profile-go');
  b.disabled = busy;
  b.textContent = busy ? 'Looking for the room…' : kind === 'host' ? 'Next' : 'Join';
  if (!busy) profileError('');
}

$('in-code').addEventListener('input', (e) => {
  const v = normalizeRoomCode(e.target.value);
  if (v !== e.target.value) e.target.value = v;
});

$('profile-form').addEventListener('submit', async (e) => {
  e.preventDefault();
  const name = cleanName($('in-name').value);
  if (!name) return profileError('Type your name first.');
  me.name = name;
  store(PROFILE_KEY, { name: me.name, avatar: me.avatar });
  document.activeElement?.blur(); // closes the on-screen keyboard
  if (kind === 'host') return (location.hash = 'pick');

  const code = normalizeRoomCode($('in-code').value);
  if (!isValidRoomCode(code)) return profileError('The room code is 4 letters.');
  if (navigator.onLine === false) return profileError('You are offline. Joining needs the internet.');
  setBusy(true);
  const found = await findRoom(code);
  const game = gameById(found?.game);
  if (!game) {
    setBusy(false);
    return profileError(`No game found with code ${code}. Check the code, and that the host has the game open.`);
  }
  saveRoom({ role: 'player', code, game: game.id });
  location.href = gameUrl(game.id, `?join=${code}`);
});

// --- Host: a new room for the picked game ------------------------------------------

function hostGame(id) {
  const code = randomRoomCode();
  saveRoom({ role: 'host', code, game: id, players: [] });
  location.href = gameUrl(id, `?host=${code}`);
}

// --- Start ----------------------------------------------------------------------

const params = new URLSearchParams(location.search);
const code = normalizeRoomCode(params.get('room'));
const msg = params.get('msg');
if (location.search) history.replaceState(null, '', location.pathname + (isValidRoomCode(code) ? '#join' : location.hash));
route();
if (isValidRoomCode(code)) $('in-code').value = code;
if (msg === 'ended') toast('The host ended the game.');
else if (msg === 'full') profileError('Sorry, that room is full.');
else if (msg === 'notfound') profileError(`No game found with code ${code}. Check the code, and that the host has the game open.`);
