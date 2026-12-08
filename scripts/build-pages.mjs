import { createHash } from 'node:crypto';
import { mkdir, readFile, writeFile } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';

const source = new URL('../public/', import.meta.url);
const destination = new URL('../dist/pages/', import.meta.url);
const assets = [
  'style.css', 'app.js', 'model.js', 'market.js', 'quote-feed.js', 'logo.svg', 'manifest.webmanifest',
  'icons/icon-192.png', 'icons/icon-512.png', 'icons/apple-touch-icon.png',
];
const files = new Map(await Promise.all(assets.map(async path => [path, await readFile(new URL(path, source))])));
const html = (await readFile(new URL('index.html', source), 'utf8'))
  .replace('<html lang="tr">', '<html lang="tr" data-market="direct">')
  .replace("connect-src 'self';", "connect-src 'self' wss://hrmsocketonly.haremaltin.com https://finans.truncgil.com;")
  .replace('  <title>', [
    '  <link rel="manifest" href="./manifest.webmanifest">',
    '  <link rel="apple-touch-icon" href="./icons/apple-touch-icon.png">',
    '  <title>',
  ].join('\n'));
files.set('index.html', html);

const worker = await readFile(new URL('sw.js', source), 'utf8');
const hash = createHash('sha256').update(worker);
for (const [name, bytes] of files) hash.update(name).update(bytes);
files.set('sw.js', worker.replace('%%DIRAV_RELEASE%%', hash.digest('hex').slice(0, 16)));

await mkdir(new URL('icons/', destination), { recursive: true });
await Promise.all([...files].map(([path, bytes]) => writeFile(new URL(path, destination), bytes)));
console.log('GitHub Pages: ' + fileURLToPath(destination));
