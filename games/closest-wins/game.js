// Closest Wins: a city or a mountain peak is named, everyone drops a pin on
// their own device, the closest pin gets a point. First to N points wins.
// Hosting, joining and solo games: shared/party.js. Rules: logic.js.

import '../../shared/pwa.js';
import { loadWorld, createMap, REGIONS } from '../../shared/map.js';
import { createParty } from '../../shared/party.js';
import { $, el, load, store, toast, segField, hint, bigButton } from '../../shared/dom.js';
import { countryName } from '../../shared/countries.js';
import { formatKm } from '../../shared/geo.js';
import { getBest, saveBest } from '../../shared/score.js';
import * as L from './logic.js';

const SOLO_ROUNDS = 10;
const SOLO_KEY = 'closestwins.practice'; // solo settings (key kept from older versions)

// --- Data -------------------------------------------------------------------

let world;
const data = { cities: [], peaks: [] };
let placeById = {};
const getJson = (path) => fetch(new URL(path, import.meta.url)).then((r) => r.json());
const ready = Promise.all([
  getJson('../../data/cities.json').then((d) => (data.cities = d.cities)),
  getJson('../../data/peaks.json').then((d) => (data.peaks = d.peaks)),
  loadWorld().then((w) => (world = w)),
]).then(() => {
  placeById = Object.fromEntries([...data.cities, ...data.peaks].map((c) => [c.id, c]));
});
ready.catch(() => toast('Could not load the map. Check your connection and reload.', 0));

// --- Game state on this device ------------------------------------------------

let map = null;
let shownRound = null;
let shownReveal = null;
let soloLog = []; // [{ name, km }]

const party = createParty({
  game: 'closest-wins',
  key: 'closestwins',
  title: 'Closest Wins',
  ready,
  newGame: L.newGame,
  startRound: (state, now) => L.startRound(state, data, now),
  endRound: (state) => L.endRound(state, placeById[state.round.itemId]),
  validAnswer: L.validPin,
  loadSettings: L.cleanSettings,
  fixSettings: (s) => Object.assign(s, L.cleanSettings(s)),
  settingsFields: ({ settings: s, set, enabled }) => [
    kindField(s.kind, set('kind'), enabled),
    mapField(s.kind, s.region, set('region'), enabled),
    levelField(s.level, set('level'), enabled),
    segField('First to', L.TARGETS.map((t) => [t, `${t} points`]), s.target, set('target'), enabled),
    segField('Timer', L.TIMERS.map((t) => [t, t ? `${t} s` : 'Off']), s.timer, set('timer'), enabled),
  ],
  openSolo,
  soloDone: (state) => state.roundNo >= SOLO_ROUNDS,
  onSoloDone: showSoloResult,
  soloChip: () => `Total ${formatKm(soloLog.reduce((sum, x) => sum + x.km, 0))}`,
  renderPlay,
  onShow: (name) => name === 'play' && ensureMap(),
  onNewGame: () => {
    shownRound = shownReveal = null;
    map?.clearOverlay();
  },
  overSubtitle: (v) => `First to ${v.settings.target} points`,
});

/** The map for the current game's region (rebuilt when the host picks another map). */
function ensureMap() {
  const region = party.view?.settings.region ?? 'europe';
  if (map?.region === region) return;
  map?.destroy();
  map = createMap($('map'), { world, region, onTap: onMapTap });
  shownRound = shownReveal = null; // redraw pins on the new map
}

// --- Settings -----------------------------------------------------------------

const kindField = (value, onPick, enabled) =>
  segField('Find', [['cities', '🏙️ Cities'], ['peaks', '⛰️ Mountain peaks']], value, onPick, enabled);

const mapField = (kind, value, onPick, enabled) =>
  segField('Map', L.regionsFor(kind).map((r) => [r, REGIONS[r].name]), value, onPick, enabled, 'seg seg-grid');

const LEVEL_NOTES = {
  easy: 'Famous places. The country is shown.',
  medium: 'All places. The country is shown.',
  hard: 'All places. No country until the answer.',
};
const levelField = (value, onPick, enabled) => {
  const f = segField('Level', [['easy', 'Easy'], ['medium', 'Medium'], ['hard', 'Hard']], value, onPick, enabled);
  f.append(el('p', { class: 'muted small field-note' }, LEVEL_NOTES[value] ?? ''));
  return f;
};

// --- Solo game ----------------------------------------------------------------

const soloSettings = () => L.cleanSettings(load(SOLO_KEY, {}));

// Europe cities keep the key they had before there were other maps.
function soloBestKey({ level, region, kind }) {
  if (kind === 'peaks') return `closest-wins.practice.peaks.${region}.${level}`;
  return region === 'europe' ? `closest-wins.practice.${level}` : `closest-wins.practice.${region}.${level}`;
}

