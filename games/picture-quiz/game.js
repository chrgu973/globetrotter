// Picture Quiz: an illustrated scene of a country is shown, guess the
// country. Easy: pick one of 4. Medium and Hard: type the name (suggestions
// while typing, small typos are fine). Alone (normal, time trial or
// training), or hosted with everyone on their own phone.
// Hosting, joining and solo games: shared/party.js. Rules: logic.js.

import '../../shared/pwa.js';
import { createParty } from '../../shared/party.js';
import { $, el, load, store, toast, hideToast, segField, hint, bigButton } from '../../shared/dom.js';
import { getBest, saveBest } from '../../shared/score.js';
import * as L from './logic.js';

const SOLO_KEY = 'picturequiz.solo'; // solo settings

// --- Data -------------------------------------------------------------------

let countries = [];
let byIso = {};
let pictures = [];
let byId = {};
const getJson = (path) => fetch(new URL(path, import.meta.url)).then((r) => r.json());
const ready = Promise.all([
  getJson('../../data/countries.json').then((d) => (countries = d.countries)),
  getJson('../../data/pictures.json').then((d) => (pictures = d.pictures)),
]).then(() => {
  byIso = Object.fromEntries(countries.map((c) => [c.iso2, c]));
  byId = Object.fromEntries(pictures.map((p) => [p.id, p]));
});
ready.catch(() => toast('Could not load the pictures. Check your connection and reload.', 0));

const totalRounds = (settings) => L.roundsFor(pictures, settings);
const countryName = (iso2) => (iso2 ? (byIso[iso2]?.name ?? iso2) : null);
const picUrl = (id) => new URL(`../../data/pictures/${id}.webp`, import.meta.url).href;
const flag = (iso2) =>
  el('img', { class: 'flag', src: new URL(`../../vendor/flags/4x3/${iso2.toLowerCase()}.svg`, import.meta.url).href, alt: '', draggable: 'false' });
const isTraining = () => party.mode === 'solo' && party.view?.settings.mode === 'training';

// --- Game state on this device ------------------------------------------------

let shownRound = null;
let shownReveal = null;
let roundShownAt = 0; // performance.now() when this round's picture appeared here
let soloLog = []; // [{ iso2, picked, correct }]

const party = createParty({
  game: 'picture-quiz',
  key: 'picturequiz',
  title: 'Picture Quiz',
  ready,
  newGame: L.newGame,
  startRound: (state, now) => L.startRound(state, pictures, countries, now),
  endRound: (state) => L.endRound(state, byId[state.round.itemId], totalRounds(state.settings)),
  validAnswer: L.validAnswer,
  // Hosted games are always "normal" (time trial and training are solo only).
  loadSettings: (s) => L.cleanSettings({ ...s, mode: 'normal' }),
  fixSettings: (s) => Object.assign(s, L.cleanSettings({ ...s, mode: 'normal' })),
  settingsFields: ({ settings: s, set, enabled }) => [levelField(s.level, set('level'), enabled), timerField(s.timer, set('timer'), enabled)],
  openSolo,
  soloDone: (state) => state.roundNo >= totalRounds(state.settings),
  onSoloDone: showSoloResult,
  soloChip: () => (isTraining() ? `👀 ${soloLog.length} seen` : `✓ ${soloLog.filter((x) => x.correct).length} right`),
  renderPlay,
  onNewGame: () => {
    shownRound = shownReveal = null;
  },
  overSubtitle: (v) =>
    `${totalRounds(v.settings)} pictures · most right answers wins` + (L.isTimed(v.settings) ? ', fastest on a tie' : ''),
  scoreText: (p) => (L.isTimed(party.view.settings) ? `${p.score} · ${secs(p.timeMs ?? 0)}` : String(p.score)),
  compare: (a, b) => L.compareFn(party.view.settings)(a, b),
});

/** 4.2 s */
const secs = (ms) => `${(ms / 1000).toFixed(1)} s`;

// --- Settings -----------------------------------------------------------------

const LEVEL_NOTES = {
  easy: 'Well-known pictures. Pick the country from 4.',
  medium: 'All pictures. Pick the country from 6.',
  hard: 'All pictures. Type the country’s name!',
};
const levelField = (value, onPick, enabled, note = LEVEL_NOTES[value]) => {
  const f = segField('Level', [['easy', 'Easy'], ['medium', 'Medium'], ['hard', 'Hard']], value, onPick, enabled);
  f.append(el('p', { class: 'muted small field-note' }, note ?? ''));
  return f;
};

