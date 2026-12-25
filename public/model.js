import { assertPurposeReservations, mergePurposes, readPurposes } from './purpose-model.js';
import { assertExpenseLinks, assertExpenseRefunds, mergeSpending, readSpending } from './spending-model.js';

export const scale = 1_000_000;
export const maxUnits = 1_000_000_000 * scale;
export const cryptoAssets = ['BTC', 'ETH'];
export const defaultAssets = ['GRA', 'USD', 'GUMUS', 'GBP', 'EUR', ...cryptoAssets];
export const defaultMarket = defaultAssets;
export const scaleFor = code => cryptoAssets.includes(code) ? 100_000_000 : scale;
const maxUnitsFor = code => cryptoAssets.includes(code) ? Number.MAX_SAFE_INTEGER : maxUnits;

const currencyNames = new Intl.DisplayNames(['tr'], { type: 'currency', fallback: 'none' });
const currencies = [
  'TRY', 'USD', 'EUR', 'GBP', 'CHF', 'CAD', 'AUD', 'JPY', 'CNY', 'SAR', 'AED', 'RUB',
  'ALL', 'ARS', 'AZN', 'BAM', 'BHD', 'BRL', 'CLP', 'COP', 'CRC', 'CZK', 'DKK', 'DZD',
  'EGP', 'GEL', 'HKD', 'HUF', 'IDR', 'ILS', 'INR', 'IQD', 'ISK', 'JOD', 'KRW', 'KWD',
  'KZT', 'LBP', 'LKR', 'LYD', 'MAD', 'MDL', 'MKD', 'MXN', 'MYR', 'NOK', 'NZD', 'OMR',
  'PEN', 'PHP', 'PKR', 'PLN', 'QAR', 'RON', 'RSD', 'SEK', 'SGD', 'SYP', 'THB', 'TND',
  'TWD', 'UAH', 'UYU', 'VND', 'ZAR',
];
const marks = { TRY: '₺', USD: '$', EUR: '€', GBP: '£', JPY: '¥', CNY: '¥' };
const commonNames = { TRY: 'Türk lirası', USD: 'ABD doları', EUR: 'Euro', GBP: 'Sterlin' };
const families = { TRY: 'lira', USD: 'usd', EUR: 'eur', GBP: 'gbp' };
const metals = [
  ['GRA', 'Gram altın', 'g'],
  ['CEYREKALTIN', 'Çeyrek altın', 'adet'],
  ['YARIMALTIN', 'Yarım altın', 'adet'],
  ['TAMALTIN', 'Tam altın', 'adet'],
  ['CUMHURIYETALTINI', 'Cumhuriyet altını', 'adet'],
  ['ATAALTIN', 'Ata altın', 'adet'],
  ['GREMSEALTIN', 'Gremse altın', 'adet'],
  ['RESATALTIN', 'Reşat altın', 'adet'],
  ['HAMITALTIN', 'Hamit altın', 'adet'],
  ['BESLIALTIN', 'Beşli altın', 'adet'],
  ['14AYARALTIN', '14 ayar altın', 'g'],
  ['18AYARALTIN', '18 ayar altın', 'g'],
  ['GUMUS', 'Gram gümüş', 'g'],
];

export const assets = new Map([
  ...currencies.map(code => [code, {
    code, name: commonNames[code] ?? currencyNames.of(code) ?? code,
    mark: marks[code] ?? code.slice(0, 2), family: families[code] ?? 'currency', unit: code,
  }]),
  ...metals.map(([code, name, unit]) => [code, { code, name, unit, family: code === 'GUMUS' ? 'silver' : 'gold' }]),
  ['BTC', { code: 'BTC', name: 'Bitcoin', mark: '₿', family: 'btc', unit: 'BTC' }],
  ['ETH', { code: 'ETH', name: 'Ethereum', mark: 'Ξ', family: 'eth', unit: 'ETH' }],
]);

