const prefix = 'dirav-app-shell-';
const version = 'de1bacdbb8f9f7af';
const cacheName = prefix + version;
const scope = new URL(self.registration.scope);
const files = [
  "./",
  "./index.html",
  "./manifest.webmanifest",
  "./public/vendor/inter-latin-wght-normal.woff2",
  "./public/vendor/inter-latin-ext-wght-normal.woff2",
  "./public/pagination.js",
  "./public/extra-logos.js",
  "./public/services.js",
  "./public/icons/services/antigravity.png",
  "./public/icons/services/codex.png",
  "./public/icons/services/claude.png",
  "./public/icons/services/grokbot.png",
  "./public/icons/services/grok.png",
  "./public/icons/services/openai.png",
  "./public/icons/services/gemini.png",
  "./public/icons/services/perplexity.png",
  "./public/icons/services/copilot.png",
  "./public/icons/services/cursor.png",
  "./public/icons/services/deepseek.png",
  "./public/icons/services/openclaw.png",
  "./public/icons/services/duolingo.png",
  "./public/icons/services/netflix.png",
  "./public/icons/services/spotify.png",
  "./public/icons/services/notion.png",
  "./public/icons/services/one.google.png",
  "./public/icons/services/figma.png",
  "./public/icons/services/dropbox.png",
  "./public/icons/services/youtube.png",
  "./public/icons/services/icloud.png",
  "./public/icons/services/disneyplus.png",
  "./public/icons/services/primevideo.png",
  "./public/icons/services/music.apple.png",
  "./public/icons/services/apple.png",
  "./public/icons/services/github.png",
  "./public/icons/services/canva.png",
  "./public/icons/services/max.png",
  "./public/icons/services/exxen.png",
  "./public/icons/services/adobe.png",
  "./public/icons/services/twitch.png",
  "./public/style.css",
  "./public/insights.js",
  "./public/theme.js",
  "./public/app.js",
  "./public/model.js",
  "./public/spending-model.js",
  "./public/spending-ui.js",
  "./public/spending-csv.js",
  "./public/purpose-model.js",
  "./public/purpose-ui.js",
  "./public/market.js",
  "./public/quote-feed.js",
  "./public/purchase-prices.js",
  "./public/logo.svg",
  "./public/trend.js",
  "./public/trend-data.js",
  "./public/asset-chart.js",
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
