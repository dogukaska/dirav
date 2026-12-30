import { assertUnchanged, assets, balancesFor, changeMovement, dayInIstanbul, restoreMovement, scale, validDate } from './model.js';
import { assertPurposeTransaction, purposeTime } from './purpose-model.js';

export const spendingCategories = {
  groceries: 'Market', dining: 'Yeme içme', home: 'Ev ve faturalar', transport: 'Ulaşım',
  shopping: 'Alışveriş', health: 'Sağlık', education: 'Eğitim', leisure: 'Eğlence', petshop: 'Pet Shop', subscription: 'Abonelikler', other: 'Diğer',
};

export const paymentMethods = {cash:'Nakit',debit:'Banka kartı',credit:'Kredi kartı',transfer:'Havale/EFT',other:'Diğer'};
const activities = ['monthly', 'yearly'];
const uuid = /^[\da-f-]{36}$/i;
const importRetry = /^[\da-f-]{36}@[1-9]\d{0,8}$/i;
const maxCents = 100_000_000_000;
const invalid = () => new Error('Harcama veya abonelik bilgisi geçersiz.');

function records(input, parse) {
  if (!Array.isArray(input)) throw invalid();
  const seen = new Set();
  return input.map(row => {
    if (!row || typeof row !== 'object' || typeof row.id !== 'string' || seen.has(row.id)
        || !Number.isSafeInteger(row.updatedAt) || row.updatedAt < 0 || row.updatedAt > 8_640_000_000_000_000) throw invalid();
    seen.add(row.id);
    const { id, updatedAt } = row;
    const fields = parse(row);
    if (row.deleted === true) return { id, updatedAt, deleted: true, ...fields };
    if (row.deleted !== undefined) throw invalid();
    return { id, updatedAt, ...fields };
  }).sort((a, b) => a.id.localeCompare(b.id));
}

function amountAndTitle(row, optional) {
  if (!Number.isSafeInteger(row.cents) || row.cents < 1 || row.cents > maxCents
      || typeof row.title !== 'string' || row.title.length > 100 || (!optional && !row.title.trim())) throw invalid();
  return { title: row.title, cents: row.cents };
}

function expenseFields(row) {
  const { id, deleted, source, occurrence, date, category } = row;
  if (source !== undefined && !['goal', 'savings', 'subscription'].includes(source)) throw invalid();
  if (source === 'subscription') {
    const [plan, day, replacement, extra] = id.split('@');
    if (!validDate(occurrence) || day !== occurrence || !uuid.test(plan) || extra !== undefined
        || (replacement !== undefined && !/^[1-9]\d{0,8}$/.test(replacement))) throw invalid();
  } else if ((!uuid.test(id) && (source || !importRetry.test(id))) || occurrence !== undefined) throw invalid();
  const link = { ...(source ? { source } : {}), ...(occurrence ? { occurrence } : {}) };
  if (row.undoneImport !== undefined) {
    if (row.undoneImport !== true || deleted !== true || source) throw invalid();
    return { undoneImport: true };
  }
  if (deleted === true) return link;
  if (!validDate(date) || !Object.hasOwn(spendingCategories, category)) throw invalid();
  const fields = { ...amountAndTitle(row, true), date, category, ...link };
  if (row.paymentMethod !== undefined) { if(!Object.hasOwn(paymentMethods,row.paymentMethod))throw invalid(); fields.paymentMethod=row.paymentMethod; }
  if (row.installment !== undefined) {
    const { number, count } = row.installment ?? {};
    if (source || !Number.isInteger(number) || !Number.isInteger(count)
        || count < 2 || count > 120 || number < 1 || number > count) throw invalid();
    fields.installment = { number, count };
  }
  if (row.refund !== undefined) {
    const { cents, date: refundDate } = row.refund ?? {};
    if (!Number.isSafeInteger(cents) || cents <= 0 || cents > fields.cents || !validDate(refundDate) || refundDate < date) {
      throw new Error('İade tutarı harcamayı aşamaz ve iade tarihi harcamadan önce olamaz.');
    }
    fields.refund = { cents, date: refundDate };
  }
  return fields;
}

