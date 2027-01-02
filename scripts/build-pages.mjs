import { serviceIcons } from '../public/services.js';
import { createHash } from 'node:crypto';
import { readFile, writeFile } from 'node:fs/promises';

const root = new URL('../', import.meta.url);
const source = new URL('public/', root);
const assets = [
  'vendor/inter-latin-wght-normal.woff2', 'vendor/inter-latin-ext-wght-normal.woff2',
  'pagination.js', 'extra-logos.js', 'services.js', ...serviceIcons,
  'style.css', 'insights.js', 'theme.js', 'app.js', 'model.js', 'spending-model.js', 'spending-ui.js', 'spending-csv.js', 'purpose-model.js', 'purpose-ui.js', 'market.js', 'quote-feed.js', 'purchase-prices.js', 'logo.svg',
  'trend.js', 'trend-data.js', 'asset-chart.js', 'movements-csv.js', 'money-input.js', 'date-picker.js', 'tooltip.js', 'allocation.js', 'goal-meter.js', 'total-counter.js',
  'account.js', 'cloud.js', 'cloud-config.js', 'vendor/supabase.js',
  'icons/icon-192.png', 'icons/icon-512.png', 'icons/apple-touch-icon.png',
];
const assetPaths = assets.map(path => './public/' + path);
const shellPaths = ['./', './index.html', './manifest.webmanifest', ...assetPaths];

const html = (await readFile(new URL('index.html', source), 'utf8'))
  .replace('<html lang="tr">', '<html lang="tr" data-market="direct" data-release="%%DIRAV_RELEASE%%">')
  .replace("connect-src 'self' ", "connect-src 'self' wss://data-stream.binance.vision wss://hrmsocketonly.haremaltin.com https://finans.truncgil.com ")
  .replace(/(["'])\.\/(logo\.svg|style\.css|theme\.js|app\.js)\1/g, '$1./public/$2$1')
  .replace('  <title>', [
    '  <link rel="manifest" href="./manifest.webmanifest">',
    '  <link rel="apple-touch-icon" href="./public/icons/apple-touch-icon.png">',
    '  <title>',
  ].join('\n'));

const manifest = JSON.parse(await readFile(new URL('manifest.webmanifest', source), 'utf8'));
for (const icon of manifest.icons) icon.src = icon.src.replace('./', './public/');
const manifestText = JSON.stringify(manifest, null, 2) + '\n';

const worker = (await readFile(new URL('sw.js', source), 'utf8'))
  .replace("JSON.parse('%%DIRAV_SHELL%%')", JSON.stringify(shellPaths, null, 2));
const hash = createHash('sha256').update(worker).update(html).update(manifestText);
for (const path of assets) hash.update(path).update(await readFile(new URL(path, source)));
const release = hash.digest('hex').slice(0, 16);
const workerText = worker.replace('%%DIRAV_RELEASE%%', release);

await Promise.all([
  writeFile(new URL('index.html', root), html.replace('%%DIRAV_RELEASE%%', release)),
  writeFile(new URL('manifest.webmanifest', root), manifestText),
  writeFile(new URL('sw.js', root), workerText),
]);
console.log('GitHub Pages dosyaları hazır.');
