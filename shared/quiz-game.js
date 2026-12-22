// The play screen of the "which country is it?" quizzes (Picture Quiz, Flag
// Quiz): something is shown (the game draws it), every player names the
// country by picking an option or typing (suggestions while typing, small
// typos are fine). Alone (normal, time trial or training), or hosted with
// everyone on their own phone. Rules: shared/quiz.js and the game's logic.js.
// Needs the page layout of games/picture-quiz/index.html.

import { createParty } from './party.js';
import { $, el, load, store, toast, hideToast, segField, hint, bigButton } from './dom.js';
import { getBest, saveBest } from './score.js';
import * as Q from './quiz.js';

/** 4.2 s */
const secs = (ms) => `${(ms / 1000).toFixed(1)} s`;

/** A country's flag (small), e.g. in the answer card and the results. */
export const flagImg = (iso2, cls = 'flag') =>
  el('img', { class: cls, src: new URL(`../vendor/flags/4x3/${iso2.toLowerCase()}.svg`, import.meta.url).href, alt: '', draggable: 'false' });

const withNote = (field, note) => {
  if (note) field.append(el('p', { class: 'muted small field-note' }, note));
  return field;
};

/** Level: Easy, Medium, Hard, with a note on what each means. */
export const levelField = (value, onPick, enabled, note) =>
  withNote(segField('Level', [['easy', 'Easy'], ['medium', 'Medium'], ['hard', 'Hard']], value, onPick, enabled), note);

export const timerField = (value, onPick, enabled) =>
  withNote(
    segField('Timer', Q.TIMERS.map((t) => [t, t ? `${t} s` : 'Off']), value, onPick, enabled),
    value ? 'Everyone’s time counts: the fastest wins a tie.' : '',
  );

/** Solo: normal, time trial or training. noun: "picture", "flag". */
export const modeField = (value, onPick, noun) =>
  withNote(
    segField('Mode', [['normal', 'Normal'], ['trial', '⚡ Time trial'], ['training', '🎓 Training']], value, onPick),
    {
      normal: '',
      trial: `${Q.TRIAL_SECONDS} seconds for each ${noun}!`,
      training: `Look at every ${noun}, then tap to see the answer. No score.`,
    }[value],
  );

/**
 * cfg: {
 *   game, key, title, noun ('picture'), icon ('🖼️'), question ('Which country is this?'), ready (Promise),
 *   countries: () => country list,
 *   rules: { newGame, cleanSettings, rounds(settings), typesAnswer(settings), startRound(state, now), endRound(state) },
 *   hostFields({ settings, set, enabled }) and soloFields(settings, set): settings fields,
 *   bestKey(settings): highscore key (not called in training),
 *   itemIso(itemId): the country asked,
 *   showQuestion(itemId, reveal, onVisible): draws the question in #pic (reveal: the full answer may be shown),
 *   rightNote?(answerIso2, rightIso2, settings): extra text when a right answer was another country,
 * }
 */
