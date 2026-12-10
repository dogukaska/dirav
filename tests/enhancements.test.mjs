import assert from 'node:assert/strict';
import {test} from 'node:test';
import {spendingYear, spendingCalendar} from '../public/spending-model.js';
import {readPurposes} from '../public/purpose-model.js';
import {scale, validateBackup, newLedger, mergeBackup} from '../public/model.js';

test('annual comparison respects elapsed days and refund dates',()=>{
 const rows=[{date:'2024-02-29',cents:100},{date:'2024-02-28',cents:200},{date:'2025-02-28',cents:300},{date:'2025-02-28',cents:-20},{date:'2025-03-01',cents:900}];
 const result=spendingYear(rows,'2025-02-28');
 assert.equal(result.total,280);assert.equal(result.previousTotal,200);assert.equal(result.months[1].current,280);
});
test('calendar distinguishes actual spending, refunds and planned recurring payments without mutation',()=>{
 const id='12345678-0000-4000-8000-000000000000';
 const plan={id,title:'Abonelik',cents:500,firstDue:'2025-01-31',interval:'monthly'};
 const rows=[{date:'2025-02-01',title:'Market',cents:200},{date:'2025-02-03',title:'Market',cents:-50,isRefund:true}];
 const before=JSON.stringify({rows,plan});
 const events=spendingCalendar(rows,[plan],[],'2025-02');
 assert.deepEqual(events.map(e=>[e.date,e.kind,e.cents]),[['2025-02-01','expense',200],['2025-02-03','refund',-50],['2025-02-28','due',500]]);
 assert.equal(spendingCalendar(rows,[plan],[{id:id+'@2025-02-28',source:'subscription',occurrence:'2025-02-28'}],'2025-02').length,2);
 assert.equal(JSON.stringify({rows,plan}),before);
});
test('optional purpose date survives validated backup and sync; old records unchanged',()=>{
 const goal={id:'12345678-0000-4000-8000-000000000000',name:'Ev',category:'home',currency:'TRY',units:scale*100,updatedAt:1};
 const plain=readPurposes([goal]);assert.deepEqual(plain.purposeGoals,[goal]);
 const dated={...goal,date:'2027-04-01',updatedAt:2};
 const data={...newLedger(),...readPurposes([dated])};
 assert.equal(validateBackup(data).purposeGoals[0].date,dated.date);
 assert.equal(mergeBackup({...newLedger(),...plain},data).purposeGoals[0].date,dated.date);
 assert.throws(()=>readPurposes([{...goal,date:'2027-02-30'}]));
});

test('automatic backups retain the previous account record, isolate scopes and survive rejected edits', async()=>{
 // Emulate the narrow IndexedDB interface with staged transaction writes.
 const records=new Map();
 const db={transaction(){
   const staged=new Map();
   let aborted=false;
   const tx={abort(){aborted=true;queueMicrotask(()=>tx.onabort?.());},objectStore(){return{
     get(key){const req={result:records.has(key)?structuredClone(records.get(key)):undefined};
       queueMicrotask(()=>{req.onsuccess?.();if(!aborted){for(const [k,v] of staged)records.set(k,v);tx.oncomplete?.();}});return req;},
     put(value,key){staged.set(key,structuredClone(value));}
   };}};
   return tx;
 }};
 globalThis.indexedDB={open(){const request={result:db};queueMicrotask(()=>request.onsuccess());return request;}};
 const {ledger,previousBackup}=await import('../public/model.js');
 const a='account:test-a',b='account:test-b';
 await ledger(current=>({...current,watched:['USD']}),a);
 assert.equal(await previousBackup(a),null);
 await ledger(current=>({...current,watched:['EUR']}),a);
 await ledger(current=>({...current,watched:['GBP']}),b);
 assert.deepEqual((await previousBackup(a)).data.watched,['USD']);
 assert.equal(await previousBackup(b),null);
 await assert.rejects(ledger(()=>{throw Error('reject');},a),/reject/);
 assert.deepEqual((await ledger(null,a)).watched,['EUR']);
 assert.deepEqual((await previousBackup(a)).data.watched,['USD']);
 delete globalThis.indexedDB;
});
