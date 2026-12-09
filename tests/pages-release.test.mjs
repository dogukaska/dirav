import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { test } from 'node:test';

test('the Pages document and service worker use the same release', async () => {
  const [html, worker] = await Promise.all([
    readFile(new URL('../index.html', import.meta.url), 'utf8'),
    readFile(new URL('../sw.js', import.meta.url), 'utf8'),
  ]);
  const documentRelease = html.match(/data-release="([a-f0-9]{16})"/)?.[1];
  const workerRelease = worker.match(/const version = '([a-f0-9]{16})'/)?.[1];
  assert.ok(documentRelease, 'Missing release in index.html');
  assert.equal(workerRelease, documentRelease, 'Run npm run build:pages and commit index.html and sw.js together');
});
