// Run with: node --test games/closest-wins/
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import {
  newGame, addPlayer, startRound, placePin, waitingFor, timeIsUp, endRound,
  finishReveal, playAgain, publicState, placePool, GRACE_MS, KINDS, LEVELS,
  regionsFor, cleanSettings, showsCountry,
} from './logic.js';
import { REGIONS } from '../../shared/map.js';

const readJson = (path) => JSON.parse(readFileSync(new URL(path, import.meta.url)));
const { cities } = readJson('../../data/cities.json');
const { peaks } = readJson('../../data/peaks.json');
const data = { cities, peaks };
const byId = Object.fromEntries([...cities, ...peaks].map((c) => [c.id, c]));

function game(settings = { target: 3, timer: 20, level: 'easy' }) {
  const s = newGame(settings);
  addPlayer(s, { id: 'a', name: 'Ann', avatar: 0 });
  addPlayer(s, { id: 'b', name: 'Bo', avatar: 1 });
  return s;
}

function playRound(s, pins) {
  startRound(s, data, 0);
  const place = byId[s.round.itemId];
  for (const [id, offset] of Object.entries(pins)) placePin(s, id, s.round.n, place.lat + offset, place.lon);
  endRound(s, place);
}

test('place data is valid and every place is inside its map', () => {
  const ids = new Set();
  for (const c of [...cities, ...peaks]) {
    assert.ok(!ids.has(c.id), `duplicate ${c.id}`);
    ids.add(c.id);
    assert.match(c.iso2, /^[A-Z]{2}$/);
    if (c.iso2b) assert.match(c.iso2b, /^[A-Z]{2}$/);
    assert.ok(c.level === 'easy' || c.level === 'hard');
    const [[w, s], [e, n]] = REGIONS[c.region].bounds;
    const inLon = (c.lon >= w && c.lon <= e) || (c.lon + 360 >= w && c.lon + 360 <= e);
    assert.ok(inLon && c.lat >= s && c.lat <= n, `${c.id} outside the ${c.region} map`);
  }
  for (const p of peaks) assert.ok(Number.isInteger(p.m) && p.m > 0 && p.m < 8850, p.id);
});

test('every map has a pool for every kind and level', () => {
  for (const kind of KINDS) {
    for (const region of regionsFor(kind)) {
      assert.ok(REGIONS[region], `map region ${region}`);
      const easy = placePool(data[kind], 'easy', region);
      const medium = placePool(data[kind], 'medium', region);
      const hard = placePool(data[kind], 'hard', region);
      assert.ok(easy.length >= 10, `${kind} ${region} easy has ${easy.length}`);
      assert.ok(hard.length > easy.length);
      assert.deepEqual(medium, hard); // Medium: all places, like Hard
      assert.ok(easy.every((c) => c.level === 'easy'));
      if (region !== 'world') assert.ok(hard.every((c) => c.region === region));
    }
  }
  // World asks the continents' places, not the small Swedish towns.
  const world = placePool(cities, 'hard', 'world');
  assert.equal(world.length, cities.filter((c) => c.region !== 'sweden').length);
  assert.equal(placePool(peaks, 'hard', 'world').length, peaks.length);
});

test('levels: the country is hidden only on Hard', () => {
  assert.deepEqual(LEVELS, ['easy', 'medium', 'hard']);
  assert.deepEqual(LEVELS.map(showsCountry), [true, true, false]);
});

test('settings are cleaned: no peaks on the Sweden map, defaults for junk', () => {
  assert.equal(cleanSettings({ kind: 'peaks', region: 'sweden' }).region, 'europe');
  assert.equal(cleanSettings({ kind: 'cities', region: 'sweden' }).region, 'sweden');
  assert.deepEqual(cleanSettings({ level: 'expert', kind: 'rivers', target: 4 }), newGame().settings);
  assert.ok(!regionsFor('peaks').includes('sweden'));
});

test('the Sweden map asks Swedish towns, each with its province', () => {
  const hard = placePool(cities, 'hard', 'sweden');
  assert.ok(hard.length >= 50);
  assert.ok(hard.every((c) => c.iso2 === 'SE' && c.area));
  assert.ok(placePool(cities, 'easy', 'sweden').some((c) => c.name === 'Stockholm'));
});

test('peaks are asked when the host picks peaks', () => {
  const s = game({ target: 3, timer: 0, level: 'medium', region: 'asia', kind: 'peaks' });
  startRound(s, data, 0);
  const peak = byId[s.round.itemId];
  assert.ok(peak.id.startsWith('pk-'));
  assert.equal(peak.region, 'asia');
});

