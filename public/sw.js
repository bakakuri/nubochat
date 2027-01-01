'use strict';
// მხოლოდ უინტერნეტოდ გასახსნელად: ჯერ ყოველთვის ქსელს ვკითხულობთ, ასლი მხოლოდ მაშინ, თუ ქსელი არ არის.
const CACHE = 'nubo-shell';
self.addEventListener('install', () => self.skipWaiting());
self.addEventListener('activate', (e) => e.waitUntil(self.clients.claim()));
self.addEventListener('fetch', (e) => {
  const { request } = e;
  const url = new URL(request.url);
  if (request.method !== 'GET' || url.origin !== location.origin || url.pathname.startsWith('/api/')) return;
  e.respondWith((async () => {
    const cache = await caches.open(CACHE);
    try {
      const response = await fetch(request);
      if (response.ok) await cache.put(request.mode === 'navigate' ? '/' : request, response.clone());
      return response;
    } catch (error) {
      const copy = await cache.match(request.mode === 'navigate' ? '/' : request);
      if (copy) return copy;
      throw error;
    }
  })());
});
