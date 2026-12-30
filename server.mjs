import { serviceIcons } from './public/services.js';
import { readFile } from 'node:fs/promises';
import { createServer } from 'node:http';
import { createMarket } from './public/quote-feed.js';

const host = process.env.HOST ?? '127.0.0.1';
const port = Number(process.env.PORT ?? 3000);
const staticFiles = new Map([
  ...['vendor/inter-latin-wght-normal.woff2', 'vendor/inter-latin-ext-wght-normal.woff2']
    .map(path => ['/' + path, [path, 'font/woff2']]),
  ...serviceIcons.map(path => ['/' + path, [path, 'image/png']]),
  ['/', ['index.html', 'text/html; charset=utf-8']],
  ['/style.css', ['style.css', 'text/css; charset=utf-8']],
  ['/logo.svg', ['logo.svg', 'image/svg+xml']],
  ...['pagination', 'extra-logos', 'services', 'insights', 'theme', 'app', 'model', 'spending-model', 'spending-ui', 'spending-csv', 'purpose-model', 'purpose-ui', 'market', 'quote-feed', 'purchase-prices', 'trend', 'trend-data', 'asset-chart', 'movements-csv', 'money-input', 'date-picker', 'tooltip', 'allocation', 'goal-meter', 'total-counter',
    'account', 'cloud', 'cloud-config', 'vendor/supabase'].map(name => ['/' + name + '.js', [name + '.js', 'text/javascript; charset=utf-8']]),
]);
const files = new Map(await Promise.all([...staticFiles].map(async ([path, [name, type]]) => [
  path, { type, data: await readFile(new URL('./public/' + name, import.meta.url)) },
])));

const subscribers = new Set();
const { start, snapshot } = createMarket(data => {
  if (!subscribers.size) return;
  const packet = 'data: ' + JSON.stringify(data) + '\n\n';
  for (const subscriber of subscribers) {
    if (subscriber.writableLength < 65_536) subscriber.write(packet);
    else subscriber.end();
  }
}, { headers: { 'Accept-Encoding': 'gzip' } });
start();

const server = createServer((req, res) => {
  res.setHeader('Cache-Control', 'no-store');
  res.setHeader('X-Content-Type-Options', 'nosniff');
  res.setHeader('Referrer-Policy', 'no-referrer');
  const path = req.url?.split('?')[0];
  if (req.method !== 'GET' && req.method !== 'HEAD') {
    res.writeHead(405, { Allow: 'GET, HEAD' }).end();
    return;
  }
  if (path === '/api/market') {
    res.writeHead(200, { 'Content-Type': 'application/json; charset=utf-8' });
    res.end(JSON.stringify(snapshot()));
    return;
  }
  if (path === '/api/market/stream' && req.method === 'GET') {
    res.writeHead(200, {
      'Content-Type': 'text/event-stream; charset=utf-8',
      'Cache-Control': 'no-store, no-transform',
      'X-Accel-Buffering': 'no',
    });
    res.write('data: ' + JSON.stringify(snapshot()) + '\n\n');
    subscribers.add(res);
    res.once('close', () => subscribers.delete(res));
    return;
  }

  const file = files.get(path);
  if (!file) {
    res.writeHead(404, { 'Content-Type': 'text/plain; charset=utf-8' }).end('Sayfa bulunamadı.');
    return;
  }
  res.writeHead(200, { 'Content-Type': file.type, 'Content-Length': file.data.length }).end(file.data);
});

server.listen(port, host, () => console.log('Dirav · http://' + host + ':' + port));