function openSolo() {
  const s = soloSettings();
  const set = (key) => (val) => {
    store(SOLO_KEY, L.cleanSettings({ ...s, [key]: val }));
    openSolo();
  };
  $('solo-settings').replaceChildren(
    kindField(s.kind, set('kind'), true),
    mapField(s.kind, s.region, set('region'), true),
    levelField(s.level, set('level'), true),
  );
  $('solo-lead').textContent = `${SOLO_ROUNDS} ${s.kind === 'peaks' ? 'mountain peaks' : 'cities'}. Try to get the lowest total distance.`;
  const best = getBest(soloBestKey(s));
  $('solo-best').textContent = best === null ? '' : `Your best here: ${formatKm(best)} in total`;
  party.show('solo');
}

// A solo game is always 10 places: no "first to" target.
function startSolo() {
  soloLog = [];
  party.startSolo({ ...soloSettings(), target: Infinity });
}
$('btn-solo-start').addEventListener('click', startSolo);

function showSoloResult() {
  const key = soloBestKey(party.state.settings);
  const total = soloLog.reduce((sum, x) => sum + x.km, 0);
  const isBest = saveBest(key, total, { lowerIsBetter: true });
  const best = getBest(key);
  const what = party.state.settings.kind === 'peaks' ? 'peaks' : 'cities';
  $('over-hero').textContent = isBest ? '🏆' : '🎯';
  $('over-title').textContent = formatKm(total);
  $('over-sub').textContent = isBest
    ? `New best! Total distance for ${SOLO_ROUNDS} ${what}.`
    : `Total distance for ${SOLO_ROUNDS} ${what}. Your best: ${formatKm(best)}`;
  $('over-list').replaceChildren(
    ...soloLog.map((x) => el('li', {}, el('span', { class: 'nm' }, x.name), el('span', { class: 'score' }, formatKm(x.km)))),
  );
  $('over-actions').replaceChildren(
    bigButton('Play again', startSolo),
    bigButton('Change settings', () => party.showMenu(), 'btn-secondary'),
  );
  party.show('over');
}

// --- Pins -------------------------------------------------------------------

function onMapTap({ lonLat }) {
  if (!party.setAnswer({ lat: lonLat[1], lon: lonLat[0] })) return;
  drawRoundMarkers();
  renderBottom();
}

// --- Rendering --------------------------------------------------------------

/** "Nepal / China" for peaks on a border, "Skåne, Sweden" for Swedish towns. */
function whereText(place) {
  const countries = [place.iso2, place.iso2b].filter(Boolean).map(countryName).join(' / ');
  return place.area ? `${place.area}, ${countries}` : countries;
}

function renderPlay() {
  const v = party.view;
  const r = v.round;
  const rv = v.reveal;
  const n = v.phase === 'round' ? r.n : rv.n;
  const place = placeById[v.phase === 'round' ? r.itemId : rv.itemId];
  if (!place || !map) return;
  $('q-name').textContent = place.name;
  // Hard: no country while pinning (it would be a big hint). Shown at the reveal.
  const where = v.phase === 'round' && !L.showsCountry(v.settings.level) ? '' : whereText(place);
  const height = place.m ? `⛰️ ${place.m.toLocaleString('en')} m` : '';
  $('q-sub').textContent = [height, where].filter(Boolean).join(' · ');
  const tiebreak = v.phase === 'round' ? !!v.tiebreak : rv.tiebreak;
  $('round-label').textContent =
    party.mode === 'solo'
      ? `Round ${n} of ${SOLO_ROUNDS}`
      : tiebreak
        ? 'Tiebreak!'
        : `Round ${n} · first to ${v.settings.target}`;

  if (v.phase === 'round' && shownRound !== n) {
    shownRound = n;
    map.setLines([]);
    map.reset();
  }
  if (v.phase === 'round') drawRoundMarkers();
  if (v.phase === 'reveal' && shownReveal !== n) {
    shownReveal = n;
    if (party.mode === 'solo') soloLog.push({ name: place.name, km: rv.results[0]?.km ?? 0 });
    drawReveal(place, rv);
  }
  renderBottom();
}

function drawRoundMarkers() {
  const a = party.myAnswer();
  const me = party.me;
  map.setMarkers(
    a ? [{ id: 'me', kind: 'pin', lonLat: [a.lon, a.lat], color: party.colorOf(me.id), emoji: L.AVATARS[me.avatar] }] : [],
  );
}

