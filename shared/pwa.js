// Registers the service worker (offline play and "Add to Home Screen").
// The worker lives at the site root, so its scope covers every game.
const SW_URL = new URL('../sw.js', import.meta.url);

if ('serviceWorker' in navigator && location.protocol !== 'file:') {
  window.addEventListener('load', () => {
    navigator.serviceWorker.register(SW_URL, { scope: new URL('./', SW_URL).pathname }).catch(() => {});
  });
}
