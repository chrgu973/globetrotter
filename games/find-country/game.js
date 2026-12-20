// Find the Country: a country is named, tap it on the map. Alone, or hosted
// with everyone on their own phone (every right answer gets a point).
// Hosting, joining and solo games: shared/party.js. Rules: logic.js.

import '../../shared/pwa.js';
import { loadWorld, createMap, REGIONS } from '../../shared/map.js';
import { createParty } from '../../shared/party.js';
import { $, el, load, store, toast, segField, hint, bigButton } from '../../shared/dom.js';
import { getBest, saveBest } from '../../shared/score.js';
import * as L from './logic.js';

const SOLO_KEY = 'findcountry.solo'; // solo settings

const COLOR = {
  selected: '#86b7f2',
  right: '#45c38c',
  wrong: '#f08b8b',
  wrongOther: '#f7c0c0',
};

// --- Data -------------------------------------------------------------------

let world;
let countries = [];
let byIso = {};
let nameByMapId = {};
const getJson = (path) => fetch(new URL(path, import.meta.url)).then((r) => r.json());
const ready = Promise.all([
  getJson('../../data/countries.json').then((d) => (countries = d.countries)),
  loadWorld().then((w) => (world = w)),
]).then(() => {
  byIso = Object.fromEntries(countries.map((c) => [c.iso2, c]));
  // Territories that are not asked (Greenland, Puerto Rico…) can still be tapped.
  for (const f of world.countries) if (f.properties?.name) nameByMapId[f.id] ??= f.properties.name;
  for (const c of countries) nameByMapId[c.mapId] = c.name;
});
ready.catch(() => toast('Could not load the map. Check your connection and reload.', 0));

const totalRounds = (settings) => L.roundsFor(countries, settings);
const pickedName = (mapId) => (mapId ? (nameByMapId[mapId] ?? 'another place') : 'the sea');

// --- Game state on this device ------------------------------------------------

let map = null;
let mapKey = null;
let shownRound = null;
let shownReveal = null;
let selectedId = null;
let soloLog = []; // [{ name, picked, correct }]

const party = createParty({
  game: 'find-country',
  key: 'findcountry',
  title: 'Find the Country',
  ready,
  newGame: L.newGame,
  startRound: (state, now) => L.startRound(state, countries, now),
  endRound: (state) => L.endRound(state, byIso[state.round.itemId], totalRounds(state.settings)),
  validAnswer: L.validAnswer,
  loadSettings: L.cleanSettings,
  fixSettings: (s) => Object.assign(s, L.cleanSettings(s)),
  settingsFields: ({ settings: s, set, enabled }) => [
    mapField(s.region, set('region'), enabled),
    levelField(s.level, set('level'), enabled),
    segField('Timer', L.TIMERS.map((t) => [t, t ? `${t} s` : 'Off']), s.timer, set('timer'), enabled),
  ],
  openSolo,
  soloDone: (state) => state.roundNo >= totalRounds(state.settings),
  onSoloDone: showSoloResult,
  soloChip: () => `✓ ${soloLog.filter((x) => x.correct).length} right`,
  renderPlay,
  onShow: (name) => name === 'play' && ensureMap(),
  onNewGame: () => {
    shownRound = shownReveal = selectedId = null;
    map?.clearOverlay();
    map?.clearHighlights();
  },
  overSubtitle: (v) => `${totalRounds(v.settings)} countries · most right answers wins`,
});

/** The map for the current game (rebuilt when the host picks another map or level). */
function ensureMap() {
  const { region = 'europe', level = 'easy' } = party.view?.settings ?? {};
  const key = `${region}|${level}`;
  if (map && mapKey === key) return;
  map?.destroy();
  map = createMap($('map'), {
    world,
    region,
    onTap: onMapTap,
    borders: L.showsBorders(level),
    targets: countries.map((c) => ({ id: c.mapId, lonLat: [c.lon, c.lat] })),
    showTargets: L.showsBorders(level), // Hard: no circles around tiny countries either
  });
  mapKey = key;
  shownRound = shownReveal = selectedId = null; // redraw on the new map
}

// --- Settings -----------------------------------------------------------------

const mapField = (value, onPick, enabled) =>
  segField('Map', L.REGION_IDS.map((r) => [r, REGIONS[r].name]), value, onPick, enabled, 'seg seg-grid');

