// Run with: node --test games/guess-country/
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import {
  newGame, addPlayer, startRound, answer, endRound, finishReveal, publicState,
  shapePool, roundsFor, cleanSettings, typesAnswer, showsGlobe, optionsFor, REGION_IDS, OPTIONS, ROUNDS,
} from './logic.js';
import { EASY } from '../../shared/country-pool.js';

const readJson = (path) => JSON.parse(readFileSync(new URL(path, import.meta.url)));
const { countries } = readJson('../../data/countries.json');
const shapes = readJson('../../data/shapes.json');
const byIso = Object.fromEntries(countries.map((c) => [c.iso2, c]));

function game(settings) {
  const s = newGame(settings);
  addPlayer(s, { id: 'a', name: 'Ann', avatar: 0 });
  addPlayer(s, { id: 'b', name: 'Bo', avatar: 1 });
  return s;
}

test('shape data: an outline or a skip for every country, similar shapes from the same continent', () => {
  for (const c of countries) assert.ok(!!shapes.shapes[c.iso2] !== shapes.skip.includes(c.iso2), c.iso2);
  for (const iso of ['TV', 'VA', 'MC', 'MV', 'KI']) assert.ok(shapes.skip.includes(iso), `${iso} skipped`);
  for (const iso of ['CL', 'NO', 'NZ', 'JP', 'ID', 'PH', 'GR', 'MY']) assert.ok(shapes.shapes[iso], `${iso} has an outline`);
  for (const [iso, s] of Object.entries(shapes.shapes)) {
    assert.ok(s.like.length > 0, iso);
    for (const o of s.like) assert.equal(byIso[o].continent, byIso[iso].continent, `${o} like ${iso}`);
  }
  // Far-away bits are left out: France without French Guiana, the USA without Hawaii and Alaska.
  assert.ok(shapes.shapes.FR.parts && shapes.shapes.US.parts && shapes.shapes.NO.parts);
});

test('levels and settings', () => {
  assert.equal(typesAnswer({ level: 'medium' }), false);
  assert.equal(typesAnswer({ level: 'hard' }), true);
  const easy = shapePool(countries, shapes, { level: 'easy', region: 'world' });
  assert.ok(easy.length >= 80 && easy.every((p) => EASY.has(p.iso2) && shapes.shapes[p.iso2]));
  assert.equal(shapePool(countries, shapes, { level: 'medium', region: 'world' }).length, Object.keys(shapes.shapes).length);
  for (const region of REGION_IDS) assert.ok(roundsFor(countries, shapes, { level: 'easy', region, mode: 'normal' }) >= 4, region);
  assert.ok(showsGlobe({ region: 'world', hint: 'globe' }));
  assert.ok(!showsGlobe({ region: 'europe', hint: 'globe' })); // the continent is known already
  assert.ok(!showsGlobe({ region: 'world', hint: 'none' }));
  assert.deepEqual(cleanSettings({ hint: 'x', region: 'mars' }), { region: 'world', level: 'easy', hint: 'globe', timer: 0, mode: 'normal' });
});

test('options: 6 from the same continent, Easy well-known, Medium similar shapes', () => {
  for (const level of ['easy', 'medium']) {
    for (const region of REGION_IDS) {
      for (const { iso2 } of shapePool(countries, shapes, { level, region })) {
        const opts = optionsFor(iso2, countries, shapes, { level });
        assert.equal(opts.length, OPTIONS, `${iso2} ${level}`);
        assert.equal(new Set(opts).size, OPTIONS);
        assert.ok(opts.includes(iso2));
        for (const o of opts) assert.equal(byIso[o].continent, byIso[iso2].continent, `${o} next to ${iso2}`);
        if (level === 'easy') assert.ok(opts.every((o) => EASY.has(o)), `easy options for ${iso2}: ${opts}`);
      }
    }
  }
  // Medium: mostly the shapes most like it.
  const top = shapes.shapes.BR.like.slice(0, 7);
  let hits = 0;
  for (let i = 0; i < 20; i++) hits += optionsFor('BR', countries, shapes, { level: 'medium' }).filter((o) => top.includes(o)).length;
  assert.equal(hits, 100, 'Brazil: 5 of the 7 most similar shapes');
});

test('a whole game: 10 different countries, most points win; Hard has no options', () => {
  const s = game({ level: 'medium', region: 'africa' });
  for (let n = 1; n <= ROUNDS; n++) {
    if (n > 1) assert.equal(finishReveal(s), 'reveal');
    startRound(s, countries, shapes, 0);
    const iso2 = s.round.itemId;
    assert.ok(shapes.shapes[iso2]);
    assert.equal(s.board.options.length, OPTIONS);
    answer(s, 'a', s.round.n, iso2);
    answer(s, 'b', s.round.n, s.board.options.find((o) => o !== iso2));
    endRound(s, iso2, ROUNDS);
  }
  assert.equal(new Set(s.used).size, ROUNDS);
  assert.deepEqual(s.winners, ['a']);
  assert.equal(finishReveal(s), 'over');

  const h = game({ level: 'hard', region: 'europe' });
  startRound(h, countries, shapes, 0);
  assert.equal(publicState(h, 0).board.options, null);
});