test('players get unique names and colours, rejoin keeps score', () => {
  const s = game();
  addPlayer(s, { id: 'c', name: '  ann ', avatar: 2 });
  assert.equal(s.players[2].name, 'ann 2');
  assert.deepEqual(s.players.map((p) => p.color), [0, 1, 2]);
  s.players[0].score = 2;
  addPlayer(s, { id: 'a', name: 'Annie', avatar: 5 });
  assert.equal(s.players.length, 3);
  assert.equal(s.players[0].score, 2);
  assert.equal(s.players[0].name, 'Annie');
});

test('closest player gets the point, exact tie gives both', () => {
  const s = game();
  playRound(s, { a: 0.1, b: 1 });
  assert.deepEqual(s.reveal.winners, ['a']);
  assert.deepEqual(s.players.map((p) => p.score), [1, 0]);
  finishReveal(s);
  playRound(s, { a: 0.5, b: -0.5 });
  assert.equal(s.reveal.winners.length, 2);
  assert.deepEqual(s.players.map((p) => p.score), [2, 1]);
});

test('only first pin counts, wrong round ignored, pins hidden while playing', () => {
  const s = game();
  startRound(s, data, 1000);
  assert.equal(placePin(s, 'a', s.round.n + 1, 50, 10), false);
  assert.equal(placePin(s, 'a', s.round.n, 50, 10), true);
  assert.equal(placePin(s, 'a', s.round.n, 51, 10), false);
  assert.equal(placePin(s, 'zz', s.round.n, 51, 10), false);
  assert.equal(placePin(s, 'b', s.round.n, 95, 10), false); // not on the globe
  const pub = publicState(s, 6000);
  assert.deepEqual(pub.round.locked, ['a']);
  assert.equal(pub.round.remainingMs, 15000);
  assert.equal(JSON.stringify(pub).includes('"answers"'), false);
  assert.deepEqual(waitingFor(s, ['a', 'b']), ['b']);
  assert.deepEqual(waitingFor(s, ['a']), []); // b disconnected: do not wait
  assert.equal(timeIsUp(s, 1000 + 20000), false);
  assert.equal(timeIsUp(s, 1000 + 20000 + GRACE_MS), true);
});

test('first to target wins', () => {
  const s = game();
  for (let i = 0; i < 3; i++) {
    finishReveal(s);
    playRound(s, { a: 0.1, b: 2 });
  }
  assert.deepEqual(s.winners, ['a']);
  assert.equal(finishReveal(s), 'over');
});

test('reaching the target together leads to a tiebreak without points', () => {
  const s = game();
  addPlayer(s, { id: 'c', name: 'Cy', avatar: 2 });
  s.players[0].score = 2;
  s.players[1].score = 2;
  playRound(s, { a: 0.2, b: -0.2, c: 3 });
  assert.deepEqual(s.winners, []);
  assert.deepEqual(s.tiebreak, ['a', 'b']);
  finishReveal(s);
  startRound(s, data, 0);
  assert.deepEqual(s.round.eligible, ['a', 'b']);
  assert.equal(placePin(s, 'c', s.round.n, 50, 10), false); // c only watches
  const place = byId[s.round.itemId];
  placePin(s, 'a', s.round.n, place.lat + 1, place.lon);
  placePin(s, 'b', s.round.n, place.lat + 0.1, place.lon);
  endRound(s, place);
  assert.deepEqual(s.winners, ['b']);
  assert.deepEqual(s.players.map((p) => p.score), [3, 3, 0]);
  playAgain(s);
  assert.equal(s.phase, 'lobby');
  assert.deepEqual(s.players.map((p) => p.score), [0, 0, 0]);
});

test('places do not repeat until the pool is used up', () => {
  const s = game({ target: 99, timer: 0, level: 'easy', region: 'europe' });
  const easy = placePool(cities, 'easy', 'europe').length;
  const seen = new Set();
  for (let i = 0; i < easy; i++) {
    startRound(s, data, 0);
    seen.add(s.round.itemId);
    assert.equal(byId[s.round.itemId].level, 'easy');
    assert.equal(byId[s.round.itemId].region, 'europe');
  }
  assert.equal(seen.size, easy);
  startRound(s, data, 0); // pool restarts
  assert.ok(seen.has(s.round.itemId));
});