const LEVEL_NOTES = {
  easy: 'Big, well-known countries.',
  medium: 'All countries.',
  hard: 'All countries, and no borders on the map!',
};
const levelField = (value, onPick, enabled) => {
  const f = segField('Level', [['easy', 'Easy'], ['medium', 'Medium'], ['hard', 'Hard']], value, onPick, enabled);
  f.append(el('p', { class: 'muted small field-note' }, LEVEL_NOTES[value] ?? ''));
  return f;
};

// --- Solo game ----------------------------------------------------------------

const soloSettings = () => L.cleanSettings(load(SOLO_KEY, {}));
const bestKey = ({ region, level }) => `find-country.${region}.${level}`;

function openSolo() {
  const s = soloSettings();
  const set = (key) => (val) => {
    store(SOLO_KEY, L.cleanSettings({ ...s, [key]: val }));
    openSolo();
  };
  $('solo-settings').replaceChildren(mapField(s.region, set('region'), true), levelField(s.level, set('level'), true));
  const total = totalRounds(s);
  $('solo-lead').textContent = `${total} countries. How many can you find?`;
  const best = getBest(bestKey(s));
  $('solo-best').textContent = best === null ? '' : `Your best here: ${best} of ${total}`;
  party.show('solo');
}

function startSolo() {
  soloLog = [];
  party.startSolo(soloSettings());
}
$('btn-solo-start').addEventListener('click', startSolo);

function showSoloResult() {
  const settings = party.state.settings;
  const total = totalRounds(settings);
  const score = soloLog.filter((x) => x.correct).length;
  const isBest = saveBest(bestKey(settings), score);
  const best = getBest(bestKey(settings));
  $('over-hero').textContent = score === total ? '🏆' : isBest ? '🌟' : '🗺️';
  $('over-title').textContent = `${score} of ${total}`;
  $('over-sub').textContent =
    score === total ? 'All of them! Amazing!' : isBest ? 'New best!' : `Your best here: ${best} of ${total}`;
  $('over-list').replaceChildren(
    ...soloLog.map((x) =>
      el(
        'li',
        { class: x.correct ? 'right' : 'wrong' },
        el('span', { class: 'nm' }, x.name),
        el('span', { class: 'score' }, x.correct ? '✓' : `✗ ${x.picked}`),
      ),
    ),
  );
  $('over-actions').replaceChildren(bigButton('Play again', startSolo), bigButton('Menu', () => party.showMenu(), 'btn-secondary'));
  party.show('over');
}

// --- Taps ---------------------------------------------------------------------

function onMapTap({ lonLat, feature }) {
  if (!party.canAnswer()) return;
  if (!feature) {
    toast("That's the sea. Tap a country!", 1500);
    return;
  }
  party.setAnswer({ mapId: feature.id, lat: lonLat[1], lon: lonLat[0] });
  showSelection();
  renderBottom();
}

/** My picked country, coloured while the round is on. */
function showSelection() {
  const id = party.myAnswer()?.mapId ?? null;
  if (id === selectedId) return;
  if (selectedId) map.highlight(selectedId, null);
  if (id) map.highlight(id, { fill: COLOR.selected });
  selectedId = id;
}

// --- Rendering --------------------------------------------------------------

function renderPlay() {
  const v = party.view;
  const r = v.round;
  const rv = v.reveal;
  const n = v.phase === 'round' ? r.n : rv.n;
  const country = byIso[v.phase === 'round' ? r.itemId : rv.itemId];
  if (!country || !map) return;
  $('q-name').textContent = country.name;
  $('q-sub').textContent = v.phase === 'reveal' && country.capital ? `Capital: ${country.capital}` : '';
  $('round-label').textContent = `Country ${n} of ${totalRounds(v.settings)}`;

  if (v.phase === 'round' && shownRound !== n) {
    shownRound = n;
    selectedId = null;
    map.clearHighlights();
    map.clearOverlay();
    map.reset();
  }
  if (v.phase === 'round') showSelection();
  if (v.phase === 'reveal' && shownReveal !== n) {
    shownReveal = n;
    const mine = rv.results.find((x) => x.id === party.me.id);
    if (party.mode === 'solo') soloLog.push({ name: country.name, picked: pickedName(mine?.mapId), correct: !!mine?.correct });
    drawReveal(country, rv, mine);
  }
  renderBottom();
}