export function parseUnits(value, { groupThousands = false, code } = {}) {
  const precision = cryptoAssets.includes(code) ? 8 : 6;
  let text = value.trim().replace(/[\u00a0\u202f]/g, ' ');
  if (/^\d{1,3}( \d{3})+(?:[.,]\d{1,8})?$/.test(text)) text = text.replaceAll(' ', '');
  if (/^\d{1,3}(\.\d{3})+,\d{1,8}$/.test(text)) text = text.replaceAll('.', '');
  if (/^\d{1,3}(\.\d{3}){2,}$/.test(text)
      || (groupThousands && /^[1-9]\d{0,2}\.\d{3}$/.test(text))) text = text.replaceAll('.', '');
  const match = text.match(/^(\d+)(?:[.,](\d{1,8}))?$/);
  if (!match || (match[2]?.length ?? 0) > precision) return null;
  const units = Number(match[1]) * scaleFor(code) + Number((match[2] ?? '').padEnd(precision, '0'));
  return Number.isSafeInteger(units) && units > 0 && units <= maxUnitsFor(code) ? units : null;
}

export function newLedger() {
  return { version: 1, watched: [...defaultAssets], transactions: [] };
}

export function balancesFor(transactions, negativeMessage = 'Çıkarılacak miktar mevcut bakiyeyi aşıyor.') {
  const balances = new Map();
  for (const { code, units, mode } of transactions) {
    const balance = (balances.get(code) ?? 0) + (mode === 'add' ? units : -units);
    if (balance < 0) throw new Error(negativeMessage);
    if (!Number.isSafeInteger(balance) || balance > maxUnitsFor(code)) throw new Error('Bu varlık için bakiye sınırı aşıldı.');
    balances.set(code, balance);
  }
  return balances;
}

const istanbulDate = new Intl.DateTimeFormat('en-CA', {
  year: 'numeric', month: '2-digit', day: '2-digit', timeZone: 'Europe/Istanbul',
});
export const dayInIstanbul = (time = Date.now()) => istanbulDate.format(time);

export function validDate(value) {
  if (typeof value !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(value)) return false;
  const time = new Date(value + 'T00:00:00Z');
  return Number.isFinite(+time) && time.toISOString().slice(0, 10) === value;
}

export function costsFor(transactions, activity) {
  const positions = new Map();
  for (const { id, code, units, mode, purchase, sale } of transactions) {
    const position = positions.get(code) ?? { units: 0, known: 0, cost: 0 };
    let realized;
    if (mode === 'add') {
      const price = code === 'TRY' ? 1 : purchase?.price;
      position.units += units;
      if (price) {
        position.known += units;
        position.cost += units / scaleFor(code) * price + (purchase?.fee ?? 0);
      }
    } else {
      const remaining = position.units - units;
      const share = remaining / position.units;
      if (code !== 'TRY') {
        realized = sale?.price && position.known === position.units
          ? units / scaleFor(code) * sale.price - sale.fee - position.cost * (units / position.units)
          : null;
      }
      position.known = position.known === position.units ? remaining : position.known * share;
      position.cost *= share;
      position.units = remaining;
    }
    positions.set(code, position);
    activity?.set(id, { balance: position.units, realized });
  }
  return positions;
}

export const purchaseSources = {
  manual: 'Girilen fiyat',
  history: 'Frankfurter',
  harem: 'Harem Altın',
  truncgil: 'Truncgil Finans',
  binance: 'Binance · TL',
  coinbase: 'Coinbase · USD/TL',
  cryptoHistory: 'Coinbase / Frankfurter',
};

function parsePurchase(value) {
  if (!value || !validDate(value.date) || !Number.isSafeInteger(value.updatedAt) || value.updatedAt < 0) return;
  const { date, price, source, priceDate, updatedAt, fee } = value;
  if(fee!==undefined&&(!Number.isFinite(fee)||fee<0||fee>1_000_000_000||!price))return;
  if (price === null && source === null && priceDate === null) return { date, price, source, priceDate, updatedAt };
  if (typeof price !== 'number' || !(price > 0 && price <= 1_000_000_000)
      || !Object.hasOwn(purchaseSources, source) || !validDate(priceDate) || priceDate > date) return;
  return { date, price, source, priceDate, updatedAt, ...(fee?{fee}:{}) };
}

const validId = id => typeof id === 'string' && /^[0-9a-f-]{36}$/i.test(id);

