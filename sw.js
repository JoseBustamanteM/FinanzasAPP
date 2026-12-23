// Service worker: guarda la app en el teléfono para que funcione sin internet.
// Nunca toca tus datos (esos viven en IndexedDB, en este dispositivo).
const CACHE = 'finanzas-v50';
const ASSETS = ['./', './index.html', './app.js', './importar.js', './foto.js', './supabase/functions/_shared/nucleo.js', './vendor/pdf.min.mjs', './vendor/pdf.worker.min.mjs', './vendor/figtree-latin-wght-normal.woff2', './config.js', './styles.css',
  './manifest.webmanifest', './icon-192.png', './icon-512.png', './apple-touch-icon.png'];

self.addEventListener('install', e => {
  e.waitUntil(caches.open(CACHE).then(c => c.addAll(ASSETS)));
  self.skipWaiting();
});

self.addEventListener('activate', e => {
  e.waitUntil(caches.keys().then(ks => Promise.all(ks.filter(k => k !== CACHE).map(k => caches.delete(k)))));
  self.clients.claim();
});

self.addEventListener('fetch', e => {
  const url = new URL(e.request.url);
  if (url.origin !== location.origin || e.request.method !== 'GET') return; // Supabase va directo
  e.respondWith(
    fetch(e.request).then(r => {
      const copy = r.clone();
      caches.open(CACHE).then(c => c.put(e.request, copy));
      return r;
    }).catch(() => caches.match(e.request).then(r => r || caches.match('./index.html')))
  );
});
