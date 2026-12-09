import assert from 'node:assert/strict';
import { test } from 'node:test';
import { balancesFor, changeMovement, costsFor, mergeBackup, newLedger, restoreMovement, scale, validateBackup } from '../public/model.js';
import { assertPurposeTransaction, movePurposeUnits, purposeBalances, purposeTime } from '../public/purpose-model.js';
import { exportMovements, importMovements, planMovements } from '../public/movements-csv.js';
import { dayNumber, summarizeTrend, trendByAsset, trendMovements, trendPoints } from '../public/trend-data.js';

const at = Date.parse('2025-12-01T12:00:00Z');
const purchase = { date: '2025-12-01', price: 40, priceDate: '2025-12-01', source: 'manual', updatedAt: at };
const sale = { price: 50, fee: 3, updatedAt: at + 1 };
function movement(sequence, mode, quantity, extra) {
  return { id: '00000000-0000-4000-8000-' + String(sequence).padStart(12, '0'),
    at: at + sequence, code: 'USD', units: quantity * scale, note: '', mode, ...extra };
}

function purpose(sequence, name) {
  return { id: movement(sequence, 'add', 1).id, name, category: 'travel', currency: 'USD', units: 100 * scale, updatedAt: at };
}

test('editing, deleting or restoring a movement cannot silently spend money reserved for a goal', () => {
  const trip = purpose(31, 'Tatil');
  const deposit = movement(1, 'add', 100);
  const reserve = { id: movement(10, 'add', 1).id, from: '', to: trip.id, code: 'USD', units: 60 * scale, at: at + 2 };
  const withdrawal = movement(3, 'subtract', 25);
  const ledger = { ...newLedger(), purposeGoals: [trip], purposeMoves: [reserve], transactions: [deposit, withdrawal] };
  assert.throws(() => changeMovement(ledger, deposit, 80 * scale), /seçilen birikimde/);
  assert.throws(() => changeMovement(ledger, withdrawal, 50 * scale), /seçilen birikimde/);
  assert.equal(purposeBalances(changeMovement(ledger, withdrawal, 40 * scale)).pockets.get(trip.id).get('USD'), 60 * scale);
  const extraDeposit = movement(2, 'add', 50);
  assert.throws(() => changeMovement({ ...ledger, transactions: [{ ...deposit, units: 40 * scale }, extraDeposit, withdrawal] },
    extraDeposit, null), /seçilen birikimde/);
  const removed = changeMovement(ledger, withdrawal, null);
  const later = movement(4, 'subtract', 30);
  assert.throws(() => restoreMovement({ ...removed, transactions: [...removed.transactions, later] },
    withdrawal, later.id, movement(5, 'subtract', 25).id), /seçilen birikimde/);
  assert.throws(() => planMovements(ledger, [later]), /seçilen birikimde/);
  assert.equal(purposeBalances(planMovements(ledger, [{ ...later, units: 15 * scale }]).data).pockets.get(trip.id).get('USD'), 60 * scale);
});

test('earmarked deposits, transfers, early spending and completion reconcile with the portfolio', () => {
  const trip = purpose(31, 'Tatil');
  const other = purpose(32, 'Yaz tatili');
  const add = movement(1, 'add', 80, { goalId: trip.id });
  const spare = movement(2, 'add', 10);
  let ledger = { ...newLedger(), transactions: [add, spare], purposeGoals: [trip, other] };
  ledger = movePurposeUnits(ledger, trip.id, other.id, 'USD', 20 * scale);
  ledger = movePurposeUnits(ledger, '', trip.id, 'USD', 5 * scale);
  assert.throws(() => movePurposeUnits(ledger, '', other.id, 'USD', 6 * scale), /yetersiz/);
  assert.throws(() => assertPurposeTransaction(ledger, movement(3, 'subtract', 6)), /Serbest miktar yetersiz/);
  const spend = movement(4, 'subtract', 15, { goalId: trip.id, at: purposeTime(ledger) });
  assert.doesNotThrow(() => assertPurposeTransaction(ledger, spend));
  ledger = { ...ledger, transactions: [...ledger.transactions, spend] };
  let { free, pockets } = purposeBalances(ledger);
  assert.equal(pockets.get(trip.id).get('USD'), 50 * scale);
  assert.equal(pockets.get(other.id).get('USD'), 20 * scale);
  assert.equal(free.get('USD'), 5 * scale);
  assert.equal(balancesFor(ledger.transactions).get('USD'), 75 * scale);
  const closedAt = purposeTime(ledger);
  ledger.purposeGoals[0] = { ...trip, updatedAt: closedAt, closedAt };
  ledger = validateBackup(JSON.parse(JSON.stringify(ledger)));
  ({ free, pockets } = purposeBalances(ledger));
  assert.equal(pockets.get(trip.id).size, 0);
  assert.equal(free.get('USD'), 55 * scale);
  assert.equal(ledger.transactions.at(-1).goalId, trip.id);
  assert.equal(balancesFor(ledger.transactions).get('USD'), 75 * scale);
});