// Compare the actual record shown in a form, not just a millisecond timestamp.
// IndexedDB and JSON backups may enumerate identical fields in a different order.
function sameRecord(a,b) {
  if (a === b) return true;
  if (!a || !b || typeof a !== 'object' || typeof b !== 'object' || Array.isArray(a) !== Array.isArray(b)) return false;
  const keys = Object.keys(a);
  return keys.length === Object.keys(b).length && keys.every(key => Object.hasOwn(b,key) && sameRecord(a[key],b[key]));
}
export function assertUnchanged(current, shown) {
  if (!sameRecord(current, shown)) throw Error('Kayıt başka bir sekmede veya cihazda değişti. Ekranı kapatıp tekrar aç.');
}

export function changeMovement(current, original, units, sale) {
  const index = current.transactions.findIndex(row => row.id === original.id);
  if (index === -1) throw new Error('İşlem artık kayıtlı değil.');
  const entry = current.transactions[index];
  assertUnchanged(entry, original);

  const transactions = [...current.transactions];
  if (units === null) {
    transactions.splice(index, 1);
  } else {
    if (!Number.isSafeInteger(units) || units < 1 || units > maxUnitsFor(entry.code)) throw new Error('Geçerli bir miktar gir.');
    if (units !== entry.units && entry.code === 'TRY' && entry.expenseId && units % (scale / 100)
        && current.expenses?.some(row => row.id === entry.expenseId && row.source === 'savings' && !row.deleted)) {
      throw new Error('Bağlı harcamanın TL tutarı en fazla iki ondalık basamak içerebilir.');
    }
    const next = { ...entry };
    if (entry.units !== units) {
      next.units = units;
      next.unitsUpdatedAt = Math.max(Date.now(), (entry.unitsUpdatedAt ?? 0) + 1);
    }
    if (sale && (sale.price !== (entry.sale?.price ?? null) || sale.fee !== (entry.sale?.fee ?? 0))) {
      next.sale = { ...sale, updatedAt: Math.max(Date.now(), (entry.sale?.updatedAt ?? 0) + 1) };
    }
    if (next.units === entry.units && next.sale === entry.sale) return current;
    transactions[index] = next;
  }
  balancesFor(transactions, 'Bu değişiklik bir işlemin bakiyesini eksiye düşürüyor.');
  const updated = { ...current, transactions };
  assertExpenseLinks(updated);
  assertExpenseRefunds(updated);
  if (current.purposeGoals?.length) assertPurposeReservations(current, updated);
  if (units === null) {
    return { ...updated, deleted: [...(current.deleted ?? []), entry.id] };
  }
  return updated;
}

export function restoreMovement(current, original, nextId, restoredId) {
  const deleted = new Set(current.deleted ?? []);
  if (!deleted.has(original.id) || deleted.has(restoredId) || current.transactions.some(row => row.id === restoredId)) {
    throw new Error('Bu işlem artık geri alınamıyor.');
  }
  const next = current.transactions.findIndex(row => row.id === nextId || row.at > original.at);
  const transactions = [...current.transactions];
  transactions.splice(next < 0 ? transactions.length : next, 0, { ...original, id: restoredId });
  balancesFor(transactions, 'Bakiye değiştiği için işlem geri alınamadı.');
  const updated = { ...current, transactions };
  assertExpenseLinks(updated);
  assertExpenseRefunds(updated);
  if (current.purposeGoals?.length) assertPurposeReservations(current, updated);
  // Keep the old tombstone so an offline device cannot resurrect a duplicate.
  return updated;
}

