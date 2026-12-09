import assert from 'node:assert/strict';
import { test } from 'node:test';
import { changeMovement, mergeBackup, newLedger, restoreMovement, scale, validateBackup } from '../public/model.js';
import { activeExpenses, nextSubscriptionDue, recordSubscriptionPayment, saveSpendingRow, spendingSummary } from '../public/spending-model.js';

test('monthly comparison uses the same elapsed period and calendar months', () => {
  const rows = [
    { category: 'groceries', date: '2026-03-30', cents: 3_200 },
    { category: 'groceries', date: '2026-03-31', cents: 8_300 },
    { category: 'groceries', date: '2026-02-28', cents: 1_500 },
    { category: 'dining', date: '2026-02-15', cents: 4_000 },
  ];
  const summary = spendingSummary(rows, '2026-03-30');
  assert.equal(summary.previousDate, '2026-02-28');
  assert.equal(summary.total, 3_200);
  assert.equal(summary.previousTotal, 5_500);
  assert.deepEqual(summary.categories.map(({ key, change }) => [key, change]), [['groceries', 1_700], ['dining', -4_000]]);
});

test('monthly subscription keeps its billing day and concurrent payments merge once', () => {
  const plan = { id: crypto.randomUUID(), title: 'Müzik', cents: 9_900, firstDue: '2028-01-31', interval: 'monthly' };
  const ledger = saveSpendingRow(newLedger(), 'subscriptions', plan);
  const left = recordSubscriptionPayment(ledger, plan.id, '2028-01-31', '2028-01-31');
  const right = recordSubscriptionPayment(ledger, plan.id, '2028-01-31', '2028-02-01');
  const merged = mergeBackup(left, right);
  assert.deepEqual(mergeBackup(right, left), merged);
  assert.equal(activeExpenses(merged).length, 1);
  assert.equal(nextSubscriptionDue(plan, merged.expenses), '2028-02-29');
  assert.throws(() => recordSubscriptionPayment(merged, plan.id, '2028-01-31'), /ödeme değişti/);
  const again = recordSubscriptionPayment(merged, plan.id, '2028-02-29', '2028-02-29');
  assert.equal(nextSubscriptionDue(plan, again.expenses), '2028-03-31');
  assert.deepEqual(validateBackup(again).subscriptions, again.subscriptions);
});

test('a linked goal spend survives backup, deletion hides it and undo restores a single expense', () => {
  const goal = { id: crypto.randomUUID(), name: 'Tatil', category: 'travel', currency: 'TRY', units: 2 * scale, updatedAt: 0 };
  const expense = { id: crypto.randomUUID(), title: 'Bilet', cents: 15_000, category: 'transport', source: 'goal', date: '2026-12-09' };
  const add = { id: crypto.randomUUID(), mode: 'add', code: 'USD', units: 2 * scale, goalId: goal.id, at: 1, note: '' };
  const spend = { id: crypto.randomUUID(), mode: 'subtract', code: 'USD', units: scale, goalId: goal.id, at: 2, note: '', expenseId: expense.id };
  const ledger = { ...newLedger(), purposeGoals: [goal], transactions: [add, spend] };
  const saved = validateBackup(saveSpendingRow(ledger, 'expenses', expense));
  assert.equal(activeExpenses(saved).length, 1);
  const deleted = changeMovement(saved, spend, null);
  assert.equal(activeExpenses(mergeBackup(deleted, saved)).length, 0);
  const restored = restoreMovement(deleted, spend, undefined, crypto.randomUUID());
  assert.deepEqual(activeExpenses(mergeBackup(restored, saved)), activeExpenses(saved));
});

test('a spending tombstone takes precedence over an offline edit without resurrecting the row', () => {
  const expense = { id: crypto.randomUUID(), title: 'Market', cents: 100, category: 'groceries', date: '2026-12-09' };
  const initial = saveSpendingRow(newLedger(), 'expenses', expense);
  const removed = saveSpendingRow(initial, 'expenses', { id: expense.id, deleted: true });
  const edited = saveSpendingRow(removed, 'expenses', { ...expense, title: 'Yeni ad' });
  assert.equal(activeExpenses(mergeBackup(removed, edited)).length, 0);
  assert.deepEqual(mergeBackup(removed, edited), mergeBackup(edited, removed));
});
