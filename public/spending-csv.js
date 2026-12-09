import { dayInIstanbul, parseUnits, scale, validDate } from './model.js';
import { csvDate, generatedId, header, readRows } from './movements-csv.js';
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
  const firstLine = text.split(/\r?\n|\r/, 1)[0];
  const delimiter = firstLine.includes(';') ? ';' : firstLine.includes('\t') ? '\t' : ',';
  const rows = readRows(text, delimiter);
  const headers = rows.shift().map(header);
  const columns = Object.fromEntries(Object.entries(aliases).map(([key, options]) =>
    [key, headers.findIndex(value => options.includes(value))]));
  if (columns.date < 0 || columns.amount < 0) throw new Error('CSV dosyasında Tarih ve Tutar sütunları olmalı.');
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
    let amount = field('amount').replace(/(?:₺|TRY|TL)/gi, '').trim().replace(/^−/, '-');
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

export function planSpendingImport(ledger, records) {
  const saved = new Set((ledger.expenses ?? []).map(row => row.id));
  const added = records.filter(row => !saved.has(row.id));
  if (!added.length) return { added, data: ledger };
  const updatedAt = Date.now();
  const valid = readSpending([...(ledger.expenses ?? []), ...added.map(({ sign, ...row }) => ({ ...row, updatedAt }))]);
  return { added, data: { ...ledger, ...valid } };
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
    return selectSpendingRows(preview, sign.value);
  }

  function render() {
    const selected = candidates();
    const saved = new Set((state().expenses ?? []).map(row => row.id));
    const fresh = selected.filter(row => !saved.has(row.id));
    rows.replaceChildren(...fresh.map(row => {
      const item = document.createElement('li');
      item.className = 'spending-row';
      const text = document.createElement('div');
      const details = document.createElement('p');
      const name = document.createElement('strong');
      name.textContent = row.title || 'Harcama';
      details.className = 'insight-note';
      details.textContent = row.date + ' · ' + (masked() ? '••••' : money.format(row.cents / 100));
      text.append(name, details);
      const category = document.createElement('select');
      category.setAttribute('aria-label', 'Kategori · ' + (row.title || row.date));
      category.replaceChildren(...Object.entries(spendingCategories).map(([key, label]) => new Option(label, key)));
      category.value = row.category;
      category.addEventListener('change', () => { row.category = category.value; });
      item.append(text, category);
      return item;
    }));
    const omitted = preview ? preview.credits + preview.records.length - selected.length : 0;
    notice.textContent = preview?.needsDirection && !sign.value
      ? 'Yönü belirtilmemiş artı tutarlar var. Harcamaları seç.'
      : `${fresh.length} eklenecek · ${selected.length - fresh.length} zaten kayıtlı`
        + (omitted ? ` · ${omitted} dışarıda bırakıldı` : '');
    apply.disabled = !fresh.length;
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
      preview = { ...result, account };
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
    apply.disabled = true;
    try {
      let result;
      await changeLedger(current => {
        result = planSpendingImport(current, selected);
        return result.data;
      }, pending.account);
      if (preview !== pending || pending.account !== scope()) return;
      dialog.close();
      say(`${result.added.length} harcama içe aktarıldı.`);
    } catch (error) {
      if (preview === pending && dialog.open) {
        notice.textContent = error.message;
        apply.disabled = false;
      }
    }
  });
  dialog.addEventListener('close', () => { preview = undefined; load++; });
  return { close() { if (dialog.open) dialog.close(); } };
}
