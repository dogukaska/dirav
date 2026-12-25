import assert from 'node:assert/strict';
import { test } from 'node:test';
import { pageOf } from '../public/pagination.js';

test('expense and savings pages replace the previous rows and cover all results exactly once', () => {
  const rows = Array.from({ length: 61 }, (_, i) => i);
  const pages = Array.from({ length: 7 }, (_, i) => pageOf(rows, i + 1));
  assert.equal(pages[0].count, 7);
  assert.ok(pages.every(page => page.rows.length <= 10));
  assert.deepEqual(pages.flatMap(page => page.rows), rows);
  assert.deepEqual(pages.at(-1).rows, [60]);
});

test('deleting the final item on a page returns to the last populated page', () => {
  const rows = Array.from({ length: 10 }, (_, i) => i);
  assert.deepEqual(pageOf([...rows, 10], 2), { page: 2, count: 2, rows: [10] });
  assert.deepEqual(pageOf(rows, 2), { page: 1, count: 1, rows });
  assert.deepEqual(pageOf([], 7), { page: 1, count: 1, rows: [] });
});

test('sorting all subscriptions before pagination preserves the list and monthly totals', () => {
  const plans = Array.from({ length: 21 }, (_, i) => ({ cents: (i + 1) * 100 }));
  const ordered = [...plans].sort((a, b) => b.cents - a.cents);
  const pages = [1, 2, 3].map(page => pageOf(ordered, page).rows);
  assert.deepEqual(pages.map(rows => rows.length), [10, 10, 1]);
  assert.deepEqual(pages.map(rows => rows[0].cents), [2100, 1100, 100]);
  assert.equal(ordered.reduce((sum, row) => sum + row.cents, 0), 23100);
});
