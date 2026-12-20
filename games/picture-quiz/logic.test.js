// Run with: node --test games/picture-quiz/
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, existsSync, statSync } from 'node:fs';
import {
  newGame, addPlayer, startRound, answer, endRound, finishReveal, playAgain, publicState,
  picturePool, roundsFor, cleanSettings, typesAnswer, optionsFor, validAnswer, compareFn,
  matchCountries, suggestCountries, ROUNDS, OPTIONS,
} from './logic.js';

const readJson = (path) => JSON.parse(readFileSync(new URL(path, import.meta.url)));
const { countries } = readJson('../../data/countries.json');
const { pictures } = readJson('../../data/pictures.json');
const byIso = Object.fromEntries(countries.map((c) => [c.iso2, c]));
const byId = Object.fromEntries(pictures.map((p) => [p.id, p]));

function game(settings = { level: 'easy', timer: 0 }) {
  const s = newGame(settings);
  addPlayer(s, { id: 'a', name: 'Ann', avatar: 0 });
  addPlayer(s, { id: 'b', name: 'Bo', avatar: 1 });
  return s;
}

/** right: ids that name the right country; everyone else names another one. */
function playRound(s, right, total = ROUNDS, ms = {}) {
  startRound(s, pictures, countries, 0);
  const pic = byId[s.round.itemId];
  const wrong = pic.iso2 === 'SE' ? 'NO' : 'SE';
  for (const p of s.players) answer(s, p.id, s.round.n, right.includes(p.id) ? pic.iso2 : wrong, ms[p.id]);
  endRound(s, pic, total);
}

test('pictures: neutral ids, a known country each, small WebP files', () => {
  assert.equal(pictures.length, 123);
  const seen = new Set();
  for (const p of pictures) {
    assert.match(p.id, /^img-\d{3}$/);
    assert.ok(byIso[p.iso2], `${p.id}: ${p.iso2}`);
    assert.ok(['easy', 'medium', 'hard'].includes(p.level), p.id);
    assert.ok(!seen.has(p.iso2), `one picture per country (${p.iso2})`);
    seen.add(p.iso2);
    const file = new URL(`../../data/pictures/${p.id}.webp`, import.meta.url);
    assert.ok(existsSync(file), `${p.id}.webp`);
    assert.ok(statSync(file).size < 150 * 1024, `${p.id}.webp under 150 KB`);
  }
});

test('levels: Easy picks from 4, Medium from 6, Hard types; Medium and Hard have all pictures', () => {
  assert.equal(typesAnswer({ level: 'easy' }), false);
  assert.equal(typesAnswer({ level: 'medium' }), false);
  assert.equal(typesAnswer({ level: 'hard' }), true);
  assert.equal(picturePool(pictures, 'hard').length, 123);
  assert.equal(picturePool(pictures, 'medium').length, 123);
  assert.equal(picturePool(pictures, 'easy').length, 84);
  assert.ok(picturePool(pictures, 'easy').every((p) => p.level !== 'hard'));
  assert.equal(roundsFor(pictures, { level: 'easy', mode: 'normal' }), ROUNDS);
  assert.equal(roundsFor(pictures, { level: 'hard', mode: 'training' }), 123);
  assert.deepEqual(cleanSettings({ level: 'x', timer: 7, mode: 'y' }), { level: 'easy', timer: 0, mode: 'normal' });
});

test('options: the answer and others from the same continent, all different (Easy 4, Medium 6)', async () => {
  for (const level of ['easy', 'medium']) {
    for (const p of pictures) {
      const opts = optionsFor(p.iso2, countries, level);
      assert.equal(opts.length, OPTIONS[level], `${level} ${p.iso2}`);
      assert.equal(new Set(opts).size, OPTIONS[level]);
      assert.ok(opts.includes(p.iso2));
      for (const o of opts) assert.equal(byIso[o].continent, byIso[p.iso2].continent, `${o} next to ${p.iso2}`);
    }
  }
  // As well-known as the answer: no small country alone among big ones.
  const { EASY } = await import('../../shared/country-pool.js');
  assert.ok(optionsFor('ME', countries, 'medium').every((o) => !EASY.has(o)), 'Montenegro among small countries');
  assert.ok(optionsFor('CA', countries, 'medium').every((o) => EASY.has(o)), 'Canada among big countries');
  const s = game();
  startRound(s, pictures, countries, 0);
  assert.equal(publicState(s, 0).board.options.length, 4); // everyone sees the same options
  const m = game({ level: 'medium' });
  startRound(m, pictures, countries, 0);
  assert.equal(m.board.options.length, 6);
  const h = game({ level: 'hard' });
  startRound(h, pictures, countries, 0);
  assert.equal(h.board.options, null);
});

