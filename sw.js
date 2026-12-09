const prefix = 'dirav-app-shell-';
const version = '7b890576fd37ac45';
const cacheName = prefix + version;
const scope = new URL(self.registration.scope);
const files = [
  "./",
  "./index.html",
  "./manifest.webmanifest",
  "./public/style.css",
  "./public/theme.js",
  "./public/app.js",
  "./public/model.js",
  "./public/purpose-model.js",
  "./public/purpose-ui.js",
  "./public/market.js",
  "./public/quote-feed.js",
  "./public/purchase-prices.js",
  "./public/logo.svg",
  "./public/trend.js",
  "./public/trend-data.js",
  "./public/movements-csv.js",
  "./public/money-input.js",
  "./public/date-picker.js",
  "./public/tooltip.js",
  "./public/allocation.js",
  "./public/goal-meter.js",
  "./public/total-counter.js",
  "./public/account.js",
  "./public/cloud.js",
  "./public/cloud-config.js",
  "./public/vendor/supabase.js",
  "./public/icons/icon-192.png",
  "./public/icons/icon-512.png",
  "./public/icons/apple-touch-icon.png"
];
const shell = new Set(files.map(path => new URL(path, scope).href));

self.addEventListener('install', event => {
  event.waitUntil((async () => {
    const cache = await caches.open(cacheName);
    await cache.addAll([...shell].map(url => new Request(url, { cache: 'reload' })));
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
