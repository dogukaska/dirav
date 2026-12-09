import { dayInIstanbul, parseUnits, scale, validDate } from './model.js';
import { csvDate, csvDelimiter, generatedId, header, readRows } from './movements-csv.js';
import { readSpending, spendingCategories } from './spending-model.js';

const aliases = {
  date: ['tarih', 'islem_tarihi', 'date', 'transaction_date'],
  amount: ['tutar', 'tutar_tl', 'islem_tutari', 'amount', 'amount_tl', 'borc'],
  title: ['aciklama', 'islem_aciklamasi', 'merchant', 'description', 'not', 'payee'],
  category: ['kategori', 'category'],
  type: ['yon', 'tur', 'islem_turu', 'type', 'direction', 'debit_credit'],
  currency: ['para_birimi', 'currency', 'doviz_cinsi'],
};
const names = new Map(Object.entries(spendingCategories).flatMap(([key, value]) => [[key, key], [header(value), key]]));
const credit = new Set(['gelir', 'alacak', 'iade', 'credit', 'income', 'refund', 'a', 'c']);
const debit = new Set(['harcama', 'gider', 'borc', 'debit', 'expense', 'b', 'd']);
const money = new Intl.NumberFormat('tr-TR', { style:'currency', currency:'TRY' });

export async function readSpendingCsv(text, today = dayInIstanbul()) {
  text = text.replace(/^\uFEFF/, '').trimStart();
  if (!text) throw new Error('CSV dosyası boş.');
  const rows = readRows(text, csvDelimiter(text));
  const headers = rows.shift().map(header);
  const columns = Object.fromEntries(Object.entries(aliases).map(([key, options]) =>
    [key, headers.findIndex(value => options.includes(value))]));
  if (columns.date < 0 || columns.amount < 0) throw new Error('CSV dosyasında Tarih ve Tutar sütunları olmalı.');
  if (headers.filter(value => aliases.amount.includes(value)).length > 1) {
    throw new Error('Birden fazla tutar sütunu var. Aktarılacak tutar için tek bir sütun bırak.');
  }
  const entries = [];
  const occurrences = new Map();
  let credits = 0;
  for (const [index, cells] of rows.entries()) {
    if (cells.every(cell => !cell.trim())) continue;
    const fail = message => new Error(`${index + 2}. CSV kaydı · ${message}`);
    const field = key => (cells[columns[key]] ?? '').trim();
    if (cells.length !== headers.length) throw fail('Sütun sayısı başlıklarla uyuşmuyor.');
    const kind = header(field('type'));
    if (credit.has(kind)) { credits++; continue; }
    if (kind && !debit.has(kind)) throw fail('İşlem türü tanınmadı. Harcama veya gelir olarak belirt.');
    if (field('currency') && !['try','tl'].includes(field('currency').toLowerCase())) throw fail('Yalnızca TL harcamaları içe aktarılabilir.');
    const date = csvDate(field('date').replace(/^(\d{1,2})\/(\d{1,2})\/(\d{4})$/, '$1.$2.$3'));
    if (!validDate(date) || date > today) throw fail('Harcama tarihi geçersiz.');
    // A currency label may surround the number, including inside accounting parentheses.
    let amount = field('amount')
      .replace(/^([(+−-]?)\s*(?:₺|TRY|TL)\s*/i, '$1')
      .replace(/\s*(?:₺|TRY|TL)\s*(\)?)$/i, '$1')
      .trim().replace(/^−/, '-');
    if (/^\(.*\)$/.test(amount)) amount = '-' + amount.slice(1, -1).trim();
    const sign = amount.startsWith('-') ? 'negative' : 'positive';
    amount = amount.replace(/^[+-]/, '').trim();
    if (/^\d{1,3}(,\d{3})+\.\d{1,2}$/.test(amount)) amount = amount.replaceAll(',', '');
    const units = parseUnits(amount, { groupThousands: true });
    if (!units || units % (scale / 100)) throw fail('En fazla iki ondalıklı geçerli bir tutar gir.');
    const cents = units / (scale / 100);
    const title = field('title').slice(0, 100);
    const key = JSON.stringify([date, cents, title.toLocaleLowerCase('tr-TR'), kind ? 'expense' : sign]);
    const occurrence = (occurrences.get(key) ?? 0) + 1;
    occurrences.set(key, occurrence);
    entries.push({ key, occurrence, sign: kind ? 'expense' : sign, title, cents, date,
      category: names.get(header(field('category'))) ?? 'other' });
    if (entries.length > 500) throw new Error('Bir seferde en fazla 500 harcamayı içe aktarabilirsin.');
  }
  if (!entries.length) throw new Error('CSV içinde aktarılacak harcama yok.');
  const needsDirection = entries.some(row => row.sign === 'positive');
  const records = await Promise.all(entries.map(async ({ key, occurrence, ...fields }) =>
    ({ ...fields, id: await generatedId(JSON.stringify(['dirav-expense', key, occurrence])) })));
  return { records, credits, needsDirection };
}

