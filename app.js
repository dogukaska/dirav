import { assets, balancesFor, defaultMarket, ledger, mergeBackup, newLedger, parseUnits, scale, validateBackup } from './model.js';
import { watchMarket } from './market.js';

const select = id => document.getElementById(id);
const money = new Intl.NumberFormat('tr-TR', { style: 'currency', currency: 'TRY' });
const quantityFormat = new Intl.NumberFormat('tr-TR', { maximumFractionDigits: 6 });
const priceFormat = new Intl.NumberFormat('tr-TR', { style: 'currency', currency: 'TRY', minimumFractionDigits: 2, maximumFractionDigits: 4 });
const dateFormat = new Intl.DateTimeFormat('tr-TR', { day: 'numeric', month: 'long', year: 'numeric', timeZone: 'Europe/Istanbul' });
const timeFormat = new Intl.DateTimeFormat('tr-TR', { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit', timeZone: 'Europe/Istanbul' });
const transactionForm = select('transaction-form');
const transactionDialog = select('transaction');
const transactionAsset = select('transaction-asset');
const amount = select('amount');
const assetSearch = select('asset-search');
const channel = typeof BroadcastChannel === 'function' ? new BroadcastChannel('dirav-ledger') : null;
let state = newLedger();
let balances = new Map();
let market = { prices: new Map(), status: 'pending', sources: {} };
let mode = 'add';
let showHistory = false;
let updating = false;
let toastTimer;
let hiddenAmounts = false;
try { hiddenAmounts = localStorage.getItem('dirav-mask') === 'true'; } catch {}

function element(tag, className, label) {
  const node = document.createElement(tag);
  if (className) node.className = className;
  if (label !== undefined) node.textContent = label;
  return node;
}

function icon(name) {
  const namespace = 'http://www.w3.org/2000/svg';
  const svg = document.createElementNS(namespace, 'svg');
  svg.setAttribute('class', 'icon');
  svg.setAttribute('aria-hidden', 'true');
  const use = document.createElementNS(namespace, 'use');
  use.setAttribute('href', '#i-' + name);
  svg.append(use);
  return svg;
}

function assetName(asset, small = asset.unit === asset.code ? asset.code : asset.unit) {
  const row = element('span', 'asset-name');
  const mark = element('span', 'asset-mark', asset.mark);
  mark.dataset.family = asset.family;
  mark.setAttribute('aria-hidden', 'true');
  if (!asset.mark) mark.append(icon('metal'));
  const detail = element('span');
  detail.append(element('strong', '', asset.name), element('small', '', small));
  row.append(mark, detail);
  return row;
}

function setText(id, content) {
  const node = select(id);
  if (node.textContent !== content) node.textContent = content;
}

function warn(id, message) {
  const node = select(id);
  node.textContent = message;
  node.hidden = !message;
}

function say(message) {
  clearTimeout(toastTimer);
  const toast = select('toast');
  toast.querySelector('span').textContent = message;
  toast.hidden = false;
  toastTimer = setTimeout(() => { toast.hidden = true; }, 3_800);
}

function quantity(code, units) {
  const amountText = quantityFormat.format(units / scale);
  return amountText + ' ' + assets.get(code).unit;
}

function renderHoldings() {
  const rows = select('holdings');
  const current = [...rows.querySelectorAll('[data-holding]')].map(row => row.dataset.holding);
  if (current.length && current.join(',') === state.watched.join(',')) return;
  const items = state.watched.map(code => {
    const button = element('button', 'holding');
    button.type = 'button';
    button.dataset.holding = code;
    button.setAttribute('aria-label', assets.get(code).name + ' için işlem yap');
    const amount = element('span', 'quantity');
    const value = element('span', 'holding-value');
    amount.id = 'held-' + code;
    value.id = 'value-' + code;
    button.setAttribute('aria-describedby', amount.id + ' ' + value.id);
    button.append(assetName(assets.get(code)), amount, value);
    const item = element('li');
    item.append(button);
    return item;
  });
  rows.replaceChildren(...items);
  if (!items.length) {
    rows.append(element('li', 'empty', 'Takip etmek istediğin varlığı ekle.'));
  }
}

function renderAmounts() {
  let total = 0;
  let missing = false;
  let stale = false;
  for (const [code, units] of balances) {
    if (!units) continue;
    const price = code === 'TRY' ? { buy: 1, fresh: true } : market.prices.get(code);
    if (price) {
      total += units / scale * price.buy;
      stale ||= !price.fresh;
    } else {
      missing = true;
    }
  }

  const totalNode = select('total');
  if (hiddenAmounts) {
    setText('total', '₺••••');
  } else if (missing && total === 0) {
    setText('total', '—');
  } else {
    const formatted = money.format(total);
    const split = formatted.lastIndexOf(',');
    if (totalNode.textContent !== formatted) {
      totalNode.replaceChildren(formatted.slice(0, split), element('span', 'total-decimals', formatted.slice(split)));
    }
  }
  const caption = missing ? 'Kuru olan varlıkların TL karşılığı'
    : stale ? 'Son alınan alış fiyatlarıyla TL karşılığı'
    : 'Alış fiyatlarıyla TL karşılığı';
  const valuation = select('valuation');
  if (valuation.lastChild.textContent.trim() !== caption) {
    valuation.replaceChildren(element('span', '', 'TRY'), ' ' + caption);
  }

  for (const row of select('holdings').querySelectorAll('[data-holding]')) {
    const code = row.dataset.holding;
    const units = balances.get(code) ?? 0;
    const price = code === 'TRY' ? { buy: 1, fresh: true } : market.prices.get(code);
    const value = row.querySelector('.holding-value');
    row.querySelector('.quantity').textContent = hiddenAmounts ? '••••' : quantity(code, units);
    value.textContent = hiddenAmounts ? '••••' : !units ? money.format(0)
      : price ? money.format(units / scale * price.buy) : '—';
    value.title = !hiddenAmounts && units && price && !price.fresh ? 'Son alınan fiyatla hesaplandı' : '';
  }
}

function renderHistory() {
  const all = state.transactions;
  const toggle = select('history-toggle');
  toggle.hidden = all.length <= 5;
  select('history-empty').hidden = all.length > 0;
  const rows = showHistory ? all.slice().reverse() : all.slice(-5).reverse();
  select('history-rows').replaceChildren(...rows.map(record => {
    const row = element('li', 'history-row');
    const stamp = timeFormat.format(record.at);
    const movement = element('span', 'movement');
    movement.dataset.mode = record.mode;
    movement.append(icon(record.mode === 'add' ? 'in' : 'arrow'));
    const detail = element('div', 'history-details');
    const time = element('time', '', stamp);
    time.dateTime = new Date(record.at).toISOString();
    const meta = element('small');
    meta.append(time);
    if (record.note && !hiddenAmounts) meta.append(' · ' + record.note);
    detail.append(element('strong', '', assets.get(record.code).name + (record.mode === 'add' ? ' eklendi' : ' çıkarıldı')), meta);
    const display = hiddenAmounts ? '••••' : (record.mode === 'add' ? '+' : '−') + quantity(record.code, record.units);
    row.append(movement, detail, element('span', 'history-amount', display));
    return row;
  }));
}

function renderMarket() {
  const { prices, status, sources } = market;
  const ordered = new Set([...defaultMarket, ...state.watched.filter(code => code !== 'TRY')]);
  const body = select('market-rows');
  if ([...body.children].map(row => row.dataset.code).join(',') !== [...ordered].join(',')) {
    body.replaceChildren(...[...ordered].map(code => {
      const row = element('tr');
      row.dataset.code = code;
      const name = element('th', '', code.length === 3 && code !== 'GRA' ? code : assets.get(code).name);
      name.scope = 'row';
      row.append(name, element('td'), element('td'));
      return row;
    }));
  }
  const activeSources = new Set();
  let mostRecent = 0;
  for (const row of body.children) {
    const price = prices.get(row.dataset.code);
    row.cells[1].textContent = price ? priceFormat.format(price.buy) : '—';
    row.cells[2].textContent = price ? priceFormat.format(price.sell) : '—';
    row.dataset.live = String(Boolean(price?.live));
    row.dataset.stale = String(Boolean(price && !price.fresh));
    row.title = price ? sources[price.source].name + ' · ' + timeFormat.format(price.time) + (price.fresh ? '' : ' · Son alınan fiyat') : 'Fiyat alınamadı';
    if (price) {
      activeSources.add(price.source);
      mostRecent = Math.max(mostRecent, price.time);
    }
  }
  const labels = { pending: 'Bağlanıyor', live: 'Canlı', mixed: 'Canlı + güncel', updated: 'Güncel', partial: 'Kısmen güncel', stale: 'Son fiyatlar', unavailable: 'Bağlantı yok' };
  const badge = select('market-badge');
  if (badge.dataset.state !== status) {
    badge.dataset.state = status;
    badge.replaceChildren(element('i'), ' ' + labels[status]);
  }
  const line = select('market-source');
  const message = activeSources.size ? timeFormat.format(mostRecent) + ' · ' + [...activeSources].map(source => sources[source].name).join(' / ')
    : status === 'pending' ? 'Fiyatlar yükleniyor…' : 'Fiyatlar şu anda alınamıyor.';
  if (line.textContent !== message) {
    line.replaceChildren();
    if (mostRecent) {
      const time = element('time', '', timeFormat.format(mostRecent));
      time.dateTime = new Date(mostRecent).toISOString();
      line.append(time, ' · ');
      [...activeSources].forEach((source, index) => {
        if (index) line.append(' / ');
        const link = element('a', '', sources[source].name);
        link.href = sources[source].url;
        link.target = '_blank';
        link.rel = 'noopener noreferrer';
        line.append(link);
      });
    } else line.textContent = message;
  }
}

function updateLedger(data) {
  state = data;
  balances = balancesFor(state.transactions);
  renderHoldings();
  renderAmounts();
  renderHistory();
  renderMarket();
  if (transactionDialog.open) syncAvailable();
  if (select('asset-list').open) renderCatalog();
}

async function changeLedger(update) {
  const committed = await ledger(update);
  updateLedger(committed);
  channel?.postMessage('updated');
}

async function loadLedger() {
  try {
    updateLedger(await ledger());
    warn('app-error', '');
  } catch {
    warn('app-error', 'Tarayıcıdaki kayıtlar açılmadı. Sayfayı yenileyip tekrar dene.');
  }
}

function syncAvailable() {
  const code = transactionAsset.value;
  if (!assets.has(code)) return;
  setText('amount-unit', assets.get(code).unit);
  const held = hiddenAmounts ? '••••' : quantity(code, balances.get(code) ?? 0);
  setText('available', 'Mevcut miktar: ' + held);
}

function setMode(nextMode) {
  mode = nextMode;
  for (const button of transactionForm.querySelectorAll('[data-mode]')) {
    button.setAttribute('aria-pressed', String(button.dataset.mode === mode));
  }
  const name = mode === 'add' ? 'Birikim ekle' : 'Birikim çıkar';
  setText('transaction-title', name);
  setText('save-transaction', name);
  warn('transaction-error', '');
}

function openTransaction(nextMode, code) {
  transactionForm.reset();
  const byName = (a, b) => assets.get(a).name.localeCompare(assets.get(b).name, 'tr');
  const watched = new Set(state.watched);
  const options = [...watched, ...[...assets.keys()].filter(key => !watched.has(key)).sort(byName)];
  const held = options.filter(key => (balances.get(key) ?? 0) > 0);
  transactionAsset.replaceChildren(...options.map(key => new Option(assets.get(key).name, key)));
  transactionAsset.value = code ?? (nextMode === 'subtract' ? held[0] : undefined) ?? options[0];
  setMode(nextMode);
  syncAvailable();
  transactionDialog.showModal();
  (code ? amount : transactionAsset).focus();
}

function renderCatalog() {
  const term = assetSearch.value.trim().toLocaleLowerCase('tr');
  const rows = [...assets.values()].filter(asset => [asset.name, asset.code, asset.unit].some(value => (
    value.toLocaleLowerCase('tr').includes(term) || value.toLowerCase().includes(term.toLowerCase())
  )));
  const catalog = select('catalog');
  if (!rows.length) {
    catalog.replaceChildren(element('li', 'empty', 'Aramana uygun varlık bulunamadı.'));
    return;
  }
  const focused = catalog.contains(document.activeElement) ? document.activeElement.dataset.watch : null;
  catalog.replaceChildren(...rows.map(asset => {
    const item = element('li');
    const button = element('button', 'catalog-button');
    button.type = 'button';
    button.dataset.watch = asset.code;
    const watched = state.watched.includes(asset.code);
    button.setAttribute('aria-pressed', String(watched));
    button.setAttribute('aria-label', asset.name + ' takibi');
    button.title = watched ? 'Takipten çıkar' : 'Takibe ekle';
    button.append(assetName(asset), icon(watched ? 'check' : 'plus'));
    item.append(button);
    return item;
  }));
  if (focused) catalog.querySelector('[data-watch="' + focused + '"]')?.focus({ preventScroll: true });
}

function renderVisibility() {
  const button = select('visibility');
  button.replaceChildren(icon(hiddenAmounts ? 'eye-off' : 'eye'));
  button.setAttribute('aria-pressed', String(hiddenAmounts));
  button.setAttribute('aria-label', hiddenAmounts ? 'Tutarları göster' : 'Tutarları gizle');
  renderAmounts();
  renderHistory();
}

document.addEventListener('click', async event => {
  const button = event.target.closest('button');
  if (!button) return;
  const { close, dialog, transaction, holding, mode: nextMode, watch } = button.dataset;
  if (close !== undefined) button.closest('dialog').close();
  if (dialog === 'settings') {
    setText('settings-status', '');
    select('settings').showModal();
  }
  if (dialog === 'assets') {
    assetSearch.value = '';
    warn('catalog-error', '');
    renderCatalog();
    select('asset-list').showModal();
    assetSearch.focus();
  }
  if (transaction) openTransaction(transaction);
  if (holding) openTransaction('add', holding);
  if (nextMode) {
    setMode(nextMode);
    syncAvailable();
  }
  if (watch) {
    warn('catalog-error', '');
    try {
      await changeLedger(current => {
        const watched = new Set(current.watched);
        if (watched.has(watch)) {
          if (balancesFor(current.transactions).get(watch) > 0) {
            throw new Error('Bakiyesi olan bir varlığı takipten çıkaramazsın.');
          }
          watched.delete(watch);
        } else watched.add(watch);
        return { ...current, watched: [...watched] };
      });
    } catch (error) {
      warn('catalog-error', error.message || 'Takip listesi güncellenemedi.');
    }
  }
});

transactionAsset.addEventListener('change', () => {
  syncAvailable();
  warn('transaction-error', '');
});
amount.addEventListener('input', () => warn('transaction-error', ''));
assetSearch.addEventListener('input', renderCatalog);

transactionForm.addEventListener('submit', async event => {
  event.preventDefault();
  if (updating) return;
  const units = parseUnits(amount.value);
  if (units === null) {
    warn('transaction-error', 'Geçerli bir miktar gir. Örn. 250,50 (en çok 6 ondalık basamak).');
    amount.focus();
    return;
  }
  const code = transactionAsset.value;
  if (!assets.has(code)) return;
  const record = {
    id: crypto.randomUUID(), code, units, mode,
    note: transactionForm.elements.note.value.trim(), at: Date.now(),
  };
  updating = true;
  select('save-transaction').disabled = true;
  try {
    await changeLedger(current => {
      const previous = current.transactions.at(-1);
      const entry = { ...record, at: Math.max(record.at, previous?.at ?? 0) };
      const transactions = [...current.transactions, entry];
      balancesFor(transactions);
      return { ...current, transactions, watched: [...new Set([...current.watched, code])] };
    });
    transactionDialog.close();
    say(record.mode === 'add' ? 'Birikim eklendi.' : 'Birikim çıkarıldı.');
  } catch (error) {
    warn('transaction-error', error.message || 'İşlem kaydedilemedi.');
  } finally {
    updating = false;
    select('save-transaction').disabled = false;
  }
});

select('history-toggle').addEventListener('click', event => {
  showHistory = !showHistory;
  event.currentTarget.setAttribute('aria-expanded', String(showHistory));
  event.currentTarget.replaceChildren(showHistory ? 'Daha az göster ' : 'Tümünü gör ', icon('chevron'));
  renderHistory();
});

select('visibility').addEventListener('click', () => {
  hiddenAmounts = !hiddenAmounts;
  try { localStorage.setItem('dirav-mask', String(hiddenAmounts)); } catch {}
  renderVisibility();
});

select('export').addEventListener('click', async () => {
  try {
    const data = await ledger();
    const url = URL.createObjectURL(new Blob([JSON.stringify(data, null, 2)], { type: 'application/json' }));
    const link = element('a');
    link.href = url;
    link.download = 'dirav-yedek-' + new Date().toISOString().slice(0, 10) + '.json';
    link.click();
    setTimeout(() => URL.revokeObjectURL(url), 2_000);
    setText('settings-status', 'Yedek hazır.');
  } catch {
    setText('settings-status', 'Yedek hazırlanamadı.');
  }
});

select('choose-import').addEventListener('click', () => select('backup-file').click());
select('backup-file').addEventListener('change', async event => {
  const file = event.target.files?.[0];
  event.target.value = '';
  if (!file) return;
  try {
    if (file.size > 25_000_000) throw new Error('25 MB’tan küçük bir yedek seç.');
    let content;
    try { content = JSON.parse(await file.text()); }
    catch { throw new Error('Geçerli bir Dirav yedek dosyası seç.'); }
    const backup = validateBackup(content);
    await changeLedger(current => mergeBackup(current, backup));
    setText('settings-status', 'Yedek birleştirildi. Tekrarlanan kayıtlar atlandı.');
  } catch (error) {
    setText('settings-status', error.message || 'Yedek içe aktarılamadı.');
  }
});

channel?.addEventListener('message', loadLedger);
window.addEventListener('pageshow', loadLedger);

select('today').textContent = dateFormat.format(Date.now());
select('today').dateTime = new Intl.DateTimeFormat('en-CA', { dateStyle: 'short', timeZone: 'Europe/Istanbul' }).format(Date.now());
updateLedger(state);
renderVisibility();
loadLedger();
const refresh = watchMarket(snapshot => {
  market = snapshot;
  renderMarket();
  renderAmounts();
});
select('refresh').addEventListener('click', async event => {
  const button = event.currentTarget;
  button.disabled = true;
  try { await refresh(); } finally { button.disabled = false; }
});

if (document.documentElement.dataset.market === 'direct' && 'serviceWorker' in navigator) {
  navigator.serviceWorker.register('./sw.js').catch(() => {});
}
