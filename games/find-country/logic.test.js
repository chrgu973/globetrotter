// Run with: node --test games/find-country/
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import {
  newGame, addPlayer, startRound, answer, endRound, finishReveal, playAgain, publicState,
  countryPool, roundsFor, cleanSettings, showsBorders, EASY, REGION_IDS, LEVELS, ROUNDS,
} from './logic.js';
import { REGIONS } from '../../shared/map.js';

const readJson = (path) => JSON.parse(readFileSync(new URL(path, import.meta.url)));
const { countries } = readJson('../../data/countries.json');
const byIso = Object.fromEntries(countries.map((c) => [c.iso2, c]));

function game(settings = { level: 'easy', region: 'europe', timer: 0 }) {
  const s = newGame(settings);
  addPlayer(s, { id: 'a', name: 'Ann', avatar: 0 });
  addPlayer(s, { id: 'b', name: 'Bo', avatar: 1 });
  return s;
}

/** right: ids that tap the right country; everyone else taps another one. */
function playRound(s, right, total = ROUNDS) {
  startRound(s, countries, 0);
  const c = byIso[s.round.itemId];
  for (const p of s.players) answer(s, p.id, s.round.n, right.includes(p.id) ? c.mapId : '999', c.lat, c.lon);
  endRound(s, c, total);
}

test('country data: 197 countries with codes, map ids and continents', () => {
  assert.equal(countries.length, 197);
  const ids = new Set();
  for (const c of countries) {
    assert.match(c.iso2, /^[A-Z]{2}$/);
    assert.match(c.iso3, /^[A-Z]{3}$/);
    assert.ok(c.mapId && !ids.has(c.mapId), `map id of ${c.iso2}`);
    ids.add(c.mapId);
    assert.ok(REGION_IDS.includes(c.continent), `${c.iso2} continent ${c.continent}`);
    assert.ok(c.name && Array.isArray(c.aliases) && c.population > 0, c.iso2);
  }
  for (const iso of EASY) assert.ok(byIso[iso], `easy ${iso} exists`);
});

test('every country asked on a map lies on that map', () => {
  // Russia's label point is in Asia; it is big enough to be seen on the Europe map.
  const huge = new Set(['RU']);
  for (const region of REGION_IDS) {
    const [[w, s], [e, n]] = REGIONS[region].bounds;
    for (const c of countryPool(countries, 'medium', region)) {
      if (huge.has(c.iso2)) continue;
      const inLon = (c.lon >= w && c.lon <= e) || (c.lon + 360 >= w && c.lon + 360 <= e);
      assert.ok(inLon && c.lat >= s && c.lat <= n, `${c.iso2} outside the ${region} map`);
    }
  }
});

test('pools: Easy is the well-known countries, Medium and Hard all of them', () => {
  for (const region of REGION_IDS) {
    const easy = countryPool(countries, 'easy', region);
    const all = countryPool(countries, 'medium', region);
    assert.ok(easy.length >= 8, `${region} easy ${easy.length}`);
    assert.ok(all.length > easy.length);
    assert.ok(easy.every((c) => EASY.has(c.iso2)));
    assert.deepEqual(countryPool(countries, 'hard', region), all);
  }
  assert.equal(countryPool(countries, 'medium', 'world').length, countries.length);
  assert.ok(countryPool(countries, 'easy', 'europe').some((c) => c.iso2 === 'TR'));
  assert.ok(countryPool(countries, 'medium', 'asia').some((c) => c.iso2 === 'RU'));
  assert.equal(roundsFor(countries, { level: 'easy', region: 'oceania' }), 8);
  assert.equal(roundsFor(countries, { level: 'easy', region: 'europe' }), ROUNDS);
});

test('levels: no borders only on Hard; settings are cleaned', () => {
  assert.deepEqual(LEVELS.map(showsBorders), [true, true, false]);
  assert.deepEqual(cleanSettings({ level: 'x', region: 'mars', timer: 7 }), { level: 'easy', region: 'europe', timer: 0 });
  assert.deepEqual(cleanSettings({ level: 'hard', region: 'world', timer: 20 }), { level: 'hard', region: 'world', timer: 20 });
});

test('every right answer gets a point; answers are hidden while playing', () => {
  const s = game();
  startRound(s, countries, 0);
  const c = byIso[s.round.itemId];
  assert.equal(answer(s, 'a', s.round.n, c.mapId, c.lat, c.lon), true);
  assert.equal(answer(s, 'a', s.round.n, '999', 0, 0), false); // only the first answer counts
  assert.equal(answer(s, 'b', s.round.n, null, 95, 0), false); // not on the globe
  assert.equal(answer(s, 'b', s.round.n, null, 10, 10), true); // the sea: wrong, but an answer
  assert.equal(JSON.stringify(publicState(s, 0)).includes(c.mapId), false);
  endRound(s, c, ROUNDS);
  assert.deepEqual(s.reveal.winners, ['a']);
  assert.deepEqual(s.reveal.results.map((x) => x.correct), [true, false]);
  assert.deepEqual(s.players.map((p) => p.score), [1, 0]);
  finishReveal(s);
  playRound(s, ['a', 'b']);
  assert.deepEqual(s.players.map((p) => p.score), [2, 1]);
});

test('after the last country the most points win, ties share the win', () => {
  const s = game();
  for (let i = 0; i < 3; i++) {
    assert.equal(finishReveal(s), s.roundNo ? 'reveal' : 'lobby');
    playRound(s, i === 0 ? ['a'] : ['b'], 3);
  }
  assert.deepEqual(s.winners, ['b']);
  assert.equal(s.reveal.last, true);
  assert.equal(finishReveal(s), 'over');

  const t = game();
  playRound(t, ['a'], 2);
  finishReveal(t);
  playRound(t, ['b'], 2);
  assert.deepEqual(t.winners, ['a', 'b']);
  playAgain(t);
  assert.equal(t.phase, 'lobby');
  assert.deepEqual(t.winners, []);
});

test('countries do not repeat within a game', () => {
  const s = game({ level: 'medium', region: 'south-america', timer: 0 });
  const seen = new Set();
  for (let i = 0; i < 12; i++) {
    startRound(s, countries, 0);
    seen.add(s.round.itemId);
  }
  assert.equal(seen.size, 12);
  assert.ok([...seen].every((iso) => byIso[iso].continent === 'south-america'));
});
