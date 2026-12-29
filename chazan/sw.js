// A page that used to be here kept a copy of itself for when there is no internet. This clears that copy, and then itself.
addEventListener('install', () => skipWaiting());
addEventListener('activate', e => e.waitUntil(caches.delete('chazan-clock').then(() => registration.unregister()).then(() => clients.matchAll({ type: 'window' })).then(all => all.forEach(c => c.navigate(c.url).catch(() => {})))));