export function readSpending(expenses = [], subscriptions = [], budgets = []) {
  const spending = records(expenses, expenseFields);
  const plans = records(subscriptions, row => {
    if (!uuid.test(row.id)) throw invalid();
    if (row.deleted === true) {
      if(row.title!==undefined&&row.cents!==undefined)return amountAndTitle(row,false);
      return {};
    }
    if (!activities.includes(row.interval) || !validDate(row.firstDue)) throw invalid();
    const fields={ ...amountAndTitle(row, false), interval: row.interval, firstDue: row.firstDue };
    if (row.installments !== undefined) {
      // A single payment is valid for either interval. Only monthly plans support installments.
      const limit = row.interval === 'yearly' ? 1 : 120;
      if (!Number.isInteger(row.installments) || row.installments < 1 || row.installments > limit) throw invalid();
      fields.installments = row.installments;
    }
    if(row.priceHistory!==undefined){
      if(!Array.isArray(row.priceHistory)||row.priceHistory.length>120)throw invalid();
      fields.priceHistory=row.priceHistory.map(p=>{if(!validDate(p.date)||!Number.isSafeInteger(p.cents)||p.cents<1||p.cents>maxCents)throw invalid();return {date:p.date,cents:p.cents};});
    }
    return fields;
  });
  const limits = records(budgets, row => {
    if (!Object.hasOwn(spendingCategories, row.id) || !Number.isSafeInteger(row.cents)
        || row.cents < 0 || row.cents > maxCents) throw invalid();
    return { cents: row.cents };
  });
  return { ...(spending.length ? { expenses: spending } : {}), ...(plans.length ? { subscriptions: plans } : {}),
    ...(limits.length ? { spendingBudgets: limits } : {}) };
}

export function mergeSpending(left, right) {
  const merge = (a = [], b = []) => {
    const rows = new Map(a.map(row => [row.id, row]));
    for (const row of b) {
      const previous = rows.get(row.id);
      const newer = previous && (row.updatedAt > previous.updatedAt
        || (row.updatedAt === previous.updatedAt && JSON.stringify(row) > JSON.stringify(previous)));
      if (!previous || (Boolean(row.deleted) !== Boolean(previous.deleted) ? row.deleted : newer)) {
        rows.set(row.id, row);
      }
    }
    return [...rows.values()];
  };
  return readSpending(merge(left.expenses, right.expenses), merge(left.subscriptions, right.subscriptions),
    merge(left.spendingBudgets, right.spendingBudgets));
}

export function saveSpendingRow(ledger, key, row) {
  const rows = ledger[key] ?? [];
  const previous = rows.find(item => item.id === row.id);
  const next = [...rows.filter(item => item.id !== row.id),
    { ...row, updatedAt: Math.max(Date.now(), row.updatedAt ?? 0, (previous?.updatedAt ?? 0) + 1) }];
  return { ...ledger, ...readSpending(key === 'expenses' ? next : ledger.expenses,
    key === 'subscriptions' ? next : ledger.subscriptions, key === 'spendingBudgets' ? next : ledger.spendingBudgets) };
}

// Validate the entire selection before applying one atomic bulk change.
export function recategorizeExpenses(ledger, selected, category) {
  const expected = new Map(selected.map(row => [row.id, row]));
  if (!expected.size) return ledger;
  const active = new Map(activeExpenses(ledger).map(row => [row.id, row]));
  for (const [id, row] of expected) assertUnchanged(active.get(id), row);
  const now = Date.now();
  const rows = ledger.expenses.map(row => expected.has(row.id)
    ? { ...row, category, updatedAt: Math.max(now, row.updatedAt + 1) } : row);
  return { ...ledger, ...readSpending(rows) };
}

export function assertExpenseLinks(ledger) {
  const seen = new Set();
  for (const row of ledger.transactions) {
    if (!row.expenseId) continue;
    if (seen.has(row.expenseId)) throw Error('Bir harcamaya birden fazla birikim hareketi bağlı. Kayıtlar değiştirilmedi.');
    seen.add(row.expenseId);
  }
}

export function activeExpenses(ledger) {
  const linked = new Map(ledger.transactions.filter(row => row.expenseId).map(row => [row.expenseId, row]));
  return (ledger.expenses ?? []).filter(row => !row.deleted
    && (!['savings', 'goal'].includes(row.source) || linked.has(row.id))).map(row => {
    const withdrawal = linked.get(row.id);
    return row.source === 'savings' && withdrawal?.code === 'TRY'
      ? { ...row, cents: Math.round(withdrawal.units / (scale / 100)) } : row;
  });
}