test('typed names: case, accents, aliases and small typos', () => {
  const one = (text) => matchCountries(text, countries).map((c) => c.iso2);
  assert.deepEqual(one('sweden'), ['SE']);
  assert.deepEqual(one('  SWEDEN! '), ['SE']);
  assert.deepEqual(one('Sewden'), ['SE']); // swapped letters
  assert.deepEqual(one('cote divoire'), ['CI']);
  assert.deepEqual(one('Ivory Coast'), ['CI']);
  assert.deepEqual(one('the netherlands'), ['NL']);
  assert.deepEqual(one('Holland'), ['NL']);
  assert.deepEqual(one('UK'), ['GB']);
  assert.deepEqual(one('Brasil'), ['BR']);
  assert.deepEqual(one('Kazakstan'), ['KZ']);
  assert.deepEqual(one('Phillipines'), ['PH']);
  assert.deepEqual(one('Austria'), ['AT']); // an exact name wins over a typo of another
  assert.deepEqual(one('niger'), ['NE']);
  assert.deepEqual(one('Peru'), ['PE']);
  assert.deepEqual(one('Pery'), ['PE']); // 1 typo in a short name
  assert.deepEqual(one('Pqrw'), []); // 2 typos in a short name: no
  assert.deepEqual(one('Cnaadaa'), []);
  assert.deepEqual(one('xyz'), []);
  assert.deepEqual(one('UA'), []); // abbreviations must be exact
  assert.deepEqual(one('Irak').sort(), ['IQ', 'IR']); // just as close to both: ask
  assert.deepEqual(one('Congo'), []); // DR Congo or Republic of the Congo: ask
  assert.deepEqual(
    suggestCountries('congo', countries).map((c) => c.iso2),
    ['CD', 'CG'],
  );
  assert.deepEqual(suggestCountries('swe', countries).map((c) => c.iso2), ['SE']);
  assert.deepEqual(suggestCountries('s', countries), []);
});

test('hosted: a point for every right answer, most points win', () => {
  const s = game();
  playRound(s, ['a', 'b']);
  assert.deepEqual(s.players.map((p) => p.score), [1, 1]);
  assert.equal(s.reveal.results.length, 2);
  for (let i = 1; i < ROUNDS; i++) {
    assert.equal(finishReveal(s), 'reveal');
    playRound(s, ['a']);
  }
  assert.deepEqual(s.players.map((p) => p.score), [10, 1]);
  assert.deepEqual(s.winners, ['a']);
  assert.equal(finishReveal(s), 'over');
  assert.equal(new Set(s.used).size, ROUNDS); // no picture twice
  playAgain(s);
  assert.equal(s.phase, 'lobby');
  playRound(s, ['b']);
  assert.ok(!s.used.slice(0, ROUNDS).includes(s.reveal.itemId), 'a new picture in the next game');
});

test('hosted with a timer: the fastest total time breaks a tie', () => {
  const s = game({ level: 'hard', timer: 10 });
  for (let i = 0; i < ROUNDS; i++) {
    if (i) finishReveal(s);
    playRound(s, ['a', 'b'], ROUNDS, { a: 3000, b: 2000 });
  }
  assert.deepEqual(s.winners, ['b']);
  assert.equal(s.players[1].timeMs, 20000);
  const order = [...s.players].sort(compareFn(s.settings)).map((p) => p.id);
  assert.deepEqual(order, ['b', 'a']);
});

test('answers: only countries (or no guess), the first one counts', () => {
  assert.ok(validAnswer({ iso2: 'SE', ms: 10 }));
  assert.ok(validAnswer({ iso2: null }));
  assert.ok(!validAnswer({ iso2: 'Sweden' }));
  assert.ok(!validAnswer({ iso2: 'SE', ms: -1 }));
  const s = game();
  startRound(s, pictures, countries, 0);
  assert.ok(answer(s, 'a', s.round.n, 'SE', 100));
  assert.ok(!answer(s, 'a', s.round.n, 'NO', 200));
  assert.equal(s.round.answers.a.iso2, 'SE');
});
