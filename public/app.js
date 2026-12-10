import {
  assets, balancesFor, changeMovement, costsFor, cryptoAssets, dayInIstanbul, defaultAssets, defaultMarket,
  ledger, mergeBackup, newLedger, previousBackup, dailyBackups, ledgerJournal, parseUnits, purchaseSources, restoreMovement, scale, scaleFor, validDate, validateBackup,
} from './model.js';
import { historicalQuote } from './purchase-prices.js';
import { exportMovements, generatedId, importMovements, planMovements, sampleMovements } from './movements-csv.js';
import { setupGoalPresets, setupMoneyInput } from './money-input.js';
import { setupPurchaseCalendar } from './date-picker.js';
import { setupTooltips } from './tooltip.js';
import { setupAllocation } from './allocation.js';
import { goalSegments, setupGoalMeter } from './goal-meter.js';
import { setupTotalCounter } from './total-counter.js';
import { setupAccount } from './account.js';
import { setupTrend } from './trend.js';
import { watchMarket } from './market.js';
import { assertPurposeTransaction, purposeBalances, purposeCategories, purposeTime, readPurposes } from './purpose-model.js';
import { setupPurposeUI, showPortfolioPage } from './purpose-ui.js';
import { activeExpenses, assertExpenseLinks, saveSpendingRow, spendingCategories } from './spending-model.js';
import { setupSpendingUI, spendingCents } from './spending-ui.js';
import { convertAssets, insertDatedMovement, purchaseBackfill, recurringSavings, financialCsv, realReturn, encryptBackup, decryptBackup } from './insights.js';

const select = id => document.getElementById(id);
const money = new Intl.NumberFormat('tr-TR', { style: 'currency', currency: 'TRY' });
const dollars = new Intl.NumberFormat('tr-TR', { style: 'currency', currency: 'USD', currencyDisplay: 'narrowSymbol' });
const baseMoney = new Map([['TRY', money], ['USD', dollars], ...['EUR', 'GBP'].map(currency =>
  [currency, new Intl.NumberFormat('tr-TR', { style: 'currency', currency, currencyDisplay: 'narrowSymbol' })])]);