export function assertExpenseRefunds(ledger) {
  if (!ledger.expenses?.some(row => row.refund && row.source === 'savings' && !row.deleted)) return;
  if (activeExpenses(ledger).some(row => row.refund?.cents > row.cents)) {
    throw new Error('Bağlı harcama tutarı iade tutarının altına düşüyor.');
  }
}

export function expenseEntries(rows) {
  return rows.flatMap(row => row.refund
    ? [row, { ...row, date: row.refund.date, cents: -row.refund.cents, isRefund: true }] : [row]);
}

export function saveExpenseFromSavings(ledger, expense, { code, units, goalId }) {
  if (!assets.has(code) || !Number.isSafeInteger(units) || units < 1
      || (code === 'TRY' && units !== expense.cents * (scale / 100))) throw invalid();
  if (ledger.expenses?.some(row => row.id === expense.id)
      || ledger.transactions.some(row => row.id === expense.id) || ledger.deleted?.includes(expense.id)) {
    throw new Error('Bu harcama zaten kaydedilmiş.');
  }
  const entry = { id: expense.id, code, units, mode: 'subtract', at: purposeTime(ledger), note: expense.title,
    expenseId: expense.id, ...(goalId ? { goalId } : {}) };
  assertPurposeTransaction(ledger, entry);
  const transactions = [...ledger.transactions, entry];
  balancesFor(transactions);
  return saveSpendingRow({ ...ledger, transactions }, 'expenses', { ...expense, source: 'savings' });
}

export function deleteExpenseFromSavings(ledger, expense, original) {
  const withdrawal = original ?? ledger.transactions.find(row => row.expenseId === expense.id);
  const current = withdrawal ? changeMovement(ledger, withdrawal, null) : ledger;
  return saveSpendingRow(current, 'expenses', { id: expense.id, source: expense.source, deleted: true });
}

export function editExpenseFromSavings(ledger, expense, withdrawal, units) {
  if (withdrawal.expenseId !== expense.id || withdrawal.mode !== 'subtract'
      || (withdrawal.code === 'TRY' && units !== expense.cents * (scale / 100)
        && !(expense.source === 'goal' && units === withdrawal.units))) throw invalid();
  const saved = saveSpendingRow(ledger, 'expenses', {
    ...expense, updatedAt: (withdrawal.unitsUpdatedAt ?? 0) + 1,
  });
  const updated = changeMovement(saved, withdrawal, units);
  const revision = saved.expenses.find(row => row.id === expense.id).updatedAt;
  return { ...updated, transactions: updated.transactions.map(row => row.id === withdrawal.id
    ? { ...row, unitsUpdatedAt: revision } : row) };
}

export function restoreExpenseFromSavings(ledger, expense, withdrawal, nextId, restoredId) {
  if (!ledger.expenses?.some(row => row.id === expense.id && row.deleted)
      || ledger.expenses.some(row => row.id === restoredId)
      || ledger.transactions.some(row => row.expenseId === expense.id)) {
    throw new Error('Bu harcama artık geri alınamıyor.');
  }
  const restored = restoreMovement(ledger, { ...withdrawal, expenseId: restoredId }, nextId, restoredId);
  // Give the restored pair fresh IDs while retaining both deletion markers.
  return { ...restored, ...readSpending([...ledger.expenses, { ...expense, id: restoredId }]) };
}

function shiftDate(date, months, preferredDay) {
  const [year, month] = date.split('-').map(Number);
  const target = new Date(0);
  target.setUTCFullYear(year, month - 1 + months + 1, 0);
  if (target.getUTCFullYear() > 9999) return null;
  const lastDay = target.getUTCDate();
  target.setUTCDate(Math.min(preferredDay, lastDay));
  return target.toISOString().slice(0, 10);
}

