import test from 'node:test';
import assert from 'node:assert/strict';
import { assertUnchanged, newLedger, changeMovement, parseUnits, scale, scaleFor, validateBackup } from '../public/model.js';
import { formatAmount } from '../public/money-input.js';
import { activeExpenses, recordSubscriptionPayment, recategorizeExpenses, saveExpenseFromSavings, saveSpendingRow, expenseInstallments, addExpenseInstallments, spendingSummary } from '../public/spending-model.js';

test('old budget and goal dialogs cannot overwrite concurrent edits or recreation', () => {
  const expected={currency:'TRY',units:5*scale,updatedAt:1};
  assertUnchanged({units:5*scale,updatedAt:1,currency:'TRY'},expected);
  assertUnchanged(undefined,undefined);
  assert.throws(()=>assertUnchanged({...expected, units:6*scale},expected),/değişti/);
  assert.throws(()=>assertUnchanged(undefined,expected),/değişti/);
  assert.throws(()=>assertUnchanged({id:'other',cents:0,updatedAt:2},undefined),/değişti/);
});

test('a later purchase correction blocks stale deletion even at equal timestamps', () => {
  const date='2025-01-01';
  const old={id:crypto.randomUUID(),code:'USD',mode:'add',units:scale,note:'',at:1,
    purchase:{date,price:33,source:'manual',priceDate:date,updatedAt:2}};
  const latest={...old,purchase:{...old.purchase,fee:1}};
  const ledger={...newLedger(),transactions:[latest]};
  assert.throws(()=>changeMovement(ledger,old,null),/değişti/);
  assert.equal(changeMovement(ledger,latest,null).transactions.length,0);
});

test('paying from a stale subscription card never charges a changed amount',()=>{
  const plan={id:crypto.randomUUID(),title:'Test',firstDue:'2025-01-01',interval:'monthly',cents:1500};
  const old=saveSpendingRow(newLedger(),'subscriptions',plan);
  const latest=saveSpendingRow(old,'subscriptions',{...plan,cents:2500});
  assert.throws(()=>recordSubscriptionPayment(latest,plan.id,plan.firstDue,plan.firstDue,old.subscriptions[0]),/değişti/);
  assert.equal(recordSubscriptionPayment(latest,plan.id,plan.firstDue,plan.firstDue,latest.subscriptions[0]).expenses[0].cents,2500);
  assert.equal(latest.expenses,undefined);
});

test('asset input is exact for tiny crypto amounts, grouping and large integer units',()=>{
  for(const code of ['BTC','ETH','GRA','USD']){
    const digits=String(scaleFor(code)).length-1;
    for(const units of [1,2,99,1234*scaleFor(code)+1,code==='BTC'?Number.MAX_SAFE_INTEGER:scale]){
      const text=formatAmount(units,digits);
      assert.equal(parseUnits(text,{code}),units);
    }
  }
});

test('bulk category changes preserve linked withdrawals, refunds and budgets, or fail as one',()=>{
  const deposit={id:crypto.randomUUID(),code:'TRY',mode:'add',units:200*scale,note:'',at:1};
  const row={id:crypto.randomUUID(),date:'2025-12-01',category:'other',title:'Deneme',cents:5000};
  let data=saveExpenseFromSavings({...newLedger(),transactions:[deposit]},row,{code:'TRY',units:50*scale});
  data=changeMovement(data,data.transactions[1],40*scale);
  data=saveSpendingRow(data,'spendingBudgets',{id:'other',cents:20000});
  data=saveSpendingRow(data,'expenses',{...row,id:crypto.randomUUID(),refund:{date:'2025-12-02',cents:150}});
  const shown=activeExpenses(data);
  const next=recategorizeExpenses(data,shown,'shopping');
  assert.deepEqual(next.transactions,data.transactions);
  assert.deepEqual(next.spendingBudgets,data.spendingBudgets);
  assert.ok(activeExpenses(next).every(r=>r.category==='shopping'));
  assert.equal(activeExpenses(next).find(r=>r.id===row.id).cents,4000);
  assert.equal(activeExpenses(next).find(r=>r.refund).refund.cents,150);
  assert.throws(()=>recategorizeExpenses(next,shown,'home'),/değişti/);
  assert.ok(data.expenses.every(r=>r.category==='other'));
  validateBackup(next);
});

test('installment due on the new month enters totals only on its due date',()=>{
  const data=addExpenseInstallments(newLedger(),expenseInstallments({date:'2024-01-31',cents:10001},3)
    .map(r=>({...r,id:crypto.randomUUID(),title:'Deneme',category:'other'})));
  const rows=activeExpenses(data);
  assert.equal(spendingSummary(rows,'2024-02-28').total,0);
  assert.equal(spendingSummary(rows,'2024-02-29').total,3334);
  assert.equal(spendingSummary(rows,'2024-03-31').total,3333);
});
