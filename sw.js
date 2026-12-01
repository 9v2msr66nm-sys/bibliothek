// Offline-Speicher der App. Mit Internet kommt immer die neueste Version, ohne Internet die gespeicherte.
// Bilder (z. B. Cover auf den Seiten der Autorinnen) und nachgeladene Bibliotheken werden nach dem ersten Laden
// aufbewahrt: Das spart mobile Daten und Akku.
// Die Version nur erhöhen, wenn Dateien dazukommen oder wegfallen.
const V = 'bib-v12';
const EXT = 'bib-ext';   // Bilder und nachgeladene Bibliotheken (Barcode-Scanner, PDF)
const SHELL = [
  './', 'index.html', 'style.css', 'manifest.webmanifest',
  'js/main.js', 'js/db.js', 'js/util.js', 'js/icons.js', 'js/lookup.js', 'js/book.js',
  'js/import.js', 'js/backup.js', 'js/scan.js', 'js/filter.js', 'js/pdf.js', 'js/views.js', 'js/tone.js', 'js/review.js',
  'icons/regal-180.png', 'icons/regal-192.png', 'icons/regal-512.png', 'icons/regal.svg'
];

self.addEventListener('install', e => {
  e.waitUntil(caches.open(V).then(c => c.addAll(SHELL)).then(() => self.skipWaiting()));
});

self.addEventListener('activate', e => {
  e.waitUntil(
    caches.keys()
      .then(keys => Promise.all(keys.filter(k => k !== V && k !== EXT).map(k => caches.delete(k))))
      .then(() => self.clients.claim())
  );
});

self.addEventListener('fetch', e => {
  const req = e.request;
  if (req.method !== 'GET') return;
  const url = new URL(req.url);

  // App selbst: zuerst die neueste Version aus dem Internet, ohne Netz aus dem Speicher
  if (url.origin === location.origin) {
    e.respondWith((async () => {
      const cache = await caches.open(V);
      try {
        const res = await Promise.race([
          fetch(req.url, { cache: 'no-cache' }),
          new Promise((_, reject) => setTimeout(() => reject(new Error('langsam')), 4000))
        ]);
        if (res.ok) cache.put(req, res.clone());
        return res;
      } catch {
        return (await cache.match(req, { ignoreSearch: true }))
          || (req.mode === 'navigate' ? await cache.match('index.html') : null)
          || new Response('', { status: 504 });
      }
    })());
    return;
  }

  // Bilder und Bibliotheken: einmal laden, dann aus dem Speicher
  if (req.destination === 'image' || url.hostname === 'cdn.jsdelivr.net') {
    e.respondWith((async () => {
      const cache = await caches.open(EXT);
      const hit = await cache.match(req);
      if (hit) return hit;
      const res = await fetch(req);
      if (res.ok || res.type === 'opaque') cache.put(req, res.clone());
      return res;
    })());
  }
});
