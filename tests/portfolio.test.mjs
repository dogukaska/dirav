import assert from 'node:assert/strict';
import { test } from 'node:test';
import { changeMovement, costsFor, mergeBackup, newLedger, scale, validateBackup } from '../public/model.js';
import { exportMovements, importMovements } from '../public/movements-csv.js';
import { summarizeTrend, trendByAsset, trendPoints } from '../public/trend-data.js';

const at = Date.parse('2025-12-01T12:00:00Z');
const purchase = { date: '2025-12-01', price: 40, priceDate: '2025-12-01', source: 'manual', updatedAt: at };
const sale = { price: 50, fee: 3, updatedAt: at + 1 };
function movement(sequence, mode, quantity, extra) {
  return { id: '00000000-0000-4000-8000-' + String(sequence).padStart(12, '0'),
    at: at + sequence, code: 'USD', units: quantity * scale, note: '', mode, ...extra };
}

test('sale uses the moving average before the withdrawal and subtracts the fee', () => {
  const entries = [movement(1, 'add', 5, { purchase: { ...purchase, price: 30 } }),
    movement(2, 'add', 5, { purchase }), movement(3, 'subtract', 3, { sale })];
  const history = new Map();
  const positions = costsFor(entries, history);
  assert.deepEqual(history.get(entries[2].id), { balance: 7 * scale, realized: 42 });
  const { units, known, cost } = positions.get('USD');
  assert.equal(units, 7 * scale);
  assert.equal(known, units);
  assert.ok(Math.abs(cost - 245) < 1e-9);
  assert.equal(history.get(entries[0].id).balance, 5 * scale);
});

test('missing sale price or partly unknown acquisition cost leaves profit unknown', () => {
  for (const entries of [
    [movement(1, 'add', 5, { purchase }), movement(2, 'subtract', 3)],
    [movement(1, 'add', 5, { purchase }), movement(2, 'add', 2), movement(3, 'subtract', 3, { sale })],
  ]) {
    const history = new Map();
    costsFor(entries, history);
    assert.equal(history.get(entries.at(-1).id).realized, null);
  }
});

test('sale price changes and removal survive merge in both directions and CSV export', async () => {
  const original = movement(2, 'subtract', 3, { sale });
  const old = { ...newLedger(), transactions: [movement(1, 'add', 5, { purchase }), original] };
  const updated = changeMovement(old, original, 3 * scale, { price: null, fee: 0 });
  assert.equal(updated.transactions[1].sale.price, null);
  assert.equal(mergeBackup(old, updated).transactions[1].sale.price, null);
  assert.equal(mergeBackup(updated, old).transactions[1].sale.price, null);
  assert.throws(() => changeMovement(updated, original, 2 * scale));
  for (const ledger of [old, updated]) {
    const csv = exportMovements(ledger.transactions);
    assert.deepEqual(await importMovements(csv, '2025-12-31'), ledger.transactions);
  }
});

test('dated goals persist and older backups without dates remain valid', () => {
  const old = { ...newLedger(), goal: { currency: 'USD', units: 100 * scale, updatedAt: 1 } };
  const dated = { ...old, goal: { ...old.goal, date: '2026-03-31', updatedAt: 2 } };
  assert.deepEqual(validateBackup(old), old);
  assert.deepEqual(validateBackup(dated), dated);
  assert.equal(mergeBackup(dated, old).goal.date, '2026-03-31');
  assert.throws(() => validateBackup({ ...dated, goal: { ...dated.goal, date: '2026-02-31' } }));
});

test('known assets still show their change when a different asset has no price', () => {
  const entries = [
    { day: 1, code: 'USD', mode: 'add', units: 10 * scale, price: 40 },
    { day: 2, code: 'EUR', mode: 'add', units: scale, price: 55 },
  ];
  const [open, end] = trendPoints(entries, 1, 2, (code, day) => code === 'USD' ? 40 + day : undefined, () => undefined);
  assert.deepEqual(trendByAsset(open, end), [['USD', 10], ['EUR', null]]);
  assert.equal(summarizeTrend(open, [end]).change, null);
});