test('sync converges when concurrent transfers exceed free funds or a stale edit follows completion', () => {
  const first = purpose(31, 'Tatil');
  const second = purpose(32, 'Yaz tatili');
  const start = { ...newLedger(), watched: ['USD'], transactions: [movement(1, 'add', 40)], purposeGoals: [first, second] };
  const left = movePurposeUnits(start, '', first.id, 'USD', 30 * scale);
  const right = movePurposeUnits(start, '', second.id, 'USD', 30 * scale);
  let merged = mergeBackup(left, right);
  assert.deepEqual(merged, mergeBackup(right, left));
  let { free, pockets } = purposeBalances(merged);
  assert.equal(free.size, 0);
  assert.equal(pockets.get(first.id).get('USD') + pockets.get(second.id).get('USD'), 40 * scale);
  const closedAt = purposeTime(merged);
  const closed = { ...merged, purposeGoals: [{ ...first, updatedAt: closedAt, closedAt }, second] };
  const edited = { ...merged, purposeGoals: [{ ...first, name: 'Kış tatili', updatedAt: closedAt + 1 }, second] };
  const remaining = pockets.get(first.id).get('USD');
  merged = mergeBackup(closed, edited);
  assert.deepEqual(merged, mergeBackup(edited, closed));
  ({ free, pockets } = purposeBalances(merged));
  assert.equal(merged.purposeGoals[0].closedAt, closedAt);
  assert.equal(pockets.get(first.id).size, 0);
  assert.equal(free.get('USD'), remaining);
});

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

test('trend uses recorded net sale proceeds and estimates withdrawals without a sale price', () => {
  const entries = [movement(1, 'add', 10, { purchase }), movement(2, 'subtract', 3, { sale }),
    movement(3, 'subtract', 2, { at: at + 86_400_000 })];
  const day = dayNumber('2025-12-01');
  const [opening, saleDay, withdrawalDay] = trendPoints(trendMovements(entries), day - 1, day + 1,
    (_code, date) => date > day ? 45 : undefined, () => undefined);
  assert.equal(saleDay.net, 253); // 400 TL spent, 150 TL received, 3 TL fee.
  assert.equal(saleDay.unpriced, 0);
  assert.deepEqual(summarizeTrend(opening, [saleDay, withdrawalDay]),
    { change: 225, net: 163, effect: 62, partial: false });
});

test('USD trend converts cash flows on each transaction day and values USD holdings directly', () => {
  const entries = [movement(1, 'add', 10, { purchase }), movement(2, 'subtract', 2, {
    at: at + 86_400_000, sale: { ...sale, price: 60, fee: 5 },
  })];
  const day = dayNumber('2025-12-01');
  const rates = (code, date, currency) => currency === 'USD' ? 1 : date === day ? 40 : 50;
  const live = (_code, currency) => currency === 'USD' ? 1 : 65;
  const [opening, first, second, third] = trendPoints(trendMovements(entries), day - 1, day + 2, rates, live, 'USD');
  assert.equal(first.net, 10);
  assert.equal(second.net, 7.7);
  assert.equal(third.value, 8);
  assert.equal(summarizeTrend(opening, [first, second, third]).net, 7.7);
  const [missing] = trendPoints(trendMovements(entries), day, day, () => undefined,
    (_code, currency) => currency === 'USD' ? 1 : undefined, 'USD');
  assert.equal(missing.value, 10);
  assert.equal(missing.net, null);
});

test('undo restores movement details without resurrecting a duplicate from a stale device', () => {
  const added = movement(1, 'add', 5, { purchase });
  const removed = movement(2, 'subtract', 3, { sale, note: 'Satış notu' });
  const restoredId = movement(3, 'subtract', 3).id;
  const original = { ...newLedger(), transactions: [added, removed] };
  const deleted = changeMovement(original, removed, null);
  const restored = restoreMovement(deleted, removed, undefined, restoredId);
  assert.deepEqual(restored.transactions, [added, { ...removed, id: restoredId }]);
  assert.deepEqual(mergeBackup(original, restored).transactions, restored.transactions);
  assert.deepEqual(mergeBackup(restored, deleted).transactions, restored.transactions);
  assert.throws(() => restoreMovement(restored, removed, undefined, restoredId));
  const changed = { ...deleted, transactions: [{ ...added, units: scale }] };
  assert.throws(() => restoreMovement(changed, removed, undefined, restoredId), /Bakiye değiştiği/);
});

test('goal segments group assets, preserve a known remainder and mark incomplete prices', async () => {
  const { goalSegments } = await import('../public/goal-meter.js');
  const positions = [{ code: 'GRA', value: 45 }, { code: 'GUMUS', value: 5 },
    { code: 'USD', value: 20 }, { code: 'ETH', value: 5 }, { code: 'TRY', value: 10 }];
  assert.deepEqual(goalSegments(positions, 100, false).map(({ key, share }) => [key, share]), [
    ['metals', .5], ['currency', .2], ['crypto', .05], ['lira', .1], ['remaining', .15],
  ]);
  assert.deepEqual(goalSegments(positions, 100, true).at(-1), {
    key: 'unpriced', label: 'Kuru eksik', share: .15, value: null,
  });
  const over = goalSegments(positions, 50, false);
  assert.equal(over.length, 4);
  assert.ok(Math.abs(over.reduce((sum, row) => sum + row.share, 0) - 1) < 1e-12);
  assert.deepEqual(goalSegments([], 100, false).map(({ key, value }) => [key, value]), [['remaining', 100]]);
});

test('movement import detects a delimiter outside quoted header cells', async () => {
  const rows = await importMovements('"ek; bilgi",tarih,varlik,islem,miktar\nnot,2026-01-01,TRY,Ekle,20', '2026-12-09');
  assert.equal(rows[0].units, 20 * scale);
});