export function expenseInstallments({ cents, date }, count) {
  if (!Number.isInteger(count) || count < 2 || count > 120) {
    throw new Error('Taksit sayısı 2 ile 120 arasında olmalı.');
  }
  if (!Number.isSafeInteger(cents) || cents < count || cents > maxCents || !validDate(date)) {
    throw new Error('Tutarı ve ilk taksit tarihini kontrol et. Her taksit en az 1 kuruş olmalı.');
  }
  const billingDay = Number(date.slice(-2));
  const amount = Math.floor(cents / count);
  const remainder = cents % count;
  return Array.from({ length: count }, (_, index) => {
    const due = shiftDate(date, index, billingDay);
    if (!due) throw new Error('Son taksit desteklenen tarih aralığının dışında.');
    return { cents: amount + (index < remainder ? 1 : 0), date: due, installment: { number: index + 1, count } };
  });
}

export function addExpenseInstallments(ledger, rows) {
  const existing = ledger.expenses ?? [];
  const known = new Set(existing.map(row => row.id));
  if (rows.some(row => known.has(row.id))) throw new Error('Bu taksitler zaten kaydedilmiş.');
  const updatedAt = Date.now();
  return { ...ledger, ...readSpending([...existing, ...rows.map(row => ({ ...row, updatedAt }))]) };
}

export function undoExpenseInstallments(ledger, added) {
  const expected = new Map(added.map(row => [row.id, JSON.stringify(row)]));
  const expenses = ledger.expenses ?? [];
  if (expenses.filter(row => expected.get(row.id) === JSON.stringify(row)).length !== added.length) {
    throw new Error('Taksitlerden biri değişmiş. Plan geri alınamadı.');
  }
  const now = Date.now();
  return { ...ledger, ...readSpending(expenses.map(row => expected.has(row.id)
    ? { id: row.id, updatedAt: Math.max(now, row.updatedAt + 1), deleted: true } : row)) };
}

// Monthly and yearly plans have at most one charge per calendar month.
// A deleted payment is an intentional exception, including after offline sync.
function recordedPeriods(expenses) {
  return new Set(expenses.filter(row => row.source === 'subscription')
    .map(row => row.id.slice(0, 36) + '@' + row.occurrence.slice(0, 7)));
}

function* billingDates(plan) {
  const step = plan.interval === 'yearly' ? 12 : 1;
  const day = Number(plan.firstDue.slice(-2));
  for (let i = 0; !plan.installments || i < plan.installments; i++) {
    const date = shiftDate(plan.firstDue, i * step, day);
    if (!date) return;
    yield date;
  }
}

// Separate plans can represent separate accounts. Never discard a match implicitly.
function subscriptionName(title) {
  return title.normalize('NFKC').toLowerCase().replaceAll('ı', 'i').replaceAll('i\u0307', 'i').trim().replace(/\s+/g, ' ');
}

export function subscriptionConflict(ledger, candidate, today = dayInIstanbul()) {
  const name = subscriptionName(candidate.title);
  const same = row => !row.deleted && row.cents === candidate.cents && subscriptionName(row.title) === name;
  const plans = ledger.subscriptions ?? [];
  const conflict = plans.find(p => p.id !== candidate.id && same(p) && (
    p.firstDue === candidate.firstDue ||
    (p.interval === candidate.interval && !p.installments && !candidate.installments)
  ));
  if (conflict) return conflict;
  // Include retained history from cancelled plans and manually entered expenses.
  const dates = new Set();
  for (const date of billingDates(candidate)) {
    if (date > today) break;
    dates.add(date);
  }
  return ledger.expenses?.find(e => !e.id.startsWith(candidate.id + '@') && dates.has(e.date) && same(e));
}

export function duplicatePlan(ledger, plan) {
  if (plan.deleted) return;
  const name = subscriptionName(plan.title);
  return ledger.subscriptions?.find(other => !other.deleted && other.id !== plan.id &&
    other.cents === plan.cents && subscriptionName(other.title) === name &&
    other.interval === plan.interval && other.installments === plan.installments &&
    (other.firstDue === plan.firstDue || (!plan.installments &&
      other.firstDue.slice(plan.interval === 'yearly' ? 5 : 8) === plan.firstDue.slice(plan.interval === 'yearly' ? 5 : 8))));
}

export function matchingPayments(ledger, keep, drop) {
  const payments = (ledger.expenses ?? []).filter(e => !e.deleted && e.source === 'subscription' && !e.refund);
  const key = e => JSON.stringify([e.occurrence, e.date, e.cents, subscriptionName(e.title), e.category, e.paymentMethod]);
  const retained = new Set(payments.filter(e => e.id.startsWith(keep.id + '@')).map(key));
  return payments.filter(e => e.id.startsWith(drop.id + '@') && retained.has(key(e)));
}

