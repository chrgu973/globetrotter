// Country Ladder: put country cards in order by population or area (Hitster
// style). Hosted: players take turns on one shared ladder; a wrong card puts
// you out of the round, the last one left gets a point. Solo: your own
// ladder, 10 cards. Hosting, joining and solo games: shared/party.js.
// Rules: logic.js.

import '../../shared/pwa.js';
import { createParty } from '../../shared/party.js';
import { $, el, load, store, toast, segField, hint, bigButton } from '../../shared/dom.js';
import { getBest, saveBest } from '../../shared/score.js';
import * as L from './logic.js';

const SOLO_KEY = 'countryladder.solo'; // solo settings
const AUTO_NEXT_MS = 2500; // hosted: after a right card the next turn starts by itself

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
let buzzedRound = null; // the turn this phone last buzzed for
let autoNext = null; // host: timer for the next turn after a right card
let soloLog = []; // [{ iso, correct }]

const isSolo = () => !!party.view?.settings.solo;

const party = createParty({
  game: 'country-ladder',
  key: 'countryladder',
  title: 'Country Ladder',
  ready,
  newGame: L.newGame,
  startRound: (state, now) => L.startRound(state, countries, now),
  endRound: (state) => L.endRound(state, countries),
  validAnswer: L.validAnswer,
  loadSettings: (s) => fixHosted(L.cleanSettings(s)),
  fixSettings: (s) => Object.assign(s, fixHosted(L.cleanSettings(s))),
  settingsFields: ({ settings: s, set, enabled }) => [
    kindField(s.kind, set('kind'), enabled),
    regionField(s.region, set('region'), enabled),
    levelField(s.level, set('level'), enabled, false),
    segField('First to', L.TARGETS.map((t) => [t, `${t} points`]), s.target, set('target'), enabled),
    timerField(s.timer, set('timer'), enabled),
  ],
  openSolo,
  soloDone: (state) => state.roundNo >= totalRounds(state.settings),
  onSoloDone: showSoloResult,
  soloChip: () => `✓ ${soloLog.filter((x) => x.correct).length} right`,
  renderPlay,
  onNewGame: () => {
    shownReveal = null;
    clearTimeout(autoNext);
  },
  overSubtitle: (v) =>
    v.settings.solo
      ? `${KIND[v.settings.kind].short} · ${totalRounds(v.settings)} cards`
      : `${KIND[v.settings.kind].short} · first to ${v.settings.target} points`,
  // Hosted: greyed out = out of this round (or joined during it).
  isOut: (id) => {
    const b = party.view?.board;
    return !isSolo() && !!b?.order && (b.out.includes(id) || !b.order.includes(id));
  },
});

// --- Settings -----------------------------------------------------------------

/** Hosted games have Easy and Hard only: a wrong card always puts you out. */
const fixHosted = (s) => ({ ...s, level: s.level === 'medium' ? 'hard' : s.level });

const kindField = (value, onPick, enabled) =>
  segField('Sort by', L.KINDS.map((k) => [k, KIND[k].label]), value, onPick, enabled);

const regionField = (value, onPick, enabled) =>
  segField('Countries from', L.REGION_IDS.map((r) => [r, REGION_NAMES[r]]), value, onPick, enabled, 'seg seg-grid');

const SOLO_LEVELS = {
  easy: ['Easy', 'Big, well-known countries. A wrong card moves to its right place.'],
  medium: ['Medium', 'All countries. A wrong card moves to its right place.'],
  hard: ['Hard', 'All countries. A wrong card is thrown out!'],
};
const HOSTED_LEVELS = {
  easy: ['Easy', 'Big, well-known countries.'],
  hard: ['Hard', 'All countries.'],
};
function levelField(value, onPick, enabled, solo) {
  const levels = solo ? SOLO_LEVELS : HOSTED_LEVELS;
  const f = segField('Level', Object.entries(levels).map(([k, [name]]) => [k, name]), value, onPick, enabled);
  f.append(el('p', { class: 'muted small field-note' }, levels[value]?.[1] ?? ''));
  if (!solo) {
    f.append(el('p', { class: 'muted small field-note' }, 'Take turns on one ladder. Wrong card: you are out of the round. The last one left gets a point.'));
  }
  return f;
}
const timerField = (value, onPick, enabled) => {
  const f = segField('Time per turn', L.TIMERS.map((t) => [t, t ? `${t} s` : 'Off']), value, onPick, enabled);
  if (!value) f.append(el('p', { class: 'muted small field-note' }, 'Off: the host can skip a player who has left.'));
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
    levelField(s.level, set('level'), true, true),
  );
  const total = totalRounds(s);
  $('solo-lead').textContent = `${total} cards. How many can you place right?`;
  const best = getBest(bestKey(s));
  $('solo-best').textContent = best === null ? '' : `Your best here: ${best} of ${total}`;
  party.show('solo');
}

