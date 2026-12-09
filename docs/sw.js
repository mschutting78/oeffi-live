// Service Worker: hält die App-Dateien offline bereit. Fahrplandaten werden nie zwischengespeichert.
// Bei jeder Änderung an der App die Versionsnummer erhöhen – gleiche Nummer wie APP_VERSION in app.js (z. B. 24.1, 25).
const CACHE = 'oeffi-live-v29.3';
const SHELL = ['./', 'index.html', 'style.css', 'app.js', 'hafas.js', 'config.js', 'presets.js', 'icon.svg', 'manifest.webmanifest'];

self.addEventListener('install', (e) => {
  e.waitUntil(
    caches.open(CACHE)
      // cache: 'reload' = am Browser-Zwischenspeicher vorbei direkt vom Server holen
      .then((c) => c.addAll(SHELL.map((u) => new Request(u, { cache: 'reload' }))))
      .then(() => self.skipWaiting()),
  );
});

self.addEventListener('activate', (e) => {
  e.waitUntil(
    caches.keys()
      .then((keys) => Promise.all(keys.filter((k) => k !== CACHE).map((k) => caches.delete(k))))
      .then(() => self.clients.claim()),
  );
});

// Netzwerk zuerst und immer beim Server nachfragen (no-cache), Cache nur ohne Internet
self.addEventListener('fetch', (e) => {
  const url = new URL(e.request.url);
  if (e.request.method !== 'GET' || url.origin !== location.origin) return;
  // Anmeldung (Cloudflare Access) und Konto-Daten nie abfangen – sonst scheitert die Weiterleitung zur Anmeldeseite
  const p = url.pathname;
  if (p === '/me' || p.startsWith('/me/') || p.startsWith('/cdn-cgi/') || p.startsWith('/v/') || p.startsWith('/f/') || p.startsWith('/api')) return;
  e.respondWith(
    fetch(new Request(e.request.url, { cache: 'no-cache', credentials: 'same-origin' }))
      .then((res) => {
        if (res.ok) {
          const copy = res.clone();
          caches.open(CACHE).then((c) => c.put(e.request, copy));
        }
        return res;
      })
      .catch(() => caches.match(e.request, { ignoreSearch: true }).then((r) => r || caches.match('index.html'))),
  );
});