export function removeDuplicatePlan(ledger, keep, drop, shown) {
  for (const plan of [keep, drop]) assertUnchanged(ledger.subscriptions?.find(p => p.id === plan.id), plan);
  const matches = matchingPayments(ledger, keep, drop);
  if (!duplicatePlan({subscriptions: [keep, drop]}, drop) || matches.length !== shown.length ||
      matches.some((e, i) => e.id !== shown[i].id || e.updatedAt !== shown[i].updatedAt)) {
    throw new Error('Abonelikler değişti. Kayıtları yeniden kontrol et.');
  }
  const ids = new Set(matches.map(e => e.id));
  const expenses = (ledger.expenses ?? []).map(e => ids.has(e.id)
    ? { ...e, deleted: true, updatedAt: Math.max(Date.now(), e.updatedAt + 1) } : e);
  return saveSpendingRow({ ...ledger, expenses }, 'subscriptions', {
    id: drop.id, deleted: true, title: drop.title, cents: drop.cents,
  });
}

export function recordDueSubscriptions(ledger, today = dayInIstanbul()) {
  const plans = ledger.subscriptions?.filter(plan => !plan.deleted && plan.firstDue <= today);
  if (!plans?.length) return ledger;
  const expenses = ledger.expenses ?? [];
  const recorded = recordedPeriods(expenses);
  const added = [];
  for (const plan of plans) {
    for (const date of billingDates(plan)) {
      if (date > today) break;
      if (recorded.has(plan.id + '@' + date.slice(0, 7))) continue;
      // A price change stores the old amount on the day the new price took effect.
      const prior = plan.priceHistory?.find(change => change.date > date);
      added.push({
        id: plan.id + '@' + date, source: 'subscription', occurrence: date,
        date, title: plan.title, cents: prior?.cents ?? plan.cents, category: 'subscription',
        updatedAt: plan.updatedAt,
      });
    }
  }
  if (!added.length) return ledger;
  return { ...ledger, ...readSpending([...expenses, ...added]) };
}

export function nextSubscriptionDue(plan, expenses = []) {
  const recorded = recordedPeriods(expenses);
  for (const date of billingDates(plan)) {
    if (!recorded.has(plan.id + '@' + date.slice(0, 7))) return date;
  }
  return null;
}

export function recordSubscriptionPayment(ledger, id, due, today = dayInIstanbul(), shown) {
  const plan = ledger.subscriptions?.find(row => row.id === id && !row.deleted);
  if (!due || !plan || due !== nextSubscriptionDue(plan, ledger.expenses?.filter(row => !row.deleted))) throw new Error('Bu ödeme değişti. Listeyi tekrar kontrol et.');
  if (shown) assertUnchanged(plan, shown);
  const baseId = id + '@' + due;
  const existing = new Set((ledger.expenses ?? []).map(row => row.id));
  // Keep deleted payments so offline copies cannot revive them. Devices correcting
  // the same payment choose the same replacement ID and merge into one expense.
  let paymentId = baseId;
  for (let attempt = 1; existing.has(paymentId); attempt++) paymentId = baseId + '@' + attempt;
  return saveSpendingRow(ledger, 'expenses', {
    id: paymentId, source: 'subscription', occurrence: due,
    title: plan.title, cents: plan.cents, date: today, category: 'subscription',
  });
}

export function upcomingSubscriptionTotal(plans, expenses, today = dayInIstanbul()) {
  const end = new Date(Date.parse(today + 'T00:00:00Z') + 29 * 86_400_000).toISOString().slice(0, 10);
  const monthIndex = date => Number(date.slice(0, 4)) * 12 + Number(date.slice(5, 7));
  const recorded = recordedPeriods(expenses);
  let total = 0;
  for (const plan of plans) {
    if (plan.deleted) continue;
    const step = plan.interval === 'yearly' ? 12 : 1;
    const billingDay = Number(plan.firstDue.slice(-2));
    const start = Math.max(0, Math.floor((monthIndex(today) - monthIndex(plan.firstDue)) / step) * step);
    for (let offset = start; ; offset += step) {
      const date = shiftDate(plan.firstDue, offset, billingDay);
      if (!date || date > end || (plan.installments&&offset>=plan.installments)) break;
      if (date >= today && !recorded.has(plan.id + '@' + date.slice(0, 7))) total += plan.cents;
    }
  }
  return total;
}

