// The games, for the start page (solo and host lists) and the host's
// "Change game" screen. `id` is the folder in games/ and the game's room name.

import { el } from './dom.js';

export const GAMES = [
  { id: 'closest-wins', icon: '📍', name: 'Closest Wins', desc: 'Pin the city or the peak. Closest gets a point!' },
  { id: 'find-country', icon: '🗺️', name: 'Find the Country', desc: 'A country is named. Tap it on the map!' },
  { id: 'country-ladder', icon: '📊', name: 'Country Ladder', desc: 'Most people? Biggest? Put the countries in order!' },
  { id: 'picture-quiz', icon: '🖼️', name: 'Picture Quiz', desc: 'Look at the picture. Which country is it?' },
  { id: 'flag-quiz', icon: '🚩', name: 'Flag Quiz', desc: 'Whose flag is it? Whole, zoomed in or without colours!' },
  { id: 'guess-country', icon: '🧩', name: 'Guess the Country', desc: 'Only the outline. Which country has this shape?' },
];

export const COMING_SOON = [
  { icon: '🌐', name: 'All Countries' },
  { icon: '🏳️', name: 'All Flags' },
];

export const gameById = (id) => GAMES.find((g) => g.id === id) ?? null;

/** The start page, e.g. hubUrl('?room=ABCD') or hubUrl('#solo'). */
export const hubUrl = (rest = '') => new URL(`../${rest}`, import.meta.url).href;

/** A game page, e.g. gameUrl('flag-quiz', '?host=ABCD'). */
export const gameUrl = (id, rest = '') => new URL(`../games/${id}/${rest}`, import.meta.url).href;

/**
 * Game tiles. onPick(game) for buttons, or href(game) for links.
 * `current`: the id of the game being played (shown, not pickable).
 */
export function gameTiles({ onPick, href, current = null, soon = false }) {
  const body = (g, badge) => [
    el('span', { class: 'icon', 'aria-hidden': 'true' }, g.icon),
    el('span', { class: 'name' }, g.name),
    g.desc ? el('span', { class: 'desc' }, g.desc) : null,
    badge ? el('span', { class: 'badge' }, badge) : null,
  ];
  return el(
    'ul',
    { class: 'tiles' },
    GAMES.map((g) =>
      el(
        'li',
        {},
        g.id === current
          ? el('div', { class: 'tile now' }, body(g, 'Playing now'))
          : href
            ? el('a', { class: 'tile', href: href(g) }, body(g))
            : el('button', { class: 'tile', type: 'button', onclick: () => onPick(g) }, body(g)),
      ),
    ),
    soon ? COMING_SOON.map((g) => el('li', {}, el('div', { class: 'tile soon' }, body(g, 'Coming soon')))) : null,
  );
}
