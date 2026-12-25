import assert from 'node:assert/strict';
import { test } from 'node:test';
import { mergeBackup, newLedger, validateBackup } from '../public/model.js';
import { duplicatePlan, matchingPayments, removeDuplicatePlan, subscriptionConflict, activeExpenses, nextSubscriptionDue, recordDueSubscriptions, recordSubscriptionPayment,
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

test('September through November show recurring, yearly and single charges on the right dates', () => {
  let data = example({ firstDue: '2026-09-18', title: 'Spotify' });
  for (const plan of [{ title: 'Duolingo', firstDue: '2026-10-02', interval: 'yearly' },
    { title: 'Netflix', firstDue: '2026-11-04', interval: 'monthly', installments: 1 }]) {
    data = saveSpendingRow(data, 'subscriptions', { ...plan, id: crypto.randomUUID(), cents: 500 });
  }
  data = recordDueSubscriptions(data, '2026-12-25');
  const month = m => subscriptionMonth(data.subscriptions, data.expenses, '2026-' + m).events.map(e => e.title);
  assert.deepEqual(month('09'), ['Spotify']);
  assert.deepEqual(month('10'), ['Duolingo','Spotify']);
  assert.deepEqual(month('11'), ['Netflix','Spotify']);
  assert.deepEqual(month('12'), ['Spotify']);
});

function doubled() {
  let data = example({ title: 'Spotify', firstDue: '2026-09-18' });
  const keep = data.subscriptions[0];
  const second = { ...keep, title: ' SPOTİFY ', firstDue: '2026-10-18', id: crypto.randomUUID() };
  assert.equal(subscriptionConflict(data, second), keep);
  data = recordDueSubscriptions(saveSpendingRow(data, 'subscriptions', second), '2026-12-25');
  const drop = duplicatePlan(data, keep);
  return { data, keep, drop };
}

test('confirmed cleanup keeps unique charges, survives sync, and prevents another renewal', () => {
  const { data, keep, drop } = doubled();
  const matches = matchingPayments(data, keep, drop);
  assert.equal(matches.length, 3);
  const cleaned = removeDuplicatePlan(data, keep, drop, matches);
  const synced = recordDueSubscriptions(mergeBackup(data, cleaned), '2027-01-18');
  assert.equal(activeExpenses(synced).length, 5);
  assert.equal(synced.subscriptions.filter(p => !p.deleted).length, 1);
  assert.equal(subscriptionMonth(synced.subscriptions, synced.expenses, '2026-09').events.length, 1);
  assert.equal(subscriptionMonth(synced.subscriptions, synced.expenses, '2026-10').events.length, 1);
});

test('duplicate review preserves refunds, different amounts and edits made during review', () => {
  const { data, keep, drop } = doubled();
  const before = matchingPayments(data, keep, drop);
  let changed = saveSpendingRow(data, 'expenses', { ...before[0], cents: 5000 });
  changed = saveSpendingRow(changed, 'expenses', { ...before[1], refund: { cents: 300, date: before[1].date } });
  assert.throws(() => removeDuplicatePlan(changed, keep, drop, before));
  const after = matchingPayments(changed, keep, drop);
  assert.equal(after.length, 1);
  const cleaned = removeDuplicatePlan(changed, keep, drop, after);
  assert.equal(activeExpenses(cleaned).length, 6);
  assert.ok(activeExpenses(cleaned).some(e => e.refund));
  assert.ok(activeExpenses(cleaned).some(e => e.cents === 5000));
  assert.equal(duplicatePlan(data, { ...drop, cents: 1000 }), undefined);
});

test('subscription warning covers previous manual and cancelled charges, but skips unrelated amounts', () => {
  const data = example({ title: 'Spotify' });
  const candidate = { ...data.subscriptions[0], id: crypto.randomUUID() };
  const paid = recordDueSubscriptions(data, '2028-01-31');
  const stopped = saveSpendingRow(paid, 'subscriptions', { id: data.subscriptions[0].id, deleted: true });
  assert.equal(subscriptionConflict(stopped, candidate, '2028-01-31').id, paid.expenses[0].id);
  const manual = { title: 'SPOTIFY', date: candidate.firstDue, cents: candidate.cents, id: crypto.randomUUID() };
  assert.equal(subscriptionConflict({expenses:[manual]}, candidate, '2028-01-31'), manual);
  assert.equal(subscriptionConflict(data, { ...candidate, cents: 222 }), undefined);
});

test('the calendar shows future dates but the monthly total counts only posted charges', () => {
  let data = example({ title: 'Spotify', firstDue: '2026-09-18' });
  data = saveSpendingRow(data, 'subscriptions', { id: crypto.randomUUID(), title: 'Netflix',
    interval: 'monthly', cents: 4500, firstDue: '2026-12-28' });
  data = recordDueSubscriptions(data, '2026-12-25');
  const month = subscriptionMonth(data.subscriptions, data.expenses, '2026-12');
  assert.deepEqual(month.events.map(e => [e.title, e.date, e.kind]), [
    ['Spotify', '2026-12-18', 'paid'], ['Netflix', '2026-12-28', 'due'],
  ]);
  assert.equal(month.remaining, 4500);
  assert.equal(month.total, 9800);
  assert.equal(subscriptionMonth(data.subscriptions, data.expenses, '2027-01').total, 0);
  const settled = recordDueSubscriptions(data, '2026-12-28');
  const end = subscriptionMonth(settled.subscriptions, settled.expenses, '2026-12');
  assert.equal(end.remaining, 0);
  assert.equal(end.total, 14300);
  assert.equal(recordDueSubscriptions(settled, '2026-12-29'), settled);
  assert.deepEqual(end.events.map(e => e.kind), ['paid', 'paid']);
});
