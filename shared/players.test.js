import { test } from 'node:test';
import assert from 'node:assert/strict';
import { addPlayer, carryPlayers, playerCards } from './players.js';
import { newGame } from './rounds.js';

test('a new game in the same room keeps the players, their colours and order, without points', () => {
  const a = newGame({});
  for (const [id, name, avatar] of [['h', 'Host', 1], ['k', 'Kid', 2], ['m', 'Mum', 3]]) addPlayer(a, { id, name, avatar });
  a.players[1].score = 4;
  a.players.splice(0, 1); // the host left: Kid keeps colour 1, Mum colour 2
  const b = newGame({});
  carryPlayers(b, playerCards(a));
  assert.deepEqual(b.players.map((p) => [p.id, p.name, p.avatar, p.color, p.score]), [
    ['k', 'Kid', 2, 1, 0],
    ['m', 'Mum', 3, 2, 0],
  ]);
  // The host comes back: the first free colour.
  addPlayer(b, { id: 'h', name: 'Host', avatar: 1 });
  assert.equal(b.players.at(-1).color, 0);
});

test('bad or repeated records are skipped', () => {
  const b = newGame({});
  carryPlayers(b, [null, { name: 'x' }, { id: 'a', name: 'A', avatar: 99, color: 77 }, { id: 'a', name: 'Again' }]);
  assert.deepEqual(b.players.map((p) => [p.id, p.name, p.avatar, p.color]), [['a', 'A', 0, 0]]);
  carryPlayers(b, 'nonsense');
  assert.equal(b.players.length, 1);
});