const timerField = (value, onPick, enabled) => {
  const f = segField('Timer', L.TIMERS.map((t) => [t, t ? `${t} s` : 'Off']), value, onPick, enabled);
  if (value) f.append(el('p', { class: 'muted small field-note' }, 'Everyone’s time counts: the fastest wins a tie.'));
  return f;
};

const MODE_NOTES = {
  normal: '',
  trial: `${L.TRIAL_SECONDS} seconds for each picture!`,
  training: 'Look at every picture, then tap to see the answer. No score.',
};
const modeField = (value, onPick) => {
  const f = segField('Mode', [['normal', 'Normal'], ['trial', '⚡ Time trial'], ['training', '🎓 Training']], value, onPick);
  if (MODE_NOTES[value]) f.append(el('p', { class: 'muted small field-note' }, MODE_NOTES[value]));
  return f;
};

// --- Solo game ----------------------------------------------------------------

const soloSettings = () => L.cleanSettings({ ...load(SOLO_KEY, {}), timer: 0 });
const bestKey = ({ level, mode }) => `picture-quiz.${level}.${mode}`;
function bestText(s, total) {
  const best = s.mode === 'training' ? null : getBest(bestKey(s));
  return best === null ? '' : `Your best here: ${best} of ${total}`;
}

function openSolo() {
  const s = soloSettings();
  const set = (key) => (val) => {
    store(SOLO_KEY, L.cleanSettings({ ...s, [key]: val }));
    openSolo();
  };
  const training = s.mode === 'training';
  $('solo-settings').replaceChildren(
    levelField(s.level, set('level'), true, training ? (s.level === 'easy' ? 'The well-known pictures.' : 'All pictures.') : undefined),
    modeField(s.mode, set('mode')),
  );
  const total = totalRounds(s);
  $('solo-lead').textContent = training
    ? `${total} pictures. Can you tell the country before you look?`
    : s.mode === 'trial'
      ? `${total} pictures, ${L.TRIAL_SECONDS} seconds each. Be quick!`
      : `${total} pictures. How many can you guess?`;
  $('solo-best').textContent = bestText(s, total);
  party.show('solo');
}

function startSolo() {
  soloLog = [];
  const s = soloSettings();
  party.startSolo(s, { timer: s.mode === 'trial' ? L.TRIAL_SECONDS : 0 });
}
$('btn-solo-start').addEventListener('click', startSolo);

function showSoloResult() {
  const settings = party.state.settings;
  const total = totalRounds(settings);
  const actions = [bigButton('Play again', startSolo), bigButton('Menu', () => party.showMenu(), 'btn-secondary')];
  if (settings.mode === 'training') {
    $('over-hero').textContent = '🎓';
    $('over-title').textContent = `${soloLog.length} pictures`;
    $('over-sub').textContent = 'You have seen them all! Try a normal game now.';
    $('over-list').replaceChildren(
      ...soloLog.map((x) => el('li', {}, el('span', { class: 'nm' }, flag(x.iso2), countryName(x.iso2)))),
    );
  } else {
    const score = soloLog.filter((x) => x.correct).length;
    const isBest = saveBest(bestKey(settings), score);
    $('over-hero').textContent = score === total ? '🏆' : isBest ? '🌟' : '🖼️';
    $('over-title').textContent = `${score} of ${total}`;
    $('over-sub').textContent = isBest ? 'New best!' : score === total ? 'All of them! Amazing!' : bestText(settings, total);
    $('over-list').replaceChildren(
      ...soloLog.map((x) =>
        el(
          'li',
          { class: x.correct ? 'right' : 'wrong' },
          el('span', { class: 'nm' }, flag(x.iso2), countryName(x.iso2)),
          el('span', { class: 'score' }, x.correct ? '✓' : x.picked ? `✗ ${countryName(x.picked)}` : '✗ no answer'),
        ),
      ),
    );
  }
  $('over-actions').replaceChildren(...actions);
  party.show('over');
}

// --- Answers ------------------------------------------------------------------

const input = $('in-answer');

/** Sends my answer (iso2; null: no guess). The first answer counts. */
function submit(iso2) {
  const ms = Math.round(performance.now() - roundShownAt);
  if (!party.setAnswer({ iso2, ms })) return;
  input.blur();
  party.lockIn();
  if (party.mode !== 'solo') renderPlay();
}

/** Send: a clear country is sent; otherwise "Which one?" or "Not a country". */
function sendTyped() {
  if (!party.canAnswer()) return;
  const text = input.value;
  if (!text.trim()) {
    toast('Type the name of a country first!', 2000);
    return;
  }
  const found = L.matchCountries(text, countries);
  if (found.length === 1) return submit(found[0].iso2);
  const choices = found.length ? found : L.suggestCountries(text, countries);
  if (choices.length) {
    showSuggestions(choices, 'Which one?');
  } else {
    toast("That's not a country I know. Check the spelling!", 2500);
  }
}