export function validateBackup(value) {
  const invalid = () => new Error('Geçerli bir Dirav yedek dosyası seç.');
  if (value?.version !== 1 || !Array.isArray(value.watched) || !Array.isArray(value.transactions)) throw invalid();
  if (value.watched.some(code => !assets.has(code))) throw invalid();
  const deleted = value.deleted === undefined ? [] : value.deleted;
  if (!Array.isArray(deleted) || deleted.some(id => !validId(id))) throw invalid();
  const ids = new Set(deleted);
  const purposes = readPurposes(value.purposeGoals, value.purposeMoves);
  const goalIds = new Set((purposes.purposeGoals ?? []).map(goal => goal.id));
  const transactions = value.transactions.map(row => {
    const { id, code, units, mode, note, at } = row ?? {};
    if (!validId(id) || ids.has(id)
        || !assets.has(code) || !Number.isSafeInteger(units) || units < 1 || units > maxUnitsFor(code)
        || !['add', 'subtract'].includes(mode) || typeof note !== 'string' || note.length > 140
        || !Number.isSafeInteger(at) || at < 0 || at > 8_640_000_000_000_000) throw invalid();
    ids.add(id);
    const transaction = { id, code, units, mode, note, at };
    if (row.goalId !== undefined) {
      if (!goalIds.has(row.goalId)) throw invalid();
      transaction.goalId = row.goalId;
    }
    if (row.expenseId !== undefined) {
      if (!validId(row.expenseId) || mode !== 'subtract') throw invalid();
      transaction.expenseId = row.expenseId;
    }
    if (row.unitsUpdatedAt !== undefined) {
      if (!Number.isSafeInteger(row.unitsUpdatedAt) || row.unitsUpdatedAt < 0 || row.unitsUpdatedAt > 8_640_000_000_000_000) throw invalid();
      transaction.unitsUpdatedAt = row.unitsUpdatedAt;
    }
    if (row.purchase !== undefined) {
      const purchase = parsePurchase(row.purchase);
      if (mode !== 'add' || !purchase) throw invalid();
      transaction.purchase = purchase;
    }
    if (row.sale !== undefined) {
      const { price, fee, updatedAt } = row.sale ?? {};
      if (mode !== 'subtract' || code === 'TRY'
          || (price !== null && !(typeof price === 'number' && price > 0 && price <= 1_000_000_000))
          || !(typeof fee === 'number' && fee >= 0 && fee <= 1_000_000_000) || (price === null && fee !== 0)
          || !Number.isSafeInteger(updatedAt) || updatedAt < 0 || updatedAt > 8_640_000_000_000_000) throw invalid();
      transaction.sale = { price, fee, updatedAt };
    }
    return transaction;
  });
  balancesFor(transactions);
  const data = { version: 1, watched: [...new Set(value.watched)], transactions, ...purposes,
    ...readSpending(value.expenses, value.subscriptions, value.spendingBudgets) };
  assertExpenseLinks(data);
  assertExpenseRefunds(data);
  if (deleted.length) data.deleted = [...new Set(deleted)];
  if (value.goal !== undefined) {
    const { currency, units, updatedAt, date } = value.goal ?? {};
    if (!['TRY', 'USD'].includes(currency) || !Number.isSafeInteger(units) || units < 0 || units > maxUnits || units % (scale / 100)
        || !Number.isSafeInteger(updatedAt) || updatedAt < 0 || updatedAt > 8_640_000_000_000_000) throw invalid();
    if (date !== undefined && !validDate(date)) throw invalid();
    data.goal = { currency, units, updatedAt, ...(date ? { date } : {}) };
  }
  return data;
}

// Merge timestamp ties without changing the order already recorded on either device.
export function mergeTransactionOrder(rows, ...sources) {
  const groups = new Map();
  for (const row of rows) {
    if (!groups.has(row.at)) groups.set(row.at, []);
    groups.get(row.at).push(row);
  }
  const sourceGroups = sources.map(source => {
    const grouped = new Map();
    for (const row of source) {
      if (!grouped.has(row.at)) grouped.set(row.at, []);
      grouped.get(row.at).push(row);
    }
    return grouped;
  });
  const result = [];
  for (const [at, group] of [...groups].sort(([a], [b]) => a - b)) {
    if (group.length === 1) { result.push(group[0]); continue; }
    const byId = new Map(group.map(row => [row.id, row]));
    const edges = new Map(group.map(row => [row.id, new Set()]));
    const indegree = new Map(group.map(row => [row.id, 0]));
    for (const source of sourceGroups) {
      let previous;
      for (const row of source.get(at) ?? []) {
        if (!byId.has(row.id)) continue;
        if (previous && !edges.get(previous).has(row.id)) {
          edges.get(previous).add(row.id);
          indegree.set(row.id, indegree.get(row.id) + 1);
        }
        previous = row.id;
      }
    }
    const compare = (a, b) => Number(byId.get(a).mode === 'subtract') - Number(byId.get(b).mode === 'subtract') || a.localeCompare(b);
    const ready = [...byId.keys()].filter(id => !indegree.get(id)).sort(compare);
    let count = 0;
    while (ready.length) {
      const id = ready.shift(); result.push(byId.get(id)); count++;
      for (const next of edges.get(id)) {
        indegree.set(next, indegree.get(next) - 1);
        if (!indegree.get(next)) { ready.push(next); ready.sort(compare); }
      }
    }
    if (count !== group.length) throw Error('Aynı zamanlı işlemlerin sırası çakışıyor. Kayıtlar değiştirilmedi.');
  }
  return result;
}

