const prefix = 'dirav-app-shell-';
const version = '%%DIRAV_RELEASE%%';
const cacheName = prefix + version;
const scope = new URL(self.registration.scope);
const files = JSON.parse('%%DIRAV_SHELL%%');
const shell = new Set(files.map(path => new URL(path, scope).href));

self.addEventListener('install', event => {
  event.waitUntil((async () => {
    const cache = await caches.open(cacheName);
    await Promise.all([...shell].map(async key => {
      const url = new URL(key);
      url.searchParams.set('release', version);
      const response = await fetch(url, { cache: 'reload' });
      if (!response.ok) throw new Error('Dirav dosyası alınamadı.');
      if (response.headers.get('content-type')?.includes('text/html')
          && !(await response.clone().text()).includes(`data-release="${version}"`)) {
        throw new Error('Dirav yayını henüz hazır değil.');
      }
      await cache.put(key, response);
    }));
    await self.skipWaiting();
  })());
});

self.addEventListener('activate', event => {
  event.waitUntil((async () => {
    const keys = await caches.keys();
    await Promise.all(keys.filter(key => key.startsWith(prefix) && key !== cacheName).map(key => caches.delete(key)));
    await self.clients.claim();
  })());
});

self.addEventListener('fetch', event => {
  if (event.request.method !== 'GET') return;
  const url = new URL(event.request.url);
  url.search = '';
  const key = url.href;
  if (!shell.has(key)) return;
  event.respondWith((async () => {
    const cache = await caches.open(cacheName);
    return await cache.match(key) ?? fetch(event.request);
  })());
});
