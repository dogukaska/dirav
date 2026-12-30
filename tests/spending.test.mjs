import assert from 'node:assert/strict';
import { test } from 'node:test';
import { balancesFor, changeMovement, mergeBackup, newLedger, restoreMovement, scale, validateBackup } from '../public/model.js';
import { purposeBalances } from '../public/purpose-model.js';
import { planSpendingImport, readSpendingCsv, selectSpendingRows, undoSpendingImport } from '../public/spending-csv.js';
import { addExpenseInstallments, expenseInstallments, spendingCalendar, undoExpenseInstallments, activeExpenses, deleteExpenseFromSavings, editExpenseFromSavings, expenseEntries, nextSubscriptionDue, recordSubscriptionPayment,
  restoreExpenseFromSavings, saveExpenseFromSavings, saveSpendingRow, spendingSummary, upcomingSubscriptionTotal } from '../public/spending-model.js';

test('a refund is counted in its own month and category while the original expense and savings stay intact', () => {
  const expense = { id: crypto.randomUUID(), title: 'Kitap', cents: 100_000, category: 'shopping',
    date: '2026-11-05', refund: { cents: 30_000, date: '2026-12-08' } };
  const deposit = { id: crypto.randomUUID(), mode: 'add', code: 'TRY', units: 2_000 * scale, at: 1, note: '' };
  const ledger = saveExpenseFromSavings({ ...newLedger(), transactions: [deposit] }, expense, { code: 'TRY', units: 1_000 * scale });
  const data = validateBackup(ledger);
  const entries = expenseEntries(activeExpenses(data));
  const summary = spendingSummary(entries, '2026-12-09');
  assert.equal(summary.previousTotal, 100_000);
  assert.equal(summary.total, -30_000);
  assert.equal(summary.categories[0].key, 'shopping');
  assert.equal(balancesFor(data.transactions).get('TRY'), 1_000 * scale);
  assert.throws(() => changeMovement(data, data.transactions.at(-1), 200 * scale), /iade tutarının altına/);
  assert.throws(() => saveSpendingRow(data, 'expenses', { ...expense, refund: { cents: 100_001, date: expense.date } }), /İade tutarı/);
  assert.throws(() => saveSpendingRow(data, 'expenses', { ...expense, refund: { cents: 10, date: '2026-10-01' } }), /iade tarihi/);
});

test('upcoming subscriptions count each unpaid occurrence within 30 days, excluding overdue and canceled plans', () => {
  const plan = { id: crypto.randomUUID(), title: 'Müzik', cents: 2_500, interval: 'monthly', firstDue: '2028-01-30' };
  const annual = { ...plan, id: crypto.randomUUID(), cents: 10_000, interval: 'yearly', firstDue: '2027-02-10' };
  const deleted = { ...plan, id: crypto.randomUUID(), deleted: true };
  const paid = [{ id: plan.id + '@2028-01-30', source: 'subscription', occurrence: '2028-01-30' }];
  assert.equal(upcomingSubscriptionTotal([plan, annual, deleted], paid, '2028-01-30'), 10_000);
  assert.equal(upcomingSubscriptionTotal([plan, annual], paid, '2028-01-31'), 12_500);
  const paidFebruary = [{ id: plan.id + '@2028-02-29', source: 'subscription', occurrence: '2028-02-29' }];
  assert.equal(upcomingSubscriptionTotal([plan], paidFebruary, '2028-02-29'), 0);
  assert.equal(upcomingSubscriptionTotal([plan], paidFebruary, '2028-03-01'), 2_500);
});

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

