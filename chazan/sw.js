// Keeps the clock working without internet. It opens from the copy on the phone, and fetches a newer one for next time.
const NAME = 'chazan-clock', FILES = ['./', 'manifest.json', 'icon-192.png', 'icon-512.png'];
addEventListener('install', e => { skipWaiting(); e.waitUntil(caches.open(NAME).then(c => c.addAll(FILES.map(f => new Request(f, { cache: 'reload' }))))); });
addEventListener('activate', e => e.waitUntil(clients.claim()));
addEventListener('fetch', e => {
  if (e.request.method !== 'GET' || !e.request.url.startsWith(registration.scope)) return;
  e.respondWith(caches.open(NAME).then(async cache => {
    const page = e.request.mode === 'navigate' ? './' : e.request;
    const kept = await cache.match(page, { ignoreSearch: true });
    const newer = fetch(page, { cache: 'no-cache' }).then(r => { if (r.ok) cache.put(page, r.clone()); return r; });
    if (!kept) return newer;
    e.waitUntil(newer.catch(() => {}));
    return kept;
  }));
});
