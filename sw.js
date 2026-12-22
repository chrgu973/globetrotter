// Service worker: makes Globetrotter work offline after the first visit.
// Code is fetched network-first, so updates show up at once when online.
// Bump VERSION when files in vendor/, data/ or icons/ change (cache-first)
// or when files are added, so phones refresh their offline copy.
const VERSION = 'v18';
const CACHE = `globetrotter-${VERSION}`;

// Paths are relative to this file, so the site works from any sub-path
// (GitHub Pages serves it from /<repo>/).
const PRECACHE = [
  './',
  'index.html',
  'hub.js',
  'manifest.webmanifest',
  'icons/icon.svg',
  'icons/icon-192.png',
  'icons/icon-512.png',
  'shared/ui.css',
  'shared/pwa.js',
  'shared/map.js',
  'shared/room.js',
  'shared/config.js',
  'shared/geo.js',
  'shared/countries.js',
  'shared/score.js',
  'shared/dom.js',
  'shared/players.js',
  'shared/rounds.js',
  'shared/party.js',
  'shared/party.css',
  'shared/games.js',
  'shared/country-pool.js',
  'shared/quiz.js',
  'shared/quiz-game.js',
  'shared/quiz.css',
  'vendor/d3.min.js',
  'vendor/topojson-client.min.js',
  'vendor/supabase.min.js',
  'vendor/qrcode.mjs',
  'data/countries-50m.json',
  'data/cities.json',
  'data/water-50m.json',
  'data/sweden-10m.json',
  'data/peaks.json',
  'data/countries.json',
  'data/pictures.json',
  'data/flags.json',
  'data/shapes.json',
  'games/closest-wins/',
  'games/closest-wins/index.html',
  'games/closest-wins/game.js',
  'games/closest-wins/logic.js',
  'games/find-country/',
  'games/find-country/index.html',
  'games/find-country/game.js',
  'games/find-country/logic.js',
  'games/country-ladder/',
  'games/country-ladder/index.html',
  'games/country-ladder/game.js',
  'games/country-ladder/logic.js',
  'games/country-ladder/ladder.css',
  'games/picture-quiz/',
  'games/picture-quiz/index.html',
  'games/picture-quiz/game.js',
  'games/picture-quiz/logic.js',
  'games/picture-quiz/picture.css',
  'games/flag-quiz/',
  'games/flag-quiz/index.html',
  'games/flag-quiz/game.js',
  'games/flag-quiz/logic.js',
  'games/flag-quiz/flag.css',
  'games/guess-country/',
  'games/guess-country/index.html',
  'games/guess-country/game.js',
  'games/guess-country/logic.js',
  'games/guess-country/shape.css',
];

// Every country's flag (vendor/flags/4x3/<iso2>.svg), from the country list,
// and every Picture Quiz picture (data/pictures/<id>.webp, about 4 MB).
async function precacheLists(cache) {
  const json = async (path) => (await cache.match(new URL(path, self.registration.scope))).json();
  const { countries } = await json('data/countries.json');
  const { pictures } = await json('data/pictures.json');
  const paths = [
    ...countries.map((c) => `vendor/flags/4x3/${c.iso2.toLowerCase()}.svg`),
    ...pictures.map((p) => `data/pictures/${p.id}.webp`),
  ];
  // One missing file must not stop the app from installing.
  await Promise.allSettled(paths.map((p) => cache.add(new URL(p, self.registration.scope))));
}

self.addEventListener('install', (event) => {
  event.waitUntil(
    caches
      .open(CACHE)
      .then((cache) => cache.addAll(PRECACHE.map((p) => new URL(p, self.registration.scope))).then(() => precacheLists(cache)))
      .then(() => self.skipWaiting()),
  );
});

self.addEventListener('activate', (event) => {
  event.waitUntil(
    caches
      .keys()
      .then((keys) => Promise.all(keys.filter((k) => k.startsWith('globetrotter-') && k !== CACHE).map((k) => caches.delete(k))))
      .then(() => self.clients.claim()),
  );
});

self.addEventListener('fetch', (event) => {
  const req = event.request;
  const url = new URL(req.url);
  // Only this site's own files. Supabase (live multiplayer) always goes to the network.
  if (req.method !== 'GET' || url.origin !== self.location.origin) return;

  const scope = new URL(self.registration.scope).pathname;
  const path = url.pathname.slice(scope.length);
  const bigAndStable = /^(vendor|data|icons)\//.test(path);

  if (!bigAndStable) {
    // Pages, code and styles: network first so HTML and JS always match after
    // an update; the cache is the offline fallback. "no-cache" makes the
    // browser ask the server every time (a cheap 304 when nothing changed)
    // instead of reusing its HTTP cache, which GitHub Pages allows for 10 min.
    event.respondWith(
      fetch(req, { cache: 'no-cache' })
        .then((res) => {
          if (res.ok) {
            const copy = res.clone();
            caches.open(CACHE).then((c) => c.put(req, copy));
          }
          return res;
        })
        .catch(() => caches.match(req, { ignoreSearch: req.mode === 'navigate' })),
    );
    return;
  }

  // Libraries and map data: cache first, refresh the cache in the background.
  event.respondWith(
    caches.match(req).then((cached) => {
      const network = fetch(req)
        .then((res) => {
          if (res.ok) {
            const copy = res.clone();
            caches.open(CACHE).then((c) => c.put(req, copy));
          }
          return res;
        })
        .catch(() => cached);
      return cached || network;
    }),
  );
});