function startSolo() {
  soloLog = [];
  party.startSolo({ ...soloSettings(), solo: true });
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
  $('over-actions').replaceChildren(bigButton('Play again', startSolo), bigButton('Change settings', () => party.showMenu(), 'btn-secondary'));
  party.show('over');
}

// --- Rendering --------------------------------------------------------------

/** The ladder on this phone (ascending): the shared one, or my own in a solo game. */
function ladderNow() {
  const b = party.view.board;
  if (!b) return [];
  if (!isSolo()) return b.ladder;
  return b.ladders[party.me.id] ?? [b.start];
}

const who = (id) => (id === party.me.id ? 'You' : party.nameOf(id));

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
  $('round-label').textContent = isSolo()
    ? `${KIND[kind].label} · Card ${n} of ${totalRounds(v.settings)}`
    : `${KIND[kind].label} · Round ${v.board.round}`;
  showTurn();
  if (v.phase === 'round') {
    shownReveal = null;
    renderRoundLadder();
  } else if (shownReveal !== n) {
    // Once per reveal, so the card's animation does not replay.
    shownReveal = n;
    const result = isSolo() ? v.reveal.results.find((x) => x.id === party.me.id) : v.reveal.results[0];
    if (party.mode === 'solo') soloLog.push({ iso: v.reveal.itemId, correct: !!result?.correct });
    renderRevealLadder(result);
    // Hosted: after a right card the next player goes on by themselves.
    clearTimeout(autoNext);
    if (party.mode === 'host' && result?.correct && !v.reveal.roundOver) {
      autoNext = setTimeout(() => {
        if (party.view?.phase === 'reveal' && party.view.reveal.n === n) party.next();
      }, AUTO_NEXT_MS);
    }
  }
  renderBottom();
}

/** 'mine' or 'theirs' while a hosted turn is on, else null. */
function turnState() {
  const v = party.view;
  if (isSolo() || v.phase !== 'round') return null;
  return v.round.eligible.includes(party.me.id) ? 'mine' : 'theirs';
}

/**
 * Hosted: make it obvious whose turn it is. My turn: green header "Your
 * turn!", a glowing card and a short buzz. Someone else's: grey header with
 * their name. (ladder.css styles #s-play[data-turn].)
 */
function showTurn() {
  const v = party.view;
  const turn = turnState();
  const screen = $('s-play');
  if (turn) screen.dataset.turn = turn;
  else delete screen.dataset.turn;
  if (!turn) return;
  const id = v.round.eligible[0];
  $('q-name').textContent = turn === 'mine' ? '👉 Your turn!' : `${party.avatarOf(id)} ${party.nameOf(id)}'s turn`;
  $('q-sub').textContent = turn === 'mine' ? 'Place the card' : 'Watch';
  if (turn === 'mine' && buzzedRound !== v.round.n) {
    buzzedRound = v.round.n;
    navigator.vibrate?.([120, 80, 120]);
  }
}

