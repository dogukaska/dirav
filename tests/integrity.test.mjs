import assert from 'node:assert/strict';
import {test} from 'node:test';
import {balancesFor, changeMovement, costsFor, mergeBackup, newLedger, restoreMovement, scale, validateBackup} from '../public/model.js';
import {generatedId} from '../public/movements-csv.js';
import {readSpendingCsv,planSpendingImport,undoSpendingImport} from '../public/spending-csv.js';
import {activeExpenses} from '../public/spending-model.js';
import {purposeBalances,movePurposeUnits} from '../public/purpose-model.js';
import {historicalQuote,historicalSymbol} from '../public/purchase-prices.js';
import {dayNumber,loadTrendRates} from '../public/trend-data.js';
const id=n=>String(n).padStart(8,'0')+'-0000-4000-8000-000000000000';
const movement=(n,mode,units,at=1000,extra={})=>({id:id(n),code:'USD',units:units*scale,mode,note:'',at,...extra});
const ledger=(...transactions)=>({...newLedger(),transactions});
const date='2025-01-01';
const purchase=(price,updatedAt=1000)=>({date,price,source:'manual',priceDate:date,updatedAt});

test('two devices undo the same deleted movement with one identity and one balance',async()=>{
 const original=movement(1,'add',100);
 const deleted=changeMovement(ledger(original),original,null);
 const a=await generatedId('dirav:restore-movement:'+original.id),b=await generatedId('dirav:restore-movement:'+original.id);
 const left=restoreMovement(deleted,original,null,a),right=restoreMovement(deleted,original,null,b);
 const merged=mergeBackup(left,right);assert.equal(merged.transactions.length,1);
 assert.equal(balancesFor(merged.transactions).get('USD'),100*scale);
 assert.deepEqual(mergeBackup(right,left),merged);
 assert.throws(()=>restoreMovement(merged,original,null,a),/artık geri alınamıyor/);
});
test('same-time transactions converge and keep already established order',()=>{
 const initial=movement(1,'add',10,1000,{purchase:purchase(30)});
 const add=movement(2,'add',10,2000,{purchase:purchase(50,2000)});
 const sell=movement(3,'subtract',10,2000,{sale:{price:60,fee:0,updatedAt:2000}});
 const a=ledger(initial,add),b=ledger(initial,sell);
 const merged=mergeBackup(a,b);assert.deepEqual(merged,mergeBackup(b,a));
 const activity=new Map();costsFor(merged.transactions,activity);assert.equal(activity.get(sell.id).realized,200);
 const existing=ledger(initial,sell,add);assert.deepEqual(mergeBackup(existing,b).transactions,existing.transactions);
 assert.throws(()=>mergeBackup(existing,merged),/sırası çakışıyor/);
});
test('equal purchase/sale revisions with different values stop both merge directions',()=>{
 const first=movement(1,'add',10,1000,{purchase:purchase(30)});
 const other={...first,purchase:purchase(40)};
 for(const [a,b] of [[first,other],[other,first]])assert.throws(()=>mergeBackup(ledger(a),ledger(b)),/Alış fiyatı aynı anda/);
 const recent={...first,purchase:purchase(35,1001)};
 assert.equal(mergeBackup(ledger(first),ledger(recent)).transactions[0].purchase.price,35);
 const sale=movement(2,'subtract',1,2000,{sale:{price:40,fee:0,updatedAt:2000}});
 assert.throws(()=>mergeBackup(ledger(first,sale),ledger(first,{...sale,sale:{...sale.sale,price:41}})),/Satış fiyatı aynı anda/);
});
test('duplicate expense links rejected on backup and sync without rewriting either record',()=>{
 const deposit=movement(1,'add',100);
 const a=movement(2,'subtract',10,1001,{expenseId:id(4)});
 const b=movement(3,'subtract',20,1002,{expenseId:id(4)});
 const expense={id:id(4),title:'Test',cents:1000,date,category:'other',source:'savings',updatedAt:1};
 const left={...ledger(deposit,a),expenses:[expense]},right={...ledger(deposit,b),expenses:[expense]};
 assert.throws(()=>validateBackup({...left,transactions:[deposit,a,b]}),/birden fazla/);
 assert.throws(()=>mergeBackup(left,right),/birden fazla/);
 assert.equal(left.transactions.length,2);assert.equal(right.transactions.length,2);
});
test('goal concurrency reports the exact shortfall but preserves portfolio balance',()=>{
 const goal=n=>({id:id(n),name:'Hedef '+n,currency:'USD',units:100*scale,updatedAt:1,category:'other'});
 const start={...ledger(movement(1,'add',100)),purposeGoals:[goal(10),goal(11)]};
 const a=movePurposeUnits(start,'',id(10),'USD',80*scale),b=movePurposeUnits(start,'',id(11),'USD',80*scale);
 const merged=mergeBackup(a,b),shortages=new Map();const funds=purposeBalances(merged,shortages);
 assert.equal([...shortages.values()].reduce((a,b)=>a+b,0),60*scale);
 assert.equal([...funds.pockets.values()].reduce((a,b)=>a+(b.get('USD')??0),0),100*scale);
});
test('CSV direction variants, old IDs, repeats and undo remain compatible',async()=>{
 const a=await readSpendingCsv('tarih;tutar;aciklama;tur\n2025-01-01;10;Test;Gider',date);
 const b=await readSpendingCsv('tarih;tutar;aciklama\n2025-01-01;-10;Test',date);
 assert.equal(a.records[0].id,b.records[0].id);
 const imported=planSpendingImport(newLedger(),a.records);
 assert.equal(planSpendingImport(imported.data,b.records).added.length,0);
 const legacyId=await generatedId(JSON.stringify(['dirav-expense',JSON.stringify([date,1000,'test','negative']),1]));
 const old={...imported.data,expenses:imported.data.expenses.map(row=>({...row,id:legacyId}))};
 assert.equal(planSpendingImport(old,a.records).added.length,0);
 const undone=undoSpendingImport(old,old.expenses);
 const retry=planSpendingImport(undone,a.records);
 assert.equal(activeExpenses(retry.data).length,1);
 const two=await readSpendingCsv('tarih;tutar;aciklama;tur\n2025-01-01;10;Test;Gider\n2025-01-01;-10;Test;',date);
 assert.equal(planSpendingImport(newLedger(),two.records).added.length,2);
 assert.equal(planSpendingImport(imported.data,two.records).added.length,1);
 const positiveId=await generatedId(JSON.stringify(['dirav-expense',JSON.stringify([date,1000,'test','positive']),1]));
 const mixed={...old,expenses:[...old.expenses,{...old.expenses[0],id:positiveId}]};
 assert.equal(planSpendingImport(mixed,two.records).added.length,0);
 const three=await readSpendingCsv('tarih;tutar;aciklama;tur\n2025-01-01;10;Test;Gider\n2025-01-01;-10;Test;\n2025-01-01;10;Test;Gider',date);
 assert.equal(planSpendingImport(mixed,three.records).added.length,1);
});
test('ambiguous CSV headers fail before reading any amount',async()=>{
 for(const columns of ['tarih;tutar;tutar','tarih;tutar;amount'])await assert.rejects(readSpendingCsv(columns+'\n2025-01-01;10;999',date),/sütun/);
});
test('historical currencies outside the original default list are priced when available',async()=>{
 assert.equal(historicalSymbol('CHF'),'CHF');assert.equal(historicalSymbol('GRA'),'XAU');assert.equal(historicalSymbol('CEYREKALTIN'),undefined);
 const original=globalThis.fetch;
 globalThis.fetch=async input=>{
  const u=new URL(input);const codes=u.searchParams.get('quotes').split(',');
  if(codes.includes('ARS'))return {ok:false};
  return {ok:true,json:async()=>codes.map(quote=>({base:'USD',quote,date,rate:quote==='TRY'?35:0.9}))};
 };
 try {
  const signal=new AbortController().signal;
  const chf=await historicalQuote('CHF',date,signal);assert.equal(chf.price,35/0.9);
  assert.equal(await historicalQuote('CEYREKALTIN',date,signal),null);
  const day=dayNumber(date);
  const history=await loadTrendRates([{day,code:'CHF',price:40,units:scale,mode:'add'},{day,code:'ARS',price:1,units:scale,mode:'add'}],day,day,signal);
  assert.equal(history('CHF',day,'TRY'),35/0.9);assert.equal(history('ARS',day,'TRY'),undefined);
 } finally {globalThis.fetch=original;}
});
