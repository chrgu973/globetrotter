// Run with: node --test games/closest-wins/
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import {
  newGame, addPlayer, startRound, placePin, waitingFor, timeIsUp, endRound,
  finishReveal, playAgain, publicState, cityPool, GRACE_MS, REGION_IDS,
} from './logic.js';
import { REGIONS } from '../../shared/map.js';

const { cities } = JSON.parse(readFileSync(new URL('../../data/cities.json', import.meta.url)));
const byId = Object.fromEntries(cities.map((c) => [c.id, c]));

function game(settings = { target: 3, timer: 20, level: 'easy' }) {
  const s = newGame(settings);
  addPlayer(s, { id: 'a', name: 'Ann', avatar: 0 });
  addPlayer(s, { id: 'b', name: 'Bo', avatar: 1 });
  return s;
}

function playRound(s, pins) {
  startRound(s, cities, 0);
  const city = byId[s.round.cityId];
  for (const [id, offset] of Object.entries(pins)) placePin(s, id, s.round.n, city.lat + offset, city.lon);
  endRound(s, city);
}

test('city data is valid and every city is inside its map', () => {
  const ids = new Set();
  for (const c of cities) {
    assert.ok(!ids.has(c.id), `duplicate ${c.id}`);
    ids.add(c.id);
    assert.match(c.iso2, /^[A-Z]{2}$/);
    assert.ok(c.level === 'easy' || c.level === 'hard');
    const [[w, s], [e, n]] = REGIONS[c.region].bounds;
    const inLon = (c.lon >= w && c.lon <= e) || (c.lon + 360 >= w && c.lon + 360 <= e);
    assert.ok(inLon && c.lat >= s && c.lat <= n, `${c.id} outside the ${c.region} map`);
  }
});

test('every region has a city pool for both levels', () => {
  for (const region of REGION_IDS) {
    assert.ok(REGIONS[region], `map region ${region}`);
    const easy = cityPool(cities, 'easy', region);
    const hard = cityPool(cities, 'hard', region);
    assert.ok(easy.length >= 10, `${region} easy has ${easy.length}`);
    assert.ok(hard.length > easy.length);
    assert.ok(easy.every((c) => c.level === 'easy'));
    if (region !== 'world') assert.ok(hard.every((c) => c.region === region));
  }
  // World asks the continents' cities, not the small Swedish towns.
  const world = cityPool(cities, 'hard', 'world');
  assert.equal(world.length, cities.filter((c) => c.region !== 'sweden').length);
  assert.ok(world.every((c) => c.region !== 'sweden'));
});

test('the Sweden map asks Swedish towns, each with its province', () => {
  const hard = cityPool(cities, 'hard', 'sweden');
  assert.ok(hard.length >= 50);
  assert.ok(hard.every((c) => c.iso2 === 'SE' && c.area));
  assert.ok(cityPool(cities, 'easy', 'sweden').some((c) => c.name === 'Stockholm'));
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
  startRound(s, cities, 1000);
  assert.equal(placePin(s, 'a', s.round.n + 1, 50, 10), false);
  assert.equal(placePin(s, 'a', s.round.n, 50, 10), true);
  assert.equal(placePin(s, 'a', s.round.n, 51, 10), false);
  assert.equal(placePin(s, 'zz', s.round.n, 51, 10), false);
  const pub = publicState(s, 6000);
  assert.deepEqual(pub.round.locked, ['a']);
  assert.equal(pub.round.remainingMs, 15000);
  assert.equal(JSON.stringify(pub).includes('"pins"'), false);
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
  assert.equal(s.winnerId, 'a');
  assert.equal(finishReveal(s), 'over');
});

test('reaching the target together leads to a tiebreak without points', () => {
  const s = game();
  addPlayer(s, { id: 'c', name: 'Cy', avatar: 2 });
  s.players[0].score = 2;
  s.players[1].score = 2;
  playRound(s, { a: 0.2, b: -0.2, c: 3 });
  assert.equal(s.winnerId, null);
  assert.deepEqual(s.tiebreak, ['a', 'b']);
  finishReveal(s);
  startRound(s, cities, 0);
  assert.deepEqual(s.round.eligible, ['a', 'b']);
  assert.equal(placePin(s, 'c', s.round.n, 50, 10), false); // c only watches
  const city = byId[s.round.cityId];
  placePin(s, 'a', s.round.n, city.lat + 1, city.lon);
  placePin(s, 'b', s.round.n, city.lat + 0.1, city.lon);
  endRound(s, city);
  assert.equal(s.winnerId, 'b');
  assert.deepEqual(s.players.map((p) => p.score), [3, 3, 0]);
  playAgain(s);
  assert.equal(s.phase, 'lobby');
  assert.deepEqual(s.players.map((p) => p.score), [0, 0, 0]);
});

test('cities do not repeat until the pool is used up', () => {
  const s = game({ target: 99, timer: 0, level: 'easy', region: 'europe' });
  const easy = cityPool(cities, 'easy', 'europe').length;
  const seen = new Set();
  for (let i = 0; i < easy; i++) {
    startRound(s, cities, 0);
    seen.add(s.round.cityId);
    assert.equal(byId[s.round.cityId].level, 'easy');
    assert.equal(byId[s.round.cityId].region, 'europe');
  }
  assert.equal(seen.size, easy);
  startRound(s, cities, 0); // pool restarts
  assert.ok(seen.has(s.round.cityId));
});
