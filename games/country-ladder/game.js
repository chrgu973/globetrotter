// Country Ladder: put country cards in order by population or area (Hitster
// style). Everyone has their own ladder; each round the same card comes up
// and everyone places it. Alone, or hosted with everyone on their own phone.
// Hosting, joining and solo games: shared/party.js. Rules: logic.js.

import '../../shared/pwa.js';
import { createParty } from '../../shared/party.js';
import { $, el, load, store, toast, segField, hint, bigButton } from '../../shared/dom.js';
import { getBest, saveBest } from '../../shared/score.js';
import * as L from './logic.js';

const SOLO_KEY = 'countryladder.solo'; // solo settings

const KIND = {
  population: { label: '👥 Population', top: '▲ Most people', bottom: '▼ Fewest people', short: 'Population' },
  area: { label: '📐 Area', top: '▲ Biggest', bottom: '▼ Smallest', short: 'Area' },
};
const REGION_NAMES = {
  europe: 'Europe',
  asia: 'Asia',
  africa: 'Africa',
  'north-america': 'North America',
  'south-america': 'South America',
  oceania: 'Oceania',
  world: 'World',
};

// --- Data -------------------------------------------------------------------

let countries = [];
let byIso = {};
const ready = fetch(new URL('../../data/countries.json', import.meta.url))
  .then((r) => r.json())
  .then((d) => {
    countries = d.countries;
    byIso = Object.fromEntries(countries.map((c) => [c.iso2, c]));
  });
ready.catch(() => toast('Could not load the countries. Check your connection and reload.', 0));

const totalRounds = (settings) => L.roundsFor(countries, settings);
const flag = (iso, cls = 'flag') =>
  el('img', { class: cls, src: new URL(`../../vendor/flags/4x3/${iso.toLowerCase()}.svg`, import.meta.url).href, alt: '', draggable: 'false' });

/** 68.9 million, 1.41 billion, 38,341 / 9.98 million km², 643,801 km², 0.44 km² */
function formatValue(v, kind) {
  const n = (x, d = 0) => x.toLocaleString('en', { maximumFractionDigits: d, minimumFractionDigits: d });
  if (kind === 'area') {
    if (v >= 1e6) return `${n(v / 1e6, 2)} million km²`;
    return `${v >= 10 ? n(Math.round(v)) : n(v, 2)} km²`;
  }
  if (v >= 1e9) return `${n(v / 1e9, 2)} billion`;
  if (v >= 1e8) return `${n(v / 1e6)} million`;
  if (v >= 1e6) return `${n(v / 1e6, 1)} million`;
  return n(v);
}
const valueText = (iso, kind) => formatValue(L.valueOf(byIso[iso], kind), kind);

// --- Game state on this device ------------------------------------------------

let shownReveal = null;
let soloLog = []; // [{ iso, correct }]

const party = createParty({
  game: 'country-ladder',
  key: 'countryladder',
  title: 'Country Ladder',
  ready,
  newGame: L.newGame,
  startRound: (state, now) => L.startRound(state, countries, now),
  endRound: (state) => L.endRound(state, byIso, totalRounds(state.settings)),
  validAnswer: L.validAnswer,
  loadSettings: L.cleanSettings,
  fixSettings: (s) => Object.assign(s, L.cleanSettings(s)),
  settingsFields: ({ settings: s, set, enabled }) => [
    kindField(s.kind, set('kind'), enabled),
    regionField(s.region, set('region'), enabled),
    levelField(s.level, set('level'), enabled),
    segField('Timer', L.TIMERS.map((t) => [t, t ? `${t} s` : 'Off']), s.timer, set('timer'), enabled),
  ],
  openSolo,
  soloDone: (state) => state.roundNo >= totalRounds(state.settings),
  onSoloDone: showSoloResult,
  soloChip: () => `✓ ${soloLog.filter((x) => x.correct).length} right`,
  renderPlay,
  onNewGame: () => {
    shownReveal = null;
  },
  overSubtitle: (v) => `${KIND[v.settings.kind].short} · ${totalRounds(v.settings)} cards · most right wins`,
});

// --- Settings -----------------------------------------------------------------

const kindField = (value, onPick, enabled) =>
  segField('Sort by', L.KINDS.map((k) => [k, KIND[k].label]), value, onPick, enabled);

const regionField = (value, onPick, enabled) =>
  segField('Countries from', L.REGION_IDS.map((r) => [r, REGION_NAMES[r]]), value, onPick, enabled, 'seg seg-grid');

const LEVEL_NOTES = {
  easy: 'Big, well-known countries. A wrong card moves to its right place.',
  medium: 'All countries. A wrong card moves to its right place.',
  hard: 'All countries. A wrong card is thrown out!',
};
const levelField = (value, onPick, enabled) => {
  const f = segField('Level', [['easy', 'Easy'], ['medium', 'Medium'], ['hard', 'Hard']], value, onPick, enabled);
  f.append(el('p', { class: 'muted small field-note' }, LEVEL_NOTES[value] ?? ''));
  return f;
};