function drawReveal(place, rv) {
  const answer = [place.lon, place.lat];
  const pins = rv.results.map((x) => ({
    id: x.id,
    kind: 'pin',
    lonLat: [x.lon, x.lat],
    color: party.colorOf(x.id),
    emoji: party.avatarOf(x.id),
  }));
  map.setLines(rv.results.map((x) => ({ from: [x.lon, x.lat], to: answer, color: party.colorOf(x.id) })));
  map.setMarkers([...pins, { id: 'answer', kind: 'answer', lonLat: answer, label: place.name }]);
  map.fitLonLats([answer, ...pins.map((p) => p.lonLat)], { padding: 56 });
}

function renderBottom() {
  const v = party.view;
  const box = $('play-bottom');
  if (v.phase === 'round') {
    const r = v.round;
    const place = placeById[r.itemId];
    const items = [];
    if (!r.eligible.includes(party.me.id)) {
      items.push(hint(`Tiebreak! ${party.listNames(r.eligible)} play for the win.`));
    } else if (party.isLocked()) {
      const locked = new Set([...r.locked, party.me.id]);
      const left = r.eligible.filter((id) => !locked.has(id) && party.isOnline(id)).length;
      items.push(hint(left ? `📌 Locked in! Waiting for ${left} more…` : '📌 Locked in!', 'ok'));
    } else if (party.timeUp) {
      items.push(hint("⏰ Time's up!"));
    } else if (!party.myAnswer()) {
      items.push(hint(`Tap the map where you think ${place.name} is`));
    } else {
      items.push(bigButton('📌 Lock in', () => party.lockIn()));
    }
    if (party.mode === 'host' && (party.isLocked() || !r.eligible.includes(party.me.id))) {
      items.push(el('button', { class: 'btn btn-quiet', type: 'button', style: 'width:100%', onclick: () => party.endRoundNow() }, 'End round now'));
    }
    box.replaceChildren(...items);
    return;
  }

  // Reveal
  const rv = v.reveal;
  const items = [el('p', { class: 'headline' }, revealHeadline(v))];
  if (party.mode !== 'solo') {
    const pinned = new Set(rv.results.map((x) => x.id));
    const winners = new Set(rv.winners);
    const row = (id, cls, km, extra) =>
      el(
        'li',
        { class: cls, style: `--c:${party.colorOf(id)}` },
        el('span', { class: 'dot' }),
        el('span', { class: 'av' }, party.avatarOf(id)),
        el('span', { class: 'nm' }, party.nameOf(id)),
        el('span', { class: 'km' }, km),
        extra,
      );
    items.push(
      el(
        'ol',
        { class: 'results' },
        rv.results.map((x) =>
          row(x.id, winners.has(x.id) ? 'win' : '', formatKm(x.km), winners.has(x.id) ? el('span', { class: 'plus' }, rv.tiebreak ? '🏆' : '+1') : null),
        ),
        (rv.eligible ?? []).filter((id) => !pinned.has(id) && party.playerById(id)).map((id) => row(id, 'nopin', 'no pin')),
      ),
    );
  }
  if (party.mode === 'player') {
    items.push(hint('Waiting for the host…'));
  } else {
    const next = party.state.settings.kind === 'peaks' ? 'Next peak' : 'Next city';
    const label =
      party.mode === 'solo'
        ? party.state.roundNo >= SOLO_ROUNDS ? 'See your result' : next
        : v.winners.length ? 'See the winner 🏆' : v.tiebreak ? 'Start the tiebreak' : next;
    items.push(bigButton(label, () => party.next()));
  }
  box.replaceChildren(...items);
  box.scrollTop = 0;
}

function revealHeadline(v) {
  const rv = v.reveal;
  if (party.mode === 'solo') {
    const km = rv.results[0]?.km ?? 0;
    const praise = km < 25 ? '🎯 Bullseye!' : km < 100 ? '🌟 Great!' : km < 300 ? '👍 Good!' : '🧭 Keep going!';
    return `${praise} ${formatKm(km)} away`;
  }
  if (!rv.results.length) return 'No pins this round.';
  const w = rv.winners;
  const nameOf = party.nameOf;
  let text;
  if (rv.tiebreak) {
    text = w.length === 1 ? `🏆 ${nameOf(w[0])} won the tiebreak!` : 'Still a tie! One more tiebreak.';
  } else if (w.length === 1) {
    text = w[0] === party.me.id ? '🎉 You were closest! +1' : `${nameOf(w[0])} was closest! +1`;
  } else {
    text = `Tie! ${party.listNames(w)} get a point each.`;
  }
  if (!rv.tiebreak && v.winners.length) text += ` ${nameOf(v.winners[0])} reached ${v.settings.target}!`;
  if (!rv.tiebreak && v.tiebreak) text += ` Tie at the top: tiebreak for ${party.listNames(v.tiebreak)}!`;
  return text;
}

party.start();