test('deleted periods stay skipped and legacy offline replacements still merge once', () => {
  const date = '2026-12-09';
  const plan = { id: crypto.randomUUID(), title: 'Müzik', cents: 9_900, firstDue: date, interval: 'monthly' };
  const ledger = saveSpendingRow(newLedger(), 'subscriptions', plan);
  const paid = recordSubscriptionPayment(ledger, plan.id, date, date);
  const removed = saveSpendingRow(paid, 'expenses', { ...paid.expenses[0], deleted: true });
  const synced = mergeBackup(removed, paid);
  assert.equal(activeExpenses(synced).length, 0);
  assert.equal(nextSubscriptionDue(plan, synced.expenses), '2027-01-09');
  const left = recordSubscriptionPayment(removed, plan.id, date, date);
  const right = recordSubscriptionPayment(synced, plan.id, date, '2026-12-10');
  const merged = mergeBackup(validateBackup(left), validateBackup(right));
  assert.equal(nextSubscriptionDue(plan, merged.expenses), '2027-01-09');
  assert.equal(activeExpenses(mergeBackup(merged, paid)).length, 1);
  assert.deepEqual(mergeBackup(right, left), merged);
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

test('spending can debit free savings or a goal without touching funds from the other source', () => {
  const goal = { id: crypto.randomUUID(), name: 'Tatil', category: 'travel', currency: 'USD', units: 25 * scale, updatedAt: 0 };
  const deposit = { id: crypto.randomUUID(), mode: 'add', code: 'USD', units: 8 * scale, goalId: goal.id, at: 1, note: '' };
  const free = { ...deposit, id: crypto.randomUUID(), goalId: undefined, units: 5 * scale };
  const ledger = { ...newLedger(), purposeGoals: [goal], transactions: [deposit, free] };
  const payment = { id: crypto.randomUUID(), title: 'Bilet', cents: 36_000, category: 'transport', date: '2026-12-09' };
  assert.throws(() => saveExpenseFromSavings(ledger, payment, { code: 'USD', units: 6 * scale }), /Serbest miktar yetersiz/);
  const paid = validateBackup(saveExpenseFromSavings(ledger, payment, { code: 'USD', units: 3 * scale }));
  assert.equal(purposeBalances(paid).free.get('USD'), 2 * scale);
  assert.equal(purposeBalances(paid).pockets.get(goal.id).get('USD'), 8 * scale);
  assert.equal(activeExpenses(paid)[0].cents, 36_000);
  const goalPaid = saveExpenseFromSavings(paid, { ...payment, id: crypto.randomUUID() }, { code: 'USD', units: 6 * scale, goalId: goal.id });
  assert.equal(purposeBalances(goalPaid).pockets.get(goal.id).get('USD'), 2 * scale);
  const removed = deleteExpenseFromSavings(goalPaid, activeExpenses(paid)[0]);
  assert.equal(balancesFor(removed.transactions).get('USD'), 7 * scale);
  assert.equal(purposeBalances(removed).free.get('USD'), 5 * scale);
  assert.equal(activeExpenses(mergeBackup(goalPaid, removed)).length, 1);
});

test('monthly budget edits and removal survive backup and merge with older clients', () => {
  const first = saveSpendingRow(newLedger(), 'spendingBudgets', { id: 'groceries', cents: 10_000 });
  const second = saveSpendingRow(first, 'spendingBudgets', { id: 'groceries', cents: 20_000 });
  const removed = saveSpendingRow(second, 'spendingBudgets', { id: 'groceries', cents: 0 });
  assert.equal(validateBackup(second).spendingBudgets[0].cents, 20_000);
  assert.equal(mergeBackup(removed, first).spendingBudgets[0].cents, 0);
  assert.deepEqual(mergeBackup(removed, first), mergeBackup(first, removed));
});

test('spending CSV keeps separate purchases and skips previously imported or deleted entries', async () => {
  const text = 'Tarih;Tutar;Açıklama;Kategori;Tür\n'
    + '09.12.2026;-50,25;Market;Market;Gider\n09.12.2026;-50,25;Market;Market;Gider\n'
    + '09.12.2026;500;Maaş;;Gelir\n';
  const csv = await readSpendingCsv(text, '2026-12-09');
  assert.equal(csv.credits, 1);
  assert.equal(csv.records.length, 2);
  assert.equal(csv.records[0].cents, 5025);
  const imported = planSpendingImport(newLedger(), csv.records);
  assert.equal(activeExpenses(imported.data).length, 2);
  const deleted = saveSpendingRow(imported.data, 'expenses', { id: csv.records[0].id, deleted: true });
  assert.equal(planSpendingImport(deleted, (await readSpendingCsv(text, '2026-12-09')).records).added.length, 0);
});

test('CSV does not select unlabeled positive transactions until the user confirms their direction', async () => {
  const date = '2026-12-09';
  const mixed = await readSpendingCsv('Tarih;Tutar;Açıklama;Tür\n2026-12-09;42;İade;\n2026-12-08;-27;Bilet;\n2026-12-08;15;Kahve;Gider', date);
  assert.deepEqual(selectSpendingRows(mixed, ''), []);
  assert.deepEqual(selectSpendingRows(mixed, 'negative').map(row => row.title), ['Bilet', 'Kahve']);
  const sample = await readSpendingCsv('Date,Amount\n2026-12-09,+42', date);
  assert.deepEqual(selectSpendingRows(sample, ''), []);
  assert.equal(selectSpendingRows(sample, 'positive')[0].cents, 4_200);
  const negative = await readSpendingCsv('Date,Amount\n2026-12-09,-42', date);
  assert.equal(selectSpendingRows(negative, '')[0].cents, 4_200);
});

test('undo removes only unchanged rows of a CSV batch and permits reimport without stale duplicates', async () => {
  const text = 'Tarih;Tutar;Tür\n2026-12-09;11;Gider\n2026-12-09;25;Gider';
  const { records } = await readSpendingCsv(text, '2026-12-09');
  const first = planSpendingImport(newLedger(), [records[0]]);
  const edited = saveSpendingRow(first.data, 'expenses', { ...first.added[0], title: 'Düzenlendi' });
  assert.throws(() => undoSpendingImport(edited, first.added), /kayıtlardan biri değişti/);
  const undone = undoSpendingImport(first.data, first.added);
  assert.equal(activeExpenses(mergeBackup(undone, first.data)).length, 0);
  const retry = planSpendingImport(undone, records);
  assert.equal(activeExpenses(mergeBackup(validateBackup(retry.data), first.data)).length, 2);
  assert.equal(planSpendingImport(retry.data, records).added.length, 0);
  assert.equal(activeExpenses(undoSpendingImport(retry.data, retry.added)).length, 0);
});

test('editing and undoing removal of a linked expense keep the savings withdrawal paired across sync', () => {
  const deposit = { id: crypto.randomUUID(), mode: 'add', code: 'TRY', units: 500 * scale, at: 1, note: '' };
  const expense = { id: crypto.randomUUID(), title: 'Bilet', cents: 10_000, category: 'transport', date: '2026-12-09' };
  const initial = saveExpenseFromSavings({ ...newLedger(), transactions: [deposit] }, expense, { code: 'TRY', units: 100 * scale });
  assert.throws(() => changeMovement(initial, initial.transactions.at(-1), 501), /iki ondalık/);
  const updated = editExpenseFromSavings(initial, { ...initial.expenses[0], title: 'Tren', cents: 13_000 },
    initial.transactions.at(-1), 130 * scale);
  assert.equal(balancesFor(updated.transactions).get('TRY'), 370 * scale);
  assert.equal(activeExpenses(mergeBackup(initial, updated))[0].title, 'Tren');
  assert.equal(activeExpenses(updated)[0].cents, 13_000);
  const removed = deleteExpenseFromSavings(updated, updated.expenses[0], updated.transactions.at(-1));
  assert.equal(balancesFor(removed.transactions).get('TRY'), 500 * scale);
  assert.equal(activeExpenses(removed).length, 0);
  const id = crypto.randomUUID();
  const undo = restoreExpenseFromSavings(removed, updated.expenses[0], updated.transactions.at(-1), undefined, id);
  const merged = mergeBackup(validateBackup(undo), updated);
  assert.equal(balancesFor(merged.transactions).get('TRY'), 370 * scale);
  assert.equal(activeExpenses(merged).length, 1);
  assert.equal(activeExpenses(merged)[0].id, id);
  assert.throws(() => restoreExpenseFromSavings(merged, updated.expenses[0], updated.transactions.at(-1), undefined, id), /geri alınamıyor/);
});

test('a linked edit and undo cannot take from a different reserved savings source', () => {
  const goal = { id: crypto.randomUUID(), name: 'Tatil', category: 'travel', currency: 'USD', units: 100 * scale, updatedAt: 0 };
  const deposit = { id: crypto.randomUUID(), mode: 'add', code: 'USD', units: 10 * scale, at: 1, note: '', goalId: goal.id };
  const free = { ...deposit, id: crypto.randomUUID(), units: 10 * scale, goalId: undefined };
  const entry = { id: crypto.randomUUID(), title: 'Bilet', cents: 10_000, category: 'transport', date: '2026-12-09' };
  const original = saveExpenseFromSavings({ ...newLedger(), purposeGoals: [goal], transactions: [deposit, free] },
    entry, { code: 'USD', units: 4 * scale, goalId: goal.id });
  const expense = original.expenses[0];
  const withdrawal = original.transactions.at(-1);
  const later = { ...withdrawal, expenseId: undefined, id: crypto.randomUUID(), units: 6 * scale, at: withdrawal.at + 1 };
  const spent = { ...original, transactions: [...original.transactions, later] };
  assert.throws(() => editExpenseFromSavings(spent, expense, withdrawal, 7 * scale), /sonraki işlemler/);
  const removed = deleteExpenseFromSavings(spent, expense, withdrawal);
  const used = { ...removed, transactions: [...removed.transactions, { ...later, id: crypto.randomUUID(),
    units: 4 * scale, at: later.at + 1 }] };
  assert.throws(() => restoreExpenseFromSavings(used, expense, withdrawal, later.id, crypto.randomUUID()), /sonraki işlemler/);
  assert.equal(activeExpenses(used).length, 0);
});

test('an installment purchase is recorded once across months and keeps every cent through backup and sync', () => {
  const purchase = { cents: 1_500_001, date: '2028-01-31', title: 'Uçak bileti', category: 'transport', paymentMethod: 'credit' };
  const plan = expenseInstallments(purchase, 6).map(row => ({ ...purchase, ...row, id: crypto.randomUUID() }));
  assert.deepEqual(plan.map(row => row.date), [
    '2028-01-31', '2028-02-29', '2028-03-31', '2028-04-30', '2028-05-31', '2028-06-30',
  ]);
  assert.deepEqual(plan.map(row => row.cents), [250_001, 250_000, 250_000, 250_000, 250_000, 250_000]);
  assert.equal(plan.reduce((sum, row) => sum + row.cents, 0), purchase.cents);

  const saved = addExpenseInstallments(newLedger(), plan);
  const restored = validateBackup(JSON.parse(JSON.stringify(saved)));
  assert.deepEqual(restored.expenses, saved.expenses);
  assert.equal(mergeBackup(saved, restored).expenses.length, 6);
  assert.throws(() => addExpenseInstallments(saved, plan), /zaten kaydedilmiş/);
  assert.equal(spendingSummary(restored.expenses, '2028-02-28').total, 0);
  assert.equal(spendingSummary(restored.expenses, '2028-02-29').total, 250_000);
  assert.equal(spendingCalendar(restored.expenses, [], [], '2028-02', '2028-02-28')[0].kind, 'due');
  assert.equal(spendingCalendar(restored.expenses, [], [], '2028-02', '2028-02-29')[0].kind, 'expense');
  assert.equal(spendingCalendar(restored.expenses, [], [], '2028-07', '2028-02-28').length, 0);

  const edited = saveSpendingRow(saved, 'expenses', { ...saved.expenses[0], title: 'Değişti' });
  assert.throws(() => undoExpenseInstallments(edited, saved.expenses), /değişmiş/);
  const undone = undoExpenseInstallments(saved, saved.expenses);
  assert.equal(activeExpenses(mergeBackup(saved, undone)).length, 0);
  assert.equal(activeExpenses(mergeBackup(undone, saved)).length, 0);

  for (const count of [0, 1, 2.5, 121]) assert.throws(() => expenseInstallments(purchase, count), /Taksit sayısı/);
  assert.throws(() => expenseInstallments({ ...purchase, cents: 5 }, 6), /1 kuruş/);
  assert.throws(() => expenseInstallments({ ...purchase, date: '9999-12-31' }, 2), /tarih aralığının/);
});

for (const [key, label, title] of [['petshop', 'Pet Shop', 'Mama'], ['education', 'Eğitim', 'Kurs']]) {
  test(label + ' expenses keep their category across CSV import, backup, budgets and reports', async () => {
    const date = '2026-12-09';
    const { records } = await readSpendingCsv('Tarih;Tutar;Açıklama;Kategori\n2026-12-09;-120;' + title + ';' + label, date);
    assert.equal(records[0].category, key);
    const ledger = saveSpendingRow(newLedger(), 'spendingBudgets', { id: key, cents: 50000 });
    const data = validateBackup(planSpendingImport(ledger, records).data);
    assert.equal(data.spendingBudgets[0].id, key);
    const summary = spendingSummary(expenseEntries(activeExpenses(data)), date);
    assert.equal(summary.categories.find(row => row.key === key).current, 12000);
  });
}
