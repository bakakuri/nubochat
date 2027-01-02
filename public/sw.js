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

// ---- შეტყობინებები (აიფონი და ბრაუზერი) ----
self.addEventListener('push', (e) => {
  let note = {};
  try { note = e.data.json(); } catch { /* ცარიელი */ }
  // აიფონი ყოველ მიღებულზე შეტყობინების ჩვენებას ითხოვს.
  e.waitUntil(self.registration.showNotification(note.title || 'Nubo', {
    body: note.body || '', icon: '/icon-192.png', data: { chat: note.chat },
    ...(note.chat ? { tag: `chat-${note.chat}`, renotify: true } : {}),
  }));
});
self.addEventListener('notificationclick', (e) => {
  e.notification.close();
  const chat = String(e.notification.data?.chat || '');
  const hash = /^g\d+$/.test(chat) ? `#/group/${chat.slice(1)}` : /^\d+$/.test(chat) ? `#/chat/${chat}` : '#/';
  e.waitUntil((async () => {
    const [open] = await self.clients.matchAll({ type: 'window', includeUncontrolled: true });
    if (!open) return self.clients.openWindow(`/${hash}`);
    await open.focus();
    open.postMessage({ type: 'open', hash });
  })());
});
