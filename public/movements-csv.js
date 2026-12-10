import { assets, balancesFor, dayInIstanbul, parseUnits, purchaseSources, scale, scaleFor, validDate, validateBackup } from './model.js';
import { assertPurposeReservations } from './purpose-model.js';

const columns = ['tarih', 'varlik', 'islem', 'miktar', 'birim_fiyat_tl', 'not', 'id', 'kayit_zamani',
  'alis_tarihi', 'fiyat_tarihi', 'fiyat_kaynagi', 'fiyat_guncelleme', 'miktar_guncelleme', 'satis_fiyati_tl', 'komisyon_tl', 'satis_guncelleme', 'alis_masrafi_tl'];
const formula = /^(?:[\s\uFEFF]*[=+\-@]|[\t\r\n'])/u;
const nameToCode = new Map([...assets].map(([code, asset]) => [asset.name.toLocaleLowerCase('tr-TR'), code]));
for (const [name, code] of [['dolar', 'USD'], ['altın', 'GRA'], ['gümüş', 'GUMUS'], ['tl', 'TRY']]) nameToCode.set(name, code);
const timestampLimit = 8_640_000_000_000_000;
const decimal = value => String(value).replace('.', ',');

function quantity(row) {
  const places = String(scaleFor(row.code)).length - 1;
  const digits = String(row.units).padStart(places + 1, '0');
  const fraction = digits.slice(-places).replace(/0+$/, '');
  return digits.slice(0, -places) + (fraction ? ',' + fraction : '');
}

const quote = value => '"' + String(value ?? '').replaceAll('"', '""') + '"';

export function exportMovements(transactions) {
  const rows = transactions.map(row => {
    const purchase = row.purchase;
    const date = purchase?.date ?? dayInIstanbul(row.at);
    const note = formula.test(row.note) ? "'" + row.note : row.note;
    return [date, row.code, row.mode === 'add' ? 'Ekle' : 'Çıkar', quantity(row),
      purchase?.price ? decimal(purchase.price) : '', note, row.id, row.at, purchase?.date, purchase?.priceDate,
      purchase?.source, purchase?.updatedAt, row.unitsUpdatedAt, row.sale?.price == null ? '' : decimal(row.sale.price),
      row.sale?.fee ? decimal(row.sale.fee) : '', row.sale?.updatedAt, purchase?.fee ? decimal(purchase.fee) : ''];
  });
  return '\uFEFF' + [columns, ...rows].map(row => row.map(quote).join(';')).join('\r\n') + '\r\n';
}

export function sampleMovements() {
  return '\uFEFFtarih;varlik;islem;miktar;birim_fiyat_tl;not\r\n'
    + '2025-12-01;USD;Ekle;100;42,50;Örnek kayıt\r\n';
}

export function readRows(text, delimiter) {
  const rows = [];
  let row = [];
  let field = '';
  let quoted = false;
  let closed = false;
  for (let i = 0; i < text.length; i++) {
    const ch = text[i];
    if (quoted) {
      if (ch !== '"') field += ch;
      else if (text[i + 1] === '"') {
        field += '"';
        i++;
      } else {
        quoted = false;
        closed = true;
      }
    } else if (ch === delimiter || ch === '\r' || ch === '\n') {
      row.push(field);
      field = '';
      closed = false;
      if (ch !== delimiter) {
        rows.push(row);
        row = [];
        if (ch === '\r' && text[i + 1] === '\n') i++;
      }
    } else if (ch === '"' && !field && !closed) {
      quoted = true;
    } else if (ch === '"' || closed) {
      throw new Error(`${rows.length + 1}. CSV kaydında tırnaklar hatalı.`);
    } else field += ch;
  }
  if (quoted) throw new Error(`${rows.length + 1}. CSV kaydında tırnak kapanmamış.`);
  if (field || row.length || closed) rows.push([...row, field]);
  return rows;
}

export function csvDate(value) {
  const match = /^(\d{1,2})\.(\d{1,2})\.(\d{4})$/.exec(value);
  return match ? `${match[3]}-${match[2].padStart(2, '0')}-${match[1].padStart(2, '0')}` : value;
}

export function header(value) {
  const normalized = value.trim().toLocaleLowerCase('tr-TR').replaceAll('ı', 'i')
    .normalize('NFD').replace(/\p{M}/gu, '').replace(/[^a-z0-9]+/g, '_').replace(/_$/, '');
  return normalized === 'birim_alis_fiyati_tl' ? 'birim_fiyat_tl' : normalized;
}

function asTimestamp(value) {
  return /^\d+$/.test(value) && Number.isSafeInteger(+value) && +value <= timestampLimit ? +value : null;
}

function asPrice(value, isExport) {
  // Export also preserves provider estimates with more than six decimals.
  if (isExport && /^\d+(?:[.,]\d+)?(?:e[+-]?\d+)?$/i.test(value)) {
    const price = Number(value.replace(',', '.'));
    return price > 0 && price <= 1_000_000_000 ? price : null;
  }
  const units = parseUnits(value, { groupThousands: value.includes(',') });
  return units === null ? null : units / scale;
}

export async function generatedId(key) {
  const hash = new Uint8Array(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(key)));
  hash[6] = (hash[6] & 15) | 128;
  hash[8] = (hash[8] & 63) | 128;
  const id = Array.from(hash.slice(0, 16), byte => byte.toString(16).padStart(2, '0')).join('');
  return [id.slice(0, 8), id.slice(8, 12), id.slice(12, 16), id.slice(16, 20), id.slice(20)].join('-');
}

export async function importMovements(text, today) {
  text = text.replace(/^\uFEFF/, '').trimStart();
  if (!text) throw new Error('CSV dosyası boş.');
  const firstLine = text.split(/\r?\n|\r/, 1)[0];
  const delimiter = firstLine.includes(';') ? ';' : ',';
  const rows = readRows(text, delimiter);
  const headers = rows.shift().map(header);
  if (new Set(headers).size !== headers.length || columns.slice(0, 4).some(name => !headers.includes(name))) {
    throw new Error('CSV başlıkları tarih, varlik, islem ve miktar alanlarını içermeli. Örnek şablonu kullanabilirsin.');
  }
  const hasMetadata = headers.includes('id') && headers.includes('kayit_zamani');
  const seen = new Map();
  const ids = new Set();
  const records = [];
  for (const [index, cells] of rows.entries()) {
    if (cells.every(cell => !cell.trim())) continue;
    const fail = message => new Error(`${index + 2}. CSV kaydı · ${message}`);
    if (cells.length !== headers.length) throw fail('Sütun sayısı başlıklarla uyuşmuyor.');
    const raw = Object.fromEntries(headers.map((column, i) => [column, cells[i].trim()]));
    const date = csvDate(raw.tarih);
    if (!validDate(date) || date > today) throw fail('Tarih geçersiz veya gelecekte.');
    const localTime = Date.parse(date + 'T00:00:00+03:00');
    const code = assets.has(raw.varlik.toUpperCase()) ? raw.varlik.toUpperCase() : nameToCode.get(raw.varlik.toLocaleLowerCase('tr-TR'));
    if (!code) throw fail('Varlık adı veya kodu tanınmadı.');
    const operation = raw.islem.toLocaleLowerCase('tr-TR');
    const mode = { ekle: 'add', add: 'add', çıkar: 'subtract', subtract: 'subtract' }[operation];
    if (!['add', 'subtract'].includes(mode)) throw fail('İşlem Ekle veya Çıkar olmalı.');
    const units = parseUnits(raw.miktar, { code });
    if (units === null) throw fail('Miktar geçersiz.');
    const exported = hasMetadata && Boolean(raw.id && raw.kayit_zamani);
    let note = headers.includes('not') ? cells[headers.indexOf('not')] : '';
    if (exported && note.startsWith("'") && formula.test(note.slice(1))) note = note.slice(1);
    if (note.length > 140) throw fail('Not 140 karakteri aşıyor.');
    let id = raw.id;
    if (id && !/^[0-9a-f-]{36}$/i.test(id)) throw fail('İşlem kimliği geçersiz.');
    const at = raw.kayit_zamani ? asTimestamp(raw.kayit_zamani)
      : mode === 'subtract' ? localTime + 86_399_999 : Math.max(0, localTime);
    if (at === null || at < 0 || !validDate(dayInIstanbul(at)) || dayInIstanbul(at) > today) throw fail('Kayıt zamanı geçersiz.');
    const row = { code, mode, units, note, at };
    if (raw.miktar_guncelleme) {
      row.unitsUpdatedAt = asTimestamp(raw.miktar_guncelleme);
      if (row.unitsUpdatedAt === null) throw fail('Miktar güncelleme zamanı geçersiz.');
    }
    if (mode === 'subtract' && (raw.birim_fiyat_tl || raw.alis_tarihi || raw.fiyat_kaynagi || raw.alis_masrafi_tl)) {
      throw fail('Alış bilgisi yalnızca Ekle işlemlerinde kullanılabilir.');
    }
    if (mode === 'add' && (!exported || raw.alis_tarihi || raw.birim_fiyat_tl)) {
      const purchaseDate = csvDate(raw.alis_tarihi || date);
      const price = raw.birim_fiyat_tl ? asPrice(raw.birim_fiyat_tl, exported) : code === 'TRY' ? 1 : null;
      const priceDate = price === null ? null : csvDate(raw.fiyat_tarihi || purchaseDate);
      const source = price === null ? null : raw.fiyat_kaynagi || 'manual';
      const updatedAt = raw.fiyat_guncelleme ? asTimestamp(raw.fiyat_guncelleme) : at;
      if (!validDate(purchaseDate) || purchaseDate > today || updatedAt === null
          || (raw.birim_fiyat_tl && price === null)
          || (price !== null && (!validDate(priceDate) || priceDate > purchaseDate || !Object.hasOwn(purchaseSources, source)))) {
        throw fail('Alış tarihi veya birim fiyat geçersiz.');
      }
      const fee=raw.alis_masrafi_tl&&!/^0(?:[.,]0+)?$/.test(raw.alis_masrafi_tl)?asPrice(raw.alis_masrafi_tl,exported):0;
      if(fee===null||fee&&!price)throw fail('Alış masrafı geçersiz.');
      row.purchase = { date: purchaseDate, price, priceDate, source, updatedAt, ...(fee?{fee}:{}) };
    }
    if (raw.satis_fiyati_tl || raw.komisyon_tl || raw.satis_guncelleme) {
      const price = raw.satis_fiyati_tl ? asPrice(raw.satis_fiyati_tl, exported) : null;
      const fee = raw.komisyon_tl && !/^0(?:[.,]0+)?$/.test(raw.komisyon_tl) ? asPrice(raw.komisyon_tl, exported) : 0;
      const updatedAt = raw.satis_guncelleme ? asTimestamp(raw.satis_guncelleme) : at;
      if (mode !== 'subtract' || code === 'TRY' || (raw.satis_fiyati_tl && price === null)
          || fee === null || (fee > 0 && price === null) || updatedAt === null) {
        throw fail('Satış fiyatı veya komisyon geçersiz.');
      }
      row.sale = { price, fee, updatedAt };
    }
    if (!id) {
      const identity = [date, code, mode, units, row.purchase?.price ?? null, note];
      if (row.sale?.price) identity.push(row.sale.price, row.sale.fee);
      const key = JSON.stringify(identity);
      const occurrence = (seen.get(key) ?? 0) + 1;
      seen.set(key, occurrence);
      id = await generatedId(JSON.stringify([key, occurrence]));
    }
    if (ids.has(id)) throw fail('Aynı işlem kimliği dosyada birden fazla kez bulunuyor.');
    ids.add(id);
    records.push({ id, ...row });
  }
  if (!records.length) throw new Error('CSV içinde aktarılacak işlem yok.');
  return records;
}

export function planMovements(current, rows) {
  const ids = new Set([...(current.deleted ?? []), ...current.transactions.map(row => row.id)]);
  const added = rows.filter(row => !ids.has(row.id));
  if (!added.length) return { data: current, added, skipped: rows.length };
  const transactions = [...current.transactions, ...added].sort((a, b) => a.at - b.at);
  balancesFor(transactions, 'CSV aktarımı bir bakiyeyi eksiye düşürüyor. Önce ilgili ekleme işlemlerini kontrol et.');
  const data = validateBackup({ ...current, transactions, watched: [...new Set([...current.watched, ...added.map(row => row.code)])] });
  if (current.purposeGoals?.length) assertPurposeReservations(current, data);
  return { data, added, skipped: rows.length - added.length };
}