export function createQuizGame(cfg) {
  const { rules, noun } = cfg;
  const SOLO_KEY = `${cfg.key}.solo`; // solo settings
  let byIso = {};
  cfg.ready.then(() => (byIso = Object.fromEntries(cfg.countries().map((c) => [c.iso2, c]))));
  const countryName = (iso2) => (iso2 ? (byIso[iso2]?.name ?? iso2) : null);
  const total = (settings) => rules.rounds(settings);
  const isTraining = () => party.mode === 'solo' && party.view?.settings.mode === 'training';
  const Noun = noun[0].toUpperCase() + noun.slice(1);

  let shownRound = null;
  let shownReveal = null;
  let roundShownAt = 0; // performance.now() when this round's question appeared here
  let soloLog = []; // [{ iso2, picked, correct }]

  // Hosted games are always "normal" (time trial and training are solo only).
  const hostSettings = (s) => rules.cleanSettings({ ...s, mode: 'normal' });

  const party = createParty({
    game: cfg.game,
    key: cfg.key,
    title: cfg.title,
    ready: cfg.ready,
    newGame: rules.newGame,
    startRound: rules.startRound,
    endRound: rules.endRound,
    validAnswer: Q.validAnswer,
    loadSettings: hostSettings,
    fixSettings: (s) => Object.assign(s, hostSettings(s)),
    settingsFields: cfg.hostFields,
    openSolo,
    soloDone: (state) => state.roundNo >= total(state.settings),
    onSoloDone: showSoloResult,
    soloChip: () => (isTraining() ? `👀 ${soloLog.length} seen` : `✓ ${soloLog.filter((x) => x.correct).length} right`),
    renderPlay,
    onNewGame: () => {
      shownRound = shownReveal = null;
    },
    overSubtitle: (v) => `${total(v.settings)} ${noun}s · most right answers wins` + (Q.isTimed(v.settings) ? ', fastest on a tie' : ''),
    scoreText: (p) => (Q.isTimed(party.view.settings) ? `${p.score} · ${secs(p.timeMs ?? 0)}` : String(p.score)),
    compare: (a, b) => Q.compareFn(party.view.settings)(a, b),
  });

  // --- Solo game --------------------------------------------------------------

  const soloSettings = () => rules.cleanSettings({ ...load(SOLO_KEY, {}), timer: 0 });
  function bestText(s, n) {
    const best = s.mode === 'training' ? null : getBest(cfg.bestKey(s));
    return best === null ? '' : `Your best here: ${best} of ${n}`;
  }

  let loaded = false;
  cfg.ready.then(() => {
    loaded = true;
    if (party.currentScreen === 'solo') openSolo(); // the counts need the data
  });

  function openSolo() {
    const s = soloSettings();
    const set = (key) => (val) => {
      store(SOLO_KEY, rules.cleanSettings({ ...s, [key]: val }));
      openSolo();
    };
    $('solo-settings').replaceChildren(...cfg.soloFields(s, set));
    const n = total(s);
    $('solo-lead').textContent = !loaded
      ? 'Loading…'
      : s.mode === 'training'
        ? `${n} ${noun}s. Can you tell the country before you look?`
        : s.mode === 'trial'
          ? `${n} ${noun}s, ${Q.TRIAL_SECONDS} seconds each. Be quick!`
          : `${n} ${noun}s. How many can you guess?`;
    $('solo-best').textContent = loaded ? bestText(s, n) : '';
    $('btn-solo-start').disabled = !loaded;
    party.show('solo');
  }

  function startSolo() {
    soloLog = [];
    const s = soloSettings();
    party.startSolo(s, { timer: s.mode === 'trial' ? Q.TRIAL_SECONDS : 0 });
  }
  $('btn-solo-start').addEventListener('click', startSolo);

  function showSoloResult() {
    const settings = party.state.settings;
    const n = total(settings);
    const row = (x, cls, extra) => el('li', { class: cls }, el('span', { class: 'nm' }, flagImg(x.iso2), countryName(x.iso2)), extra);
    if (settings.mode === 'training') {
      $('over-hero').textContent = '🎓';
      $('over-title').textContent = `${soloLog.length} ${noun}s`;
      $('over-sub').textContent = 'You have seen them all! Try a normal game now.';
      $('over-list').replaceChildren(...soloLog.map((x) => row(x, '')));
    } else {
      const score = soloLog.filter((x) => x.correct).length;
      const isBest = saveBest(cfg.bestKey(settings), score);
      $('over-hero').textContent = score === n ? '🏆' : isBest ? '🌟' : cfg.icon;
      $('over-title').textContent = `${score} of ${n}`;
      $('over-sub').textContent = isBest ? 'New best!' : score === n ? 'All of them! Amazing!' : bestText(settings, n);
      $('over-list').replaceChildren(
        ...soloLog.map((x) =>
          row(
            x,
            x.correct ? 'right' : 'wrong',
            el('span', { class: 'score' }, x.correct ? '✓' : x.picked ? `✗ ${countryName(x.picked)}` : '✗ no answer'),
          ),
        ),
      );
    }
    $('over-actions').replaceChildren(bigButton('Play again', startSolo), bigButton('Change settings', () => party.showMenu(), 'btn-secondary'));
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
    const found = Q.matchCountries(text, cfg.countries());
    if (found.length === 1) return submit(found[0].iso2);
    const choices = found.length ? found : Q.suggestCountries(text, cfg.countries());
    if (choices.length) showSuggestions(choices, 'Which one?');
    else toast("That's not a country I know. Check the spelling!", 2500);
  }

  function showSuggestions(list = Q.suggestCountries(input.value, cfg.countries()), label = '') {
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
    const found = Q.matchCountries(input.value, cfg.countries());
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

  // The on-screen keyboard: the play screen fits the part of the screen that
  // is still visible, so the input and Send stay in view (the question
  // shrinks, and the title and scores step aside while the keyboard is open).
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

  /** The time runs from when the question can be seen. */
  const onVisible = () => {
    if (party.view?.phase === 'round' && !party.isLocked()) roundShownAt = performance.now();
  };

  function renderPlay() {
    const v = party.view;
    const r = v.round;
    const rv = v.reveal;
    const n = v.phase === 'round' ? r.n : rv.n;
    const itemId = v.phase === 'round' ? r.itemId : rv.itemId;
    const iso2 = cfg.itemIso(itemId);
    if (!iso2) return;
    $('round-label').textContent = `${Noun} ${n} of ${total(v.settings)}`;
    $('q-name').textContent = v.phase === 'reveal' ? `It's ${countryName(iso2)}!` : (cfg.question ?? 'Which country is this?');
    cfg.showQuestion(itemId, v.phase === 'reveal', onVisible);

    if (v.phase === 'round' && shownRound !== n) {
      shownRound = n;
      roundShownAt = performance.now();
      input.value = '';
      showSuggestions([]);
      hideToast();
      if (rules.typesAnswer(v.settings) && !isTraining() && matchMedia('(pointer: fine)').matches) setTimeout(() => input.focus(), 0);
    }
    if (v.phase === 'reveal' && shownReveal !== n) {
      shownReveal = n;
      input.blur();
      const mine = rv.results.find((x) => x.id === party.me.id);
      if (party.mode === 'solo') soloLog.push({ iso2, picked: mine?.iso2 ?? null, correct: !!mine?.correct });
    }
    renderBottom(iso2);
  }

  /** The options. In the reveal the right one is green, a wrong pick red. */
  function optionsGrid(reveal) {
    const options = party.view.board?.options ?? [];
    const mine = reveal ? reveal.results.find((x) => x.id === party.me.id)?.iso2 : (party.myAnswer()?.iso2 ?? null);
    const locked = !!reveal || !party.canAnswer();
    return el(
      'div',
      { class: `options n${options.length}` },
      options.map((iso2) => {
        let cls = 'opt';
        if (reveal && iso2 === reveal.iso2) cls += ' right';
        else if (reveal && iso2 === mine) cls += ' wrong';
        else if (!reveal && iso2 === mine) cls += ' picked';
        return el(
          'button',
          { class: cls, type: 'button', disabled: locked, onclick: () => submit(iso2) },
          reveal && iso2 === reveal.iso2 ? flagImg(iso2) : null,
          countryName(iso2),
        );
      }),
    );
  }

  function renderBottom(iso2) {
    const v = party.view;
    const box = $('bottom-main');
    const form = $('type-form');
    const typing = rules.typesAnswer(v.settings) && !isTraining();

    if (v.phase === 'round') {
      const r = v.round;
      const items = [];
      form.hidden = !(typing && party.canAnswer() && !party.timeUp);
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
        items.push(hint(`You play from the next ${noun}.`));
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
    const c = byIso[iso2];
    const mine = rv.results.find((x) => x.id === party.me.id);
    const items = [];
    let headline;
    if (party.mode === 'solo') {
      headline = isTraining()
        ? `💡 It's ${c.name}!`
        : mine?.correct
          ? `✅ Right! It's ${c.name}.`
          : mine?.iso2
            ? `❌ Not ${countryName(mine.iso2)}. It's ${c.name}.`
            : `⏰ Time's up! It's ${c.name}.`;
    } else {
      const right = rv.results.filter((x) => x.correct).map((x) => x.id);
      headline = !right.length
        ? `Nobody got it. It's ${c.name}.`
        : right.length === rv.eligible.length
          ? '🎉 Everybody got it! +1 each'
          : mine?.correct
            ? '🎉 You got it! +1'
            : `${party.listNames(right)} got it! +1`;
    }
    items.push(el('p', { class: 'headline' }, headline));
    const note = mine?.correct && mine.iso2 !== iso2 ? cfg.rightNote?.(mine.iso2, iso2, v.settings) : null;
    if (note) items.push(el('p', { class: 'muted small reveal-note' }, note));
    if (!typing && !isTraining()) items.push(optionsGrid(rv));
    items.push(
      el(
        'div',
        { class: 'answer-card' },
        flagImg(c.iso2),
        el('div', {}, el('div', { class: 'an' }, c.name), c.capital ? el('div', { class: 'cap' }, `Capital: ${c.capital}`) : null),
      ),
    );
    if (party.mode !== 'solo') items.push(resultsList(rv, v));

    if (party.mode === 'player') {
      items.push(hint('Waiting for the host…'));
    } else {
      const last = party.state.roundNo >= total(party.state.settings);
      const label = party.mode === 'solo' ? (last ? 'See your result' : `Next ${noun}`) : last ? 'See the winner 🏆' : `Next ${noun}`;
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
            (x.correct ? (x.iso2 === rv.iso2 ? '✓' : `✓ ${countryName(x.iso2)}`) : `✗ ${countryName(x.iso2)}`) +
              (Q.isTimed(v.settings) && x.ms !== null ? ` · ${secs(x.ms)}` : ''),
            x.correct ? el('span', { class: 'plus' }, '+1') : null,
          ),
        ),
      (rv.eligible ?? []).filter((id) => !answered.has(id) && party.playerById(id)).map((id) => row(id, 'nopin', 'no answer')),
    );
  }

  return party;
}