export function selectSpendingRows(preview, direction) {
  if (!preview || (preview.needsDirection && !direction)) return [];
  return preview.records.filter(row => !preview.needsDirection || direction === 'all'
    || row.sign === 'expense' || row.sign === direction);
}

function availableImportId(saved, baseId) {
  let id = baseId;
  for (let attempt = 1; saved.get(id)?.undoneImport; attempt++) id = baseId + '@' + attempt;
  return saved.has(id) ? null : id;
}

export function planSpendingImport(ledger, records) {
  const saved = new Map((ledger.expenses ?? []).map(row => [row.id, row]));
  const added = [];
  for (const { sign, ...row } of records) {
    row.id = availableImportId(saved, row.id);
    if (!row.id) continue;
    saved.set(row.id, row);
    added.push(row);
  }
  if (!added.length) return { added, data: ledger };
  const updatedAt = Date.now();
  const valid = readSpending([...(ledger.expenses ?? []), ...added.map(row => ({ ...row, updatedAt }))]);
  const ids = new Set(added.map(row => row.id));
  return { added: valid.expenses.filter(row => ids.has(row.id)), data: { ...ledger, ...valid } };
}

export function undoSpendingImport(ledger, added) {
  const batch = new Map(added.map(row => [row.id, row]));
  let undone = 0;
  const expenses = (ledger.expenses ?? []).map(row => {
    if (!batch.has(row.id) || JSON.stringify(batch.get(row.id)) !== JSON.stringify(row)) return row;
    undone++;
    return { id: row.id, updatedAt: Math.max(Date.now(), row.updatedAt + 1), deleted: true, undoneImport: true };
  });
  if (undone !== batch.size) throw new Error('Aktarılan kayıtlardan biri değişti. Aktarım topluca geri alınamadı.');
  return { ...ledger, ...readSpending(expenses) };
}

