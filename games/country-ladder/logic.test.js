// Run with: node --test games/country-ladder/
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, existsSync } from 'node:fs';
import {
  newGame, addPlayer, startRound, answer, endRound, endSoloCard, finishReveal, playAgain, publicState,
  cleanSettings, roundsFor, rightSlots, valueOf, keepsWrongCards, countryPool, REGION_IDS, LEVELS, ROUNDS,
} from './logic.js';

// Solo games keep a ladder per player; these tests use two players to check that.

const readJson = (path) => JSON.parse(readFileSync(new URL(path, import.meta.url)));
const { countries } = readJson('../../data/countries.json');
const byIso = Object.fromEntries(countries.map((c) => [c.iso2, c]));

function game(settings = {}) {
  const s = newGame({ kind: 'population', level: 'easy', region: 'world', timer: 0, solo: true, ...settings });
  addPlayer(s, { id: 'a', name: 'Ann', avatar: 0 });
  addPlayer(s, { id: 'b', name: 'Bo', avatar: 1 });
  return s;
}
const value = (s) => (iso) => valueOf(byIso[iso], s.settings.kind);
/** A right slot for the current card in a player's ladder, or a wrong one. */
function slotFor(s, id, right) {
  const { lo, hi } = rightSlots(s.board.ladders[id], s.round.itemId, value(s));
  if (right) return lo;
  return hi < s.board.ladders[id].length ? hi + 1 : lo - 1;
}

test('country data: every country has a population, an area and a flag', () => {
  for (const c of countries) {
    assert.ok(c.population > 0 && Number.isInteger(c.population), `${c.iso2} population`);
    assert.ok(c.populationYear >= 2024, `${c.iso2} population year`);
    assert.ok(c.areaKm2 > 0, `${c.iso2} area`);
    assert.ok(existsSync(new URL(`../../vendor/flags/4x3/${c.iso2.toLowerCase()}.svg`, import.meta.url)), `${c.iso2} flag`);
  }
  // A few well-known facts, so a broken source shows up here.
  const order = (kind, isos) => [...isos].sort((x, y) => valueOf(byIso[y], kind) - valueOf(byIso[x], kind));
  assert.deepEqual(order('area', ['US', 'RU', 'CA', 'CN', 'BR']), ['RU', 'CA', 'US', 'CN', 'BR']);
  assert.deepEqual(order('population', ['US', 'CN', 'IN', 'ID']), ['IN', 'CN', 'US', 'ID']);
  assert.equal(order('area', countries.map((c) => c.iso2)).at(-1), 'VA');
});

test('settings and pools', () => {
  assert.deepEqual(cleanSettings({ kind: 'x', level: 'y', region: 'mars', timer: 3, target: 9, solo: 1 }), {
    kind: 'population', level: 'easy', region: 'world', timer: 0, target: 3, solo: false,
  });
  assert.deepEqual(cleanSettings({ kind: 'area', level: 'hard', region: 'oceania', timer: 45, target: 5, solo: true }), {
    kind: 'area', level: 'hard', region: 'oceania', timer: 45, target: 5, solo: true,
  });
  assert.deepEqual(LEVELS.map(keepsWrongCards), [true, true, false]);
  for (const region of REGION_IDS) {
    for (const level of LEVELS) assert.ok(roundsFor(countries, { level, region }) >= 7, `${region} ${level}`);
  }
  assert.equal(roundsFor(countries, { level: 'easy', region: 'world' }), ROUNDS);
  assert.equal(roundsFor(countries, { level: 'easy', region: 'oceania' }), countryPool(countries, 'easy', 'oceania').length - 1);
});

test('right slots: between the lower and the higher country; equal values allow both sides', () => {
  const v = { A: 1, B: 5, C: 5, D: 9 };
  assert.deepEqual(rightSlots(['A', 'B', 'D'], 'C', (x) => v[x]), { lo: 1, hi: 2 });
  assert.deepEqual(rightSlots(['B', 'D'], 'A', (x) => v[x]), { lo: 0, hi: 0 });
  assert.deepEqual(rightSlots(['A', 'B'], 'D', (x) => v[x]), { lo: 2, hi: 2 });
});

