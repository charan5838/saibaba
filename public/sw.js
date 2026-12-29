'use strict';

// Saibaba Wholesale PWA Service Worker
// SECURITY: Never cache /api/* responses (private shop data, auth, balances).

const CACHE_NAME = 'saibaba-shell-v1';
const SHELL_ASSETS = [
  '/',
  '/index.html',
  '/styles.css',
  '/icons.js',
  '/app.js',
  '/views/landing.js',
  '/views/auth.js',
  '/views/admin.js',
  '/views/shop.js',
  '/manifest.json',
  '/images/saibaba-logo.jpg',
];

self.addEventListener('install', (event) => {
  event.waitUntil(
    caches.open(CACHE_NAME).then((cache) => cache.addAll(SHELL_ASSETS)).then(() => self.skipWaiting())
  );
});

self.addEventListener('activate', (event) => {
  event.waitUntil(
    caches.keys()
      .then((keys) => Promise.all(keys.filter((k) => k !== CACHE_NAME).map((k) => caches.delete(k))))
      .then(() => self.clients.claim())
  );
});

self.addEventListener('fetch', (event) => {
  const req = event.request;
  if (req.method !== 'GET') return;

  const url = new URL(req.url);
  if (url.origin !== self.location.origin) return;

  // Strictly bypass cache for all API requests (privacy & live data)
  if (url.pathname.startsWith('/api/')) {
    return;
  }

  // Network-first for HTML/JS/CSS so updates appear promptly, fallback to cache if offline
  event.respondWith(
    fetch(req)
      .then((res) => {
        if (res && res.status === 200 && res.type === 'basic') {
          const copy = res.clone();
          caches.open(CACHE_NAME).then((cache) => cache.put(req, copy)).catch(() => {});
        }
        return res;
      })
      .catch(() => caches.match(req).then((cached) => cached || caches.match('/index.html')))
  );
});