export function setupSpendingCsv({ state, scope, changeLedger, say, masked }) {
  const select = id => document.getElementById(id);
  const upload = select('spending-csv-file');
  const dialog = select('spending-csv-dialog');
  const rows = select('spending-csv-rows');
  const notice = select('spending-csv-note');
  const apply = select('spending-csv-apply');
  const sign = select('spending-csv-sign');
  let preview;
  let load = 0;

  function candidates() {
    return selectSpendingRows(preview, sign.value).filter(row => !preview.excluded.has(row.id));
  }

  function render() {
    const selected = selectSpendingRows(preview, sign.value);
    const saved = new Map((state().expenses ?? []).map(row => [row.id, row]));
    const fresh = selected.filter(row => availableImportId(saved, row.id));
    function updateNotice() {
      const included = fresh.filter(row => !preview.excluded.has(row.id)).length;
      const omitted = preview ? preview.credits + preview.records.length - selected.length + fresh.length - included : 0;
      notice.textContent = preview?.needsDirection && !sign.value
        ? 'Yönü belirtilmemiş artı tutarlar var. Harcamaları seç.'
        : `${included} eklenecek · ${selected.length - fresh.length} zaten kayıtlı`
          + (omitted ? ` · ${omitted} dışarıda bırakıldı` : '');
      apply.disabled = !included || Boolean(preview?.applying);
    }
    rows.replaceChildren(...fresh.map(row => {
      const item = document.createElement('li');
      item.className = 'spending-row spending-csv-row';
      const label = document.createElement('label');
      const checkbox = document.createElement('input');
      checkbox.type = 'checkbox';
      checkbox.checked = !preview.excluded.has(row.id);
      const text = document.createElement('span');
      const details = document.createElement('span');
      const name = document.createElement('strong');
      name.textContent = row.title || 'Harcama';
      details.className = 'insight-note';
      details.textContent = row.date + ' · ' + (masked() ? '••••' : money.format(row.cents / 100));
      text.append(name, details);
      label.append(checkbox, text);
      const category = document.createElement('select');
      category.setAttribute('aria-label', 'Kategori · ' + (row.title || row.date));
      category.replaceChildren(...Object.entries(spendingCategories).map(([key, label]) => new Option(label, key)));
      category.value = row.category;
      category.disabled = !checkbox.checked;
      checkbox.addEventListener('change', () => {
        if (checkbox.checked) preview.excluded.delete(row.id);
        else preview.excluded.add(row.id);
        category.disabled = !checkbox.checked;
        updateNotice();
      });
      category.addEventListener('change', () => { row.category = category.value; });
      item.append(label, category);
      return item;
    }));
    updateNotice();
  }

  select('spending-csv-open').addEventListener('click', () => upload.click());
  select('spending-csv-example').addEventListener('click', () => {
    const text = '\uFEFFtarih;tutar;aciklama;kategori;tur\r\n' + dayInIstanbul() + ';120,50;Örnek harcama;Market;Gider\r\n';
    const url = URL.createObjectURL(new Blob([text], { type:'text/csv;charset=utf-8' }));
    const link = document.createElement('a');
    link.href = url;
    link.download = 'dirav-harcama-ornek.csv';
    link.click();
    setTimeout(() => URL.revokeObjectURL(url), 2_000);
  });
  upload.addEventListener('change', async () => {
    const file = upload.files[0];
    upload.value = '';
    if (!file) return;
    const account = scope();
    const request = ++load;
    preview = undefined;
    rows.replaceChildren();
    apply.disabled = true;
    select('spending-csv-sign-field').hidden = true;
    notice.textContent = 'Dosya okunuyor…';
    if (!dialog.open) dialog.showModal();
    try {
      if (file.size > 1_000_000) throw new Error('En fazla 1 MB boyutunda bir CSV dosyası seç.');
      const result = await readSpendingCsv(await file.text());
      if (!dialog.open || request !== load || account !== scope()) return;
      preview = { ...result, account, excluded: new Set() };
      sign.value = '';
      select('spending-csv-sign-field').hidden = !result.needsDirection;
      render();
    } catch (error) {
      if (dialog.open && request === load && account === scope()) notice.textContent = error.message;
    }
  });
  sign.addEventListener('change', render);
  apply.addEventListener('click', async () => {
    const pending = preview;
    if (!pending || pending.account !== scope() || apply.disabled) return;
    const selected = candidates();
    pending.applying = true;
    apply.disabled = true;
    try {
      let result;
      await changeLedger(current => {
        result = planSpendingImport(current, selected);
        return result.data;
      }, pending.account);
      if (preview !== pending || pending.account !== scope()) return;
      dialog.close();
      say(`${result.added.length} harcama içe aktarıldı.`, result.added.length
        ? { key: pending.account, restore: current => undoSpendingImport(current, result.added) } : undefined);
    } catch (error) {
      if (preview === pending && dialog.open) {
        pending.applying = false;
        render();
        notice.textContent = error.message;
      }
    }
  });
  dialog.addEventListener('close', () => { preview = undefined; load++; });
  return { close() { if (dialog.open) dialog.close(); } };
}