function latestField(left, right, label) {
  if (!left || !right) return left ?? right;
  if (left.updatedAt !== right.updatedAt) return left.updatedAt > right.updatedAt ? left : right;
  // Equal revisions with different values cannot establish which user's edit is newer.
  if (Object.keys(left).some(key => left[key] !== right[key]) || Object.keys(right).some(key => right[key] !== left[key])) {
    throw Error(label + ' aynı anda değiştirildi. Kayıtlar değiştirilmedi.');
  }
  return left;
}

export function mergeBackup(current, backup) {
  const deleted = new Set([...(current.deleted ?? []), ...(backup.deleted ?? [])]);
  const rows = new Map(current.transactions.filter(row => !deleted.has(row.id)).map(row => [row.id, row]));
  for (const row of backup.transactions) {
    if (deleted.has(row.id)) continue;
    const existing = rows.get(row.id);
    if (!existing) {
      rows.set(row.id, row);
      continue;
    }

    const incomingRevision = row.unitsUpdatedAt ?? -1;
    const existingRevision = existing.unitsUpdatedAt ?? -1;
    if (['code', 'mode', 'note', 'at'].some(key => row[key] !== existing[key])
        || (row.goalId && existing.goalId && row.goalId !== existing.goalId)
        || (row.expenseId && existing.expenseId && row.expenseId !== existing.expenseId)
        || (incomingRevision === existingRevision && row.units !== existing.units)) {
      throw new Error('Yedekte mevcut bir işlemle çakışan kayıt var.');
    }

    const merged = { ...(incomingRevision > existingRevision ? row : existing) };
    if (row.goalId || existing.goalId) merged.goalId = row.goalId ?? existing.goalId;
    if (row.expenseId || existing.expenseId) merged.expenseId = row.expenseId ?? existing.expenseId;
    const purchase = latestField(row.purchase, existing.purchase, 'Alış fiyatı');
    if (purchase) merged.purchase = purchase;
    const sale = latestField(row.sale, existing.sale, 'Satış fiyatı');
    if (sale) merged.sale = sale;
    rows.set(row.id, merged);
  }
  const transactions = mergeTransactionOrder([...rows.values()], current.transactions, backup.transactions);
  const balances = balancesFor(transactions, 'Yedek birleştirilirse bir işlemin bakiyesi eksiye düşüyor.');
  const active = [...balances].filter(([, balance]) => balance > 0).map(([code]) => code);
  const data = { version: 1, watched: [...new Set([...current.watched, ...backup.watched, ...active])], transactions,
    ...mergePurposes(current, backup), ...mergeSpending(current, backup) };
  assertExpenseLinks(data);
  assertExpenseRefunds(data);
  if (deleted.size) data.deleted = [...deleted];
  const [goal] = [current.goal, backup.goal].filter(Boolean).sort((a, b) =>
    b.updatedAt - a.updatedAt || a.units - b.units || a.currency.localeCompare(b.currency) || (a.date ?? '').localeCompare(b.date ?? ''));
  if (goal) data.goal = goal;
  return data;
}

let database;
function openDatabase() {
  database ??= new Promise((resolve, reject) => {
    const request = indexedDB.open('dirav', 1);
    request.onupgradeneeded = () => request.result.createObjectStore('ledger');
    request.onsuccess = () => {
      const connection = request.result;
      connection.onversionchange = () => { connection.close(); database = undefined; };
      resolve(connection);
    };
    request.onerror = () => reject(request.error);
    request.onblocked = () => reject(new Error('Dirav’ın diğer sekmelerini kapatıp tekrar dene.'));
  }).catch(error => {
    database = undefined;
    throw error;
  });
  return database;
}

