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
  assert.doesNotMatch(spending, /upcoming-link|spending-upcoming-total|Abonelik ekle/);
  assert.match(spending, /id="recent-expenses"/);
  assert.match(html, /data-new-spending="subscriptions"/);
  const entries = html.slice(html.indexOf('id="spending-entries"'), html.indexOf('id="spending-subscriptions"'));
  assert.match(entries, /id="expense-reports"/);
  for (const id of ['spending-calendar-month', 'spending-year-summary', 'spending-categories']) {
    assert.equal(spending.includes('id="' + id + '"'), false);
    assert.ok(entries.includes('id="' + id + '"'));
  }
  assert.doesNotMatch(html, /id="layout-choice"/);
});

test('both published and local footers agree with the package version', async () => {
  const {version} = JSON.parse(await readFile(new URL('../package.json', import.meta.url),'utf8'));
  for (const path of ['../index.html','../public/index.html']) {
    const html = await readFile(new URL(path, import.meta.url),'utf8');
    assert.ok(html.includes('<strong id="app-version">v'+version+'</strong>'));
  }
});

test('savings history and expenses share pagination in the offline release', async () => {
  const html = await readFile(new URL('../index.html', import.meta.url), 'utf8');
  const worker = await readFile(new URL('../sw.js', import.meta.url), 'utf8');
  assert.match(html, /id="history-pages"/);
  assert.doesNotMatch(html, /id="history-(toggle|more)"/);
  assert.ok(worker.includes('./public/pagination.js'));
});

test('expense views start with transactions and use separate report and calendar panels', async () => {
  const html = await readFile(new URL('../public/index.html', import.meta.url), 'utf8');
  const entries = html.slice(html.indexOf('id="spending-entries"'), html.indexOf('id="spending-subscriptions"'));
  for (const group of ['view', 'report']) {
    const controls = [...entries.matchAll(new RegExp('data-' + group + '="([^"]+)" aria-pressed="(true|false)"', 'g'))];
    assert.equal(controls.length, 3);
    assert.deepEqual(controls.map(m => m[2]), ['true', 'false', 'false']);
    for (const [, id, pressed] of controls) {
      const panel = entries.match(new RegExp('<(?:section|div) id="' + id + '"[^>]*>'));
      assert.equal(panel[0].includes(' hidden'), pressed === 'false');
    }
  }
  assert.doesNotMatch(entries.slice(entries.indexOf('id="expense-reports"')), /<details/);
});
