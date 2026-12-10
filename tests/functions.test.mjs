import assert from 'node:assert/strict';
import {test} from 'node:test';
import {newLedger,scale,validateBackup,mergeBackup,balancesFor,costsFor} from '../public/model.js';
import {saveSpendingRow,nextSubscriptionDue,recordSubscriptionPayment,upcomingSubscriptionTotal} from '../public/spending-model.js';
import {suggestedCategory,duplicateExpenses,spendingInsights,convertAssets,insertDatedMovement,purchaseBackfill,financialCsv,realReturn,encryptBackup,decryptBackup} from '../public/insights.js';
const id=n=>String(n).padStart(8,'0')+'-0000-4000-8000-000000000000';
const day='2025-01-15',at=Date.parse(day+'T12:00:00+03:00');
const movement=(n,code,units,mode='add',time=at)=>({id:id(n),code,units:units*scale,mode,note:'',at:time});
const expense=(n,cents,date=day,category='groceries',title='Market')=>({id:id(n),cents,date,category,title,updatedAt:n});
test('category learned from actual history, duplicates only suggested',()=>{
 const rows=[expense(1,500),expense(2,500),expense(3,500,day,'other')];
 assert.equal(suggestedCategory(rows,' MARKET '),'groceries');
 assert.equal(duplicateExpenses(rows,expense(4,500)).length,3);
 assert.equal(duplicateExpenses(rows,expense(4,501)).length,0);
 assert.equal(suggestedCategory([rows[0],rows[2]],'market'),undefined);
});
test('expense insights use elapsed days, refunds, and only completed months',()=>{
 const data={...newLedger(),expenses:[expense(1,1000,'2024-12-01'),{...expense(2,3000),refund:{date:'2025-01-16',cents:500}}]};
 const stats=spendingInsights(data,'2025-01-20');
 assert.equal(stats.net,2500);assert.equal(stats.daily,125);assert.equal(stats.forecast,3875);
 assert.equal(stats.noSpendingDays,19);assert.equal(stats.averages[0].months,1);assert.equal(stats.averages[0].cents,1000);
});
test('conversion is atomic, preserves balances and blocks insufficient funds',()=>{
 const start={...newLedger(),transactions:[movement(1,'TRY',100)]};
 const result=convertAssets(start,{from:'TRY',to:'USD',fromUnits:60*scale,toUnits:2*scale,salePrice:1,purchasePrice:30,at:at+1,ids:[id(2),id(3)]});
 assert.equal(balancesFor(result.transactions).get('TRY'),40*scale);
 assert.equal(balancesFor(result.transactions).get('USD'),2*scale);
 assert.deepEqual(mergeBackup(result,result),result);
 assert.throws(()=>convertAssets(start,{from:'TRY',to:'USD',fromUnits:101*scale,toUnits:2*scale,salePrice:1,purchasePrice:30,at:at+1,ids:[id(2),id(3)]}));
 assert.equal(start.transactions.length,1);
});
test('dated movement respects historical balance and rejects negative intermediate balances',()=>{
 const start={...newLedger(),transactions:[movement(1,'TRY',10)]};
 assert.throws(()=>insertDatedMovement(start,movement(2,'TRY',5,'subtract',at-1000)));
 assert.equal(insertDatedMovement(start,movement(2,'TRY',5,'add',at-1000)).transactions[0].id,id(2));
});
test('price proposals never overwrite manually entered prices or stale revisions; acquisition fee counts',()=>{
 const row=movement(1,'USD',2),data={...newLedger(),transactions:[row]};
 const quote={price:30,source:'history',priceDate:day};
 const saved=purchaseBackfill(data,[{id:row.id,previous:'null',date:day,quote}]);
 assert.equal(saved.transactions[0].purchase.price,30);
 const manual={...saved,transactions:[{...saved.transactions[0],purchase:{date:day,price:33,source:'manual',priceDate:day,updatedAt:1,fee:4}}]};
 const next=purchaseBackfill(manual,[{id:row.id,previous:'null',date:day,quote}]);
 assert.equal(next.transactions[0].purchase.price,33);
 assert.equal(costsFor(next.transactions).get('USD').cost,70);
});
test('payment method and finite installment plan survive backup and stop after final payment',()=>{
 let data=saveSpendingRow(newLedger(),'expenses',{...expense(1,100),paymentMethod:'credit'});
 data=saveSpendingRow(data,'subscriptions',{id:id(2),title:'Taksit',cents:200,interval:'monthly',firstDue:'2025-01-31',installments:2,priceHistory:[{date:day,cents:150}]});
 data=validateBackup(data);
 assert.equal(data.expenses[0].paymentMethod,'credit');
 const plan=data.subscriptions[0];assert.equal(plan.installments,2);
 data=recordSubscriptionPayment(data,plan.id,'2025-01-31','2025-01-31');
 assert.equal(nextSubscriptionDue(plan,data.expenses),'2025-02-28');
 data=recordSubscriptionPayment(data,plan.id,'2025-02-28','2025-02-28');
 assert.equal(nextSubscriptionDue(plan,data.expenses),null);
 assert.equal(upcomingSubscriptionTotal([plan],data.expenses,'2025-03-01'),0);
});
test('financial CSV protects formula cells, real return uses ratio',()=>{
 assert.match(financialCsv([{title:'=1+1',amount:-20}],[['Metin',r=>r.title],['Tutar',r=>r.amount]]),/"'=/);
 assert.ok(Math.abs(realReturn(.2,.1)-(.2-.1)/1.1)<1e-10);
 assert.equal(realReturn(.1,-1),null);
});
test('encrypted backup round trip and invalid password/tampering fail closed',async()=>{
 const data={...newLedger(),transactions:[movement(1,'TRY',25)]};
 const encrypted=await encryptBackup(data,'sufficient password');
 assert.deepEqual(await decryptBackup(encrypted,'sufficient password'),data);
 await assert.rejects(decryptBackup(encrypted,'incorrect password'));
 const tampered={...encrypted,data:(encrypted.data[0]==='A'?'B':'A')+encrypted.data.slice(1)};
 await assert.rejects(decryptBackup(tampered,'sufficient password'));
});

test('movement CSV preserves acquisition fee and bank debit-credit format skips credit',async()=>{
 const {exportMovements,importMovements}=await import('../public/movements-csv.js');
 const {readSpendingCsv}=await import('../public/spending-csv.js');
 const row={...movement(1,'USD',2),purchase:{date:day,price:30,source:'manual',priceDate:day,updatedAt:at,fee:3}};
 const imported=await importMovements(exportMovements([row]),day);
 assert.equal(imported[0].purchase.fee,3);
 const bank=await readSpendingCsv('İşlem Tarihi;Borç Tutarı;Alacak Tutarı;İşyeri\n15.01.2025;20;0;Market\n15.01.2025;0;100;Gelir',day);
 assert.equal(bank.records.length,1);assert.equal(bank.credits,1);assert.equal(bank.records[0].cents,2000);assert.equal(bank.needsDirection,false);
 await assert.rejects(readSpendingCsv('İşlem Tarihi;Borç Tutarı;Alacak Tutarı;İşyeri\n15.01.2025;20;1;Market',day));
});
test('partial market response retains last known missing quote as stale',async()=>{
 const {retainLastQuotes}=await import('../public/market.js');
 const old={prices:{USD:{buy:40,fresh:true,live:true}},sources:{},status:'live'};
 const next={prices:{EUR:{buy:50,fresh:true}},sources:{},status:'partial'};
 const result=retainLastQuotes(next,old);
 assert.equal(result.prices.USD.buy,40);assert.equal(result.prices.USD.fresh,false);assert.equal(result.prices.USD.live,false);assert.equal(result.status,'partial');
});