function showSuggestions(list = L.suggestCountries(input.value, countries), label = '') {
  $('suggest').replaceChildren(
    ...(label ? [el('span', { class: 'sug-label' }, label)] : []),
    ...list.map((c) =>
      el(
        'button',
        {
          class: 'sug',
          type: 'button',
          // Keep the keyboard open: the input keeps the focus.
          onpointerdown: (e) => e.preventDefault(),
          onclick: () => {
            input.value = c.name;
            showSuggestions([]);
            keepDraft();
          },
        },
        c.name,
      ),
    ),
  );
}

/**
 * While typing, a clear country is kept as my answer (not sent): when the
 * timer runs out it counts, like a pin that was not locked in yet. A draft
 * has no time, so it counts as the whole round.
 */
function keepDraft() {
  if (!party.canAnswer()) return;
  const found = L.matchCountries(input.value, countries);
  party.setAnswer({ iso2: found.length === 1 ? found[0].iso2 : null });
}

input.addEventListener('input', () => {
  showSuggestions();
  keepDraft();
});
$('type-form').addEventListener('submit', (e) => {
  e.preventDefault();
  sendTyped();
});

// The on-screen keyboard: the play screen fits the part of the screen that is
// still visible, so the input and Send stay in view (the picture shrinks, and
// the question and scores step aside while the keyboard is open).
const vv = window.visualViewport;
if (vv) {
  const fit = () => {
    const root = document.documentElement;
    root.style.setProperty('--vvh', `${Math.round(vv.height)}px`);
    root.classList.toggle('kb-open', vv.height < window.innerHeight - 120);
    if (document.activeElement === input) window.scrollTo(0, 0);
  };
  vv.addEventListener('resize', fit);
  fit();
}

// --- Rendering --------------------------------------------------------------

function showPicture(pic) {
  const img = $('pic-img');
  if (img.dataset.id === pic.id) return;
  img.dataset.id = pic.id;
  img.classList.add('loading');
  img.onload = () => {
    img.classList.remove('loading');
    // The time runs from when the picture can be seen.
    if (party.view?.phase === 'round' && !party.isLocked()) roundShownAt = performance.now();
  };
  img.src = picUrl(pic.id);
}

function renderPlay() {
  const v = party.view;
  const r = v.round;
  const rv = v.reveal;
  const n = v.phase === 'round' ? r.n : rv.n;
  const pic = byId[v.phase === 'round' ? r.itemId : rv.itemId];
  if (!pic) return;
  $('round-label').textContent = `Picture ${n} of ${totalRounds(v.settings)}`;
  $('q-name').textContent = v.phase === 'reveal' ? `It's ${countryName(pic.iso2)}!` : 'Which country is this?';
  showPicture(pic);

  if (v.phase === 'round' && shownRound !== n) {
    shownRound = n;
    roundShownAt = performance.now();
    input.value = '';
    showSuggestions([]);
    hideToast();
    if (L.typesAnswer(v.settings.level) && !isTraining() && matchMedia('(pointer: fine)').matches) setTimeout(() => input.focus(), 0);
  }
  if (v.phase === 'reveal' && shownReveal !== n) {
    shownReveal = n;
    input.blur();
    const mine = rv.results.find((x) => x.id === party.me.id);
    if (party.mode === 'solo') soloLog.push({ iso2: pic.iso2, picked: mine?.iso2 ?? null, correct: !!mine?.correct });
  }
  renderBottom(pic);
}

/** Easy: the 4 countries. In the reveal the right one is green, a wrong pick red. */
function optionsGrid(reveal) {
  const v = party.view;
  const options = v.board?.options ?? [];
  const mine = reveal ? reveal.results.find((x) => x.id === party.me.id)?.iso2 : (party.myAnswer()?.iso2 ?? null);
  const locked = !!reveal || !party.canAnswer();
  return el(
    'div',
    { class: 'options' },
    options.map((iso2) => {
      let cls = 'opt';
      if (reveal && iso2 === reveal.iso2) cls += ' right';
      else if (reveal && iso2 === mine) cls += ' wrong';
      else if (!reveal && iso2 === mine) cls += ' picked';
      return el(
        'button',
        { class: cls, type: 'button', disabled: locked, onclick: () => submit(iso2) },
        reveal && iso2 === reveal.iso2 ? flag(iso2) : null,
        countryName(iso2),
      );
    }),
  );
}