const signedMoney = new Intl.NumberFormat('tr-TR', { style: 'currency', currency: 'TRY', signDisplay: 'exceptZero' });
const signedPercent = new Intl.NumberFormat('tr-TR', { style: 'percent', signDisplay: 'exceptZero', maximumFractionDigits: 2 });
const percent = new Intl.NumberFormat('tr-TR', { style: 'percent', maximumFractionDigits: 1 });
const quantityFormat = new Intl.NumberFormat('tr-TR', { maximumFractionDigits: 8 });
const editableNumber = new Intl.NumberFormat('tr-TR', { useGrouping: false, maximumFractionDigits: 8 });
const priceFormat = new Intl.NumberFormat('tr-TR', { style: 'currency', currency: 'TRY', minimumFractionDigits: 2, maximumFractionDigits: 4 });
const dateFormat = new Intl.DateTimeFormat('tr-TR', { day: 'numeric', month: 'long', year: 'numeric', timeZone: 'Europe/Istanbul' });
const timeFormat = new Intl.DateTimeFormat('tr-TR', { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit', timeZone: 'Europe/Istanbul' });
const clockFormat = new Intl.DateTimeFormat('tr-TR', { hour: '2-digit', minute: '2-digit', timeZone: 'Europe/Istanbul' });
const monthFormat = new Intl.DateTimeFormat('tr-TR', { month: 'long', year: 'numeric', timeZone: 'UTC' });
const historyAsset = select('history-asset');
const historyMonth = select('history-month');
const historyMode = select('history-mode');
const historyQuery = select('history-query');
const transactionForm = select('transaction-form');
const transactionDialog = select('transaction');
const transactionAsset = select('transaction-asset');
const amount = select('amount');
const purchaseDate = select('purchase-date');
const purchasePrice = select('purchase-price');
const saveTransaction = select('save-transaction');
const movementDialog = select('movement-edit');
const assetDetail = select('asset-detail');
const movementForm = select('movement-form');
const movementDeleteForm = select('movement-delete-form');
const movementAmount = select('movement-amount');
const mainCurrency = select('main-currency');
const transactionPurpose = select('transaction-purpose');
const linkedSpending = select('linked-spending');
const linkedSpendingAmount = select('linked-spending-amount');
const currencyButtons = select('total-currency').querySelectorAll('button');
const goalDialog = select('goal-dialog');
const goalAmount = select('goal-amount');
const goalCurrency = select('goal-currency');
const goalDate = select('goal-date');
const goalCategory = select('goal-category');
const goalName = select('goal-name');
const generalCategory = new Option('Genel', 'general');
goalCategory.replaceChildren(generalCategory, ...Object.entries(purposeCategories)
  .map(([key, label]) => new Option(label, key)));
const settingsDialog = select('settings');
const lira = { buy: 1, fresh: true };
const channel = typeof BroadcastChannel === 'function' ? new BroadcastChannel('dirav-ledger') : null;
let state = newLedger();
let purposeFunds = purposeBalances(state);
let lockedPurpose = '';
let scope = 'main';
let ledgerLoad = 0;
let balances = new Map();
let costs = new Map();
let activity = new Map();
let editingPurchase = null;
let editingMovement = null;
let assetDetailCode;
let savingMovement = false;
let purchaseQuote;
let priceRequest;
let market = { prices: new Map(), crypto: new Map(), status: 'pending', sources: {} };
const trend = setupTrend((code, currency) => {
  if (code === currency) return 1;
  const fresh = row => row?.fresh && dayInIstanbul(row.time) === dayInIstanbul();
  const row = market.prices.get(code);
  if (currency === 'TRY') return fresh(row) ? row.buy : undefined;
  const native = market.crypto.get(code);
  if (fresh(native)) return native.buy;
  const dollar = market.prices.get('USD');
  if (fresh(dollar) && (code === 'TRY' || fresh(row))) return (code === 'TRY' ? 1 : row.buy) / dollar.buy;
});
let mode = 'add';
let showHistory = false;
let historyLimit = 50;
let updating = false;
let toastTimer;
let undoDeletion;
const undoStack=[];
let hiddenAmounts = false;
let totalCurrency = 'TRY';
const paintAllocation = setupAllocation();
select('asset-detail-history').addEventListener('click', () => {
  const code = assetDetailCode;
  assetDetail.close();
  showPortfolioPage('history');
  historyQuery.value = historyMonth.value = historyMode.value = '';
  historyAsset.value = code;
  select('history-search').open = true;
  historyLimit = 50;
  renderHistory();
});
const expandedHistory = new Set();
let lastHistory = new Set();
let historyRecords;
let savingGoal = false;
let goalBeingEdited;
let goalEditorScope;
let previousGoalCategory;
let csvPreview;
let csvRead = 0;
const paintTotal = setupTotalCounter(select('total-visual'), select('total-readout'));
const paintGoalMeter = setupGoalMeter(select('goal-meter'), select('goal-track'), select('goal-legend'), select('goal-readout'));
try {
  hiddenAmounts = localStorage.getItem('dirav-mask') === 'true';
  const savedCurrency = localStorage.getItem('dirav-total-currency');
  if (baseMoney.has(savedCurrency)) totalCurrency = savedCurrency;
} catch {}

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

function assetName(asset) {
  const row = element('span', 'asset-name');
  const mark = element('span', 'asset-mark', asset.mark);
  mark.setAttribute('aria-hidden', 'true');
  if (!asset.mark) mark.append(icon('metal'));
  row.append(mark, element('strong', '', asset.name));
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

function hideToast() {
  clearTimeout(toastTimer);
  undoDeletion = undefined;
  select('toast').hidden = true;
  select('undo-movement').hidden = true;
}

function say(message, undo) {
  hideToast();
  undoDeletion = undo;
  if(undo){undoStack.push(undo);if(undoStack.length>10)undoStack.shift();}
  const toast = select('toast');
  setText('toast-message', message);
  const button = select('undo-movement');
  button.hidden = !undo;
  button.disabled = false;
  toast.hidden = false;
  toastTimer = setTimeout(hideToast, undo ? 12_000 : 3_800);
}

select('undo-movement').addEventListener('click', async event => {
  const undo = undoDeletion;
  if (!undo || undo.key !== scope) return;
  event.currentTarget.disabled = true;
  clearTimeout(toastTimer);
  try {
    const restore = undo.restore ?? (current => restoreMovement(current, undo.entry, undo.nextId, undo.restoredId));
    await changeLedger(restore, undo.key, { animateTotal: true });
    if (scope !== undo.key) return;
    const i=undoStack.indexOf(undo);if(i>=0)undoStack.splice(i,1);
    if (undoDeletion === undo) say('İşlem geri alındı.');
    if (undo.restoredId) document.querySelector('[data-edit-movement="' + undo.restoredId + '"]')?.focus({ preventScroll: true });
  } catch (error) {
    if (undoDeletion === undo) say(error.message || 'İşlem geri alınamadı.');
  }
});

function quantity(code, units) {
  const amountText = quantityFormat.format(units / scaleFor(code));
  return amountText + ' ' + assets.get(code).unit;
}

function renderHoldings() {
  const rows = select('holdings');
  const current = [...rows.querySelectorAll('[data-holding]')].map(row => row.dataset.holding);
  const visible = [...new Set([...defaultAssets, ...[...balances].filter(([, units]) => units > 0).map(([code]) => code)])];
  if (current.join(',') === visible.join(',')) return;
  const items = visible.map(code => {
    const button = element('button', 'holding');
    button.type = 'button';
    button.dataset.holding = code;
    button.setAttribute('aria-label', assets.get(code).name + ' ayrıntıları');
    button.setAttribute('aria-haspopup', 'dialog');
    const value = element('span', 'holding-value');
    const amount = element('span');
    value.append(amount, icon('chevron'));
    amount.id = 'value-' + code;
    button.setAttribute('aria-describedby', amount.id);
    button.append(assetName(assets.get(code)));
    const item = element('tr');
    const nameCell = element('th');
    nameCell.scope = 'row';
    nameCell.append(button);
    const valueCell = element('td');
    valueCell.append(value);
    item.append(nameCell, valueCell);
    return item;
  });
  rows.replaceChildren(...items);
}

function formatProfit(profit, cost) {
  return signedMoney.format(profit) + ' (' + signedPercent.format(profit / cost) + ')';
}

function profitTone(profit) {
  return profit >= 0.005 ? 'gain' : profit <= -0.005 ? 'loss' : 'neutral';
}

function holdingGain(code, price, position) {
  if (!price || !position?.cost) return;
  return position.known / scaleFor(code) * price.buy - position.cost;
}

function holdingValue(units, value) {
  const formatter = baseMoney.get(totalCurrency);
  return hiddenAmounts ? '••••' : !units ? formatter.format(0)
    : value === undefined ? '—' : formatter.format(value);
}

function renderAssetDetail() {
  const code = assetDetailCode;
  if (!assetDetail.open || !code) return;
  const asset = assets.get(code);
  const units = balances.get(code) ?? 0;
  const cost = costs.get(code);
  const price = code === 'TRY' ? lira : market.prices.get(code);
  const gain = holdingGain(code, price, cost);
  setText('asset-detail-quantity', hiddenAmounts ? '••••' : quantity(code, units));
  const valuation = portfolioValue(totalCurrency, new Map([[code, units]]));
  setText('asset-detail-value', holdingValue(units, valuation.positions[0]?.value));
  setText('asset-detail-cost', hiddenAmounts ? '••••' : cost?.known
    ? priceFormat.format(cost.cost / (cost.known / scaleFor(code))) + '/' + asset.unit : '—');
  setText('asset-detail-profit', hiddenAmounts ? '••••' : gain === undefined ? '—' : formatProfit(gain, cost.cost));
  const results = state.transactions.filter(row=>row.code===code).map(row=>activity.get(row.id)?.realized).filter(value=>value!==undefined);
  const known = results.filter(value=>value!==null);
  setText('asset-detail-realized', hiddenAmounts ? '••••' : known.length ? signedMoney.format(known.reduce((a,b)=>a+b,0))+(known.length<results.length?' · Kısmi':'') : '—');
  const notes = [];
  if (units && !hiddenAmounts) {
    if (!price || valuation.missing) notes.push('Kur bilgisi eksik');
    else if (!price.fresh || valuation.stale) notes.push('Son alınan fiyatla hesaplandı');
    if (!cost?.known) notes.push('Alış fiyatı eksik');
    else if (units - cost.known > .001) notes.push('Alış maliyeti kısmi');
  }
  setText('asset-detail-note', notes.join(' · '));
  assetDetail.querySelector('[data-asset-transaction="add"]').hidden = !defaultAssets.includes(code);
  assetDetail.querySelector('[data-asset-transaction="subtract"]').disabled = !units;
}

function portfolioValue(currency, holdings = balances) {
  const base = currency === 'TRY' ? lira : market.prices.get(currency);
  const positions = [];
  let total = 0;
  let missing = false;
  let stale = false;
  let missingBaseRate = false;
  for (const [code, units] of holdings) {
    if (!units) continue;
    const native = code === currency ? lira : currency === 'USD' ? market.crypto.get(code) : null;
    const price = native || (code === 'TRY' ? lira : market.prices.get(code));
    const rate = native ? lira : base;
    if (!price || !rate) {
      missing = true;
      missingBaseRate ||= !rate;
      continue;
    }
    const value = units / scaleFor(code) * price.buy / rate.buy;
    positions.push({ code, value });
    total += value;
    stale ||= !price.fresh || !rate.fresh;
  }
  return { total, positions, missing, stale, missingBaseRate };
}

function renderGoal(portfolio) {
  const goal = state.goal;
  const hasGoal = Boolean(goal?.units);
  select('goal-details').hidden = !hasGoal;
  if (!hasGoal) {
    paintGoalMeter([], money);
    return;
  }

  const { total, missing, stale } = portfolio;
  const formatter = goal.currency === 'USD' ? dollars : money;
  const target = goal.units / scale;
  const ratio = Math.min(total / target, 1);
  const available = !missing || Boolean(portfolio.positions.length);
  paintGoalMeter(hiddenAmounts || !available ? [] : goalSegments(portfolio.positions, target, missing), formatter);
  setText('goal-current', hiddenAmounts ? '••••' : available ? formatter.format(total) : '—');
  setText('goal-target', hiddenAmounts ? ' / ••••' : ' / ' + formatter.format(target));
  if (hiddenAmounts) {
    setText('goal-note', '');
    setText('goal-plan', '');
    return;
  }
  const progress = total > target ? formatter.format(total - target) + ' hedefin üzerinde'
    : total === target ? 'Hedefe ulaştın'
    : available && !missing ? percent.format(Math.min(ratio, .999)) + ' · Kalan ' + formatter.format(target - total) : '';
  const quality = missing ? 'Eksik kur' + (available ? ' · Kısmi toplam' : '') : stale ? 'Son alınan fiyatlarla' : '';
  setText('goal-note', [progress, quality].filter(Boolean).join(' · '));
  const date = goal.date;
  if (!date) {
    setText('goal-plan', '');
    return;
  }
  const today = dayInIstanbul();
  const [year, month, day] = date.split('-').map(Number);
  const [thisYear, thisMonth, thisDay] = today.split('-').map(Number);
  const months = Math.max(1, (year - thisYear) * 12 + month - thisMonth + Number(day > thisDay));
  const plan = missing ? 'Aylık plan için kur bilgisi eksik'
    : total >= target ? 'Aylık katkı gerekmiyor'
    : date < today ? 'Hedef tarihi geçti'
    : date === today ? 'Bugün kalan ' + formatter.format(target - total)
    : 'Ayda ' + formatter.format(Math.ceil((target - total) * 100 / months) / 100) + ' · ' + months + ' ay';
  setText('goal-plan', displayDate(date) + ' · ' + plan);
}

function renderAllocation(portfolio) {
  const { positions, total, missing, stale } = portfolio;
  const formatter = baseMoney.get(totalCurrency);
  const rows = hiddenAmounts ? [] : positions.map(({ code, value }) => {
    const asset = assets.get(code);
    const currency = asset.unit === code && !cryptoAssets.includes(code);
    const amount = currency ? quantity(code, balances.get(code)) : formatter.format(value);
    return { code, value, amount, label: asset.name };
  });
  paintAllocation(rows, formatter.format);
  setText('allocation-note', hiddenAmounts ? 'Tutarlar gizli.'
    : missing ? (total ? 'Dağılım, fiyatı bulunan varlıkları gösterir.' : 'Dağılım için piyasa fiyatı bekleniyor.')
    : stale ? 'Son alınan fiyatlarla hesaplandı.' : total ? '' : 'Birikim eklediğinde dağılım burada görünecek.');
}

function renderAmounts(animateTotal = false) {
  const formatter = baseMoney.get(totalCurrency);
  const portfolio = portfolioValue(totalCurrency);
  const { total, missing: totalMissing, stale, missingBaseRate } = portfolio;
  let missing = false;
  let accountedCost = 0;
  let accountedGain = 0;
  let partial = false;
  for (const [code, units] of balances) {
    if (!units) continue;
    const price = code === 'TRY' ? lira : market.prices.get(code);
    missing ||= !price;

    const position = costs.get(code);
    const gain = holdingGain(code, price, position);
    if (gain !== undefined) {
      const incomplete = units - position.known > 0.001;
      accountedCost += position.cost;
      accountedGain += gain;
      partial ||= incomplete;
    } else partial = true;
  }

  const symbol = formatter.formatToParts(0).find(part => part.type === 'currency').value;
  const display = hiddenAmounts ? symbol + '••••' : totalMissing && total === 0 ? '—' : total;
  paintTotal(display, totalCurrency, formatter, animateTotal);
  const currencyLabel = totalCurrency === 'TRY' ? 'TL' : totalCurrency;
  const caption = missingBaseRate ? `${currencyLabel}/TL kuru eksik` + (total > 0 ? ' · Kısmi toplam' : '')
    : totalMissing ? `Kuru olan varlıkların ${currencyLabel} karşılığı`
    : stale ? `Son alınan alış fiyatlarıyla ${currencyLabel} karşılığı`
    : `Alış fiyatlarıyla ${currencyLabel} karşılığı`;
  const status = select('total-status');
  status.hidden = hiddenAmounts || !(totalMissing || stale || portfolio.positions.some(({ code }) => code !== totalCurrency));
  status.dataset.state = totalMissing || stale ? 'warning' : 'current';
  setText('total-status', totalMissing ? (total > 0 ? 'Kısmi toplam' : 'Kur eksik')
    : stale ? 'Son alınan fiyatlarla' : 'Güncel');
  setText('valuation', caption);
  renderGoal(state.goal?.units && state.goal.currency !== totalCurrency ? portfolioValue(state.goal.currency) : portfolio);
  renderAllocation(portfolio);
  purposeUI.render();
  const goals = [state.goal, ...(state.purposeGoals??[])].filter(g=>g?.units && g.closedAt===undefined);
  const today = dayInIstanbul();
  const due = goals.filter(g=>g.date && g.date<=today).length;
  const upcoming = goals.filter(g=>g.date && g.date>today && Date.parse(g.date)-Date.parse(today)<=30*86400000).length;
  const reminder = select('goal-reminders');
  reminder.hidden = hiddenAmounts || !(due || upcoming);
  reminder.textContent = [due?due+' hedefin tarihi geldi':'',upcoming?upcoming+' hedefin tarihi yaklaşıyor':''].filter(Boolean).join(' · ');

  const profit = select('profit-total');
  setText('profit-total', hiddenAmounts ? '••••' : accountedCost ? formatProfit(accountedGain, accountedCost) : '—');
  profit.dataset.tone = hiddenAmounts ? 'neutral' : profitTone(accountedGain);
  setText('profit-note', hiddenAmounts || !partial ? ''
    : accountedCost ? 'Kısmi hesap' : missing ? 'Kur veya alış fiyatı eksik' : 'Alış fiyatı eksik');

  let realized = 0;
  let sales = 0;
  let unknown = 0;
  for (const row of activity.values()) {
    if (row.realized === undefined) continue;
    if (row.realized === null) unknown++;
    else {
      realized += row.realized;
      sales++;
    }
  }
  select('realized-summary').hidden = !sales && !unknown;
  select('realized-total').dataset.tone = hiddenAmounts ? 'neutral' : profitTone(realized);
  setText('realized-total', hiddenAmounts ? '••••' : sales ? signedMoney.format(realized) : '—');
  setText('realized-note', hiddenAmounts || !unknown ? ''
    : (sales ? 'Kısmi hesap · ' : '') + unknown + ' işlemde satış fiyatı veya alış maliyeti eksik');

  setText('holding-value-label', currencyLabel + ' değeri');
  const values = new Map(portfolio.positions.map(({ code, value }) => [code, value]));
  for (const row of select('holdings').querySelectorAll('[data-holding]')) {
    const code = row.dataset.holding;
    const units = balances.get(code) ?? 0;
    setText('value-' + code, holdingValue(units, values.get(code)));
  }
  renderAssetDetail();
}

function searchText(text) {
  return text.toLocaleLowerCase('tr-TR').normalize('NFD').replace(/\p{M}/gu, '').replaceAll('ı', 'i');
}

function renderHistory() {
  const all = state.transactions;
  if (historyRecords !== all) {
    historyRecords = all;
    const codes = [...new Set(all.map(record => record.code))].sort((a, b) =>
      assets.get(a).name.localeCompare(assets.get(b).name, 'tr'));
    const months = [...new Set(all.map(record => dayInIstanbul(record.at).slice(0, 7)))].sort().reverse();
    for (const [control, options] of [
      [historyAsset, codes.map(code => new Option(assets.get(code).name, code))],
      [historyMonth, months.map(month => new Option(monthFormat.format(new Date(month + '-01T00:00:00Z')), month))],
    ]) {
      const previous = control.value;
      control.replaceChildren(control.options[0], ...options);
      control.value = options.some(option => option.value === previous) ? previous : '';
    }
  }
  const query = searchText(historyQuery.value.trim()).split(/\s+/).filter(Boolean);
  const filtering = Boolean(query.length || historyAsset.value || historyMonth.value || historyMode.value);
  const goalNames = new Map((state.purposeGoals ?? []).map(goal => [goal.id, goal.name]));
  const linkedExpenses = new Map(activeExpenses(state).map(row => [row.id, row]));
  const toggle = select('history-toggle');
  toggle.hidden = filtering || all.length <= 5;
  select('history-search').hidden = !all.length;
  select('history-empty').hidden = all.length > 0;
  const rows = filtering ? all.filter(record => {
    const day = dayInIstanbul(record.at);
    if ((historyAsset.value && record.code !== historyAsset.value)
      || (historyMonth.value && !day.startsWith(historyMonth.value))
      || (historyMode.value && record.mode !== historyMode.value)) return false;
    const action = record.mode === 'add' ? 'eklendi ekleme' : 'çıkarıldı çıkarma';
    const expense = linkedExpenses.get(record.expenseId);
    const note = hiddenAmounts ? '' : expense?.title ?? record.note ?? '';
    const expenseInfo = expense && !hiddenAmounts ? expense.date + ' ' + spendingCategories[expense.category] : '';
    const text = searchText(`${assets.get(record.code).name} ${record.code} ${action} ${day} ${dateFormat.format(record.at)} ${goalNames.get(record.goalId) ?? ''} ${note} ${expenseInfo} ${hiddenAmounts?'':quantityFormat.format(record.units/scaleFor(record.code))}`);
    return query.every(word => text.includes(word));
  }).reverse() : (showHistory ? all.slice() : all.slice(-5)).reverse();
  select('history-reset').hidden = !filtering;
  select('history-no-matches').hidden = !all.length || !filtering || Boolean(rows.length);
  setText('history-matches', filtering ? `${Math.min(rows.length,historyLimit)} / ${rows.length} hareket` : '');
  select('history-more').hidden = rows.length <= historyLimit;
  const groups = new Map();
  const today = dayInIstanbul();
  const yesterday = new Date(Date.parse(today + 'T00:00:00Z') - 86_400_000).toISOString().slice(0, 10);
  for (const record of rows.slice(0, historyLimit)) {
    const day = dayInIstanbul(record.at);
    if (!groups.has(day)) groups.set(day, []);
    groups.get(day).push(record);
  }
  function movementRow(record) {
    const row = element('li', 'history-row');
    if (!lastHistory.has(record.id)) row.classList.add('history-new');
    const stamp = clockFormat.format(record.at);
    const movement = element('span', 'movement');
    movement.dataset.mode = record.mode;
    movement.append(icon(record.mode === 'add' ? 'in' : 'arrow'));
    const detail = element('div', 'history-details');
    const time = element('time', '', stamp);
    time.dateTime = new Date(record.at).toISOString();
    const meta = element('small');
    meta.append(time);
    const goalName = goalNames.get(record.goalId);
    if (goalName) meta.append(' · ' + goalName);
    const expense = linkedExpenses.get(record.expenseId);
    const note = expense?.title ?? record.note;
    if (note && !hiddenAmounts) meta.append(' · ' + note);
    const title = assets.get(record.code).name + (record.mode === 'add' ? ' eklendi' : ' çıkarıldı');
    const handle = element('button', 'history-disclosure', title);
    handle.type = 'button';
    handle.append(icon('chevron'));
    const details = element('div', 'history-purchase');
    details.id = 'history-details-' + record.id;
    handle.setAttribute('aria-controls', details.id);
    const setExpanded = open => {
      handle.setAttribute('aria-expanded', String(open));
      details.hidden = !open;
      if (open) expandedHistory.add(record.id);
      else expandedHistory.delete(record.id);
    };
    setExpanded(expandedHistory.has(record.id));
    handle.addEventListener('click', () => setExpanded(details.hidden));
    const { balance, realized } = activity.get(record.id);
    details.append(element('small', '', 'İşlem sonrası bakiye: ' + (hiddenAmounts ? '••••' : quantity(record.code, balance))));
    if (expense && !hiddenAmounts) {
      details.append(element('small', '', 'Bağlı harcama: ' + money.format(expense.cents / 100)
        + ' · ' + spendingCategories[expense.category] + ' · ' + displayDate(expense.date)));
    }
    if (record.mode === 'add' && record.code !== 'TRY') {
      const purchase = record.purchase;
      const edit = element('button', 'edit-purchase', purchase ? 'Alış: ' + displayDate(purchase.date) : 'Alış bilgisi ekle');
      edit.type = 'button';
      edit.dataset.purchase = record.id;
      if (purchase?.price && !hiddenAmounts) {
        edit.append(' · ' + priceFormat.format(purchase.price) + '/' + assets.get(record.code).unit);
        edit.dataset.tooltip = purchaseSources[purchase.source];
      }
      details.append(edit);
    }
    if (realized !== undefined && !hiddenAmounts) {
      const sale = record.sale;
      if (sale?.price) {
        details.append(element('small', '', 'Birim satış: ' + priceFormat.format(sale.price) + ' · Komisyon: ' + money.format(sale.fee)));
      }
      details.append(element('small', '', realized === null ? 'Satış fiyatı veya alış maliyeti eksik'
        : 'Gerçekleşen kâr / zarar: ' + signedMoney.format(realized)));
    }
    detail.append(handle, meta, details);
    const display = hiddenAmounts ? '••••' : (record.mode === 'add' ? '+' : '−') + quantity(record.code, record.units);
    const edit = element('button', 'icon-button history-edit');
    edit.type = 'button';
    edit.dataset.editMovement = record.id;
    edit.setAttribute('aria-label', assets.get(record.code).name + ' işlemini düzenle');
    edit.dataset.tooltip = 'İşlemi düzenle';
    edit.append(icon('pencil'));
    row.append(movement, detail, element('span', 'history-amount', display), edit);
    return row;
  }
  select('history-rows').replaceChildren(...[...groups].map(([day, records]) => {
    const section = element('section', 'history-day');
    const title = element('h3', 'history-day-heading', day === today ? 'Bugün' : day === yesterday ? 'Dün' : dateFormat.format(records[0].at));
    const list = element('ol', 'rows history-track');
    list.append(...records.map(movementRow));
    section.append(title, list);
    return section;
  }));
  lastHistory = new Set(all.map(record => record.id));
  for (const id of expandedHistory) if (!lastHistory.has(id)) expandedHistory.delete(id);
}

function renderMarket() {
  const { prices, status, sources } = market;
  const ordered = defaultMarket;
  const body = select('market-rows');
  if ([...body.children].map(row => row.dataset.code).join(',') !== [...ordered].join(',')) {
    body.replaceChildren(...[...ordered].map(code => {
      const row = element('tr');
      row.dataset.code = code;
      const name = element('th', '', ['USD', 'EUR', 'GBP'].includes(code) ? code : assets.get(code).name);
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
  const message = activeSources.size ? 'Son fiyat: ' + timeFormat.format(mostRecent) + ' · ' + [...activeSources].map(source => sources[source].name).join(' / ')
    : status === 'pending' ? 'Fiyatlar yükleniyor…' : 'Fiyatlar şu anda alınamıyor.';
  if (line.textContent !== message) {
    line.replaceChildren();
    if (mostRecent) {
      const time = element('time', '', timeFormat.format(mostRecent));
      time.dateTime = new Date(mostRecent).toISOString();
      line.append('Son fiyat: ', time, ' · ');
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

function updateLedger(data, animateTotal = false) {
  state = data;
  let integrityWarning = '';
  try { validateBackup(state); } catch (error) { integrityWarning = error.message + ' Harcama bağlantılarını kontrol et.'; }
  warn('ledger-integrity-warning', integrityWarning);
  const shortages = new Map();
  purposeFunds = purposeBalances(state, shortages);
  const warning = select('purpose-shortages');
  warning.hidden = !shortages.size;
  warning.textContent = shortages.size ? 'Eşitlemede bazı hedef işlemleri mevcut tutarı aştı. Birikim toplamı korundu; ayrılan tutarları kontrol et.' : '';
  balances = balancesFor(state.transactions);
  activity = new Map();
  costs = costsFor(state.transactions, activity);
  renderHoldings();
  renderAmounts(animateTotal);
  renderHistory();
  renderMarket();
  trend.update(state.transactions, hiddenAmounts);
  window.dispatchEvent(new Event('dirav-tools-update'));
  spendingUI.render();
  if (transactionDialog.open) syncAvailable();
}

function announceLedger(key, data, animateTotal = false) {
  if (key === scope) {
    ledgerLoad++;
    updateLedger(data, animateTotal);
  }
  channel?.postMessage({ key });
}

function closeSavingsDialogs() {
  for (const dialog of [transactionDialog, movementDialog, assetDetail, goalDialog]) {
    if (dialog.open) dialog.close();
  }
  purposeUI.close();
}

function switchScope(key) {
  if (key === scope) return;
  hideToast();
  scope = key;
  undoStack.length=0;
  if(select('conversion-dialog').open)select('conversion-dialog').close();
  select('backfill-rows').replaceChildren();select('backfill-apply').hidden=true;
  select('inflation-rate').value=select('allocation-target-percent').value=select('price-alert-price').value='';
  ledgerLoad++;
  closeSavingsDialogs();
  if (settingsDialog.open) settingsDialog.close();
  spendingUI.close();
  expandedHistory.clear();
  historyLimit = 50;
  updateLedger(newLedger());
  loadLedger();
}

async function changeLedger(update, key = scope, { animateTotal = false } = {}) {
  if (key !== scope) throw new Error('Hesap değişti. Bu işlemi tekrar aç.');
  const committed = await ledger(update, key);
  announceLedger(key, committed, animateTotal);
  account.requestSync(key, true);
}

async function loadLedger() {
  const key = scope;
  const load = ++ledgerLoad;
  try {
    const data = await ledger(null, key);
    if (load === ledgerLoad) {
      updateLedger(data);
      warn('app-error', '');
    }
  } catch {
    if (load === ledgerLoad) warn('app-error', 'Tarayıcıdaki kayıtlar açılmadı. Sayfayı yenileyip tekrar dene.');
  }
}

function syncAvailable() {
  linkedSpending.hidden = Boolean(editingPurchase) || mode !== 'subtract' || !(lockedPurpose || transactionPurpose.value);
  const code = transactionAsset.value;
  if (!assets.has(code)) return;
  transactionAmountInput.update();
  select('transaction-sale').hidden = mode !== 'subtract' || code === 'TRY';
  select('purchase-price-field').hidden = code === 'TRY';
  select('purchase-fee-field').hidden = code === 'TRY';
  purchasePrice.disabled = mode !== 'add' || code === 'TRY';
  const pocket = transactionPurpose.value ? purposeFunds.pockets.get(transactionPurpose.value) : purposeFunds.free;
  const held = hiddenAmounts ? '••••' : quantity(code, (mode === 'subtract' ? pocket : balances)?.get(code) ?? 0);
  setText('available', (mode === 'subtract' ? 'Çıkarılabilir miktar: ' : 'Mevcut miktar: ') + held);
}

function displayDate(date) {
  return dateFormat.format(new Date(date + 'T12:00:00Z'));
}

function syncSubmit() {
  saveTransaction.disabled = updating || Boolean(priceRequest && !purchasePrice.value.trim());
}

function setPurchaseQuote(quote) {
  purchaseQuote = quote ? { ...quote, code: transactionAsset.value, date: purchaseDate.value } : undefined;
  const estimated = quote && quote.source !== 'manual';
  purchasePrice.placeholder = quote ? quantityFormat.format(quote.price) : 'Örn. 52,00';
  setText('purchase-hint', quote
    ? (estimated ? 'Referans fiyat: ' : 'Kayıtlı fiyat: ') + priceFormat.format(quote.price)
      + ' · ' + displayDate(quote.priceDate) + ' · ' + purchaseSources[quote.source]
    : 'Geçmiş fiyat bulunamadı. Kâr ve zararı görmek için birim alış fiyatını girebilirsin.');
  syncSubmit();
}

function stopPurchaseRequest() {
  const previous = priceRequest;
  priceRequest = undefined;
  previous?.abort();
}

function livePurchaseQuote(code, date) {
  const price = market.prices.get(code);
  if (date === dayInIstanbul() && price?.fresh && dayInIstanbul(price.time) === date) {
    return { price: price.sell, source: price.source, priceDate: date };
  }
}

async function refreshPurchaseQuote() {
  stopPurchaseRequest();
  purchaseQuote = undefined;
  purchasePrice.placeholder = '';
  setText('purchase-hint', '');
  const date = purchaseDate.value;
  const code = transactionAsset.value;
  if (mode !== 'add' || !validDate(date) || date > dayInIstanbul() || !code) {
    syncSubmit();
    return;
  }
  const previous = editingPurchase?.purchase;
  if (previous?.date === date && previous.price && previous.source !== 'manual') {
    setPurchaseQuote(previous);
    return;
  }
  const live = livePurchaseQuote(code, date);
  if (live) {
    setPurchaseQuote(live);
    return;
  }
  const controller = priceRequest = new AbortController();
  const timeout = setTimeout(() => controller.abort(), 8_000);
  setText('purchase-hint', 'Geçmiş fiyat aranıyor…');
  syncSubmit();
  let quote;
  try { quote = await historicalQuote(code, date, controller.signal); } catch {}
  clearTimeout(timeout);
  if (priceRequest === controller) {
    priceRequest = undefined;
    setPurchaseQuote(quote);
  }
}

function setMode(nextMode, preferred = transactionAsset.value) {
  mode = nextMode;
  const source = lockedPurpose ? purposeFunds.pockets.get(lockedPurpose) ?? new Map() : balances;
  const held = [...source].filter(([, units]) => units > 0).map(([code]) => code);
  const depositAssets = [...defaultAssets, 'TRY'];
  const options = editingPurchase ? [editingPurchase.code]
    : mode === 'add' ? depositAssets : held.length ? held : depositAssets;
  transactionAsset.replaceChildren(...options.map(code => new Option(assets.get(code).name, code)));
  transactionAsset.value = options.includes(preferred) ? preferred : options[0];
  if (transactionAsset.value !== preferred) resetSale('transaction');

  for (const button of transactionForm.querySelectorAll('[data-mode]')) {
    button.setAttribute('aria-pressed', String(button.dataset.mode === mode));
  }
  const label = editingPurchase ? 'Alış bilgisini düzenle' : lockedPurpose ? 'Hedeften harca' : mode === 'add' ? 'Birikim ekle' : 'Birikim çıkar';
  setText('transaction-title', label);
  setText('save-transaction', editingPurchase ? 'Alış bilgisini kaydet' : label);
  select('transaction-modes').hidden = Boolean(editingPurchase || lockedPurpose);
  const goals = (state.purposeGoals ?? []).filter(goal => goal.closedAt === undefined);
  const selectedPurpose = lockedPurpose || transactionPurpose.value;
  transactionPurpose.replaceChildren(new Option('Serbest birikim', ''), ...goals.map(goal => new Option(goal.name, goal.id)));
  transactionPurpose.value = goals.some(goal => goal.id === selectedPurpose) ? selectedPurpose : '';
  transactionPurpose.disabled = Boolean(editingPurchase || lockedPurpose);
  select('transaction-purpose-field').hidden = Boolean(editingPurchase) || !goals.length;
  setText('transaction-purpose-label', mode === 'add' ? 'Hedefe ayır (isteğe bağlı)' : 'Çıkarma kaynağı');
  for (const id of ['amount-label', 'note-field']) select(id).hidden = Boolean(editingPurchase);
  select('purchase-asset-label').hidden = !editingPurchase;
  if (editingPurchase) setText('purchase-asset-label', assets.get(editingPurchase.code).name);
  amount.disabled = Boolean(editingPurchase);
  transactionAsset.disabled = Boolean(editingPurchase);
  select('purchase-fields').hidden = mode !== 'add';
  purchaseDate.disabled = mode !== 'add';
  select('movement-date-field').hidden = Boolean(editingPurchase || lockedPurpose);
  select('movement-date').disabled = Boolean(editingPurchase || lockedPurpose);
  warn('transaction-error', '');
  syncAvailable();
  refreshPurchaseQuote();
}

function resetSale(prefix, sale) {
  select(prefix + '-sale').open = Boolean(sale?.price);
  select(prefix + '-sale-price').value = sale?.price ? editableNumber.format(sale.price) : '';
  select(prefix + '-sale-fee').value = sale?.fee ? editableNumber.format(sale.fee) : '';
}

function readSale(prefix, errorId) {
  if (select(prefix + '-sale').hidden) return undefined;
  const priceField = select(prefix + '-sale-price');
  const feeField = select(prefix + '-sale-fee');
  const price = priceField.value.trim() ? parseUnits(priceField.value, { groupThousands: true }) : null;
  const feeText = feeField.value.trim();
  const fee = !feeText || /^0(?:[.,]0+)?$/.test(feeText) ? 0 : parseUnits(feeText, { groupThousands: true });
  const invalidPrice = priceField.value.trim() && price === null;
  if (invalidPrice || fee === null || (!price && fee)) {
    warn(errorId, invalidPrice ? 'Geçerli bir birim satış fiyatı gir.'
      : fee === null ? 'Geçerli bir komisyon gir.' : 'Komisyonla birlikte satış fiyatını da gir.');
    select(prefix + '-sale').open = true;
    (invalidPrice || fee !== null ? priceField : feeField).focus();
    return false;
  }
  return { price: price === null ? null : price / scale, fee: fee / scale };
}

function openTransaction(nextMode, code, record = null, purpose = '') {
  editingPurchase = record;
  lockedPurpose = purpose;
  transactionForm.reset();
  linkedSpending.open = false;
  resetSale('transaction');
  amount.removeAttribute('aria-invalid');
  purchasePrice.removeAttribute('aria-invalid');
  const today = dayInIstanbul();
  purchaseDate.max = today;
  select('movement-date').max = today;
  select('movement-date').value = today;
  purchaseDate.value = record?.purchase?.date ?? (record ? dayInIstanbul(record.at) : today);
  select('purchase-fee').value=record?.purchase?.fee?editableNumber.format(record.purchase.fee):'';
  purchasePrice.value = record?.purchase?.source === 'manual' ? editableNumber.format(record.purchase.price) : '';
  setMode(nextMode, code);
  transactionDialog.showModal();
}

function showDeleteConfirmation(show) {
  movementForm.hidden = show;
  movementDeleteForm.hidden = !show;
  setText('movement-edit-title', show ? 'İşlemi sil' : 'İşlemi düzenle');
  warn('movement-error', '');
  warn('movement-delete-error', '');
  if (movementDialog.open) select(show ? 'cancel-movement-delete' : 'show-movement-delete').focus();
}

function openMovement(record) {
  editingMovement = record;
  movementAmount.removeAttribute('aria-invalid');
  const asset = assets.get(record.code);
  setText('movement-description', [asset.name, record.mode === 'add' ? 'Ekleme' : 'Çıkarma', timeFormat.format(record.at)].join(' · '));
  setText('movement-unit', asset.unit);
  movementAmount.value = editableNumber.format(record.units / scaleFor(record.code));
  select('movement-sale').hidden = record.mode !== 'subtract' || record.code === 'TRY';
  resetSale('movement', record.sale);
  showDeleteConfirmation(false);
  movementDialog.showModal();
  movementAmount.focus();
  movementAmount.select();
}

async function saveMovement(units, errorId, sale) {
  if (savingMovement || !editingMovement) return;
  const original = editingMovement;
  const key = scope;
  const actions = movementDialog.querySelectorAll('button');
  savingMovement = true;
  for (const button of actions) button.disabled = true;
  try {
    let undo;
    const restoredId = units === null ? await generatedId((original.expenseId ? 'dirav:restore-expense:' : 'dirav:restore-movement:') + original.id) : undefined;
    await changeLedger(current => {
      const updated = changeMovement(current, original, units, sale);
      if (units === null) {
        const index = current.transactions.findIndex(row => row.id === original.id);
        undo = { key, entry: current.transactions[index], nextId: current.transactions[index + 1]?.id, restoredId };
      }
      return updated;
    }, key, { animateTotal: true });
    if (scope !== key) return;
    movementDialog.close();
    const target = document.querySelector('[data-edit-movement="' + original.id + '"]') ?? select('history-section-toggle');
    target.focus({ preventScroll: true });
    say(units === null ? 'İşlem silindi.' : 'İşlem güncellendi.', undo);
  } catch (error) {
    warn(errorId, error.message || 'İşlem kaydedilemedi.');
  } finally {
    savingMovement = false;
    for (const button of actions) button.disabled = false;
  }
}

function renderVisibility() {
  const button = select('visibility');
  button.replaceChildren(icon(hiddenAmounts ? 'eye-off' : 'eye'));
  button.setAttribute('aria-pressed', String(hiddenAmounts));
  button.setAttribute('aria-label', hiddenAmounts ? 'Tutarları göster' : 'Tutarları gizle');
  renderAmounts();
  renderHistory();
  trend.update(state.transactions, hiddenAmounts);
  window.dispatchEvent(new Event('dirav-tools-update'));
  spendingUI.render();
}

document.addEventListener('click', event => {
  const button = event.target.closest('button');
  if (!button || (updating && button.closest('dialog') === transactionDialog)
      || (savingGoal && button.closest('dialog') === goalDialog)) return;
  const { close, dialog, transaction, holding, assetTransaction, mode: nextMode, purchase, editMovement } = button.dataset;
  if (close !== undefined) button.closest('dialog').close();
  if (dialog === 'settings') {
    setText('settings-status', '');
    settingsDialog.showModal();
  }
  if (transaction) openTransaction(transaction);
  if (holding) {
    assetDetailCode = holding;
    setText('asset-detail-title', assets.get(holding).name);
    assetDetail.showModal();
    renderAssetDetail();
  }
  if (assetTransaction) {
    assetDetail.close();
    openTransaction(assetTransaction, assetDetailCode);
  }
  if (nextMode) {
    purchasePrice.value = '';
    setMode(nextMode);
  }
  if (editMovement) {
    const record = state.transactions.find(row => row.id === editMovement);
    if (record) openMovement(record);
  }
  if (purchase) {
    const record = state.transactions.find(row => row.id === purchase);
    if (record?.mode === 'add') openTransaction('add', record.code, record);
  }
});

function setGoalAmountFields(goal) {
  goalAmount.value = goal?.units ? editableNumber.format(goal.units / scale) : '';
  goalCurrency.value = goal?.units ? goal.currency : totalCurrency === 'USD' ? 'USD' : 'TRY';
  goalDate.value = goal?.date ?? '';
}

function renderGoalFields() {
  const general = goalCategory.value === 'general';
  const custom = goalCategory.value === 'other';
  select('goal-name-field').hidden = goalName.disabled = !custom;
  goalName.required = custom;
  select('goal-date-field').hidden = goalDate.disabled = false;
  select('remove-goal').hidden = !general || !state.goal?.units;
  goalAmount.removeAttribute('aria-invalid');
  updateGoalInput();
  warn('goal-error', '');
}

function openGoalEditor(purpose) {
  goalEditorScope = scope;
  goalBeingEdited = purpose;
  generalCategory.disabled = Boolean(purpose);
  goalCategory.value = previousGoalCategory = purpose?.category ?? 'general';
  goalName.value = purpose?.name ?? '';
  setGoalAmountFields(purpose ?? state.goal);
  renderGoalFields();
  goalDialog.showModal();
  if (purpose) goalAmount.select();
}

select('edit-goal').addEventListener('click', () => openGoalEditor());
goalCategory.addEventListener('change', () => {
  const category = goalCategory.value;
  if (category === 'general') setGoalAmountFields(state.goal?.units ? state.goal : undefined);
  else if (previousGoalCategory === 'general' && state.goal?.units) setGoalAmountFields();
  previousGoalCategory = category;
  renderGoalFields();
});

async function saveGoal(units, date) {
  if (savingGoal) return;
  const currency = goalCurrency.value;
  const key = goalEditorScope;
  const category = goalCategory.value;
  const purpose = goalBeingEdited;
  const general = category === 'general';
  const customName = goalName.value.trim();
  savingGoal = true;
  select('save-goal').disabled = select('remove-goal').disabled = true;
  try {
    await changeLedger(current => {
      if (general) {
        return { ...current, goal: {
          currency, units, updatedAt: Math.max(Date.now(), (current.goal?.updatedAt ?? 0) + 1), ...(date ? { date } : {}),
        } };
      }
      const goals = current.purposeGoals ?? [];
      const existing = purpose && goals.find(goal => goal.id === purpose.id && goal.closedAt === undefined);
      if (purpose && !existing) {
        throw new Error('Bu hedef tamamlanmış.');
      }
      const name = category === 'other' ? customName
        : existing?.category === category ? existing.name : purposeCategories[category];
      const goal = { id: purpose?.id ?? crypto.randomUUID(), name, category, currency, units, updatedAt: purposeTime(current), ...(date ? { date } : {}) };
      return { ...current, ...readPurposes([...goals.filter(row => row.id !== goal.id), goal], current.purposeMoves) };
    }, key);
    if (key === scope) {
      goalDialog.close();
      say(units ? 'Birikim hedefi kaydedildi.' : 'Birikim hedefi kaldırıldı.');
    }
  } catch (error) {
    if (key === scope) warn('goal-error', error.message || 'Hedef kaydedilemedi. Tekrar dene.');
  } finally {
    savingGoal = false;
    select('save-goal').disabled = select('remove-goal').disabled = false;
  }
}

goalDialog.addEventListener('cancel', event => { if (savingGoal) event.preventDefault(); });
select('goal-form').addEventListener('submit', event => {
  event.preventDefault();
  const units = parseUnits(goalAmount.value, { groupThousands: true });
  if (units === null) {
    warn('goal-error', 'Geçerli bir hedef tutarı gir.');
    goalAmount.setAttribute('aria-invalid', 'true');
    goalAmount.focus();
    return;
  }
  if (units % (scale / 100)) {
    warn('goal-error', 'En fazla iki ondalık basamak kullan.');
    goalAmount.setAttribute('aria-invalid', 'true');
    goalAmount.focus();
    return;
  }
  if (goalCategory.value === 'other' && !goalName.value.trim()) {
    warn('goal-error', 'Hedef adı gir.');
    goalName.focus();
    return;
  }
  const date = goalDate.disabled ? '' : goalDate.value;
  if (date && !validDate(date)) {
    warn('goal-error', 'Geçerli bir hedef tarihi gir.');
    goalDate.focus();
    return;
  }
  warn('goal-error', '');
  saveGoal(units, date);
});
select('remove-goal').addEventListener('click', () => saveGoal(0));

select('show-movement-delete').addEventListener('click', () => showDeleteConfirmation(true));
select('cancel-movement-delete').addEventListener('click', () => showDeleteConfirmation(false));
movementAmount.addEventListener('input', () => warn('movement-error', ''));
movementDialog.addEventListener('close', () => { editingMovement = null; });
movementDialog.addEventListener('cancel', event => {
  if (savingMovement) event.preventDefault();
  else if (!movementDeleteForm.hidden) {
    event.preventDefault();
    showDeleteConfirmation(false);
  }
});
movementForm.addEventListener('submit', event => {
  event.preventDefault();
  const code = editingMovement?.code;
  const units = parseUnits(movementAmount.value, { code });
  if (units === null) {
    warn('movement-error', `Geçerli bir miktar gir (en çok ${cryptoAssets.includes(code) ? 8 : 6} ondalık basamak).`);
    movementAmount.setAttribute('aria-invalid', 'true');
    movementAmount.focus();
    return;
  }
  const sale = readSale('movement', 'movement-error');
  if (sale !== false) saveMovement(units, 'movement-error', sale);
});
movementDeleteForm.addEventListener('submit', event => {
  event.preventDefault();
  saveMovement(null, 'movement-delete-error');
});

transactionDialog.addEventListener('close', stopPurchaseRequest);
transactionDialog.addEventListener('cancel', event => { if (updating) event.preventDefault(); });
transactionAsset.addEventListener('change', () => {
  purchasePrice.value = '';
  resetSale('transaction');
  syncAvailable();
  refreshPurchaseQuote();
  warn('transaction-error', '');
});
purchaseDate.addEventListener('change', refreshPurchaseQuote);
select('movement-date').addEventListener('change',()=>{if(mode==='add'){purchaseDate.value=select('movement-date').value;refreshPurchaseQuote();}});
transactionPurpose.addEventListener('change', syncAvailable);
purchasePrice.addEventListener('input', syncSubmit);
amount.addEventListener('input', () => warn('transaction-error', ''));

transactionForm.addEventListener('submit', async event => {
  event.preventDefault();
  if (saveTransaction.disabled) return;
  const prior = editingPurchase;
  const code = transactionAsset.value;
  if (!assets.has(code)) return;
  const units = prior?.units ?? parseUnits(amount.value, { code });
  if (units === null) {
    warn('transaction-error', `Geçerli bir miktar gir (en çok ${cryptoAssets.includes(code) ? 8 : 6} ondalık basamak).`);
    amount.setAttribute('aria-invalid', 'true');
    amount.focus();
    return;
  }

  const now = Date.now();
  const moveDate=select('movement-date').value;
  if(!prior&&!select('movement-date').disabled&&(!validDate(moveDate)||moveDate>dayInIstanbul())){warn('transaction-error','Geçerli bir işlem tarihi gir.');return;}
  const dated=!prior&&!select('movement-date').disabled&&moveDate!==dayInIstanbul();
  const record = {
    id: prior?.id ?? crypto.randomUUID(), code, units, mode,
    note: prior?.note ?? transactionForm.elements.note.value.trim(), at: prior?.at ?? (dated?Date.parse(moveDate+'T12:00:00+03:00'):now),
  };
  if (!prior && (lockedPurpose || transactionPurpose.value)) record.goalId = lockedPurpose || transactionPurpose.value;
  let linkedExpense;
  if (!linkedSpending.hidden && linkedSpending.open) {
    const cents = spendingCents(linkedSpendingAmount.value);
    if (!cents) {
      warn('transaction-error', 'Harcamalarım’a kaydetmek için geçerli bir TL tutarı gir.');
      linkedSpendingAmount.focus();
      return;
    }
    record.expenseId = crypto.randomUUID();
    linkedExpense = { id: record.expenseId, source: 'goal', cents, date: dayInIstanbul(now),
      category: select('linked-spending-category').value,
      title: (record.note || state.purposeGoals?.find(goal => goal.id === record.goalId)?.name || '').slice(0, 100) };
  }
  if (mode === 'add') {
    const date = purchaseDate.value;
    if (!validDate(date) || date > dayInIstanbul()) {
      warn('transaction-error', 'Geçerli bir alış tarihi gir.');
      return;
    }
    const manual = code === 'TRY' ? scale
      : purchasePrice.value.trim() ? parseUnits(purchasePrice.value, { groupThousands: true }) : undefined;
    if (manual === null) {
      warn('transaction-error', 'Geçerli bir birim alış fiyatı gir.');
      purchasePrice.setAttribute('aria-invalid', 'true');
      purchasePrice.focus();
      return;
    }
    const reference = purchaseQuote?.code === code && purchaseQuote.date === date ? purchaseQuote : {};
    const feeText=select('purchase-fee').value.trim();
    const fee=code==='TRY'||!feeText||/^0(?:[.,]0+)?$/.test(feeText)?0:parseUnits(feeText,{groupThousands:true});
    if(fee===null||fee&&!(manual||reference.price)){warn('transaction-error','Alış masrafı için geçerli bir fiyat ve tutar gir.');return;}
    record.purchase = {
      date,
      price: manual ? manual / scale : reference.price ?? null,
      source: manual ? 'manual' : reference.source ?? null,
      priceDate: manual ? date : reference.priceDate ?? null,
      updatedAt: now, ...(fee?{fee:fee/scale}:{}),
    };
  }

  const sale = readSale('transaction', 'transaction-error');
  if (sale === false) return;
  if (sale?.price) record.sale = { ...sale, updatedAt: now };

  updating = true;
  syncSubmit();
  try {
    await changeLedger(current => {
      if (prior) {
        const index = current.transactions.findIndex(row => row.id === prior.id);
        if (index === -1) throw new Error('Alış kaydı bulunamadı.');
        const previous = current.transactions[index];
        if (previous.purchase?.updatedAt !== prior.purchase?.updatedAt || JSON.stringify(previous.purchase) !== JSON.stringify(prior.purchase)) throw Error('Alış bilgisi başka bir cihazda değişti. Ekranı kapatıp tekrar aç.');
        const purchase = { ...record.purchase, updatedAt: Math.max(now, (previous.purchase?.updatedAt ?? -1) + 1) };
        const transactions = [...current.transactions];
        transactions[index] = { ...previous, purchase };
        return { ...current, transactions };
      }
      if(dated) { if(linkedExpense)throw Error('Geçmiş işlem ile bağlı harcama aynı anda eklenemez.'); return insertDatedMovement(current,record); }
      const previous = current.transactions.at(-1);
      const entry = { ...record, at: current.purposeGoals?.length ? purposeTime(current) : Math.max(record.at, previous?.at ?? 0) };
      const transactions = [...current.transactions, entry];
      balancesFor(transactions);
      if (current.purposeGoals?.length || entry.goalId) assertPurposeTransaction(current, entry);
      const next = { ...current, transactions, watched: [...new Set([...current.watched, code])] };
      return linkedExpense ? saveSpendingRow(next, 'expenses', linkedExpense) : next;
    }, scope, { animateTotal: true });
    transactionDialog.close();
    say(linkedExpense ? 'Harcama kaydedildi ve hedef bakiyesi güncellendi.'
      : prior ? 'Alış bilgisi güncellendi.' : record.mode === 'add' ? 'Birikim eklendi.' : 'Birikim çıkarıldı.');
  } catch (error) {
    warn('transaction-error', error.message || 'İşlem kaydedilemedi.');
  } finally {
    updating = false;
    syncSubmit();
  }
});

select('holdings').addEventListener('click', event => {
  if (event.target.closest('td')) event.target.closest('tr')?.querySelector('[data-holding]')?.click();
});

select('history-section-toggle').addEventListener('click', event => {
  const body = select('history-body');
  body.hidden = !body.hidden;
  event.currentTarget.setAttribute('aria-expanded', String(!body.hidden));
});

select('history-toggle').addEventListener('click', event => {
  showHistory = !showHistory;
  historyLimit = 50;
  event.currentTarget.setAttribute('aria-expanded', String(showHistory));
  event.currentTarget.replaceChildren(showHistory ? 'Daha az göster ' : 'Tümünü gör ', icon('chevron'));
  renderHistory();
});

select('history-more').addEventListener('click', () => { historyLimit += 50; renderHistory(); });
function resetHistoryLimit() { historyLimit = 50; renderHistory(); }
historyQuery.addEventListener('input', resetHistoryLimit);
for (const filter of [historyAsset, historyMonth, historyMode]) filter.addEventListener('change', resetHistoryLimit);
select('history-reset').addEventListener('click', () => {
  for (const field of [historyQuery, historyAsset, historyMonth, historyMode]) field.value = '';
  historyQuery.focus();
  renderHistory();
});

select('history-rows').addEventListener('keydown', event => {
  if (!event.target.matches('.history-disclosure, .history-edit') || !['ArrowDown', 'ArrowUp', 'Home', 'End'].includes(event.key)) return;
  const rows = [...select('history-rows').querySelectorAll('.history-row')];
  const index = rows.indexOf(event.target.closest('.history-row'));
  const step = event.key === 'ArrowDown' ? 1 : -1;
  const next = event.key === 'Home' ? 0 : event.key === 'End' ? rows.length - 1 : Math.min(rows.length - 1, Math.max(0, index + step));
  event.preventDefault();
  const row = rows[next];
  (row.querySelector('.history-disclosure') ?? row.querySelector('.history-edit')).focus();
});

select('visibility').addEventListener('click', () => {
  hiddenAmounts = !hiddenAmounts;
  try { localStorage.setItem('dirav-mask', String(hiddenAmounts)); } catch {}
  renderVisibility();
});

function renderCurrency() {
  mainCurrency.value = totalCurrency;
  for (const button of currencyButtons) {
    button.setAttribute('aria-pressed', String(button.dataset.currency === totalCurrency));
  }
}

function changeCurrency(currency) {
  if (!baseMoney.has(currency)) return;
  totalCurrency = currency;
  try { localStorage.setItem('dirav-total-currency', totalCurrency); } catch {}
  renderCurrency();
  renderAmounts();
}

for (const button of currencyButtons) button.addEventListener('click', () => changeCurrency(button.dataset.currency));
mainCurrency.addEventListener('change', () => changeCurrency(mainCurrency.value));

function download(content, type, filename) {
  const url = URL.createObjectURL(new Blob([content], { type }));
  const link = element('a');
  link.href = url;
  link.download = filename;
  link.click();
  setTimeout(() => URL.revokeObjectURL(url), 2_000);
}

select('export').addEventListener('click', async () => {
  try {
    const key = scope;
    const data = await ledger(null, key);
    if (key !== scope) throw new Error('Hesap değişti.');
    download(JSON.stringify(data, null, 2), 'application/json', 'dirav-yedek-' + dayInIstanbul() + '.json');
    setText('settings-status', 'Yedek hazır.');
  } catch {
    setText('settings-status', 'Yedek hazırlanamadı.');
  }
});

select('export-previous').addEventListener('click', async () => {
  const key = scope;
  try {
    const backup = await previousBackup(key);
    if (scope !== key) return;
    if (!backup) { setText('settings-status', 'Henüz otomatik yedek yok.'); return; }
    download(JSON.stringify(backup.data, null, 2), 'application/json', 'dirav-otomatik-' + dayInIstanbul(backup.at) + '.json');
    setText('settings-status', 'Önceki kayıtların yedeği hazır.');
  } catch { setText('settings-status', 'Otomatik yedek okunamadı.'); }
});
select('choose-import').addEventListener('click', () => select('backup-file').click());
select('backup-file').addEventListener('change', async event => {
  const file = event.target.files?.[0];
  event.target.value = '';
  if (!file) return;
  const key = scope;
  try {
    if (file.size > 35_000_000) throw new Error('25 MB’tan küçük bir yedek seç.');
    let content;
    try { content = JSON.parse(await file.text()); }
    catch { throw new Error('Geçerli bir Dirav yedek dosyası seç.'); }
    const backup = content?.format==='dirav-encrypted-v1' ? await decryptBackup(content,select('backup-password').value) : validateBackup(content);
    select('backup-password').value='';
    await changeLedger(current => mergeBackup(current, backup), key);
    setText('settings-status', 'Yedek birleştirildi.');
  } catch (error) {
    setText('settings-status', error.message || 'Yedek içe aktarılamadı.');
  }
});

function clearCsv() {
  csvRead++;
  csvPreview = undefined;
  select('csv-rows').replaceChildren();
  select('csv-preview').hidden = true;
  select('confirm-csv').disabled = false;
  setText('csv-status', '');
}

settingsDialog.addEventListener('close', clearCsv);
select('cancel-csv').addEventListener('click', clearCsv);
select('sample-csv').addEventListener('click', () => download(sampleMovements(), 'text/csv;charset=utf-8', 'dirav-ornek.csv'));
select('choose-csv').addEventListener('click', () => select('csv-file').click());
select('export-csv').addEventListener('click', async () => {
  const key = scope;
  try {
    const { transactions } = await ledger(null, key);
    if (key !== scope) return;
    if (!transactions.length) {
      setText('csv-status', 'İndirilecek işlem yok.');
      return;
    }
    download(exportMovements(transactions), 'text/csv;charset=utf-8', 'dirav-islemler-' + dayInIstanbul() + '.csv');
    setText('csv-status', 'CSV hazır.');
  } catch {
    if (key === scope) setText('csv-status', 'CSV hazırlanamadı.');
  }
});

select('csv-file').addEventListener('change', async event => {
  const file = event.target.files?.[0];
  event.target.value = '';
  if (!file) return;
  clearCsv();
  const read = csvRead;
  const key = scope;
  setText('csv-status', 'İşlemler kontrol ediliyor…');
  try {
    if (file.size > 35_000_000) throw new Error('25 MB’tan küçük bir CSV dosyası seç.');
    const rows = await importMovements(await file.text(), dayInIstanbul());
    const current = await ledger(null, key);
    if (read !== csvRead || key !== scope || !settingsDialog.open) return;
    const { added, skipped } = planMovements(current, rows);
    if (!added.length) {
      setText('csv-status', 'Yeni işlem bulunamadı. ' + skipped + ' işlem atlandı.');
      return;
    }
    csvPreview = { rows, key };
    const entries = added.slice(0, 6).map(row => element('li', '', [
      displayDate(row.purchase?.date ?? dayInIstanbul(row.at)),
      row.mode === 'add' ? 'Ekle' : 'Çıkar', assets.get(row.code).name,
      hiddenAmounts ? '••••' : quantity(row.code, row.units),
    ].join(' · ')));
    if (added.length > entries.length) entries.push(element('li', '', `${added.length - entries.length} işlem daha`));
    select('csv-rows').replaceChildren(...entries);
    select('csv-preview').hidden = false;
    setText('csv-status', `${added.length} işlem aktarılmaya hazır.` + (skipped ? ` ${skipped} işlem atlanacak.` : ''));
  } catch (error) {
    if (read === csvRead) setText('csv-status', error.message || 'CSV okunamadı.');
  }
});

select('confirm-csv').addEventListener('click', async event => {
  const preview = csvPreview;
  if (!preview || preview.key !== scope) return;
  const button = event.currentTarget;
  button.disabled = true;
  let plan;
  try {
    await changeLedger(current => {
      if (preview !== csvPreview || preview.key !== scope) return current;
      plan = planMovements(current, preview.rows);
      return plan.data;
    }, preview.key);
    if (preview !== csvPreview || !plan) return;
    clearCsv();
    setText('csv-status', `${plan.added.length} işlem aktarıldı.` + (plan.skipped ? ` ${plan.skipped} işlem atlandı.` : ''));
  } catch (error) {
    if (preview === csvPreview) setText('csv-status', error.message || 'CSV aktarılamadı.');
  } finally {
    if (preview === csvPreview) button.disabled = false;
  }
});

goalAmount.addEventListener('input', () => warn('goal-error', ''));
purchasePrice.addEventListener('input', () => warn('transaction-error', ''));
const transactionAmountInput = setupMoneyInput(amount, {
  code: () => transactionAsset.value,
  unit: () => assets.get(transactionAsset.value)?.unit ?? '',
  error: select('transaction-error'),
});
setupMoneyInput(movementAmount, { code: () => editingMovement?.code, unit: () => select('movement-unit').textContent, error: select('movement-error') });
setupMoneyInput(purchasePrice, { currency: () => 'TRY', money: true, unit: () => 'TL', error: select('transaction-error') });
const goalField = setupMoneyInput(goalAmount, { currency: () => goalCurrency.value, money: true, unit: () => select('goal-unit').textContent, error: select('goal-error') });
const renderGoalPresets = setupGoalPresets(select('goal-presets'), goalCurrency, goalField);
function updateGoalInput() {
  setText('goal-unit', goalCurrency.value === 'USD' ? 'USD' : 'TL');
  goalField.update();
  renderGoalPresets();
}
goalCurrency.addEventListener('change', updateGoalInput);
setupPurchaseCalendar(purchaseDate);
setupTooltips();

const purposeUI = setupPurposeUI({
  state: () => state, funds: () => purposeFunds, scope: () => scope, changeLedger, say,
  edit: openGoalEditor,
  spend: id => openTransaction('subtract', undefined, null, id),
  value: portfolioValue, quantity, masked: () => hiddenAmounts,
});
for (const tab of document.querySelectorAll('[data-page-tab]')) {
  tab.addEventListener('click', () => showPortfolioPage(tab.dataset.pageTab));
}
const spendingUI = setupSpendingUI({
  state: () => state, funds: () => purposeFunds, scope: () => scope, changeLedger, say, masked: () => hiddenAmounts,
  closeSavings: closeSavingsDialogs,
  showSavings: () => showPortfolioPage(document.querySelector('[data-page-tab][aria-pressed="true"]').dataset.pageTab),
});
const account = setupAccount({ onScope: switchScope, onLocal: announceLedger });
channel?.addEventListener('message', event => {
  if ((event.data === 'updated' ? 'main' : event.data?.key) === scope) loadLedger();
});
window.addEventListener('pageshow', loadLedger);
function showConnectivity() { select('offline-indicator').hidden = navigator.onLine; }
window.addEventListener('online', showConnectivity);
window.addEventListener('offline', showConnectivity);
showConnectivity();

select('today').textContent = dateFormat.format(Date.now());
select('today').dateTime = dayInIstanbul();
renderCurrency();
if (location.hash === '#harcamalar') spendingUI.syncArea();
updateLedger(state);
renderVisibility();
loadLedger();
const refresh = watchMarket(snapshot => {
  market = snapshot;
  renderMarket();
  renderAmounts();
  trend.updateMarket();
  checkPriceAlarm();
  window.dispatchEvent(new Event('dirav-tools-update'));
  if (transactionDialog.open && mode === 'add' && !editingPurchase
      && (!purchaseQuote || ['history', 'cryptoHistory'].includes(purchaseQuote.source))) {
    const live = livePurchaseQuote(transactionAsset.value, purchaseDate.value);
    if (live) {
      stopPurchaseRequest();
      setPurchaseQuote(live);
    }
  }
});
select('refresh').addEventListener('click', async event => {
  const button = event.currentTarget;
  button.disabled = true;
  try { await refresh(); } finally { button.disabled = false; }
});

if (document.documentElement.dataset.market === 'direct' && 'serviceWorker' in navigator) {
  const worker = navigator.serviceWorker;
  if (worker.controller) {
    worker.addEventListener('controllerchange', () => {
      if (!document.querySelector('dialog[open]:not(#user-menu)')) location.reload();
    }, { once: true });
  }
  worker.register('./sw.js', { updateViaCache: 'none' }).catch(() => {});
}

// Optional tools live inside the existing movement and backup panels.
const backupStatus=message=>setText('settings-status',message);
select('audit-ledger').addEventListener('click',async()=>{
 const key=scope;
 try{const data=validateBackup(await ledger(null,key));if(key===scope)backupStatus('Kayıt yapısı, bakiyeler ve harcama bağlantıları geçerli · '+data.transactions.length+' hareket.');}
 catch(e){if(key===scope)backupStatus('Denetim: '+e.message);}
});
select('daily-backups').addEventListener('click',async()=>{
 const key=scope;
 try{
  const rows=await dailyBackups(key);
  if(key!==scope)return;
  select('daily-backup-rows').replaceChildren(...rows.map(row=>{
   const li=element('li','spending-row'),btn=element('button','quiet',row.date+' · İndir');
   btn.type='button';btn.addEventListener('click',()=>{if(scope===key)download(JSON.stringify(row.data,null,2),'application/json','dirav-yedek-'+row.date+'.json');});
   li.append(btn);return li;
  }));
  backupStatus(rows.length?rows.length+' günlük yedek bulundu.':'Henüz günlük yedek yok.');
 }catch(e){backupStatus(e.message);}
});
select('export-encrypted').addEventListener('click',async event=>{
 const key=scope, button=event.currentTarget, field=select('backup-password'), password=field.value;
 button.disabled=true;
 try{
  const result=await encryptBackup(await ledger(null,key),password);
  if(key===scope){download(JSON.stringify(result),'application/json','dirav-sifreli-'+dayInIstanbul()+'.json');backupStatus('Şifreli yedek hazır. Parolanı güvenli sakla.');}
 }catch(e){if(key===scope)backupStatus(e.message);}
 finally{field.value='';button.disabled=false;}
});
select('export-spending').addEventListener('click',async()=>{
 const key=scope;
 try{
  const data=await ledger(null,key);if(key!==scope)return;
  const rows=activeExpenses(data);
  const columns=[['Tarih',r=>r.date],['Açıklama',r=>r.title],['Kategori',r=>spendingCategories[r.category]],['Tutar (TL)',r=>r.cents/100],['İade (TL)',r=>(r.refund?.cents??0)/100],['İade tarihi',r=>r.refund?.date],['Ödeme yöntemi',r=>r.paymentMethod]];
  download(financialCsv(rows,columns),'text/csv;charset=utf-8','dirav-harcamalar-'+dayInIstanbul()+'.csv');
 }catch(e){backupStatus(e.message);}
});
settingsDialog.addEventListener('close',()=>{select('journal-rows').replaceChildren();select('daily-backup-rows').replaceChildren();select('backup-password').value='';});

let backfill=[];
let backfillScope;
const backfillTried=new Set();
select('backfill-prices').addEventListener('click',async event=>{
 const key=scope,button=event.currentTarget;
 if(backfillScope!==key)backfillTried.clear();
 const missing=state.transactions.filter(r=>r.mode==='add'&&r.code!=='TRY'&&!r.purchase?.price);
 let candidates=missing.filter(r=>!backfillTried.has(r.id)).slice(0,30);
 if(!candidates.length&&missing.length){backfillTried.clear();candidates=missing.slice(0,30);}
 backfill=[];backfillScope=key;button.disabled=true;select('backfill-apply').hidden=true;select('backfill-rows').replaceChildren();
 try{
  for(const [i,row] of candidates.entries()){
   if(key!==scope)return;
   setText('backfill-note','Referans fiyat aranıyor · '+(i+1)+'/'+candidates.length);
   const date=row.purchase?.date??dayInIstanbul(row.at);
   let quote;try{quote=await historicalQuote(row.code,date,AbortSignal.timeout(5000));}catch{}
   if(key!==scope)return;
   backfillTried.add(row.id);
   if(quote?.price)backfill.push({id:row.id,date,previous:JSON.stringify(row.purchase??null),quote,code:row.code});
  }
  select('backfill-rows').replaceChildren(...backfill.map(p=>{
   const li=element('li','spending-row'),label=element('label'),check=element('input');
   check.type='checkbox';check.value=p.id;check.checked=true;label.append(check,' '+assets.get(p.code).name+' · '+p.date+' · '+(hiddenAmounts?'••••':priceFormat.format(p.quote.price))+' (referans)');li.append(label);return li;
  }));
  setText('backfill-note',candidates.length?backfill.length+' / '+candidates.length+' referans bulundu. Gerçek alış fiyatı olduğu varsayılmaz. '+Math.max(0,missing.length-backfillTried.size)+' kayıt henüz taranmadı.':'Eksik alış fiyatı yok.');
  select('backfill-apply').hidden=!backfill.length;
 }finally{button.disabled=false;}
});
select('backfill-apply').addEventListener('click',async()=>{
 if(backfillScope!==scope)return;
 const selected=new Set([...select('backfill-rows').querySelectorAll('input:checked')].map(x=>x.value));
 if(!selected.size)return;
 try{await changeLedger(current=>purchaseBackfill(current,backfill.filter(p=>selected.has(p.id))),scope);backfill=[];select('backfill-rows').replaceChildren();select('backfill-apply').hidden=true;setText('backfill-note','Referans fiyatlar kaydedildi.');}
 catch(e){setText('backfill-note',e.message);}
});
const conversion=select('conversion-dialog');
let conversionScope;
select('convert-open').addEventListener('click',()=>{
 conversionScope=scope;
 const form=select('conversion-form');form.reset();
 select('conversion-from').replaceChildren(...[...purposeFunds.free].filter(([,v])=>v>0).map(([code])=>new Option(assets.get(code).name,code)));
 select('conversion-to').replaceChildren(...[...assets.values()].map(a=>new Option(a.name,a.code)));
 warn('conversion-error','');conversion.showModal();
});
select('conversion-form').addEventListener('submit',async event=>{
 event.preventDefault();if(conversionScope!==scope)return;
 const from=select('conversion-from').value,to=select('conversion-to').value;
 const read=id=>parseUnits(select(id).value,{groupThousands:true});
 const fromUnits=parseUnits(select('conversion-from-units').value,{code:from}),toUnits=parseUnits(select('conversion-to-units').value,{code:to});
 const salePrice=from==='TRY'?1:(read('conversion-sale-price')??0)/scale,purchasePrice=to==='TRY'?1:(read('conversion-purchase-price')??0)/scale;
 const feeText=select('conversion-fee').value.trim(),parsedFee=feeText?read('conversion-fee'):0;
 if(parsedFee===null){warn('conversion-error','Geçerli masraf gir.');return;}
 const button=event.submitter;button.disabled=true;
 try{await changeLedger(current=>convertAssets(current,{from,to,fromUnits,toUnits,salePrice,purchasePrice,fee:parsedFee/scale}),conversionScope);conversion.close();say('Dönüşüm iki hareket olarak kaydedildi.');}
 catch(e){warn('conversion-error',e.message);}finally{button.disabled=false;}
});
select('saving-template-use').addEventListener('click',()=>{
 const row=state.transactions.find(r=>r.id===select('saving-template').value&&r.mode==='add');
 if(!row)return;
 openTransaction('add',row.code);amount.value=editableNumber.format(row.units/scaleFor(row.code));transactionForm.elements.note.value=row.note;syncSubmit();
});
function scopedPreference(name, value) {
 const key='dirav:'+scope+':'+name;
 try{if(value===undefined)return JSON.parse(localStorage.getItem(key)||'null');if(value===null)localStorage.removeItem(key);else localStorage.setItem(key,JSON.stringify(value));}catch{}
}
const prefAsset=select('allocation-target-asset'), alertAsset=select('price-alert-asset');
for(const field of [prefAsset,alertAsset])field.replaceChildren(...[...assets.values()].map(a=>new Option(a.name,a.code)));
function renderSavingTools() {
 const template=select('saving-template'),previous=template.value;
 template.replaceChildren(new Option('Seç',''),...recurringSavings(state).map(r=>new Option(assets.get(r.code).name+' · '+(hiddenAmounts?'••••':quantity(r.code,r.units)),r.id)));
 if([...template.options].some(o=>o.value===previous))template.value=previous;
 const rows=state.transactions.filter(r=>!r.note.startsWith('Varlık dönüşümü'));
 const today=dayInIstanbul(), start=Date.parse(today.slice(0,7)+'-01T00:00:00Z');
 const priced=rows.filter(r=>r.code==='TRY'||(r.mode==='add'?r.purchase?.price:r.sale?.price));
 let net=0;
 for(const r of priced){const value=r.units/scaleFor(r.code)*(r.code==='TRY'?1:r.mode==='add'?r.purchase.price:r.sale.price);net+=r.mode==='add'?value+(r.purchase?.fee??0):-(value-(r.sale?.fee??0));}
 const months=rows.length?Math.max(1,(new Date(start).getUTCFullYear()-new Date(rows[0].at).getUTCFullYear())*12+new Date(start).getUTCMonth()-new Date(rows[0].at).getUTCMonth()+1):0;
 const known=rows.length===priced.length;
 const entries=[['Aylık ortalama net birikim',months&&known?money.format(net/months):'—'],['Yıllık ortalama (aylık × 12)',months&&known?money.format(net/months*12):'—']];
 const marketRows=[...market.prices.values()].filter(r=>Number.isFinite(r.buy)&&Number.isFinite(r.sell));
 entries.push(['Makas',marketRows.length?'Varlık bazında: '+[...market.prices].filter(([code,r])=>r.buy>0&&r.sell>=r.buy).slice(0,4).map(([code,r])=>code+' '+percent.format((r.sell-r.buy)/r.buy)).join(' · '):'—']);
 if(state.goal?.units&&state.goal.currency==='TRY'&&known&&months&&net>0){const value=portfolioValue('TRY');if(!value.missing)entries.push(['Genel hedefe tahmini süre',Math.max(0,Math.ceil((state.goal.units/scale-value.total)/(net/months)))+' ay (sabit hız varsayımı)']);}
 select('savings-insights').replaceChildren(...entries.map(([label,value])=>{const div=element('div'),dt=element('dt','',label),dd=element('dd','',hiddenAmounts?'••••':value);div.append(dt,dd);return div;}));
 const inflation=Number(select('inflation-rate').value)/100;
 let c=0,g=0,complete=true;
 for(const [code,units] of balances){if(!units)continue;const cost=costs.get(code);const gain=holdingGain(code,code==='TRY'?lira:market.prices.get(code),cost);if(gain===undefined||cost?.known!==units){complete=false;continue;}c+=cost.cost;g+=gain;}
 const real=complete&&c&&select('inflation-rate').value!==''?realReturn(g/c,inflation):null;
 setText('real-return',hiddenAmounts?'••••':real===null?'Aynı maliyet döneminin enflasyonunu gir; veri eksikse sonuç gösterilmez.':'Girilen enflasyonla yaklaşık reel elde tutma getirisi: '+signedPercent.format(real));
 const p=portfolioValue('TRY'), target=Number(select('allocation-target-percent').value);
 const value=p.positions.find(r=>r.code===prefAsset.value)?.value??0;
 setText('allocation-target-gap',hiddenAmounts||p.missing||!p.total||select('allocation-target-percent').value===''||target<0||target>100?'': 'Hedefe fark: '+signedPercent.format(value/p.total-target/100));
 const alarm=scopedPreference('price-alarm');
 const quote=alarm&&market.prices.get(alarm.code);
 setText('price-alert-note',!alarm?'Alarm yok.':hiddenAmounts?'Alarm kayıtlı.':!quote?.fresh?'Alarm kayıtlı · güncel fiyat bekleniyor.':(alarm.direction==='above'?quote.buy>=alarm.price:quote.buy<=alarm.price)?assets.get(alarm.code).name+' · fiyat alarmı koşulu gerçekleşti.':assets.get(alarm.code).name+' · alarm bekliyor.');
}
select('inflation-rate').addEventListener('input',renderSavingTools);
prefAsset.addEventListener('change',()=>{select('allocation-target-percent').value=scopedPreference('target:'+prefAsset.value)??'';renderSavingTools();});
select('allocation-target-percent').addEventListener('change',()=>{const field=select('allocation-target-percent'),value=Number(field.value);if(field.value===''||value>=0&&value<=100)scopedPreference('target:'+prefAsset.value,field.value===''?null:value);renderSavingTools();});
function checkPriceAlarm() {
 const alarm=scopedPreference('price-alarm');
 if(!alarm)return;
 const quote=market.prices.get(alarm.code);
 if(!quote?.fresh)return;
 const met=alarm.direction==='above'?quote.buy>=alarm.price:quote.buy<=alarm.price;
 if(met&&!alarm.triggered){scopedPreference('price-alarm',{...alarm,triggered:true});say(assets.get(alarm.code).name+' fiyat alarmı koşulu gerçekleşti.');}
 else if(!met&&alarm.triggered)scopedPreference('price-alarm',{...alarm,triggered:false});
}
select('price-alert-save').addEventListener('click',()=>{
 const units=parseUnits(select('price-alert-price').value,{groupThousands:true});
 if(!units){setText('price-alert-note','Geçerli bir fiyat gir.');return;}
 scopedPreference('price-alarm',{code:alertAsset.value,price:units/scale,direction:select('price-alert-direction').value});renderSavingTools();
});
select('price-alert-clear').addEventListener('click',()=>{scopedPreference('price-alarm',null);renderSavingTools();});
const savingsTools=select('savings-insights').closest('details');
savingsTools.addEventListener('toggle',()=>{if(savingsTools.open){select('allocation-target-percent').value=scopedPreference('target:'+prefAsset.value)??'';renderSavingTools();}});
select('saving-template').closest('details').addEventListener('toggle',()=>{renderSavingTools();});
window.addEventListener('dirav-tools-update',()=>{if(savingsTools.open)renderSavingTools();});

select('journal-show').addEventListener('click',async()=>{
 const key=scope;
 try{const rows=await ledgerJournal(key);if(key!==scope)return;
 const names={transactions:'Birikim hareketi',expenses:'Harcama',subscriptions:'Abonelik',spendingBudgets:'Bütçe',purposeGoals:'Hedef',purposeMoves:'Hedef aktarımı'};
 select('journal-rows').replaceChildren(...rows.map(row=>{
 const li=element('li','spending-row');const detail=row.changes.reduce((m,c)=>(m.set(names[c.field]+' / '+({add:'eklendi',edit:'değişti',delete:'silindi'}[c.kind]),(m.get(names[c.field]+' / '+({add:'eklendi',edit:'değişti',delete:'silindi'}[c.kind]))??0)+1),m),new Map());
 const disclosure=element('details'),summary=element('summary','',timeFormat.format(row.at)+' · '+row.count+' değişiklik');
 disclosure.append(summary,element('p','insight-note',[...detail].map(([k,v])=>k+': '+v).join(' · ')));
 if(!hiddenAmounts)for(const change of row.changes){const entry=element('details'),head=element('summary','',names[change.field]+' · '+change.id.slice(0,8)),pre=element('pre','','Önce: '+JSON.stringify(change.before??null,null,2)+'\nSonra: '+JSON.stringify(change.after??null,null,2));entry.append(head,pre);disclosure.append(entry);}
 li.append(disclosure);return li;
 }));backupStatus(rows.length?rows.length+' değişiklik grubu.':'Henüz değişiklik geçmişi yok.');}catch(e){backupStatus(e.message);}
});
select('undo-history').addEventListener('click',async()=>{
 const undo=undoStack.at(-1);if(!undo||undo.key!==scope){backupStatus('Geri alınabilir işlem yok.');return;}
 try{await changeLedger(undo.restore??(current=>restoreMovement(current,undo.entry,undo.nextId,undo.restoredId)),undo.key);
 const i=undoStack.indexOf(undo);if(i>=0)undoStack.splice(i,1);backupStatus('İşlem geri alındı.');}
 catch(e){backupStatus(e.message);}
});
const privacy=select('privacy-dialog'), privacyPin=select('privacy-pin');
let sessionPin, privacyLocked=false, unlockFailures=0, retryAfter=0;
select('screen-lock').addEventListener('click',()=>{settingsDialog.close();privacyPin.value='';warn('privacy-error','');select('privacy-cancel').hidden=false;select('privacy-submit').textContent='Kilitle';privacy.showModal();});
select('privacy-cancel').addEventListener('click',()=>{if(!privacyLocked){privacy.close();privacyPin.value='';}});
privacy.addEventListener('cancel',e=>{if(privacyLocked)e.preventDefault();});
select('privacy-form').addEventListener('submit',async e=>{
 e.preventDefault();if(!/^\d{4,12}$/.test(privacyPin.value))return;
 if(!privacyLocked){
  sessionPin=privacyPin.value;privacyLocked=true;privacyPin.value='';
  // Mask the main surface while modal is active; the PIN is only an in-memory session privacy feature.
  document.documentElement.classList.add('privacy-locked');
  select('privacy-cancel').hidden=true;select('privacy-submit').textContent='Aç';return;
 }
 if(Date.now()<retryAfter){warn('privacy-error','Biraz bekleyip tekrar dene.');return;}
 if(privacyPin.value!==sessionPin){unlockFailures++;if(unlockFailures>=3)retryAfter=Date.now()+10000;warn('privacy-error','PIN yanlış.');privacyPin.value='';return;}
 sessionPin=undefined;privacyLocked=false;unlockFailures=0;retryAfter=0;privacyPin.value='';document.documentElement.classList.remove('privacy-locked');privacy.close();
});
