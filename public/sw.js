/* TableTurn service worker (Batch A, 29 Dec 2026).
 *
 * Caches ONLY the static shell (html/css/js/img/icons) so the app opens
 * fast and installable PWA launches work. Network-first everywhere:
 * a fresh copy always wins, cache is only the offline fallback.
 *
 * NEVER cached, by design:
 *  - API calls: /guest/*, /staff/* (except the 3 staff pages),
 *    /owner/api/*, /webhooks/*, /health
 *  - Socket.io realtime: /socket.io/*
 *  - anything non-GET, cross-origin, or with an Authorization header
 * Orders, bills and payments must never come from a stale cache.
 */
'use strict';

const CACHE = 'tableturn-shell-v2';
const SHELL = [
  '/',
  '/staff',
  '/owner',
  '/offline.html',
  '/manifest.webmanifest',
  '/css/app.css',
  '/css/guest.css',
  '/css/owner.css',
  '/css/receipt.css',
  '/css/settings.css',
  '/js/common.js',
  '/js/i18n.js',
  '/js/guest.js',
  '/js/staff.js',
  '/js/owner.js',
  '/js/receipt.js',
  '/js/pwa.js',
  '/js/settings.js',
  '/img/hero-thali.svg',
  '/img/icon.svg',
  '/icons/icon-192.png',
  '/icons/icon-512.png',
];

// Staff HTML pages live under /staff/* alongside the API — only these
// exact paths are pages; every other /staff/* path is API.
const STAFF_PAGES = ['/staff', '/staff/kitchen', '/staff/floor', '/staff/admin'];

function isApiPath(pathname) {
  if (pathname.startsWith('/socket.io/')) return true;
  if (pathname.startsWith('/guest/')) return true;
  if (pathname.startsWith('/owner/api')) return true;
  if (pathname.startsWith('/webhooks')) return true;
  if (pathname === '/health') return true;
  if (pathname.startsWith('/staff/') && !STAFF_PAGES.includes(pathname)) return true;
  return false;
}

function isShellAsset(pathname) {
  return (
    SHELL.includes(pathname) ||
    pathname.startsWith('/css/') ||
    pathname.startsWith('/js/') ||
    pathname.startsWith('/img/') ||
    pathname.startsWith('/icons/')
  );
}

self.addEventListener('install', (event) => {
  event.waitUntil(
    caches
      .open(CACHE)
      .then((cache) => cache.addAll(SHELL))
      .then(() => self.skipWaiting()),
  );
});

self.addEventListener('activate', (event) => {
  event.waitUntil(
    caches
      .keys()
      .then((keys) => Promise.all(keys.filter((k) => k !== CACHE).map((k) => caches.delete(k))))
      .then(() => self.clients.claim()),
  );
});

self.addEventListener('fetch', (event) => {
  const { request } = event;
  if (request.method !== 'GET') return;
  const url = new URL(request.url);
  if (url.origin !== self.location.origin) return;
  if (request.headers.has('authorization')) return;
  // API + realtime: straight to network, never read or write the cache.
  if (isApiPath(url.pathname)) return;

  if (request.mode === 'navigate') {
    // Pages: network-first, then cached shell, then the offline page.
    event.respondWith(
      fetch(request)
        .then((res) => {
          if (res.ok && isShellAsset(url.pathname)) {
            const copy = res.clone();
            caches.open(CACHE).then((cache) => cache.put(request, copy));
          }
          return res;
        })
        .catch(async () => {
          const cached = await caches.match(request, { ignoreSearch: true });
          return cached || caches.match('/offline.html');
        }),
    );
    return;
  }

  if (!isShellAsset(url.pathname)) return;
  // Static shell assets: network-first, cache as offline fallback.
  event.respondWith(
    fetch(request)
      .then((res) => {
        if (res.ok) {
          const copy = res.clone();
          caches.open(CACHE).then((cache) => cache.put(request, copy));
        }
        return res;
      })
      .catch(() => caches.match(request, { ignoreSearch: true })),
  );
});