function renderBottom(pic) {
  const v = party.view;
  const box = $('bottom-main');
  const form = $('type-form');
  const typing = L.typesAnswer(v.settings.level) && !isTraining();

  if (v.phase === 'round') {
    const r = v.round;
    const items = [];
    const answering = party.canAnswer() && !party.timeUp;
    form.hidden = !(typing && answering);
    if (isTraining()) {
      items.push(hint('Which country do you think it is?'));
      items.push(bigButton('💡 Show the answer', () => submit(null)));
    } else if (party.isLocked()) {
      if (!typing) items.push(optionsGrid(null));
      const locked = new Set([...r.locked, party.me.id]);
      const left = r.eligible.filter((id) => !locked.has(id) && party.isOnline(id)).length;
      const what = typing && party.myAnswer()?.iso2 ? `: ${countryName(party.myAnswer().iso2)}` : '';
      items.push(hint(left ? `👍 Answer sent${what}! Waiting for ${left} more…` : `👍 Answer sent${what}!`, 'ok'));
    } else if (party.timeUp) {
      items.push(hint("⏰ Time's up!"));
    } else if (!r.eligible.includes(party.me.id)) {
      items.push(hint('You play from the next picture.'));
    } else if (!typing) {
      items.push(optionsGrid(null));
    }
    if (party.mode === 'host' && party.isLocked()) {
      items.push(el('button', { class: 'btn btn-quiet', type: 'button', style: 'width:100%', onclick: () => party.endRoundNow() }, 'End round now'));
    }
    box.replaceChildren(...items);
    return;
  }

  // Reveal
  form.hidden = true;
  const rv = v.reveal;
  const c = byIso[pic.iso2];
  const mine = rv.results.find((x) => x.id === party.me.id);
  const items = [];
  if (party.mode === 'solo') {
    items.push(
      el(
        'p',
        { class: 'headline' },
        isTraining()
          ? `💡 It's ${c.name}!`
          : mine?.correct
            ? `✅ Right! It's ${c.name}.`
            : mine?.iso2
              ? `❌ Not ${countryName(mine.iso2)}. It's ${c.name}.`
              : `⏰ Time's up! It's ${c.name}.`,
      ),
    );
  } else {
    const right = rv.results.filter((x) => x.correct).map((x) => x.id);
    items.push(
      el(
        'p',
        { class: 'headline' },
        !right.length
          ? `Nobody got it. It's ${c.name}.`
          : right.length === rv.eligible.length
            ? '🎉 Everybody got it! +1 each'
            : mine?.correct
              ? '🎉 You got it! +1'
              : `${party.listNames(right)} got it! +1`,
      ),
    );
  }
  if (!typing && !isTraining()) items.push(optionsGrid(rv));
  items.push(
    el(
      'div',
      { class: 'answer-card' },
      flag(c.iso2),
      el('div', {}, el('div', { class: 'an' }, c.name), c.capital ? el('div', { class: 'cap' }, `Capital: ${c.capital}`) : null),
    ),
  );
  if (party.mode !== 'solo') items.push(resultsList(rv, v));

  if (party.mode === 'player') {
    items.push(hint('Waiting for the host…'));
  } else {
    const last = party.state.roundNo >= totalRounds(party.state.settings);
    const label = party.mode === 'solo' ? (last ? 'See your result' : 'Next picture') : last ? 'See the winner 🏆' : 'Next picture';
    items.push(bigButton(label, () => party.next()));
  }
  box.replaceChildren(...items);
  $('play-bottom').scrollTop = 0;
}

/** Hosted reveal: everyone's answer, right ones first (then the fastest). */
function resultsList(rv, v) {
  const answered = new Set(rv.results.filter((x) => x.iso2).map((x) => x.id));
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
  return el(
    'ol',
    { class: 'results' },
    rv.results
      .filter((x) => x.iso2)
      .sort((a, b) => b.correct - a.correct || (a.ms ?? 0) - (b.ms ?? 0))
      .map((x) =>
        row(
          x.id,
          x.correct ? 'win' : '',
          (x.correct ? '✓' : `✗ ${countryName(x.iso2)}`) + (L.isTimed(v.settings) && x.ms !== null ? ` · ${secs(x.ms)}` : ''),
          x.correct ? el('span', { class: 'plus' }, '+1') : null,
        ),
      ),
    (rv.eligible ?? []).filter((id) => !answered.has(id) && party.playerById(id)).map((id) => row(id, 'nopin', 'no answer')),
  );
}

party.start();
