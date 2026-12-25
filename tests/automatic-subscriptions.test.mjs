import assert from 'node:assert/strict';
import { test } from 'node:test';
import { mergeBackup, newLedger, validateBackup } from '../public/model.js';
import { activeExpenses, nextSubscriptionDue, recordDueSubscriptions, recordSubscriptionPayment,
  saveSpendingRow, subscriptionMonth } from '../public/spending-model.js';

function example(overrides = {}) {
  const plan = { id: crypto.randomUUID(), firstDue: '2028-01-31', interval: 'monthly',
    title: 'Müzik', cents: 9800, ...overrides };
  return saveSpendingRow(newLedger(), 'subscriptions', plan);
}

test('catch-up records missed billing dates once, clamps February and respects the final installment', () => {
  const start = example({ installments: 3, priceHistory: [{date:'2028-03-01', cents: 7200}] });
  assert.equal(recordDueSubscriptions(start, '2028-01-30'), start);
  const data = recordDueSubscriptions(start, '2028-07-01');
  assert.deepEqual(data.expenses.map(r => [r.date, r.cents]), [
    ['2028-01-31',7200], ['2028-02-29',7200], ['2028-03-31',9800],
  ]);
  assert.equal(nextSubscriptionDue(data.subscriptions[0], data.expenses), null);
  assert.equal(recordDueSubscriptions(data, '2029-07-01'), data);
  assert.deepEqual(validateBackup(data).expenses, data.expenses);
});

test('automatic yearly charges merge across devices and stop after cancellation', () => {
  const start = example({ firstDue: '2024-02-29', interval: 'yearly' });
  const a = recordDueSubscriptions(start, '2025-02-28');
  const b = recordDueSubscriptions(start, '2025-03-02');
  const merged = mergeBackup(a,b);
  assert.deepEqual(merged.expenses.map(r => r.date), ['2024-02-29','2025-02-28']);
  const cancelled = saveSpendingRow(merged,'subscriptions',{id:start.subscriptions[0].id,deleted:true});
  assert.equal(recordDueSubscriptions(cancelled,'2030-05-01'),cancelled);
});

test('legacy early payments and intentionally removed charges cannot be duplicated', () => {
  const start = example();
  const plan = start.subscriptions[0];
  const paid = recordSubscriptionPayment(start, plan.id, '2028-01-31', '2028-01-28');
  const data = recordDueSubscriptions(paid, '2028-02-29');
  assert.deepEqual(data.expenses.map(r => r.date), ['2028-01-28','2028-02-29']);
  const removed = saveSpendingRow(data, 'expenses', {...data.expenses[1],deleted:true});
  const next = recordDueSubscriptions(removed, '2028-03-31');
  assert.deepEqual(activeExpenses(next).map(r => r.date), ['2028-01-28','2028-03-31']);
  assert.equal(subscriptionMonth([plan], next.expenses, '2028-02').remaining, 0);
  assert.equal(nextSubscriptionDue(plan,next.expenses), '2028-04-30');
});

test('changing the billing day does not post a second charge for the same month', () => {
  const data = recordDueSubscriptions(example({firstDue:'2028-01-10'}),'2028-01-10');
  const edited = saveSpendingRow(data,'subscriptions',{...data.subscriptions[0],firstDue:'2028-01-14'});
  const next = recordDueSubscriptions(edited,'2028-02-14');
  assert.deepEqual(next.expenses.map(row => row.date), ['2028-01-10','2028-02-14']);
});

test('one-time plans contribute one payment even after restoring a backup months later', () => {
  const start = example({ installments: 1 });
  const plan = start.subscriptions[0];
  assert.equal(subscriptionMonth([plan], [], '2028-01').remaining, 9800);
  assert.equal(subscriptionMonth([plan], [], '2028-02').remaining, 0);
  const data = recordDueSubscriptions(validateBackup(start), '2028-09-20');
  assert.deepEqual(data.expenses.map(r => [r.date, r.cents]), [['2028-01-31', 9800]]);
  assert.equal(nextSubscriptionDue(plan, data.expenses), null);
  assert.equal(recordDueSubscriptions(data, '2030-01-31'), data);
});

test('monthly and yearly renewals post the full amount only on their billing dates', () => {
  const monthly = recordDueSubscriptions(example(), '2028-03-30');
  assert.deepEqual(monthly.expenses.map(r => r.date), ['2028-01-31', '2028-02-29']);
  const annual = recordDueSubscriptions(example({ interval: 'yearly' }), '2029-01-30');
  assert.deepEqual(annual.expenses.map(r => [r.date,r.cents]), [['2028-01-31',9800]]);
  assert.equal(nextSubscriptionDue(annual.subscriptions[0], annual.expenses), '2029-01-31');
});

test('stopping yearly renewal keeps the paid expense and clears future calendar entries', () => {
  const paid = recordDueSubscriptions(example({ interval: 'yearly' }), '2028-02-01');
  const plan = paid.subscriptions[0];
  const once = validateBackup(saveSpendingRow(paid, 'subscriptions', { ...plan, installments: 1 }));
  assert.equal(nextSubscriptionDue(once.subscriptions[0], once.expenses), null);
  assert.equal(subscriptionMonth(once.subscriptions, once.expenses, '2029-01').events.length, 0);
  assert.deepEqual(recordDueSubscriptions(once, '2030-02-01').expenses, paid.expenses);
  assert.throws(() => example({ interval: 'yearly', installments: 2 }));
  const resumed = saveSpendingRow(once, 'subscriptions', plan);
  assert.equal(nextSubscriptionDue(resumed.subscriptions[0], resumed.expenses), '2029-01-31');
});