/** The ladder with a + in every gap (top = highest), and my chosen gap as a preview. */
function renderRoundLadder() {
  const v = party.view;
  const kind = v.settings.kind;
  const asc = ladderNow();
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
 * The reveal: the card in its right place (green if right; yellow if not,
 * struck out when it is thrown away), and where it was put when that was wrong.
 */
function renderRevealLadder(result) {
  const v = party.view;
  const kind = v.settings.kind;
  const card = v.reveal.itemId;
  const before = ladderNow().filter((iso) => iso !== card);
  const rows = before.map((iso) => ({ iso }));
  if (result) {
    const ops = [{ at: result.at, item: { iso: card, result } }];
    if (!result.correct && result.slot !== null) ops.push({ at: result.slot, item: { miss: true } });
    // Insert the higher index first so the lower one stays right.
    for (const op of ops.sort((a, b) => b.at - a.at)) rows.splice(op.at, 0, op.item);
  }
  const items = rows.reverse().map((r) => {
    if (r.miss) return el('li', { class: 'miss' }, `✗ ${who(result.id)} put it here`);
    if (!r.result) return rung(r.iso, kind);
    const cls = `new ${r.result.correct ? 'right' : 'wrong'}${r.result.kept ? '' : ' removed'}`;
    const tag = el('span', { class: 'tag' }, r.result.correct ? '✅' : r.result.kept ? '👈 here' : '🗑️');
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
  const turn = turnState();
  const id = party.view.round?.eligible[0];
  const label = turn === 'mine' ? 'Your card' : turn === 'theirs' ? `${party.nameOf(id)}'s card` : null;
  return el(
    'div',
    { class: `place-card${turn ? ` ${turn}` : ''}` },
    flag(iso),
    el('span', { class: 'nm' }, label ? el('span', { class: 'card-label' }, label) : null, byIso[iso].name),
    el('span', { class: 'q' }, showValue ? valueText(iso, kind) : '?'),
  );
}

/** Hosted: everyone in this round in turn order; whose turn it is, who is out. */
function turnStrip() {
  const b = party.view.board;
  return el(
    'div',
    { class: 'turns', 'aria-label': 'Turn order' },
    b.order
      .filter((id) => party.playerById(id))
      .map((id) =>
        el(
          'span',
          {
            class: `turn${id === b.turn && !b.roundOver ? ' now' : ''}${b.out.includes(id) ? ' out' : ''}`,
            style: `--c:${party.colorOf(id)}`,
          },
          el('span', { class: 'av' }, party.avatarOf(id)),
          who(id),
        ),
      ),
  );
}

function renderBottom() {
  const v = party.view;
  const box = $('play-bottom');
  const kind = v.settings.kind;
  const solo = isSolo();
  if (v.phase === 'round') {
    const r = v.round;
    const items = [placeCard(r.itemId, kind, false)];
    const myTurn = r.eligible.includes(party.me.id);
    if (!solo) items.push(turnStrip());
    if (party.isLocked()) {
      items.push(hint('👍 Placed!', 'ok'));
    } else if (party.timeUp) {
      items.push(hint("⏰ Time's up!"));
    } else if (!myTurn) {
      const id = r.eligible[0];
      items.push(hint(solo ? 'Watch this card.' : `${party.avatarOf(id)} ${party.nameOf(id)}'s turn. Where does it go?`));
      // A player who has left: the host can let the game go on.
      if (party.mode === 'host' && id && !party.isOnline(id)) {
        items.push(bigButton(`Skip ${party.nameOf(id)} (offline)`, () => party.endRoundNow(), 'btn-secondary'));
      }
    } else if (party.myAnswer()) {
      items.push(bigButton('✅ Place it here', () => party.lockIn()));
    } else {
      items.push(hint(solo ? 'Tap a ＋ in the ladder where it goes' : '👉 Your turn! Tap a ＋ where it goes'));
    }
    box.replaceChildren(...items);
    return;
  }

  // Reveal
  const rv = v.reveal;
  const items = [placeCard(rv.itemId, kind, true)];
  if (solo) {
    const mine = rv.results.find((x) => x.id === party.me.id);
    items.push(el('p', { class: 'headline' }, soloHeadline(mine)));
  } else {
    items.push(el('p', { class: 'headline' }, turnHeadline(rv.results[0])));
    if (rv.roundOver) items.push(el('p', { class: 'headline round-won' }, roundWonText(rv)));
    items.push(turnStrip());
  }
  if (party.mode === 'player') {
    const next = !solo && rv.results[0]?.correct && !rv.roundOver ? `Next: ${who(v.board.turn)}…` : 'Waiting for the host…';
    items.push(hint(next));
  } else {
    let label;
    if (solo) label = party.state.roundNo >= totalRounds(party.state.settings) ? 'See your result' : 'Next card';
    else label = rv.last ? 'See the winner 🏆' : rv.roundOver ? 'Next round' : `Next: ${who(v.board.turn)}`;
    items.push(bigButton(label, () => party.next()));
  }
  box.replaceChildren(...items);
  box.scrollTop = 0;
}

function soloHeadline(mine) {
  if (!mine) return '';
  if (mine.correct) return '✅ Right! +1';
  if (mine.slot === null) return mine.kept ? "⏰ No answer. It goes where it's marked." : '⏰ No answer. The card is thrown out.';
  return mine.kept ? '❌ Not there. It goes where it’s marked.' : '❌ Not there. The card is thrown out.';
}

function turnHeadline(x) {
  if (!x) return '';
  const me = x.id === party.me.id;
  if (x.correct) return me ? '✅ Right! The card stays.' : `✅ ${party.nameOf(x.id)} got it right!`;
  if (x.slot === null) return me ? "⏰ No answer! You're out of this round." : `⏰ ${party.nameOf(x.id)} didn't answer and is out.`;
  return me ? "❌ Not there! You're out of this round." : `❌ Not there! ${party.nameOf(x.id)} is out.`;
}

function roundWonText(rv) {
  const ids = rv.roundWinners.filter((id) => party.playerById(id));
  if (rv.outOfCards) return `🃏 Out of cards! ${party.listNames(ids)} get a point.`;
  const id = ids[0];
  if (!id) return 'Round over!';
  return id === party.me.id ? '🏆 You win the round! +1' : `🏆 ${party.nameOf(id)} wins the round! +1`;
}

party.start();
