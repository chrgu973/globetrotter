// Service worker: makes Globetrotter work offline after the first visit.
// Bump VERSION whenever files change, so phones fetch the new ones.
const VERSION = 'v1';
const CACHE = `globetrotter-${VERSION}`;

// Paths are relative to this file, so the site works from any sub-path
// (GitHub Pages serves it from /<repo>/).
const PRECACHE = [
  './',
  'index.html',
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
  'vendor/d3.min.js',
  'vendor/topojson-client.min.js',
  'vendor/supabase.min.js',
  'vendor/qrcode.mjs',
  'data/countries-50m.json',
  'data/cities-europe.json',
  'games/closest-wins/',
  'games/closest-wins/index.html',
  'games/closest-wins/game.css',
  'games/closest-wins/game.js',
  'games/closest-wins/logic.js',
];

self.addEventListener('install', (event) => {
  event.waitUntil(
    caches
      .open(CACHE)
      .then((cache) => cache.addAll(PRECACHE.map((p) => new URL(p, self.registration.scope))))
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

  if (req.mode === 'navigate') {
    // Pages: network first so updates show up, cache when offline.
    event.respondWith(
      fetch(req)
        .then((res) => {
          const copy = res.clone();
          caches.open(CACHE).then((c) => c.put(req, copy));
          return res;
        })
        .catch(() => caches.match(req, { ignoreSearch: true })),
    );
    return;
  }

  // Everything else: cache first, refresh the cache in the background.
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
