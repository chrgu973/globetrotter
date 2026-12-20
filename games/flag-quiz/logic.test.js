// Run with: node --test games/flag-quiz/
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, existsSync } from 'node:fs';
import {
  newGame, addPlayer, startRound, answer, endRound, finishReveal, publicState,
  flagPool, roundsFor, cleanSettings, typesAnswer, optionsFor, looksSame, REGION_IDS, LOOKS, OPTIONS, ROUNDS,
} from './logic.js';
import { EASY } from '../../shared/country-pool.js';

const readJson = (path) => JSON.parse(readFileSync(new URL(path, import.meta.url)));
const { countries } = readJson('../../data/countries.json');
const flags = readJson('../../data/flags.json');
const byIso = Object.fromEntries(countries.map((c) => [c.iso2, c]));

function game(settings) {
  const s = newGame(settings);
  addPlayer(s, { id: 'a', name: 'Ann', avatar: 0 });
  addPlayer(s, { id: 'b', name: 'Bo', avatar: 1 });
  return s;
}

test('flag data: every country has a flag, a zoom window and similar flags of its continent', () => {
  for (const c of countries) {
    assert.ok(existsSync(new URL(`../../vendor/flags/4x3/${c.iso2.toLowerCase()}.svg`, import.meta.url)), `${c.iso2} flag`);
    const f = flags.flags[c.iso2];
    assert.ok(f, c.iso2);
    const [left, top] = f.zoom;
    assert.ok(left >= 0 && top >= 0 && left + flags.zoomWindow <= 1.001 && top + flags.zoomWindow <= 1.001, `${c.iso2} zoom window`);
    for (const o of [...f.like, ...f.likeGray]) assert.equal(byIso[o].continent, c.continent, `${o} like ${c.iso2}`);
  }
});

test('look-alikes: identical flags, without colours, zoomed', () => {
  assert.ok(looksSame(flags, 'TD', 'RO', 'whole'));
  assert.ok(looksSame(flags, 'MC', 'ID', 'whole'));
  assert.ok(!looksSame(flags, 'MC', 'SG', 'whole')); // Singapore has a moon and stars
  assert.ok(!looksSame(flags, 'IT', 'NG', 'whole'));
  assert.ok(looksSame(flags, 'IT', 'NG', 'gray'));
  assert.ok(looksSame(flags, 'AT', 'NL', 'gray'));
  assert.ok(looksSame(flags, 'TD', 'RO', 'gray')); // identical in colour: also without
  assert.ok(!looksSame(flags, 'SE', 'FI', 'gray'));
  assert.ok(looksSame(flags, 'PL', 'CZ', 'zoom')); // white over red: Czechia has it too
  assert.ok(looksSame(flags, 'TD', 'RO', 'zoom'));
});

test('levels and settings', () => {
  assert.equal(typesAnswer({ level: 'medium' }), false);
  assert.equal(typesAnswer({ level: 'hard' }), true);
  assert.ok(flagPool(countries, { level: 'easy', region: 'world' }).every((p) => EASY.has(p.iso2)));
  assert.equal(flagPool(countries, { level: 'medium', region: 'world' }).length, 197);
  assert.equal(flagPool(countries, { level: 'hard', region: 'europe' }).length, flagPool(countries, { level: 'medium', region: 'europe' }).length);
  assert.equal(roundsFor(countries, { level: 'easy', region: 'oceania', mode: 'normal' }), 8);
  assert.equal(roundsFor(countries, { level: 'medium', region: 'world', mode: 'training' }), 197);
  assert.deepEqual(cleanSettings({ look: 'x', region: 'mars' }), { region: 'world', level: 'easy', look: 'whole', timer: 0, mode: 'normal' });
});

test('options: 6 from the same continent, never a look-alike, Easy well-known, Medium similar flags', () => {
  for (const look of LOOKS) {
    for (const level of ['easy', 'medium']) {
      for (const region of REGION_IDS) {
        for (const { iso2 } of flagPool(countries, { level, region })) {
          const opts = optionsFor(iso2, countries, flags, { level, look });
          assert.equal(opts.length, OPTIONS, `${iso2} ${level} ${look}`);
          assert.equal(new Set(opts).size, OPTIONS);
          assert.ok(opts.includes(iso2));
          for (const o of opts) {
            assert.equal(byIso[o].continent, byIso[iso2].continent, `${o} next to ${iso2}`);
            if (o !== iso2) assert.ok(!looksSame(flags, iso2, o, look), `${o} looks like ${iso2} (${look})`);
          }
          if (level === 'easy') assert.ok(opts.every((o) => EASY.has(o)), `easy options for ${iso2}: ${opts}`);
        }
      }
    }
  }
  // Medium: mostly flags like it (Sweden among Nordic crosses).
  const nordic = ['NO', 'DK', 'FI', 'IS'];
  let hits = 0;
  for (let i = 0; i < 20; i++) hits += optionsFor('SE', countries, flags, { level: 'medium', look: 'whole' }).filter((o) => nordic.includes(o)).length;
  assert.ok(hits >= 30, `Nordic crosses next to Sweden: ${hits} in 20 games`);
});

test('hosted: a point for the right country, and for one whose flag looks the same', () => {
  const s = game({ level: 'hard', look: 'gray', region: 'europe' });
  startRound(s, countries, flags, 0);
  const iso2 = s.round.itemId;
  assert.equal(publicState(s, 0).board.options, null); // Hard: type
  answer(s, 'a', s.round.n, iso2, 1000);
  answer(s, 'b', s.round.n, iso2 === 'SE' ? 'NO' : 'SE', 1000);
  endRound(s, flags, iso2, ROUNDS);
  assert.deepEqual(s.players.map((p) => p.score), [1, 0]);

  // Italy without colours: Nigeria's flag looks the same, so it counts.
  const t = game({ level: 'hard', look: 'gray', region: 'europe' });
  startRound(t, countries, flags, 0);
  t.round.itemId = 'IT';
  answer(t, 'a', t.round.n, 'NG', 1000);
  answer(t, 'b', t.round.n, 'DE', 1000);
  endRound(t, flags, 'IT', ROUNDS);
  assert.deepEqual(t.players.map((p) => p.score), [1, 0]);

  // Whole flag: Nigeria is wrong for Italy.
  const u = game({ level: 'hard', look: 'whole', region: 'europe' });
  startRound(u, countries, flags, 0);
  answer(u, 'a', u.round.n, 'NG', 1000);
  endRound(u, flags, 'IT', ROUNDS);
  assert.equal(u.players[0].score, 0);
});

test('a whole game: 10 different flags, most points win', () => {
  const s = game({ level: 'medium', look: 'zoom', region: 'africa' });
  for (let n = 1; n <= ROUNDS; n++) {
    if (n > 1) assert.equal(finishReveal(s), 'reveal');
    startRound(s, countries, flags, 0);
    const iso2 = s.round.itemId;
    assert.equal(s.board.options.length, OPTIONS);
    answer(s, 'a', s.round.n, iso2);
    answer(s, 'b', s.round.n, s.board.options.find((o) => o !== iso2));
    endRound(s, flags, iso2, ROUNDS);
  }
  assert.equal(new Set(s.used).size, ROUNDS);
  assert.deepEqual(s.winners, ['a']);
  assert.equal(finishReveal(s), 'over');
});
