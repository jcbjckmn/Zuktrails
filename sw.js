// ZukTrails service worker.
// - App files: network first (so updates show right away), cached copy when there's no signal.
// - Leaflet + fonts: cached after first load.
// - Map tiles + trail data: network first, with recently viewed areas kept for offline use.

const VERSION = 'v3';
const SHELL = `zt-shell-${VERSION}`;
const RUNTIME = `zt-runtime-${VERSION}`;
const RUNTIME_MAX = 1500; // map tiles + trail responses kept for offline

const SHELL_FILES = [
  './',
  'index.html',
  'css/style.css?v=6',
  'js/app.js?v=6',
  'js/rules.js',
  'js/sources.js',
  'manifest.webmanifest',
  'icons/icon-192.png',
  'icons/icon-512.png',
  'https://unpkg.com/leaflet@1.9.4/dist/leaflet.css',
  'https://unpkg.com/leaflet@1.9.4/dist/leaflet.js',
];

self.addEventListener('install', (event) => {
  event.waitUntil(caches.open(SHELL).then((c) => c.addAll(SHELL_FILES)).then(() => self.skipWaiting()));
});

self.addEventListener('activate', (event) => {
  event.waitUntil(
    caches.keys()
      .then((keys) => Promise.all(keys.filter((k) => ![SHELL, RUNTIME].includes(k)).map((k) => caches.delete(k))))
      .then(() => self.clients.claim()),
  );
});

async function trim(cacheName, max) {
  const cache = await caches.open(cacheName);
  const keys = await cache.keys();
  for (let i = 0; i < keys.length - max; i++) await cache.delete(keys[i]);
}

async function networkFirst(request, cacheName, fetchOptions) {
  try {
    const res = await fetch(request, fetchOptions);
    if (res.ok || res.type === 'opaque') {
      const cache = await caches.open(cacheName);
      cache.put(request, res.clone());
      if (cacheName === RUNTIME) trim(RUNTIME, RUNTIME_MAX);
    }
    return res;
  } catch (err) {
    const hit = await caches.match(request, { ignoreSearch: request.mode === 'navigate' });
    if (hit) return hit;
    if (request.mode === 'navigate') return caches.match('index.html');
    throw err;
  }
}

async function cacheFirst(request) {
  const hit = await caches.match(request);
  if (hit) return hit;
  const res = await fetch(request);
  if (res.ok || res.type === 'opaque') (await caches.open(SHELL)).put(request, res.clone());
  return res;
}

self.addEventListener('fetch', (event) => {
  const { request } = event;
  if (request.method !== 'GET') return;
  const url = new URL(request.url);

  if (url.origin === self.location.origin) {
    // 'no-cache' revalidates with GitHub Pages instead of using a 10-minute-old copy.
    event.respondWith(networkFirst(request, SHELL, { cache: 'no-cache' }));
  } else if (url.hostname === 'unpkg.com' || url.hostname === 'cdn.jsdelivr.net' || url.hostname.endsWith('fonts.googleapis.com') || url.hostname.endsWith('fonts.gstatic.com')) {
    event.respondWith(cacheFirst(request));
  } else {
    event.respondWith(networkFirst(request, RUNTIME));
  }
});
