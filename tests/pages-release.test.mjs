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

test('the two independent overview layouts own their graphs and no layout chooser remains', async () => {
  const html = await readFile(new URL('../public/index.html', import.meta.url), 'utf8');
  const savings = html.slice(html.indexOf('id="page-overview"'), html.indexOf('id="page-goals"'));
  const spending = html.slice(html.indexOf('id="spending-overview"'), html.indexOf('id="spending-entries"'));
  assert.match(savings, /id="trend-chart"/);
  assert.match(savings, /id="allocation-segments"/);
  assert.doesNotMatch(savings, /id="spending-year-chart"/);
  assert.match(spending, /id="spending-year-chart"/);
  assert.match(spending, /id="spending-distribution-segments"/);
  assert.doesNotMatch(spending, /id="trend-chart"/);
  assert.doesNotMatch(html, /id="layout-choice"/);
  assert.equal((html.match(/id="trend-chart"/g) ?? []).length, 1);
});