export function spendingSummary(rows, today = dayInIstanbul()) {
  const month = today.slice(0, 7);
  const previousDate = shiftDate(today, -1, Number(today.slice(-2)));
  const previous = previousDate.slice(0, 7);
  const categories = Object.keys(spendingCategories).map(key => ({ key, current: 0, previous: 0 }));
  const lookup = new Map(categories.map(row => [row.key, row]));
  for (const row of rows) {
    const category = lookup.get(row.category);
    if (row.date.startsWith(month) && row.date <= today) category.current += row.cents;
    if (row.date.startsWith(previous) && row.date <= previousDate) category.previous += row.cents;
  }
  const total = categories.reduce((sum, row) => sum + row.current, 0);
  const previousTotal = categories.reduce((sum, row) => sum + row.previous, 0);
  return { total, previousTotal, previousDate, categories: categories
    .filter(row => row.current || row.previous).map(row => ({ ...row, change: row.current - row.previous }))
    .sort((a, b) => b.current - a.current || b.previous - a.previous) };
}

// Calendar-year comparison uses the same elapsed dates; leap days clamp to February's end.
export function spendingYear(rows, today = dayInIstanbul()) {
  const year = today.slice(0, 4);
  const previousEnd = shiftDate(today, -12, Number(today.slice(-2)));
  const previousYear = previousEnd.slice(0, 4);
  const months = Array.from({length: 12}, (_, i) => ({month: String(i+1).padStart(2,'0'), current: 0, previous: 0}));
  for (const row of rows) {
    const month = months[Number(row.date.slice(5,7))-1];
    if (!month) continue;
    if (row.date.startsWith(year) && row.date <= today) month.current += row.cents;
    if (row.date.startsWith(previousYear) && row.date <= previousEnd) month.previous += row.cents;
  }
  return {year, previousYear, months, total: months.reduce((a,m)=>a+m.current,0),
    previousTotal: months.reduce((a,m)=>a+m.previous,0)};
}

// Display-only calendar; actual refunds retain negative amounts and plans never count as expenses.
export function spendingCalendar(rows, plans, expenses, month, today = dayInIstanbul()) {
  const events = rows.filter(row => row.date.startsWith(month)).map(row => ({
    date: row.date, title: row.title || spendingCategories[row.category], cents: row.cents,
    kind: row.isRefund ? 'refund' : row.installment && row.date > today ? 'due' : 'expense',
    ...(row.installment && !row.isRefund ? { installment: row.installment } : {}),
  }));
  const recorded = recordedPeriods(expenses);
  const monthIndex = date => Number(date.slice(0,4))*12 + Number(date.slice(5,7));
  for (const plan of plans) {
    if (plan.deleted) continue;
    const offset = monthIndex(month) - monthIndex(plan.firstDue);
    const step = plan.interval === 'yearly' ? 12 : 1;
    if (offset < 0 || offset % step || (plan.installments&&offset>=plan.installments)) continue;
    const due = shiftDate(plan.firstDue, offset, Number(plan.firstDue.slice(-2)));
    if (due && !recorded.has(plan.id + '@' + month)) events.push({date:due,title:plan.title,cents:plan.cents,kind:'due',id:plan.id});
  }
  return events.sort((a,b)=>a.date.localeCompare(b.date)||a.kind.localeCompare(b.kind)||a.title.localeCompare(b.title,'tr'));
}

// A payment belongs to its billing date here, even if recorded early or late.
// The expense calendar continues to use the actual transaction date.
export function subscriptionMonth(plans, expenses, month) {
  const pending = spendingCalendar([], plans, expenses, month);
  const paid = expenses.filter(row => !row.deleted && row.source === 'subscription'
    && row.occurrence.startsWith(month)).map(row => ({
      id: row.id, date: row.occurrence, title: row.title, cents: row.cents, kind: 'paid',
    }));
  const remaining = pending.reduce((sum, event) => sum + event.cents, 0);
  return {
    remaining,
    total: paid.reduce((sum, event) => sum + event.cents, 0),
    events: [...pending, ...paid].sort((a, b) => a.date.localeCompare(b.date)),
  };
}
