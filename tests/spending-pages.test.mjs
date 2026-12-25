import assert from 'node:assert/strict';
import { test } from 'node:test';
import { spendingPage } from '../public/spending-ui.js';

test('expense pages replace the previous rows and cover all results exactly once', () => {
  const rows = Array.from({ length: 61 }, (_, i) => i);
  const pages = Array.from({ length: 7 }, (_, i) => spendingPage(rows, i + 1));
  assert.equal(pages[0].count, 7);
  assert.ok(pages.every(page => page.rows.length <= 10));
  assert.deepEqual(pages.flatMap(page => page.rows), rows);
  assert.deepEqual(pages.at(-1).rows, [60]);
});

test('deleting the final item on a page returns to the last populated page', () => {
  const rows = Array.from({ length: 10 }, (_, i) => i);
  assert.deepEqual(spendingPage([...rows, 10], 2), { page: 2, count: 2, rows: [10] });
  assert.deepEqual(spendingPage(rows, 2), { page: 1, count: 1, rows });
  assert.deepEqual(spendingPage([], 7), { page: 1, count: 1, rows: [] });
});
