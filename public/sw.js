// Keeps the dashboard opening through a short internet outage.
// Screens and styles: network first, so a new deploy shows right away; the saved copy is used only offline.
// Photos: saved copy first, since a photo never changes. Chores and settings (/api) always go to the server.
const SHELL = 'chores-shell-v1';
const PHOTOS = 'chores-photos-v1';
const KEEP_PHOTOS = 4;
const FILES = ['/', '/app.css', '/setup.css', '/checklist.css', '/app.js', '/setup.js', '/tasks.js', '/photos.js',
  '/checklist.js', '/options.js', '/backup.js', '/device.js', '/offline.js', '/shared/templates.js', '/shared/planner.js',
  '/icon.svg', '/icon-192.png', '/manifest.webmanifest'];

self.addEventListener('install', (event) => {
  event.waitUntil(caches.open(SHELL).then((cache) => Promise.all(FILES.map((file) => cache.add(file).catch(() => {})))).then(() => self.skipWaiting()));
});

self.addEventListener('activate', (event) => {
  event.waitUntil(caches.keys()
    .then((keys) => Promise.all(keys.filter((key) => key !== SHELL && key !== PHOTOS).map((key) => caches.delete(key))))
    .then(() => self.clients.claim()));
});

async function fromNetwork(request) {
  const cache = await caches.open(SHELL);
  try {
    const response = await fetch(request);
    if (response.ok) cache.put(request, response.clone());
    return response;
  } catch (error) {
    const saved = await cache.match(request, { ignoreSearch: true }) || (request.mode === 'navigate' && await cache.match('/'));
    if (saved) return saved;
    throw error;
  }
}

async function photo(request) {
  const cache = await caches.open(PHOTOS);
  const saved = await cache.match(request);
  if (saved) return saved;
  const response = await fetch(request);
  if (response.ok) {
    await cache.put(request, response.clone());
    const keys = await cache.keys();
    for (const old of keys.slice(0, Math.max(0, keys.length - KEEP_PHOTOS))) await cache.delete(old);
  }
  return response;
}

self.addEventListener('fetch', (event) => {
  const { request } = event;
  if (request.method !== 'GET') return;
  const url = new URL(request.url);
  if (url.origin !== self.location.origin || url.pathname.startsWith('/api/') || url.pathname === '/health') return;
  if (url.pathname.startsWith('/photos/')) { event.respondWith(photo(request)); return; }
  event.respondWith(fromNetwork(request));
});
