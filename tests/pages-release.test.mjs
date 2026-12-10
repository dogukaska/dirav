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

test('original dashboard layout is restored without the appearance selector', async () => {
  const html = await readFile(new URL('../public/index.html', import.meta.url), 'utf8');
  const savings = html.slice(html.indexOf('id="page-overview"'), html.indexOf('id="page-goals"'));
  const history = html.slice(html.indexOf('id="page-history"'), html.indexOf('id="spending-heading"'));
  const spending = html.slice(html.indexOf('id="spending-overview"'), html.indexOf('id="spending-entries"'));
  assert.match(savings, /class="allocation-ring"/);
  assert.match(savings, /data-transaction="add"/);
  assert.match(savings, /data-transaction="subtract"/);
  assert.doesNotMatch(savings, /id="trend-chart"/);
  assert.match(history, /id="trend-chart"/);
  assert.match(spending, /class="allocation-ring"/);
  assert.match(spending, /id="spending-calendar-month"/);
  assert.doesNotMatch(html, /id="layout-choice"/);
});
