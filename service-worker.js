const CACHE_NAME = 'ritten-app-mustang-v3';
const ASSETS = [
  './',
  './index.html',
  './style.css',
  './src/main.js',
  './src/store.js',
  './src/geo.js',
  './src/sync.js',
  './manifest.json',
  './icons/icon-192.png',
  './icons/icon-512.png'
];

self.addEventListener('install', (event) => {
  event.waitUntil(
    caches.open(CACHE_NAME).then((cache) => {
      return cache.addAll(ASSETS);
    })
  );
  self.skipWaiting(); // Force activation immediately
});

self.addEventListener('activate', (event) => {
  event.waitUntil(
    caches.keys().then((keys) => {
      return Promise.all(
        keys.map((key) => {
          if (key.startsWith('ritten-') && key !== CACHE_NAME) {
            return caches.delete(key);
          }
        })
      );
    })
  );
  self.clients.claim(); // Take control of clients immediately
});

self.addEventListener('fetch', (event) => {
  // Simple cache-first strategy for static assets, network for API/Sheets
  if (event.request.url.includes('nominatim') || event.request.url.includes('script.google.com')) {
    return; // Pass through to network
  }

  event.respondWith(
    caches.match(event.request).then((response) => {
      return response || fetch(event.request);
    })
  );
});