test('a game: everyone starts with the same card, right = 1 point and the card stays', () => {
  const s = game();
  startRound(s, countries, 0);
  const start = s.board.start;
  assert.deepEqual(s.board.ladders, { a: [start], b: [start] });
  assert.notEqual(s.round.itemId, start);
  const card = s.round.itemId;
  assert.equal(answer(s, 'a', 1, slotFor(s, 'a', true)), true);
  assert.equal(answer(s, 'b', 1, slotFor(s, 'b', false)), true);
  assert.equal(answer(s, 'b', 1, 0), false); // only the first answer counts
  assert.equal(JSON.stringify(publicState(s, 0).round).includes('slot'), false); // answers stay hidden
  endRound(s, countries);
  assert.deepEqual(s.players.map((p) => p.score), [1, 0]);
  const [ra, rb] = s.reveal.results;
  assert.equal(ra.correct, true);
  assert.equal(rb.correct, false);
  assert.equal(rb.kept, true); // Easy: moved to its right place
  for (const id of ['a', 'b']) {
    const ladder = s.board.ladders[id];
    assert.equal(ladder.length, 2);
    assert.ok(value(s)(ladder[0]) <= value(s)(ladder[1]), 'sorted');
    assert.equal(ladder.indexOf(card), s.reveal.results.find((r) => r.id === id).at);
  }
  assert.ok(publicState(s, 0).board.ladders.a, 'ladders are public');
});

test('Hard: a wrong card is removed; no answer counts as wrong', () => {
  const s = game({ level: 'hard', kind: 'area' });
  startRound(s, countries, 0);
  answer(s, 'a', 1, slotFor(s, 'a', false));
  endRound(s, countries);
  assert.deepEqual(s.reveal.results.map((r) => [r.id, r.correct, r.kept, r.slot]), [
    ['a', false, false, s.reveal.results[0].slot],
    ['b', false, false, null],
  ]);
  assert.deepEqual(s.board.ladders, { a: [s.board.start], b: [s.board.start] });
});

test('after the last card the most points win, ties share; play again starts new ladders', () => {
  const s = game({ level: 'medium', region: 'europe' });
  const plan = [['a'], ['b'], ['a', 'b']];
  for (const right of plan) {
    if (s.roundNo) assert.equal(finishReveal(s), 'reveal');
    startRound(s, countries, 0);
    for (const id of ['a', 'b']) answer(s, id, s.round.n, slotFor(s, id, right.includes(id)));
    endSoloCard(s, byIso, plan.length);
  }
  assert.deepEqual(s.winners, ['a', 'b']);
  assert.equal(s.reveal.last, true);
  assert.equal(finishReveal(s), 'over');
  assert.equal(s.board.ladders.a.length, 4);
  const used = new Set(s.used);
  playAgain(s);
  startRound(s, countries, 0);
  assert.deepEqual(Object.values(s.board.ladders).map((l) => l.length), [1, 1]);
  assert.ok(!used.has(s.board.start) && !used.has(s.round.itemId), 'no repeats in the room');
});

test('a player who joins late gets a ladder with the start card', () => {
  const s = game();
  startRound(s, countries, 0);
  answer(s, 'a', 1, 0);
  endRound(s, countries);
  finishReveal(s);
  addPlayer(s, { id: 'c', name: 'Cy', avatar: 2 });
  startRound(s, countries, 0);
  assert.deepEqual(s.board.ladders.c, [s.board.start]);
  assert.ok(s.round.eligible.includes('c'));
});

// --- Hosted: turns on one shared ladder ---------------------------------------

function hosted(n = 3, settings = {}) {
  const s = newGame({ kind: 'population', level: 'medium', region: 'world', timer: 0, target: 2, ...settings });
  for (let i = 0; i < n; i++) addPlayer(s, { id: 'abc'[i], name: `P${i}`, avatar: i });
  return s;
}
/** Plays the current turn: the player whose turn it is places right or wrong. */
function turn(s, right) {
  startRound(s, countries, 0);
  const id = s.board.turn;
  assert.deepEqual(s.round.eligible, [id], 'only the player whose turn it is');
  const { lo, hi } = rightSlots(s.board.ladder, s.round.itemId, value(s));
  const slot = right ? lo : hi < s.board.ladder.length ? hi + 1 : lo - 1;
  assert.equal(answer(s, id, s.round.n, slot), true);
  endRound(s, countries);
  return id;
}