// --- Solo game ----------------------------------------------------------------

const soloSettings = () => L.cleanSettings(load(SOLO_KEY, {}));
const bestKey = ({ kind, region, level }) => `country-ladder.${kind}.${region}.${level}`;

function openSolo() {
  const s = soloSettings();
  const set = (key) => (val) => {
    store(SOLO_KEY, L.cleanSettings({ ...s, [key]: val }));
    openSolo();
  };
  $('solo-settings').replaceChildren(
    kindField(s.kind, set('kind'), true),
    regionField(s.region, set('region'), true),
    levelField(s.level, set('level'), true),
  );
  const total = totalRounds(s);
  $('solo-lead').textContent = `${total} cards. How many can you place right?`;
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
  $('over-hero').textContent = score === total ? '🏆' : isBest ? '🌟' : '📊';
  $('over-title').textContent = `${score} of ${total}`;
  $('over-sub').textContent =
    score === total ? 'All of them! Amazing!' : isBest ? 'New best!' : `Your best here: ${best} of ${total}`;
  $('over-list').replaceChildren(
    ...soloLog.map((x) =>
      el(
        'li',
        { class: x.correct ? 'right' : 'wrong' },
        el('span', { class: 'nm' }, flag(x.iso, 'flag over-flag'), byIso[x.iso].name),
        el('span', { class: 'score' }, `${x.correct ? '✓' : '✗'} ${valueText(x.iso, settings.kind)}`),
      ),
    ),
  );
  $('over-actions').replaceChildren(bigButton('Play again', startSolo), bigButton('Menu', () => party.showMenu(), 'btn-secondary'));
  party.show('over');
}

// --- Rendering --------------------------------------------------------------

/** My ladder from the public state (ascending), or just the start card. */
function myLadder() {
  const b = party.view.board;
  return b?.ladders[party.me.id] ?? (b?.start ? [b.start] : []);
}

function rung(iso, kind, { cls = '', value = true, tag = null } = {}) {
  return el(
    'li',
    { class: `rung ${cls}` },
    flag(iso),
    el('span', { class: 'nm' }, byIso[iso].name),
    tag,
    el('span', { class: 'val' }, value ? valueText(iso, kind) : '?'),
  );
}

function renderPlay() {
  const v = party.view;
  const kind = v.settings.kind;
  const n = v.phase === 'round' ? v.round.n : v.reveal.n;
  // The question row is hidden (ladder.css): the top line says it all.
  $('round-label').textContent = `${KIND[kind].label} · Card ${n} of ${totalRounds(v.settings)}`;
  if (v.phase === 'round') {
    shownReveal = null;
    renderRoundLadder();
  } else if (shownReveal !== n) {
    // Once per reveal, so the card's animation does not replay.
    shownReveal = n;
    const mine = v.reveal.results.find((x) => x.id === party.me.id);
    if (party.mode === 'solo') soloLog.push({ iso: v.reveal.itemId, correct: !!mine?.correct });
    renderRevealLadder(mine);
  }
  renderBottom();
}

/** The ladder with a + in every gap (top = highest), and my chosen gap as a preview. */
function renderRoundLadder() {
  const v = party.view;
  const kind = v.settings.kind;
  const asc = myLadder();
  const card = v.round.itemId;
  const chosen = party.myAnswer()?.slot ?? null;
  const can = party.canAnswer();
  const gap = (slot) =>
    chosen === slot
      ? rung(card, kind, { cls: 'ghost', value: false })
      : el('button', {
          class: 'gap',
          type: 'button',
          disabled: !can,
          'aria-label': gapLabel(asc, slot),
          onclick: () => {
            if (party.setAnswer({ slot })) renderPlay();
          },
        });
  const items = [gap(asc.length)];
  for (let i = asc.length - 1; i >= 0; i--) items.push(rung(asc[i], kind), gap(i));
  paintLadder(kind, items, false);
}

const gapLabel = (asc, slot) =>
  slot === asc.length
    ? `Above ${byIso[asc.at(-1)]?.name ?? 'all'}`
    : slot === 0
      ? `Below ${byIso[asc[0]].name}`
      : `Between ${byIso[asc[slot]].name} and ${byIso[asc[slot - 1]].name}`;

/**
 * The reveal: the card in its right place (green if I was right; yellow if
 * not, struck out on Hard), and where I put it when that was wrong.
 */
