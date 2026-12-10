import { assets, balancesFor, dayInIstanbul, scaleFor, validDate, validateBackup } from './model.js';
import { assertPurposeReservations, assertPurposeTransaction, purposeTime } from './purpose-model.js';
import { activeExpenses, expenseEntries, spendingCategories } from './spending-model.js';

const DAY=86400000;
const monthStart=(date, offset=0)=>new Date(Date.UTC(+date.slice(0,4),+date.slice(5,7)-1+offset,1)).toISOString().slice(0,10);
export const normalTitle = value => value.toLocaleLowerCase('tr-TR').normalize('NFKC').trim().replace(/\s+/g,' ');
export function suggestedCategory(rows,title) {
  const key=normalTitle(title);
  if(!key) return undefined;
  const counts=new Map();
  for(const row of rows) if(!row.deleted && normalTitle(row.title??'')===key) counts.set(row.category,(counts.get(row.category)??0)+1);
  const sorted=[...counts].sort((a,b)=>b[1]-a[1]);
  return sorted[0] && sorted[0][1]>(sorted[1]?.[1]??0) ? sorted[0][0]:undefined;
}
export function duplicateExpenses(rows,candidate) {
  const title=normalTitle(candidate.title??'');
  if(!title)return [];
  return rows.filter(row=>!row.deleted&&row.id!==candidate.id&&row.date===candidate.date&&row.cents===candidate.cents&&normalTitle(row.title??'')===title);
}
export function expenseDuplicateGroups(ledger) {
  const groups=new Map();
  for(const row of activeExpenses(ledger)) {
    if(!normalTitle(row.title??''))continue;
    const key=JSON.stringify([row.date,row.cents,normalTitle(row.title)]);
    if(!groups.has(key))groups.set(key,[]);
    groups.get(key).push(row);
  }
  return [...groups.values()].filter(group=>group.length>1);
}
export function spendingInsights(ledger,today=dayInIstanbul()) {
  const raw=activeExpenses(ledger);
  const rows=expenseEntries(raw).filter(row=>row.date<=today);
  const start=monthStart(today),day=+today.slice(-2);
  const current=rows.filter(row=>row.date>=start);
  const sum=xs=>xs.reduce((total,row)=>total+row.cents,0);
  const net=sum(current);
  const byDay=new Map(), byMonth=new Map(), byCategory=new Map();
  for(const row of rows) {
    byDay.set(row.date,(byDay.get(row.date)??0)+row.cents);
    const month=row.date.slice(0,7);
    byMonth.set(month,(byMonth.get(month)??0)+row.cents);
    byCategory.set(row.category,(byCategory.get(row.category)??0)+row.cents);
  }
  const record=map=>[...map].filter(([,v])=>v>0).sort((a,b)=>b[1]-a[1]||a[0].localeCompare(b[0]))[0];
  const average=n=>{
    const earliest=rows.reduce((d,r)=>r.date<d?r.date:d,today);
    const complete=Array.from({length:n},(_,i)=>monthStart(today,-i-1)).filter(d=>d>=monthStart(earliest));
    return complete.length?{cents:sum(rows.filter(row=>row.date>=complete.at(-1)&&row.date<start))/complete.length,months:complete.length}:null;
  };
  const daysInMonth=(Date.parse(monthStart(today,1))-Date.parse(start))/DAY;
  const observedDays=new Set(raw.filter(r=>r.date>=start&&r.date<=today).map(r=>r.date)).size;
  const prior=raw.filter(r=>r.date>=monthStart(today,-3)&&r.date<start);
  const mean=prior.length?prior.reduce((s,r)=>s+r.cents,0)/prior.length:null;
  return {net,daily:net/day,forecast:net/day*daysInMonth,noSpendingDays:day-observedDays,
    averages:[3,6,12].map(n=>({n,...average(n)})),dayRecord:record(byDay),monthRecord:record(byMonth),categoryRecord:record(byCategory),
    anomalous:mean&&prior.length>=5?raw.filter(r=>r.date>=start&&r.date<=today&&r.cents>=mean*3):[],duplicateGroups:expenseDuplicateGroups(ledger)};
}
export function insertDatedMovement(ledger,entry) {
  if(!validDate(dayInIstanbul(entry.at))||entry.at>Date.now()||entry.goalId||entry.expenseId) throw Error('Geçmiş tarihli işlem serbest birikime kaydedilebilir.');
  const transactions=[...ledger.transactions];
  const index=transactions.findIndex(row=>row.at>entry.at);
  transactions.splice(index<0?transactions.length:index,0,entry);
  balancesFor(transactions);
  const next={...ledger,transactions,watched:[...new Set([...ledger.watched,entry.code])]};
  assertPurposeReservations(ledger,next);
  return validateBackup(next);
}
export function convertAssets(ledger,{from,to,fromUnits,toUnits,salePrice,purchasePrice,fee=0,at=purposeTime(ledger),ids=[crypto.randomUUID(),crypto.randomUUID()]}) {
  if(from===to||!assets.has(from)||!assets.has(to)||![fromUnits,toUnits].every(v=>Number.isSafeInteger(v)&&v>0)||![salePrice,purchasePrice].every(v=>Number.isFinite(v)&&v>0)||!Number.isFinite(fee)||fee<0)throw Error('Dönüşüm bilgileri geçersiz.');
  const date=dayInIstanbul(at);
  if(from==='TRY'&&fee)throw Error('TL dönüşümünde masrafı çıkarılan toplam miktara dahil et.');
  const out={id:ids[0],code:from,units:fromUnits,mode:'subtract',at,note:'Varlık dönüşümü · '+to,...(from!=='TRY'?{sale:{price:salePrice,fee,updatedAt:at}}:{})};
  assertPurposeTransaction(ledger,out);
  const incoming={id:ids[1],code:to,units:toUnits,mode:'add',at,note:'Varlık dönüşümü · '+from,purchase:{date,price:to==='TRY'?1:purchasePrice,source:'manual',priceDate:date,updatedAt:at}};
  const next={...ledger,transactions:[...ledger.transactions,out,incoming],watched:[...new Set([...ledger.watched,from,to])]};
  return validateBackup(next);
}
export function purchaseBackfill(ledger, proposals) {
  const lookup=new Map(proposals.map(p=>[p.id,p]));
  const transactions=ledger.transactions.map(row=>{
    const proposal=lookup.get(row.id);
    if(!proposal||row.mode!=='add'||row.purchase?.price||JSON.stringify(row.purchase??null)!==proposal.previous)return row;
    return {...row,purchase:{date:proposal.date,...proposal.quote,updatedAt:Math.max(Date.now(),(row.purchase?.updatedAt??0)+1)}};
  });
  return validateBackup({...ledger,transactions});
}
export function financialCsv(rows, columns) {
  const quote=value=>{
    let text=String(value??'');
    if(/^(?:[\s\uFEFF]*[=+@-]|[\t\r\n])/.test(text)&&typeof value!=='number')text="'"+text;
    return '"'+text.replaceAll('"','""')+'"';
  };
  return '\uFEFF'+[columns.map(c=>quote(c[0])).join(';'),...rows.map(row=>columns.map(c=>quote(c[1](row))).join(';'))].join('\r\n');
}
export function realReturn(nominal,inflation) {
  if(!Number.isFinite(nominal)||!Number.isFinite(inflation)||inflation<=-1||nominal < -1)return null;
  return (1+nominal)/(1+inflation)-1;
}
export function subscriptionPaymentHistory(ledger,plan) {
  return activeExpenses(ledger).filter(r=>r.source==='subscription'&&r.id.startsWith(plan.id+'@')).sort((a,b)=>a.occurrence.localeCompare(b.occurrence));
}
export function recurringSavings(ledger) {
  const byCode=new Map();
  for(const row of ledger.transactions.filter(r=>r.mode==='add'&&!r.note.startsWith('Varlık dönüşümü'))) {
    const key=JSON.stringify([row.code,row.units,row.note]);
    const prev=byCode.get(key);
    if(!prev||row.at>prev.at)byCode.set(key,row);
  }
  return [...byCode.values()].sort((a,b)=>b.at-a.at).slice(0,10);
}
const b64=bytes=>{let out='';for(let i=0;i<bytes.length;i+=32768)out+=String.fromCharCode(...bytes.subarray(i,i+32768));return out;};
const encode=bytes=>btoa(b64(bytes));
const decode=text=>Uint8Array.from(atob(text),x=>x.charCodeAt(0));
async function backupKey(password,salt) {
  if(typeof password!=='string'||password.length<8)throw Error('En az 8 karakterli yedek parolası gir.');
  const input=await crypto.subtle.importKey('raw',new TextEncoder().encode(password),'PBKDF2',false,['deriveKey']);
  return crypto.subtle.deriveKey({name:'PBKDF2',salt,iterations:310000,hash:'SHA-256'},input,{name:'AES-GCM',length:256},false,['encrypt','decrypt']);
}
export async function encryptBackup(ledger,password) {
  const salt=crypto.getRandomValues(new Uint8Array(16)),iv=crypto.getRandomValues(new Uint8Array(12));
  const key=await backupKey(password,salt);
  const data=await crypto.subtle.encrypt({name:'AES-GCM',iv},key,new TextEncoder().encode(JSON.stringify(validateBackup(ledger))));
  return {format:'dirav-encrypted-v1',salt:encode(salt),iv:encode(iv),data:encode(new Uint8Array(data))};
}
export async function decryptBackup(envelope,password) {
  if(envelope?.format!=='dirav-encrypted-v1'||typeof envelope.data!=='string'||envelope.data.length>35_000_000)throw Error('Şifreli yedek biçimi geçersiz.');
  try {
    const salt=decode(envelope.salt),iv=decode(envelope.iv);
    if(salt.length!==16||iv.length!==12)throw Error();
    const key=await backupKey(password,salt);
    const raw=await crypto.subtle.decrypt({name:'AES-GCM',iv},key,decode(envelope.data));
    return validateBackup(JSON.parse(new TextDecoder().decode(raw)));
  }catch{throw Error('Yedek açılamadı. Parola veya dosya geçersiz.');}
}