test('hosted: players take turns on one ladder; a right card stays for the next player', () => {
  const s = hosted();
  startRound(s, countries, 0);
  assert.equal(s.board.round, 1);
  assert.deepEqual(s.board.order, ['a', 'b', 'c']);
  assert.equal(s.board.ladder.length, 1);
  const card = s.round.itemId;
  assert.equal(answer(s, 'b', 1, 0), false, 'not your turn');
  const { lo } = rightSlots(s.board.ladder, card, value(s));
  answer(s, 'a', 1, lo);
  endRound(s, countries);
  assert.deepEqual(s.reveal.results.map((r) => [r.id, r.correct, r.kept]), [['a', true, true]]);
  assert.ok(s.board.ladder.includes(card));
  assert.equal(s.board.turn, 'b');
  finishReveal(s);
  assert.equal(turn(s, true), 'b');
  finishReveal(s);
  assert.equal(turn(s, true), 'c');
  finishReveal(s);
  assert.equal(s.board.turn, 'a', 'after the last player, the first again');
  assert.equal(s.board.ladder.length, 4);
  const l = s.board.ladder.map(value(s));
  assert.ok(l.every((v, i) => i === 0 || l[i - 1] <= v), 'sorted');
});

test('hosted: wrong = out and the card is thrown away; the last one left gets the point', () => {
  const s = hosted();
  turn(s, true); // a
  finishReveal(s);
  const before = [...s.board.ladder];
  turn(s, false); // b is out
  assert.deepEqual(s.board.ladder, before, 'the wrong card is not on the board');
  assert.deepEqual(s.board.alive, ['a', 'c']);
  assert.deepEqual(s.board.out, ['b']);
  assert.equal(s.board.turn, 'c');
  assert.equal(s.reveal.roundOver, false);
  finishReveal(s);
  turn(s, true); // c
  finishReveal(s);
  turn(s, false); // a is out: c wins the round
  assert.equal(s.reveal.roundOver, true);
  assert.deepEqual(s.reveal.roundWinners, ['c']);
  assert.deepEqual(s.players.map((p) => p.score), [0, 0, 1]);
  assert.equal(finishReveal(s), 'reveal', 'not over yet (first to 2)');

  // Round 2: player 2 starts, everyone is back in, a new ladder.
  startRound(s, countries, 0);
  assert.equal(s.board.round, 2);
  assert.deepEqual(s.board.order, ['b', 'c', 'a']);
  assert.deepEqual(s.board.alive, ['b', 'c', 'a']);
  assert.equal(s.board.ladder.length, 1);
  assert.deepEqual(s.round.eligible, ['b']);
});

test('hosted: no answer in time = out; first to the target wins; play again restarts', () => {
  const s = hosted(2);
  startRound(s, countries, 0);
  endRound(s, countries); // a did not answer
  assert.deepEqual(s.reveal.results.map((r) => [r.id, r.slot, r.correct]), [['a', null, false]]);
  assert.deepEqual(s.reveal.roundWinners, ['b']);
  finishReveal(s);
  turn(s, false); // round 2: b starts and fails, a wins
  assert.equal(s.board.round, 2);
  finishReveal(s);
  turn(s, true); // round 3: a starts
  finishReveal(s);
  turn(s, false); // b out: b has 1, a has 1 … a wins round 3
  assert.deepEqual(s.players.map((p) => p.score), [2, 1]);
  assert.deepEqual(s.winners, ['a']);
  assert.equal(s.reveal.last, true);
  assert.equal(finishReveal(s), 'over');
  playAgain(s);
  startRound(s, countries, 0);
  assert.equal(s.board.round, 1);
  assert.deepEqual(s.board.order, ['a', 'b']);
});

test('hosted: when the cards run out, everyone still in gets the point', () => {
  const s = hosted(2, { level: 'easy', region: 'oceania' });
  const deck = countryPool(countries, 'easy', 'oceania').length;
  for (let i = 1; i < deck; i++) {
    turn(s, true);
    if (i < deck - 1) {
      assert.equal(s.reveal.roundOver, false);
      finishReveal(s);
    }
  }
  assert.equal(s.board.ladder.length, deck);
  assert.equal(s.reveal.roundOver, true);
  assert.equal(s.reveal.outOfCards, true);
  assert.deepEqual(s.reveal.roundWinners, ['a', 'b']);
  assert.deepEqual(s.players.map((p) => p.score), [1, 1]);
});

test('hosted: a player who joins during a round plays from the next round', () => {
  const s = hosted(2);
  turn(s, true);
  finishReveal(s);
  addPlayer(s, { id: 'c', name: 'Cy', avatar: 2 });
  turn(s, false); // b out, a wins round 1
  finishReveal(s);
  startRound(s, countries, 0);
  assert.deepEqual(s.board.order, ['b', 'c', 'a']);
});