function renderRevealLadder(mine) {
  const v = party.view;
  const kind = v.settings.kind;
  const card = v.reveal.itemId;
  const before = myLadder().filter((iso) => iso !== card);
  const rows = before.map((iso) => ({ iso }));
  if (mine) {
    const ops = [{ at: mine.at, item: { iso: card, mine } }];
    if (!mine.correct && mine.slot !== null) ops.push({ at: mine.slot, item: { miss: true } });
    // Insert the higher index first so the lower one stays right.
    for (const op of ops.sort((a, b) => b.at - a.at)) rows.splice(op.at, 0, op.item);
  }
  const items = rows.reverse().map((r) => {
    if (r.miss) return el('li', { class: 'miss' }, '✗ You put it here');
    if (!r.mine) return rung(r.iso, kind);
    const cls = `new ${r.mine.correct ? 'right' : 'wrong'}${r.mine.kept ? '' : ' removed'}`;
    const tag = el('span', { class: 'tag' }, r.mine.correct ? '✅' : r.mine.kept ? '👈 here' : '🗑️');
    return rung(r.iso, kind, { cls, tag });
  });
  paintLadder(kind, items, true);
  $('ladder').querySelector('.rung.new')?.scrollIntoView({ block: 'center', behavior: 'smooth' });
}

function paintLadder(kind, items, reveal) {
  const box = $('ladder');
  const top = box.scrollTop;
  box.replaceChildren(
    el('div', { class: 'ladder-end' }, KIND[kind].top),
    el('ol', { class: `ladder${reveal ? ' reveal' : ''}` }, items),
    el('div', { class: 'ladder-end' }, KIND[kind].bottom),
  );
  box.scrollTop = top;
}

function placeCard(iso, kind, showValue) {
  return el(
    'div',
    { class: 'place-card' },
    flag(iso),
    el('span', { class: 'nm' }, byIso[iso].name),
    el('span', { class: 'q' }, showValue ? valueText(iso, kind) : '?'),
  );
}

function renderBottom() {
  const v = party.view;
  const box = $('play-bottom');
  const kind = v.settings.kind;
  if (v.phase === 'round') {
    const r = v.round;
    const items = [placeCard(r.itemId, kind, false)];
    if (party.isLocked()) {
      const locked = new Set([...r.locked, party.me.id]);
      const left = r.eligible.filter((id) => !locked.has(id) && party.isOnline(id)).length;
      items.push(hint(left ? `👍 Placed! Waiting for ${left} more…` : '👍 Placed!', 'ok'));
    } else if (party.timeUp) {
      items.push(hint("⏰ Time's up!"));
    } else if (!party.canAnswer()) {
      items.push(hint('Watch this round. You play from the next card!'));
    } else if (party.myAnswer()) {
      items.push(bigButton('✅ Place it here', () => party.lockIn()));
    } else {
      items.push(hint('Tap a ＋ in the ladder where it goes'));
    }
    if (party.mode === 'host' && party.isLocked()) {
      items.push(el('button', { class: 'btn btn-quiet', type: 'button', style: 'width:100%', onclick: () => party.endRoundNow() }, 'End round now'));
    }
    box.replaceChildren(...items);
    return;
  }

  // Reveal
  const rv = v.reveal;
  const card = byIso[rv.itemId];
  const mine = rv.results.find((x) => x.id === party.me.id);
  const value = valueText(rv.itemId, kind);
  const items = [placeCard(rv.itemId, kind, true)];
  const headline = !mine
    ? `${card.name}: ${value}`
    : mine.correct
      ? '✅ Right! +1'
      : mine.slot === null
        ? mine.kept
          ? "⏰ No answer. It goes where it's marked."
          : '⏰ No answer. The card is thrown out.'
        : mine.kept
          ? '❌ Not there. It goes where it’s marked.'
          : '❌ Not there. The card is thrown out.';
  items.push(el('p', { class: 'headline' }, headline));
  if (party.mode !== 'solo') {
    const row = (x) =>
      el(
        'li',
        { class: x.correct ? 'win' : '', style: `--c:${party.colorOf(x.id)}` },
        el('span', { class: 'dot' }),
        el('span', { class: 'av' }, party.avatarOf(x.id)),
        el('span', { class: 'nm' }, party.nameOf(x.id)),
        el('span', { class: 'km' }, x.correct ? '✓' : x.slot === null ? 'no answer' : '✗'),
        x.correct ? el('span', { class: 'plus' }, '+1') : null,
      );
    const results = [...rv.results].filter((x) => party.playerById(x.id)).sort((a, b) => b.correct - a.correct);
    items.push(el('ol', { class: 'results' }, results.map(row)));
  }
  if (party.mode === 'player') {
    items.push(hint('Waiting for the host…'));
  } else {
    const last = party.state.roundNo >= totalRounds(party.state.settings);
    const label = last ? (party.mode === 'solo' ? 'See your result' : 'See the winner 🏆') : 'Next card';
    items.push(bigButton(label, () => party.next()));
  }
  box.replaceChildren(...items);
  box.scrollTop = 0;
}

party.start();
