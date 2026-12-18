/* Babagang Service Worker — Offline Shell & Fast Asset Caching */
const CACHE_NAME = 'babagang-shell-v1';
const OFFLINE_URL = '/offline';

const PRECACHE_ASSETS = [
  '/css/style.css',
  '/css/color.css',
  '/js/functions.js',
  '/js/app-client.js',
  '/images/logo.svg',
  '/images/logo-dark.svg',
  '/images/logo-mark.svg',
  '/images/favicon.svg',
  '/images/pwa/icon-192.png',
  '/images/pwa/icon-512.png',
  '/manifest.webmanifest',
  '/offline',
];

self.addEventListener('install', (event) => {
  event.waitUntil(
    caches.open(CACHE_NAME).then((cache) => cache.addAll(PRECACHE_ASSETS).catch(() => {})).then(() => self.skipWaiting())
  );
});

self.addEventListener('activate', (event) => {
  event.waitUntil(
    caches.keys().then((keys) =>
      Promise.all(keys.filter((k) => k !== CACHE_NAME).map((k) => caches.delete(k)))
    ).then(() => self.clients.claim())
  );
});

function isBypassPath(pathname) {
  return (
    pathname.startsWith('/api/')
    || pathname.startsWith('/auth/')
    || pathname.startsWith('/admin')
    || pathname.startsWith('/pusher/')
    || pathname.startsWith('/upload')
    || pathname.startsWith('/media/')
  );
}

function isStaticAsset(pathname) {
  return (
    pathname.startsWith('/css/')
    || pathname.startsWith('/js/')
    || pathname.startsWith('/vendor/')
    || pathname.startsWith('/images/')
    || pathname === '/manifest.webmanifest'
  );
}

self.addEventListener('fetch', (event) => {
  const req = event.request;
  if (req.method !== 'GET') return;

  const url = new URL(req.url);
  if (url.origin !== self.location.origin) return;
  if (isBypassPath(url.pathname)) return;

  if (req.mode === 'navigate') {
    event.respondWith(
      fetch(req).catch(async () => {
        const cachedOffline = await caches.match(OFFLINE_URL);
        return cachedOffline || new Response('You are offline. Please reconnect to continue.', {
          status: 503,
          headers: { 'Content-Type': 'text/plain; charset=utf-8' },
        });
      })
    );
    return;
  }

  if (isStaticAsset(url.pathname)) {
    event.respondWith(
      caches.match(req).then((cached) => {
        const networkFetch = fetch(req).then((res) => {
          if (res && res.ok && res.type === 'basic') {
            const copy = res.clone();
            caches.open(CACHE_NAME).then((cache) => cache.put(req, copy)).catch(() => {});
          }
          return res;
        }).catch(() => cached);
        return cached || networkFetch;
      })
    );
  }
});