function drawReveal(country, rv, mine) {
  map.clearHighlights();
  selectedId = null;
  const wrong = [...new Set(rv.results.filter((x) => !x.correct && x.mapId).map((x) => x.mapId))];
  for (const id of wrong) map.highlight(id, { fill: id === mine?.mapId ? COLOR.wrong : COLOR.wrongOther });
  map.highlight(country.mapId, { fill: COLOR.right });
  // Hosted games: everyone's tap as a pin with their animal.
  map.setMarkers(
    party.mode === 'solo'
      ? []
      : rv.results.map((x) => ({ id: x.id, kind: 'pin', lonLat: [x.lon, x.lat], color: party.colorOf(x.id), emoji: party.avatarOf(x.id) })),
  );
  map.fitIds([country.mapId, ...wrong], { padding: 40, grow: 2 });
}

function renderBottom() {
  const v = party.view;
  const box = $('play-bottom');
  if (v.phase === 'round') {
    const r = v.round;
    const country = byIso[r.itemId];
    const items = [];
    if (party.isLocked()) {
      const locked = new Set([...r.locked, party.me.id]);
      const left = r.eligible.filter((id) => !locked.has(id) && party.isOnline(id)).length;
      items.push(hint(left ? `✅ Locked in! Waiting for ${left} more…` : '✅ Locked in!', 'ok'));
    } else if (party.timeUp) {
      items.push(hint("⏰ Time's up!"));
    } else if (!party.myAnswer()) {
      items.push(hint(`Tap ${country.name} on the map`));
    } else {
      items.push(bigButton('✅ Lock in', () => party.lockIn()));
    }
    if (party.mode === 'host' && party.isLocked()) {
      items.push(el('button', { class: 'btn btn-quiet', type: 'button', style: 'width:100%', onclick: () => party.endRoundNow() }, 'End round now'));
    }
    box.replaceChildren(...items);
    return;
  }

  // Reveal
  const rv = v.reveal;
  const country = byIso[rv.itemId];
  const mine = rv.results.find((x) => x.id === party.me.id);
  const items = [];
  if (party.mode === 'solo') {
    items.push(
      el(
        'p',
        { class: 'headline' },
        mine?.correct ? `✅ Right! That's ${country.name}.` : `❌ That was ${pickedName(mine?.mapId)}. ${country.name} is green.`,
      ),
    );
  } else {
    const right = rv.results.filter((x) => x.correct).map((x) => x.id);
    const headline = !right.length
      ? `Nobody found ${country.name}. It's the green one.`
      : right.length === rv.eligible.length
        ? '🎉 Everybody got it! +1 each'
        : mine?.correct
          ? `🎉 You got it! +1`
          : `${party.listNames(right)} got it! +1`;
    items.push(el('p', { class: 'headline' }, headline));
    const answered = new Set(rv.results.map((x) => x.id));
    const row = (id, cls, text, extra) =>
      el(
        'li',
        { class: cls, style: `--c:${party.colorOf(id)}` },
        el('span', { class: 'dot' }),
        el('span', { class: 'av' }, party.avatarOf(id)),
        el('span', { class: 'nm' }, party.nameOf(id)),
        el('span', { class: 'km' }, text),
        extra,
      );
    items.push(
      el(
        'ol',
        { class: 'results' },
        rv.results.map((x) =>
          row(x.id, x.correct ? 'win' : '', x.correct ? '✓' : `✗ ${pickedName(x.mapId)}`, x.correct ? el('span', { class: 'plus' }, '+1') : null),
        ),
        (rv.eligible ?? []).filter((id) => !answered.has(id) && party.playerById(id)).map((id) => row(id, 'nopin', 'no answer')),
      ),
    );
  }
  if (party.mode === 'player') {
    items.push(hint('Waiting for the host…'));
  } else {
    const last = party.state.roundNo >= totalRounds(party.state.settings);
    const label = party.mode === 'solo' ? (last ? 'See your result' : 'Next country') : last ? 'See the winner 🏆' : 'Next country';
    items.push(bigButton(label, () => party.next()));
  }
  box.replaceChildren(...items);
  box.scrollTop = 0;
}

party.start();
