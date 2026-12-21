// Registers the service worker (offline play and "Add to Home Screen") and
// shows the app version in any element with data-app-version, so you can
// see which version a phone is running.
//
// Keep APP_VERSION equal to VERSION in sw.js.
export const APP_VERSION = 'v17';

const SW_URL = new URL('../sw.js', import.meta.url);

if ('serviceWorker' in navigator && location.protocol !== 'file:') {
  window.addEventListener('load', () => {
    navigator.serviceWorker.register(SW_URL, { scope: new URL('./', SW_URL).pathname }).catch(() => {});
  });
}

for (const el of document.querySelectorAll('[data-app-version]')) el.textContent = `Version ${APP_VERSION}`;