export async function ledger(update, key = 'main') {
  const db = await openDatabase();
  return new Promise((resolve, reject) => {
    const transaction = db.transaction('ledger', update ? 'readwrite' : 'readonly');
    const store = transaction.objectStore('ledger');
    const read = store.get(key);
    let data;
    let failure;

    read.onsuccess = () => {
      const previous = read.result ?? newLedger();
      data = previous;
      if (!update) return;
      try {
        data = update(previous);
        if (data !== previous) {
          assertExpenseLinks(data);
          assertExpenseRefunds(data);
          // Keep one validated pre-change snapshot, isolated by account, in the same atomic transaction.
          if (read.result) {
            let snapshot;
            try { snapshot = validateBackup(previous); } catch { /* never overwrite a valid backup with corrupt data */ }
            if (snapshot) {
              const at=Date.now();
              store.put({ at, data: snapshot }, 'backup:' + key);
              const day=dayInIstanbul(at);
              const dailyKey='daily-backup:'+key+':'+(Math.floor(Date.parse(day)/86400000)%7);
              const daily=store.get(dailyKey);
              daily.onsuccess=()=>{if(!daily.result||dayInIstanbul(daily.result.at)!==day)store.put({at,data:snapshot},dailyKey);};
            }
          }
          const journalKey='journal:'+key, journal=store.get(journalKey);
          journal.onsuccess=()=>{
            const changes=[];
            for(const field of ['transactions','expenses','subscriptions','spendingBudgets','purposeGoals','purposeMoves']){
              if(previous[field]===data[field])continue;
              const before=new Map((previous[field]??[]).map(r=>[r.id,r]));
              const after=new Map((data[field]??[]).map(r=>[r.id,r]));
              for(const id of new Set([...before.keys(),...after.keys()])){
                const a=before.get(id),b=after.get(id);
                if(JSON.stringify(a)!==JSON.stringify(b))changes.push({field,id,kind:!a?'add':!b||b.deleted?'delete':'edit',before:a??null,after:b??null});
              }
            }
            if(changes.length)store.put([{at:Date.now(),count:changes.length,changes:changes.slice(0,100)},...(journal.result??[])].slice(0,50),journalKey);
          };
          store.put(data, key);
        }
      } catch (error) {
        failure = error;
        transaction.abort();
      }
    };
    transaction.oncomplete = () => resolve(data);
    transaction.onabort = () => reject(failure ?? transaction.error ?? new Error('Kayıt tamamlanamadı.'));
  });
}

export async function previousBackup(key = 'main') {
  const db = await openDatabase();
  return new Promise((resolve, reject) => {
    const request = db.transaction('ledger', 'readonly').objectStore('ledger').get('backup:' + key);
    request.onerror = () => reject(request.error);
    request.onsuccess = () => {
      try {
        const row = request.result;
        resolve(row ? { at: row.at, data: validateBackup(row.data) } : null);
      } catch (error) { reject(error); }
    };
  });
}

export async function dailyBackups(key='main', now=Date.now()) {
  const db=await openDatabase();
  const tx=db.transaction('ledger','readonly'), store=tx.objectStore('ledger');
  return Promise.all(Array.from({length:7},(_,i)=>new Promise((resolve,reject)=>{
    const date=dayInIstanbul(now-i*86400000), request=store.get('daily-backup:'+key+':'+(Math.floor(Date.parse(date)/86400000)%7));
    request.onerror=()=>reject(request.error);
    request.onsuccess=()=>{try{const row=request.result;resolve(row&&dayInIstanbul(row.at)===date?{at:row.at,date,data:validateBackup(row.data)}:null);}catch(e){reject(e);}};
  }))).then(rows=>rows.filter(Boolean));
}

export async function ledgerJournal(key='main') {
  const db=await openDatabase();
  return new Promise((resolve,reject)=>{
    const req=db.transaction('ledger','readonly').objectStore('ledger').get('journal:'+key);
    req.onerror=()=>reject(req.error); req.onsuccess=()=>resolve(req.result??[]);
  });
}
