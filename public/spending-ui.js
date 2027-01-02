import { extraLogos } from './extra-logos.js';
import { setupPager } from './pagination.js';
import { serviceKey } from './services.js';
import { assertUnchanged, assets, dayInIstanbul, parseUnits, scale, scaleFor, validDate } from './model.js';
import { setupAllocation } from './allocation.js';
import { setupSpendingCsv } from './spending-csv.js';
import { generatedId } from './movements-csv.js';
import { formatAmount } from './money-input.js';
import { recategorizeExpenses, addExpenseInstallments, expenseInstallments, undoExpenseInstallments, activeExpenses, deleteExpenseFromSavings, editExpenseFromSavings, expenseEntries,
  restoreExpenseFromSavings, saveExpenseFromSavings, saveSpendingRow,
  duplicatePlan, matchingPayments, removeDuplicatePlan, subscriptionConflict,
  paymentMethods, spendingCategories, spendingSummary, spendingYear, spendingCalendar, subscriptionMonth } from './spending-model.js';

import { suggestedCategory, duplicateExpenses, expenseDuplicateGroups, spendingInsights, subscriptionPaymentHistory } from './insights.js';

const money = new Intl.NumberFormat('tr-TR', { style: 'currency', currency: 'TRY' });
const unitsFormat = new Intl.NumberFormat('tr-TR', { maximumFractionDigits: 8 });
const dateFormat = new Intl.DateTimeFormat('tr-TR', { dateStyle: 'medium', timeZone: 'UTC' });
const monthFormat = new Intl.DateTimeFormat('tr-TR', { month: 'long', year: 'numeric', timeZone: 'UTC' });
const dateText = date => dateFormat.format(new Date(date + 'T00:00:00Z'));
const select = id => document.getElementById(id);
const categoryColors = {
  groceries: '#5086ae', dining: '#bc8556', home: '#5c9381', transport: '#776ca4',
  shopping: '#b97996', health: '#68a4ad', education: '#8660b6', leisure: '#a38648', petshop: '#ce754b', subscription: '#546c9b', other: '#85919d',
};

function element(tag, text, className) {
  const node = document.createElement(tag);
  if (text) node.textContent = text;
  if (className) node.className = className;
  return node;
}

function serviceLogo(title) {
  const key = serviceKey(title);
  const logo = element('span', '', 'service-logo');
  logo.setAttribute('aria-hidden', 'true');
  const fallback = () => { logo.textContent = Array.from(title.trim())[0]?.toLocaleUpperCase('tr') || '?'; };
  if (!key) fallback();
  else if (Object.hasOwn(extraLogos, key)) {
    const [hex, shape] = extraLogos[key];
    const ns = 'http://www.w3.org/2000/svg';
    const svg = document.createElementNS(ns, 'svg');
    svg.setAttribute('viewBox', '-4 -4 32 32');
    const path = document.createElementNS(ns, 'path');
    path.setAttribute('d', shape);
    path.setAttribute('fill', '#' + hex);
    const [r, g, b] = hex.match(/../g).map(channel => parseInt(channel, 16));
    if (r * .299 + g * .587 + b * .114 > 185) svg.classList.add('bright-logo');
    svg.append(path);
    logo.append(svg);
  } else {
    const img = element('img');
    img.alt = '';
    img.addEventListener('error', fallback, { once: true });
    img.src = new URL('./icons/services/' + key + '.png', import.meta.url).href;
    logo.append(img);
  }
  return logo;
}

function button(text, onClick, className = 'quiet') {
  const node = element('button', text, className);
  node.type = 'button';
  node.addEventListener('click', onClick);
  return node;
}

export function spendingCents(value) {
  const units = parseUnits(value, { groupThousands: true });
  return units && units % (scale / 100) === 0 ? units / (scale / 100) : null;
}

export function setupSpendingUI({ state, funds, scope, changeLedger, say, masked, showSavings, closeSavings }) {
  const root = document.documentElement;
  const workspace = document.querySelector('main');
  const switchButton = select('area-switch');
  const switchLabel = switchButton.querySelector('span');
  const reducedMotion = matchMedia('(prefers-reduced-motion: reduce)');
  const editor = select('spending-editor');
  const form = select('spending-form');
  const category = select('spending-category');
  const month = select('spending-month');
  const categoryFilter = select('spending-filter-category');
  const search = select('spending-search');
  const submit = form.querySelector('[type="submit"]');
  const remove = select('spending-delete');
  const name = select('spending-title');
  const date = select('spending-date');
  const amount = select('spending-amount');
  const interval = select('spending-interval');
  const refund = select('spending-refund');
  const refundAmount = select('spending-refund-amount');
  const refundDate = select('spending-refund-date');
  const savings = select('spending-savings');
  const savingsSource = select('spending-savings-source');
  const savingsAsset = select('spending-savings-asset');
  const savingsUnits = select('spending-savings-units');
  const budgetDialog = select('spending-budget-dialog');
  const budgetForm = select('spending-budget-form');
  const budgetCategory = select('spending-budget-category');
  const budgetAmount = select('spending-budget-amount');
  const budgetRemove = select('spending-budget-remove');
  const budgetSubmit = budgetForm.querySelector('[type="submit"]');
  const paintDistribution = setupAllocation('spending-distribution', categoryColors);
  const panels = [...document.querySelectorAll('[data-spending-page]')];
  const tabs = [...document.querySelectorAll('[data-spending-tab]')];
  let active = false;
  let section = 'overview';
  let edit;
  let areaTransition;
  let entrance;
  let budgetAccount;
  const method=select('payment-method'), installments=select('installments');
  const expensePlan = select('expense-installments');
  const expenseCount = select('expense-installment-count');
  const expensePreview = select('expense-installment-preview');
  let lastTemplate, shownExpenses=[], statsLedger, statsDate, cachedStats;
  let categoryEdited=false;
  method.append(...Object.entries(paymentMethods).map(([k,v])=>new Option(v,k)));
  select('bulk-category').replaceChildren(...Object.entries(spendingCategories).map(([key, label]) => new Option(label, key)));
  category.addEventListener('change',()=>{categoryEdited=true;});
  function previewService() {
    const preview = select('service-preview');
    preview.hidden = edit?.key !== 'subscriptions' || !name.value.trim();
    preview.replaceChildren(...(preview.hidden ? [] : [serviceLogo(name.value)]));
  }
  const renewal = select('subscription-renewal');
  const recurring = select('renew-recurring');
  let once = false;
  function setRenewal(single) {
    once = single;
    recurring.setAttribute('aria-pressed', String(!once));
    select('renew-once').setAttribute('aria-pressed', String(once));
    updateInstallments();
  }
  recurring.addEventListener('click', () => setRenewal(false));
  select('renew-once').addEventListener('click', () => setRenewal(true));

  function updateInstallments() {
    const yearly = interval.value === 'yearly';
    renewal.hidden = interval.disabled;
    select('installment-field').hidden = installments.disabled = renewal.hidden || yearly || once;
    if (interval.disabled) return;
    recurring.textContent = yearly ? 'Her yıl yenilensin' : 'Her ay yenilensin';
    select('spending-date-label').textContent = once ? 'Ödeme tarihi' : 'İlk ödeme tarihi';
    const note = once ? 'Ödeme yalnızca seçtiğin tarihte kaydedilir. Bu seçim hizmetteki aboneliğini iptal etmez.'
      : yearly ? 'Tutar her yıl ödeme tarihinde tek kalemde harcamalara eklenir.'
      : 'İlk ödeme tarihinden itibaren her ay ödeme gününde harcama otomatik kaydedilir.';
    select('subscription-auto-note').textContent = once ? note : note + ' Dirav para çekmez.';
  }
  interval.addEventListener('change', updateInstallments);
  name.addEventListener('input', previewService);
  name.addEventListener('input',()=>{
    if(edit?.row||edit?.key!=='expenses'||categoryEdited)return;
    const suggestion=suggestedCategory(activeExpenses(state()),name.value);
    if(suggestion)category.value=suggestion;
  });
  select('expense-template').addEventListener('click',()=>{
    if(!lastTemplate||edit?.row)return;
    categoryEdited=true;
    name.value=lastTemplate.title;amount.value=String(lastTemplate.cents/100).replace('.',',');category.value=lastTemplate.category;method.value=lastTemplate.paymentMethod??'';
    updateExpensePlan();
  });
  select('duplicates-show').addEventListener('click',()=>{
    const groups=expenseDuplicateGroups(state());
    select('duplicate-rows').replaceChildren(...groups.flatMap(group=>group.map(row=>{
      const item=element('li','','spending-row');
      item.append(element('span',row.date+' · '+(masked()?'••••':row.title+' · '+format(row.cents))),button('İncele',()=>openEditor('expenses',row)));
      return item;
    })));
    select('duplicate-note').textContent=groups.length?groups.length+' olası mükerrer grup. Kendiliğinden silinmez.':'Olası mükerrer yok.';
  });
  select('bulk-category-apply').addEventListener('click',async()=>{
    const rows=shownExpenses.filter(r=>!r.isRefund&&r.category!==select('bulk-category').value);
    if(!rows.length||!confirm(rows.length+' kaydın kategorisi değiştirilsin mi?'))return;
    const account=scope(),nextCategory=select('bulk-category').value;
    try {
      await changeLedger(current=>recategorizeExpenses(current,rows,nextCategory),account);
      if(scope()===account)say('Kategoriler güncellendi.');
    } catch(e) { if(scope()===account)say(e.message); }
  });
  const entriesPager = setupPager('spending-pages', 'spending-list', render);
  const calendarPager = setupPager('spending-calendar-pages', 'spending-calendar-rows', render);
  const calendarMonth = select('spending-calendar-month');
  calendarMonth.addEventListener('click', () => {
    try { calendarMonth.showPicker?.(); } catch { /* Native control remains available. */ }
  });
  let displayedMonth = dayInIstanbul().slice(0,7);
  calendarMonth.value = displayedMonth;
  calendarMonth.addEventListener('change', () => { selectedDay = undefined; calendarPager.reset(); render(); });
  const csv = setupSpendingCsv({ state, scope, changeLedger, say, masked });

  for (const field of [category, categoryFilter, budgetCategory, select('linked-spending-category')]) {
    field.replaceChildren(...Object.entries(spendingCategories).map(([key, label]) => new Option(label, key)));
  }
  categoryFilter.prepend(new Option('Tüm kategoriler', ''));
  categoryFilter.value = '';

  function format(cents) { return masked() ? '••••' : money.format(cents / 100); }

  function show(sectionName) {
    section = sectionName;
    select('entry-add').hidden = section !== 'entries';
    select('spending-today').hidden = section === 'entries';
    if (section === 'entries') selectPanel('view', 'entry-list');
    for (const panel of panels) panel.hidden = !active || panel.dataset.spendingPage !== section;
    for (const tab of tabs) tab.setAttribute('aria-pressed', String(tab.dataset.spendingTab === section));
    if (active) render();
    window.scrollTo(0, 0);
  }

  function syncArea() {
    active = location.hash === '#harcamalar';
    root.dataset.area = active ? 'spending' : 'savings';
    select('spending-tabs').hidden = select('spending-heading').hidden = !active;
    select('savings-tabs').hidden = select('savings-heading').hidden = active;
    switchLabel.textContent = active ? 'Birikimlerim' : 'Harcamalarım';
    switchButton.setAttribute('aria-label', active ? 'Birikimlerim’e geç' : 'Harcamalarım’a geç');
    document.title = active ? 'Dirav — Harcamalarım' : 'Dirav — Birikimlerim';
    if (active) {
      closeSavings();
      for (const page of document.querySelectorAll('[data-page]')) page.hidden = true;
    } else {
      if (editor.open) editor.close();
      if (budgetDialog.open) budgetDialog.close();
      csv.close();
      showSavings();
    }
    show(section);
  }

  function rememberArea() {
    try { localStorage.setItem('dirav-area', location.hash === '#harcamalar' ? 'spending' : 'savings'); } catch {}
  }
  rememberArea();

  function transitionArea() {
    rememberArea();
    areaTransition?.skipTransition();
    entrance?.cancel();
    const spending = location.hash === '#harcamalar';
    if (spending === active || reducedMotion.matches || document.hidden) {
      syncArea();
      return;
    }
    if (!document.startViewTransition) {
      syncArea();
      entrance = workspace.animate?.([
        { opacity: .25, transform: `translateX(${spending ? 12 : -12}px)` },
        { opacity: 1, transform: 'none' },
      ], { duration: 180, easing: 'ease-out' });
      return;
    }
    root.dataset.areaTransition = spending ? 'forward' : 'back';
    const transition = document.startViewTransition(syncArea);
    // Rapid navigation can cancel the animation before it becomes ready.
    transition.ready.catch(() => {});
    areaTransition = transition;
    function cleanup() {
      if (areaTransition !== transition) return;
      delete root.dataset.areaTransition;
      areaTransition = undefined;
    }
    transition.finished.then(cleanup, cleanup);
  }

  switchButton.addEventListener('click', () => {
    const url = new URL(location.href);
    url.hash = url.hash === '#harcamalar' ? '' : 'harcamalar';
    history.pushState(null, '', url);
    transitionArea();
  });
  window.addEventListener('hashchange', transitionArea);
  for (const tab of tabs) tab.addEventListener('click', () => show(tab.dataset.spendingTab));

  function availableSavings(id) {
    const { free, pockets } = funds();
    return id ? pockets.get(id) : free;
  }

  function showSavingsAmount() {
    const code = savingsAsset.value;
    const units = availableSavings(savingsSource.value)?.get(code) ?? 0;
    select('spending-savings-units-field').hidden = savingsUnits.disabled = code === 'TRY' || !code;
    select('spending-savings-available').textContent = code
      ? (masked() ? 'Kullanılabilir miktar gizli.'
        : 'Kullanılabilir: ' + unitsFormat.format(units / scaleFor(code)) + ' ' + assets.get(code).unit)
        + (code === 'TRY' ? ' · Harcama tutarı düşülür.' : '') : 'Bu kaynakta harcanabilir varlık yok.';
  }

  function showSavingsAssets() {
    const held = availableSavings(savingsSource.value) ?? new Map();
    const previous = savingsAsset.value;
    savingsAsset.replaceChildren(...[...held].filter(([, units]) => units > 0)
      .map(([code]) => new Option(assets.get(code).name, code)));
    if (held.get(previous) > 0) savingsAsset.value = previous;
    savingsUnits.value = '';
    showSavingsAmount();
  }
  savingsSource.addEventListener('change', showSavingsAssets);
  savingsAsset.addEventListener('change', () => { savingsUnits.value = ''; showSavingsAmount(); });

  function updateExpensePlan() {
    const enabled = edit?.key === 'expenses' && !edit.row && expensePlan.open;
    expenseCount.disabled = !enabled;
    expenseCount.required = enabled;
    if (!enabled) {
      if (edit?.key === 'expenses' && !edit.row) {
        date.max = dayInIstanbul();
        select('spending-date-label').textContent = 'Harcama tarihi';
      }
      return;
    }
    date.max = '9999-12-31';
    select('spending-date-label').textContent = 'İlk taksit tarihi';
    expensePreview.textContent = 'Toplam tutar aylara bölünür.';
    if (!expenseCount.value || !date.value || !spendingCents(amount.value)) return;
    try {
      const rows = expenseInstallments({ cents: spendingCents(amount.value), date: date.value }, Number(expenseCount.value));
      const first = rows[0], last = rows.at(-1);
      const range = first.cents === last.cents ? format(first.cents)
        : format(last.cents) + '–' + format(first.cents);
      expensePreview.textContent = rows.length + ' ay · Aylık ' + range + ' · Son taksit ' + dateText(last.date);
    } catch (failure) {
      expensePreview.textContent = failure.message;
    }
  }

  expensePlan.addEventListener('toggle', updateExpensePlan);
  for (const input of [expenseCount, date, amount]) input.addEventListener('input', updateExpensePlan);

  const mergeButton = select('merge-subscription');
  mergeButton.addEventListener('click', async () => {
    const { row, account } = edit;
    const other = duplicatePlan(state(), row);
    if (!other || submit.disabled) return;
    const [keep, drop] = row.firstDue < other.firstDue ? [row, other] : [other, row];
    const matches = matchingPayments(state(), keep, drop);
    const sum = matches.reduce((total, item) => total + item.cents, 0);
    const message = keep.title + ' · ' + format(keep.cents) + '\n' +
      dateText(keep.firstDue) + ' başlangıçlı plan kalacak. ' + dateText(drop.firstDue) +
      ' başlangıçlı diğer plan iptal edilecek.\n' +
      matches.length + ' çift ödeme (' + format(sum) + ') silinecek. Diğer harcamalar korunacak. Devam edilsin mi?';
    if (!confirm(message)) return;
    submit.disabled = remove.disabled = mergeButton.disabled = true;
    try {
      await changeLedger(current => removeDuplicatePlan(current, keep, drop, matches), account);
      if (scope() === account) {
        editor.close();
        say('Yinelenen abonelik kaldırıldı.');
      }
    } catch (failure) {
      if (scope() === account) error(failure.message);
    } finally {
      submit.disabled = remove.disabled = mergeButton.disabled = false;
    }
  });

  function openEditor(key, row) {
    const subscription = key === 'subscriptions';
    const withdrawal = key === 'expenses' && row
      ? state().transactions.find(entry => entry.expenseId === row.id) : undefined;
    edit = { key, row, withdrawal, account: scope() };
    mergeButton.hidden = !subscription || !row || !duplicatePlan(state(), row);
    categoryEdited=false;
    method.value=row?.paymentMethod??'';
    select('payment-method-field').hidden=subscription;method.disabled=subscription;
    installments.value = row?.installments > 1 ? row.installments : '';
    expensePlan.hidden = subscription || Boolean(row);
    expensePlan.open = false;
    expenseCount.value = '';
    updateExpensePlan();
    const history=select('subscription-history');history.hidden=!subscription||!row;history.open=false;
    select('subscription-history-rows').replaceChildren(...(subscription&&row?[
      ...(row.priceHistory??[]).map(p=>element('li',p.date+' · Önceki tutar '+format(p.cents),'spending-row')),
      ...subscriptionPaymentHistory(state(),row).map(r=>element('li',r.occurrence+' · Ödenen '+format(r.cents),'spending-row'))
    ]:[]));
    select('spending-editor-title').textContent = row
      ? subscription ? 'Aboneliği düzenle' : 'Harcamayı düzenle'
      : subscription ? 'Abonelik ekle' : 'Harcama ekle';
    select('spending-title-label').textContent = subscription ? 'Abonelik adı' : 'Açıklama (isteğe bağlı)';
    select('spending-date-label').textContent = subscription ? 'İlk ödeme tarihi' : 'Harcama tarihi';
    select('spending-category-field').hidden = category.disabled = subscription;
    select('spending-interval-field').hidden = interval.disabled = !subscription;
    select('subscription-auto-note').hidden = !subscription;
    name.required = subscription;
    name.value = row?.title ?? '';
    amount.value = row ? String(row.cents / 100).replace('.', ',') : '';
    select('spending-savings-note').hidden = !withdrawal;
    date.value = row?.firstDue ?? row?.date ?? dayInIstanbul();
    date.max = subscription || row?.installment ? '9999-12-31' : dayInIstanbul();
    refund.hidden = refundAmount.disabled = refundDate.disabled = subscription || !row;
    refund.open = Boolean(row?.refund);
    refundAmount.value = row?.refund ? String(row.refund.cents / 100).replace('.', ',') : '';
    refundDate.value = row?.refund?.date ?? dayInIstanbul();
    refundDate.max = dayInIstanbul();
    const lastManual = activeExpenses(state()).reduce((latest, expense) =>
      !expense.source && (!latest || expense.updatedAt > latest.updatedAt) ? expense : latest, null);
    category.value = row?.category ?? lastManual?.category ?? 'groceries';
    lastTemplate=lastManual;select('expense-template').hidden=subscription||Boolean(row)||!lastTemplate;
    interval.value = row?.interval ?? 'monthly';
    setRenewal(row?.installments === 1);
    previewService();
    savings.open = Boolean(withdrawal);
    const sources = [{ id: '', name: 'Serbest birikim' }, ...(state().purposeGoals ?? []).filter(goal => goal.closedAt === undefined)];
    savingsSource.disabled = savingsAsset.disabled = Boolean(withdrawal);
    if (withdrawal) {
      const source = withdrawal.goalId
        ? state().purposeGoals?.find(goal => goal.id === withdrawal.goalId)?.name ?? 'Birikim hedefi' : 'Serbest birikim';
      savingsSource.replaceChildren(new Option(source, withdrawal.goalId ?? ''));
      savingsAsset.replaceChildren(new Option(assets.get(withdrawal.code).name, withdrawal.code));
      savingsUnits.value = formatAmount(withdrawal.units, String(scaleFor(withdrawal.code)).length - 1);
      select('spending-savings-units-field').hidden = savingsUnits.disabled = withdrawal.code === 'TRY';
      select('spending-savings-available').textContent = withdrawal.code === 'TRY'
        ? 'Harcama tutarını değiştirirsen birikim hareketi de güncellenir.'
        : 'Varlık miktarını değiştirirsen birikim hareketi de güncellenir.';
    } else {
      savingsSource.replaceChildren(...sources.filter(source => [...(availableSavings(source.id)?.values() ?? [])].some(units => units > 0))
        .map(source => new Option(source.name, source.id)));
    }
    savings.hidden = !withdrawal && (subscription || Boolean(row) || !savingsSource.options.length);
    if (!savings.hidden && !withdrawal) showSavingsAssets();
    remove.hidden = !row;
    error('');
    editor.showModal();
    form.querySelector('.editor-fields').scrollTop = 0;
  }

  function error(message) {
    const note = select('spending-error');
    note.textContent = message;
    note.hidden = !message;
  }

  for (const control of document.querySelectorAll('[data-new-spending]')) {
    control.addEventListener('click', () => openEditor(control.dataset.newSpending));
  }

  async function saveEditor(deleted = false) {
    if (submit.disabled || !edit) return;
    const { key, row, account, withdrawal } = edit;
    const subscription = key === 'subscriptions';
    const id = row?.id ?? crypto.randomUUID();
    let next;
    let fromSavings;
    const createPlan = !subscription && !row && expensePlan.open;
    if (deleted) {
      next = { id, deleted: true, ...(subscription?{title:row.title,cents:row.cents}:{}), ...(row.source ? { source: row.source } : {}),
        ...(row.occurrence ? { occurrence: row.occurrence } : {}) };
    } else {
      const cents = spendingCents(amount.value);
      const title = name.value.trim();
      if (!cents) { error('En fazla iki ondalıklı geçerli bir tutar gir.'); amount.focus(); return; }
      if (!validDate(date.value) || (!subscription && !createPlan && !row?.installment && date.value > dayInIstanbul())) {
        error('Geçerli bir tarih gir.'); date.focus(); return;
      }
      if (subscription && !title) { error('Abonelik adını gir.'); name.focus(); return; }
      next = { id, title, cents, ...(subscription
        ? { interval: interval.value, firstDue: date.value }
        : { date: date.value, category: category.value, ...(row?.source ? { source: row.source } : {}),
          ...(row?.occurrence ? { occurrence: row.occurrence } : {}) }) };
      if(!subscription&&method.value)next.paymentMethod=method.value;
      if (row?.installment) next.installment = row.installment;
      if(subscription){
        if (once) next.installments = 1;
        else if (!installments.disabled && installments.value) {
          const count = Number(installments.value);
          if (!Number.isInteger(count) || count < 2 || count > 120) {
            error('Taksit sayısı 2–120 arasında olmalı.');
            return;
          }
          next.installments = count;
        }
        const existingHistory=row?.priceHistory??[];
        if(row&&row.cents!==cents)next.priceHistory=[...existingHistory,{date:dayInIstanbul(),cents:row.cents}].slice(-120);
        else if(existingHistory.length)next.priceHistory=existingHistory;
      }
      if (!refund.hidden && refundAmount.value.trim()) {
        const refunded = spendingCents(refundAmount.value);
        if (!refunded || refunded > cents) {
          refund.open = true;
          error('İade tutarı geçerli olmalı ve harcamayı aşmamalı.');
          refundAmount.focus();
          return;
        }
        if (!validDate(refundDate.value) || refundDate.value < date.value || refundDate.value > dayInIstanbul()) {
          refund.open = true;
          error('İade tarihi, harcama tarihi ile bugün arasında olmalı.');
          refundDate.focus();
          return;
        }
        next.refund = { cents: refunded, date: refundDate.value };
      }
      if (createPlan && !savings.hidden && savings.open) {
        error('Taksitli harcama için birikimden düşme seçeneğini kapat.');
        return;
      }
      if (withdrawal || (!savings.hidden && savings.open)) {
        const code = savingsAsset.value;
        const units = code === 'TRY'
          ? withdrawal && row.source === 'goal' && row.cents === cents ? withdrawal.units : cents * (scale / 100)
          : parseUnits(savingsUnits.value, { code });
        if (!code || !units) { error('Birikimden düşülecek varlığı ve miktarı gir.'); return; }
        fromSavings = { code, units, goalId: savingsSource.value };
      }
    }
    let planned;
    if (createPlan) {
      try {
        planned = expenseInstallments(next, Number(expenseCount.value)).map((payment, index) => ({
          ...next, ...payment, id: index === 0 ? id : crypto.randomUUID(),
        }));
      } catch (failure) {
        error(failure.message);
        expenseCount.focus();
        return;
      }
    }
    const checkPlan = subscription && !deleted && (!row || row.firstDue !== next.firstDue ||
      row.interval !== next.interval || row.installments !== next.installments || row.title !== next.title || row.cents !== next.cents);
    const conflict = checkPlan && subscriptionConflict(state(), next);
    if (conflict) {
      const warning = conflict.title + ' · ' + format(conflict.cents) + ' · ' + dateText(conflict.firstDue ?? conflict.date) +
        ' için kayıt var. Aynı ödemeyi iki kez sayabilirsin. Ayrı bir abonelik olarak kaydetmek istiyor musun?';
      if (!confirm(warning)) return;
    }
    if(!deleted&&!subscription&&!row&&duplicateExpenses(activeExpenses(state()),planned?.[0] ?? next).length&&!confirm('Aynı tarih, açıklama ve tutarda kayıt var. Yine de ekle?'))return;
    submit.disabled = remove.disabled = true;
    error('');
    try {
      let undo;
      const restoredId = deleted && withdrawal ? await generatedId('dirav:restore-expense:' + withdrawal.id) : undefined;
      const manualRestoreId=deleted&&row&&!row.source&&!subscription?await generatedId('dirav:restore-manual-expense:'+row.id):undefined;
      await changeLedger(current => {
        if (planned) {
          const updated = addExpenseInstallments(current, planned);
          const ids = new Set(planned.map(payment => payment.id));
          const persisted = updated.expenses.filter(payment => ids.has(payment.id));
          undo = { key: account, restore: latest => undoExpenseInstallments(latest, persisted) };
          return updated;
        }
        const original = row && current[key]?.find(item => item.id === id && !item.deleted);
        if (row) {
          // Linked TRY amounts are derived from the withdrawal, not the raw expense.
          const shown = withdrawal ? activeExpenses(current).find(item=>item.id===id) : original;
          assertUnchanged(shown, row);
        }
        if (deleted && withdrawal) {
          const index = current.transactions.findIndex(entry => entry.id === withdrawal.id);
          const nextId = current.transactions[index + 1]?.id;
          const updated = deleteExpenseFromSavings(current, original, withdrawal);
          undo = { key: account, restore: latest => restoreExpenseFromSavings(latest, original, withdrawal, nextId, restoredId) };
          return updated;
        }
        if (withdrawal) return editExpenseFromSavings(current, next, withdrawal, fromSavings.units);
        if (fromSavings) return saveExpenseFromSavings(current, next, fromSavings);
        if (checkPlan) {
          const latest = subscriptionConflict(current, next);
          if (latest) assertUnchanged(latest, conflict);
        }
        const result = saveSpendingRow(current, key, next);
        if (!subscription && !next.source) {
          const persisted=result.expenses.find(r=>r.id===id);
          undo={key:account,restore:latest=>{
            const active=latest.expenses?.find(r=>r.id===id);
            if(JSON.stringify(active)!==JSON.stringify(persisted))throw Error('Harcama değişmiş; geri alınamaz.');
            if(deleted){
              if(latest.expenses.some(r=>r.id===manualRestoreId))throw Error('Harcama zaten geri alındı.');
              return saveSpendingRow(latest,'expenses',{...original,id:manualRestoreId});
            }
            return saveSpendingRow(latest,'expenses',original??{id,deleted:true});
          }};
        }
        return result;
      }, account);
      if (scope() === account) {
        editor.close();
        if (subscription && !deleted && row?.firstDue !== next.firstDue) {
          billingMonth = next.firstDue.slice(0, 7);
          selectedDate = undefined;
          subscriptionPager.reset();
          render();
        }
        say(undo && withdrawal && deleted ? 'Harcama silindi ve tutar birikime geri eklendi.'
          : withdrawal ? 'Harcama ve birikim hareketi güncellendi.'
          : fromSavings ? 'Harcama kaydedildi ve birikimden düşüldü.'
          : deleted ? 'Kayıt silindi.' : planned ? planned.length + ' aylık taksit kaydedildi.' : subscription ? 'Abonelik kaydedildi.' : 'Harcama kaydedildi.', undo);
      }
    } catch (failure) {
      if (scope() === account) error(failure.message);
    } finally {
      submit.disabled = remove.disabled = false;
    }
  }

  form.addEventListener('submit', event => { event.preventDefault(); saveEditor(); });
  remove.addEventListener('click', () => {
    if (!edit?.row) return;
    const question = edit.withdrawal ? 'Harcama silinecek ve düşülen miktar birikime geri eklenecek. Devam edilsin mi?'
      : edit.key === 'subscriptions' ? 'Abonelik iptal edilsin mi? Geçmiş harcamalar korunacak.'
      : edit.row.source === 'subscription' ? 'Bu ödeme silinsin mi? Bu dönem tekrar eklenmez. Abonelik devam eder.'
      : 'Bu kaydı silmek istiyor musun?';
    if (window.confirm(question)) saveEditor(true);
  });

  let budgetSnapshot;
  function updateBudgetAmount() {
    budgetSnapshot = state().spendingBudgets?.find(row => row.id === budgetCategory.value);
    const budget = budgetSnapshot?.cents ? budgetSnapshot : undefined;
    budgetAmount.value = budget ? String(budget.cents / 100).replace('.', ',') : '';
    budgetRemove.hidden = !budget;
    select('spending-budget-error').hidden = true;
  }

  function openBudget(categoryKey = budgetCategory.options[0].value) {
    budgetAccount = scope();
    budgetCategory.value = categoryKey;
    updateBudgetAmount();
    budgetDialog.showModal();
  }
  select('spending-budget-open').addEventListener('click', () => openBudget());
  budgetCategory.addEventListener('change', updateBudgetAmount);

  async function saveBudget(cents) {
    const status = select('spending-budget-error');
    const account = budgetAccount;
    const id = budgetCategory.value, expected = budgetSnapshot;
    if (budgetSubmit.disabled) return;
    if (cents === null) {
      status.textContent = 'Geçerli bir aylık tutar gir.';
      status.hidden = false;
      budgetAmount.focus();
      return;
    }
    budgetSubmit.disabled = budgetRemove.disabled = true;
    try {
      await changeLedger(ledger => {
        assertUnchanged(ledger.spendingBudgets?.find(row=>row.id===id), expected);
        return saveSpendingRow(ledger, 'spendingBudgets', { id, cents });
      }, account);
      if (scope() === account) {
        budgetDialog.close();
        say(cents ? 'Kategori bütçesi kaydedildi.' : 'Kategori bütçesi kaldırıldı.');
      }
    } catch (failure) {
      if (scope() === account) {
        status.textContent = failure.message;
        status.hidden = false;
      }
    } finally {
      budgetSubmit.disabled = budgetRemove.disabled = false;
    }
  }
  budgetForm.addEventListener('submit', event => { event.preventDefault(); saveBudget(spendingCents(budgetAmount.value)); });
  budgetRemove.addEventListener('click', () => saveBudget(0));

  function renderBudgets(summary) {
    const budgets = (state().spendingBudgets ?? []).filter(row => row.cents);
    const summaryBox = select('budget-summary');
    summaryBox.hidden = masked() || !budgets.length;
    const bar = select('budget-progress');
    bar.max = budgets.reduce((sum, b) => sum + b.cents, 0) || 1;
    const used = budgets.reduce((sum, b) => sum + (summary.categories.find(c => c.key === b.id)?.current ?? 0), 0);
    bar.value = summaryBox.hidden ? 0 : Math.max(0, used);
    const remaining = bar.max - used;
    select('budget-caption').textContent = summaryBox.hidden ? '' : 'Bütçeli kategoriler · '
      + format(Math.abs(remaining)) + (remaining < 0 ? ' aşım' : ' kaldı');
    const list = select('spending-budgets');
    list.hidden = !budgets.length;
    list.replaceChildren(...budgets.map(row => {
      const spent = summary.categories.find(category => category.key === row.id)?.current ?? 0;
      const left = row.cents - spent;
      const item = element('li', '', 'spending-row');
      const copy = element('div');
      copy.append(element('strong', spendingCategories[row.id]),
        element('p', masked() ? 'Tutarlar gizli.' : format(spent) + ' / ' + format(row.cents)
          + ' · ' + (left < 0 ? 'Aşım ' : 'Kalan ') + format(Math.abs(left)), 'insight-note'));
      item.append(copy, button('Düzenle', () => openBudget(row.id)));
      if (!masked()) {
        const progress = element('progress');
        progress.max = row.cents;
        progress.value = Math.max(0, Math.min(row.cents, spent));
        progress.setAttribute('aria-label', spendingCategories[row.id] + ' bütçe kullanımı');
        item.append(progress);
      }
      return item;
    }));
  }

  function selectPanel(group, target) {
    for (const control of document.querySelectorAll('[data-' + group + ']')) {
      const id = control.dataset[group];
      select(id).hidden = id !== target;
      control.setAttribute('aria-pressed', String(id === target));
    }
  }
  for (const group of ['view', 'report']) {
    for (const control of document.querySelectorAll('[data-' + group + ']')) {
      control.setAttribute('aria-controls', control.dataset[group]);
      control.addEventListener('click', () => selectPanel(group, control.dataset[group]));
    }
  }
  const searchToggle = select('entry-search-toggle');
  function toggleSearch(open) {
    select('entry-search').hidden = !open;
    searchToggle.setAttribute('aria-expanded', String(open));
    if (open) search.focus();
    else if (search.value) {
      search.value = '';
      resetEntryPage();
    }
  }
  searchToggle.addEventListener('click', () => toggleSearch(select('entry-search').hidden));
  let selectedDay, chartMonth;
  select('calendar-clear').addEventListener('click', () => {
    selectedDay = undefined;
    calendarPager.reset();
    render();
  });

  function drawCalendar(rows, today) {
    const key = calendarMonth.validity.valid && /^\d{4}-(0[1-9]|1[0-2])$/.test(calendarMonth.value)
      ? calendarMonth.value : today.slice(0,7);
    select('calendar-caption').textContent = monthFormat.format(new Date(key + '-01T00:00:00Z'));
    select('day-key').hidden = masked();
    const events = spendingCalendar(rows, [], [], key, today);
    const days = new Map();
    for (const e of events) {
      if (!days.has(e.date)) days.set(e.date, 0);
      if (e.kind !== 'due') days.set(e.date, days.get(e.date) + e.cents);
    }
    if (!days.has(selectedDay)) selectedDay = undefined;
    const peak = Math.max(1, ...days.values());
    const start = new Date(key + '-01T00:00:00Z');
    const offset = (start.getUTCDay() + 6) % 7;
    start.setUTCMonth(start.getUTCMonth() + 1, 0);
    const grid = select('expense-days');
    grid.replaceChildren(...['Pzt','Sal','Çar','Per','Cum','Cmt','Paz'].map(d => element('span', d)));
    for (let day = 1; day <= start.getUTCDate(); day++) {
      const date = key + '-' + String(day).padStart(2,'0');
      const net = days.get(date);
      const cell = button(String(day), () => {
        selectedDay = selectedDay === date ? undefined : date;
        calendarPager.reset();
        render();
        grid.querySelector('[data-day="' + day + '"]')?.focus({preventScroll:true});
      }, 'expense-day');
      cell.dataset.day = day;
      cell.disabled = net === undefined;
      cell.setAttribute('aria-label', dateText(date) + (cell.disabled ? '' : ' · ' + format(net)));
      cell.setAttribute('aria-pressed', String(selectedDay === date));
      if (day === 1) cell.style.gridColumnStart = String(offset + 1);
      if (date === today) cell.setAttribute('aria-current', 'date');
      if (!masked() && net > 0) cell.dataset.level = String(Math.ceil(4 * Math.sqrt(net / peak)));
      grid.append(cell);
    }
    const shown = selectedDay ? events.filter(e => e.date === selectedDay) : events;
    const net = shown.reduce((sum,e) => sum + (e.kind === 'due' ? 0 : e.cents), 0);
    select('calendar-clear').hidden = !selectedDay;
    select('spending-calendar-note').textContent = shown.length
      ? (selectedDay ? dateText(selectedDay) : 'Ay toplamı') + ' · ' + format(net) : 'Bu ay kayıt yok.';
    select('spending-calendar-rows').replaceChildren(...calendarPager.visible(shown).map(e => {
      const item = element('li','','spending-row');
      const copy = element('div');
      const label = e.installment ? e.installment.number + '/' + e.installment.count + '. taksit' + (e.kind === 'due' ? ' · Planlanan' : '')
        : e.kind === 'refund' ? 'İade' : 'Harcama';
      copy.append(element('strong',e.title),element('p',dateText(e.date) + ' · ' + label,'insight-note'));
      item.append(copy,element('strong',format(e.cents)));
      return item;
    }));
  }

  function pair(id, labels, values) {
    select(id).replaceChildren(...labels.map((label,i) => {
      const box = element('div');
      box.append(element('span',label),element('strong',format(values[i])));
      return box;
    }));
  }

  let differenceMode = false;
  const graphSwitch = select('year-mode');
  for (const control of graphSwitch.children) {
    control.addEventListener('click', () => {
      differenceMode = control.dataset.series === 'difference';
      render();
    });
  }

  function drawYear(yearly, today, rows) {
    const { year, previousYear } = yearly;
    const months = yearly.months.slice(0, Number(today.slice(5,7)));
    const caption = dateText(today).split(' ').slice(0,2).join(' ');
    select('year-period').textContent = '1 Oca – ' + caption + ' · Aynı dönem karşılaştırması';
    pair('spending-year-summary', [year,previousYear], [yearly.total, yearly.previousTotal]);
    const chart = select('year-chart');
    const detail = select('year-detail');
    chart.hidden = detail.hidden = graphSwitch.hidden = masked();
    if (masked()) { chart.replaceChildren(); detail.replaceChildren(); return; }
    for (const control of graphSwitch.children) {
      control.setAttribute('aria-pressed', String((control.dataset.series === 'difference') === differenceMode));
    }
    const previousMonths = new Set(rows.filter(row => row.date.startsWith(previousYear + '-') &&
      row.date.slice(5) <= today.slice(5)).map(row => row.date.slice(5,7)));
    const currentMonths = new Set(rows.filter(row => row.date.startsWith(year + '-') &&
      row.date <= today).map(row => row.date.slice(5,7)));
    const comparable = m => currentMonths.has(m.month) && previousMonths.has(m.month);
    const delta = m => m.current - m.previous;
    const values = differenceMode ? months.map(m => comparable(m) ? delta(m) : 0) : months.flatMap(m => [m.current, m.previous]);
    const domain = Math.max(...values.map(Math.abs)) || 100;
    const unit = 10 ** Math.floor(Math.log10(domain));
    const limit = Math.ceil(domain / unit * 2) * unit / 2;
    const low = Math.min(...values) < 0 ? -limit : 0;
    const high = Math.max(...values) > 0 || !low ? limit : 0;
    const y = value => 148 - 136 * (value - low) / (high - low);
    const x = i => 320 * (i + .5) / months.length;
    const svg = (tag, attrs) => {
      const node = document.createElementNS('http://www.w3.org/2000/svg',tag);
      for (const [key,value] of Object.entries(attrs)) node.setAttribute(key, value);
      return node;
    };
    const plot = svg('svg',{viewBox:'0 0 320 160',preserveAspectRatio:'none','aria-hidden':'true'});
    const compact = new Intl.NumberFormat('tr-TR',{notation:'compact',maximumFractionDigits:limit < 200 ? 2 : 1});
    const scale = element('div','','year-scale');
    for (let i=0; i<=4; i++) {
      const value = high - i * (high - low) / 4;
      const height = y(value);
      plot.append(svg('path',{d:'M0 '+height+'H320',stroke:value===0?'var(--muted)':'var(--line)','stroke-opacity':value === 0 ? .55 : 1}));
      if (i % 2 === 0) {
        const tick = element('span',compact.format(value / 100).replace(/\s*B$/, ' bin'));
        tick.style.top = height+'px';
        scale.append(tick);
      }
    }
    const guide = svg('path',{stroke:'var(--green)','stroke-dasharray':'3 4','stroke-opacity':.6});
    plot.append(guide);
    if (differenceMode) {
      const zero = y(0);
      const color = svg('linearGradient', {id:'difference-color',gradientUnits:'userSpaceOnUse',x1:0,x2:0,y1:0,y2:160});
      for (const shade of ['var(--increase)', 'var(--decrease)']) {
        color.append(svg('stop',{offset:zero / 160,'stop-color':shade}));
      }
      plot.append(color);
      // Each segment ends at a recorded month. Don't bridge gaps in either year.
      let path = '', area = '';
      for (let i=1; i<months.length; i++) {
        if (!comparable(months[i-1]) || !comparable(months[i])) continue;
        const segment = 'M'+x(i-1)+' '+y(delta(months[i-1]))+' L'+x(i)+' '+y(delta(months[i]));
        path += segment;
        area += segment+' V'+zero+' H'+x(i-1)+'Z';
      }
      plot.append(svg('path',{d:area,fill:'url(#difference-color)','fill-opacity':.14}),
        svg('path',{d:'M0 '+zero+'H320',stroke:'var(--muted)','stroke-width':1.5}),
        svg('path',{d:path,class:'difference-line',stroke:'url(#difference-color)','stroke-width':2.6,fill:'none','stroke-linecap':'round'}));
    } else {
      const gradient = svg('linearGradient',{id:'year-shade',x1:0,x2:0,y1:0,y2:1});
      for (const [offset,opacity] of [[0,.26],[1,.015]]) {
        gradient.append(svg('stop',{offset,'stop-color':'var(--series)','stop-opacity':opacity}));
      }
      plot.append(gradient);
      for (const key of ['current','previous']) {
        if (key === 'previous' && !previousMonths.size) continue;
        // Horizontal tangents keep each segment between its two observed amounts.
        let path = 'M'+x(0)+' '+y(months[0][key]);
        for (let i=1;i<months.length;i++) {
          const mid = (x(i-1) + x(i)) / 2;
          path += ' C'+mid+' '+y(months[i-1][key])+' '+mid+' '+y(months[i][key])+' '+x(i)+' '+y(months[i][key]);
        }
        if (key === 'current' && low === 0) {
          plot.append(svg('path',{d:path+' V148 H'+x(0)+'Z',fill:'url(#year-shade)'}));
        }
        plot.append(svg('path',{d:path,fill:'none',stroke:key==='current'?'var(--series)':'var(--previous)',
          'stroke-width':key==='current'?2.8:2.2,'stroke-dasharray':key==='previous'?'5 4':'none'}));
      }
    }
    chart.replaceChildren(scale,plot);
    if (differenceMode && !months.some(comparable)) {
      chart.hidden = true;
      detail.replaceChildren(element('small', 'İki yılda da kayıt olan bir ay bulunamadı.'));
      return;
    }
    const monthName = m => monthFormat.format(new Date(year+'-'+m.month+'-01T00:00:00Z')).split(' ')[0];
    const change = m => !comparable(m) ? 'Karşılaştırma için kayıt eksik' : delta(m)
      ? format(Math.abs(delta(m))) + (delta(m)>0?' daha fazla':' daha az') : 'Harcama aynı';
    function highlight(m) {
      chartMonth = m.month;
      guide.setAttribute('d','M'+x(months.indexOf(m))+' 3V156');
      for (const btn of chart.querySelectorAll('button')) btn.setAttribute('aria-pressed',String(btn.dataset.month === m.month));
      detail.replaceChildren(element('strong',monthName(m)),element('span',year+' · '+format(m.current)),element('span',previousYear+' · '+format(m.previous)));
      if (differenceMode) {
        const label = element('small', (comparable(m) ? 'Geçen yıla göre ' : '') + change(m), 'change-label');
        if (comparable(m)) label.dataset.sign = Math.sign(delta(m));
        detail.append(label);
      }
    }
    months.forEach(m => {
      const column = button('', () => highlight(m), 'year-column');
      column.dataset.month = m.month;
      column.setAttribute('aria-label', [monthName(m),year+' '+format(m.current),previousYear+' '+format(m.previous),change(m)].join(' · '));
      for (const key of differenceMode ? ['delta'] : ['previous','current']) {
        if (key === 'delta' && !comparable(m)) continue;
        if (key === 'previous' && !previousMonths.size) continue;
        const value = key === 'delta' ? delta(m) : m[key];
        const dot = element('i','','dot-'+key);
        dot.style.top = y(value)+'px';
        if (key === 'delta') dot.dataset.sign = Math.sign(value);
        column.append(dot);
      }
      column.append(element('small',monthName(m).slice(0,3)));
      chart.append(column);
    });
    const preferred = months.find(m => m.month === chartMonth && (!differenceMode || comparable(m)));
    highlight(preferred ?? (differenceMode ? months.filter(comparable).at(-1) : months.at(-1)));
  }

  function drawStats(stats, today) {
    const monthName = key => monthFormat.format(new Date(key + '-01T00:00:00Z'));
    select('stats-date').textContent = monthName(today.slice(0,7));
    function metrics(id, rows) {
      select(id).replaceChildren(...rows.map(([label,value]) => {
        const item = element('div');
        item.append(element('dt',label),element('dd',masked() ? '••••' : value));
        return item;
      }));
    }
    metrics('spending-insights', [['Net harcama',format(stats.net)],['Günlük ortalama',format(stats.daily)],
      ['Ay sonu tahmini',format(stats.forecast)],['Harcamasız gün',String(stats.noSpendingDays)]]);
    // Several windows can cover the same history for a new account.
    const averages = new Map(stats.averages.filter(a => a.months).map(a => [a.months, a.cents]));
    metrics('stats-average', averages.size ? [...averages].map(([n,value]) => ['Son '+n+' ay',format(value)]) : [['Tamamlanmış ay yok','—']]);
    const records = [[stats.dayRecord,dateText],[stats.monthRecord,monthName],[stats.categoryRecord,key => spendingCategories[key]]];
    metrics('stats-records', records.map(([record,describe],i) => {
      const label = ['Gün','Ay','Kategori'][i];
      return record && !masked() ? [label+' · '+describe(record[0]),format(record[1])] : [label,'—'];
    }));
    select('spending-anomalies').textContent = !masked() && stats.anomalous.length
      ? stats.anomalous.length+' harcama, son 3 aylık işlem ortalamasının en az 3 katı.' : '';
  }

  function renderOverview(rows, today) {
    const summary = spendingSummary(rows, today);
    if (statsLedger !== state() || statsDate !== today) {
      select('duplicate-rows').replaceChildren();
      statsLedger=state();statsDate=today;cachedStats=spendingInsights(state(),today);
    }
    if (masked()) select('duplicate-rows').replaceChildren();
    const stats = cachedStats;
    drawStats(stats,today);
    select('duplicate-note').textContent=stats.duplicateGroups.length?stats.duplicateGroups.length+' olası mükerrer grup.':'Olası mükerrer yok.';
    renderBudgets(summary);
    const start = new Date(today + 'T00:00:00Z');
    start.setUTCDate(1);
    start.setUTCMonth(start.getUTCMonth() + 1);
    const upcoming = [today.slice(0,7), start.toISOString().slice(0,7)]
      .flatMap(month => subscriptionMonth(state().subscriptions ?? [], state().expenses ?? [], month).events)
      .filter(event => event.kind === 'due' && event.date >= today).slice(0,3);
    select('next-bills').hidden = !upcoming.length;
    select('next-bills-list').replaceChildren(...upcoming.map(event => {
      const item = element('li');
      const control = button('', () => {
        billingMonth = event.date.slice(0,7);
        selectedDate = event.date;
        subscriptionPager.reset();
        show('subscriptions');
      }, 'recent-row');
      control.append(serviceLogo(event.title), element('span', event.title),
        element('small', dateText(event.date)), element('strong', format(event.cents)));
      item.append(control);
      return item;
    }));
    drawYear(spendingYear(rows,today), today, rows);
    drawCalendar(rows,today);
    const exceeded=(state().spendingBudgets??[]).filter(b=>b.cents && (summary.categories.find(c=>c.key===b.id)?.current??0)>b.cents).length;
    const alert=select('spending-alerts');
    alert.hidden = masked() || !exceeded;
    alert.textContent = exceeded ? exceeded + ' kategori bütçesi aşıldı' : '';
    select('spending-today').textContent = dateText(today);
    select('spending-today').dateTime = today;
    select('spending-total').textContent = format(summary.total);
    const positive = summary.categories.filter(row => row.current > 0);
    paintDistribution(masked() ? [] : positive.map(row => ({
      code: row.key, label: spendingCategories[row.key], value: row.current, amount: format(row.current),
    })), format);
    const distributionNote = select('spending-distribution-note');
    const hasNetRefunds = summary.categories.some(row => row.current < 0);
    distributionNote.hidden = !masked() && positive.length > 0 && !hasNetRefunds;
    distributionNote.textContent = masked() ? 'Tutarlar gizli.'
      : hasNetRefunds ? 'İade tutarı harcamayı aşan kategoriler grafikte yer almaz.'
        : 'Bu ay henüz net harcama yok.';
    const comparison = select('spending-comparison');
    const hasPrevious = rows.some(row => row.date.startsWith(summary.previousDate.slice(0, 7)) && row.date <= summary.previousDate);
    const delta = summary.total - summary.previousTotal;
    comparison.textContent = !hasPrevious || masked() ? '' : delta
      ? 'Geçen ayın aynı dönemine göre ' + format(Math.abs(delta)) + (delta > 0 ? ' fazla' : ' az')
      : 'Geçen ayın aynı dönemiyle aynı';
    const period = day => (day.endsWith('-01') ? '' : '1–') + dateText(day).split(' ').slice(0,2).join(' ');
    select('category-change').textContent = comparison.textContent;
    pair('category-summary', [period(today),period(summary.previousDate)], [summary.total,summary.previousTotal]);
    const maxCategory = Math.max(1, ...summary.categories.flatMap(r => [r.current, r.previous]));
    select('spending-categories-empty').hidden = Boolean(summary.categories.length);
    select('spending-categories').replaceChildren(...summary.categories.map(row => {
      const item = element('li', '', 'spending-category-row');
      const control = button('', () => {
        month.value = today.slice(0, 7);
        categoryFilter.value = row.key;
        search.value = '';
        toggleSearch(false);
        entriesPager.reset();
        show('entries');
      }, 'spending-category-button');
      const title = element('strong', spendingCategories[row.key]);
      const detail = element('span', format(row.current));
      detail.append(element('small', format(row.previous)));
      control.setAttribute('aria-label', [spendingCategories[row.key], period(today), format(row.current),
        period(summary.previousDate), format(row.previous), 'İşlemleri aç'].join(' · '));
      control.append(title, detail);
      if (!masked()) {
        const tracks = element('span', '', 'category-tracks');
        for (const amount of [row.current, row.previous]) {
          const bar = element('i');
          bar.style.width = Math.max(0, amount) * 100 / maxCategory + '%';
          tracks.append(bar);
        }
        control.append(tracks);
      }
      item.append(control);
      return item;
    }));
    const visibility = select('spending-visibility');
    visibility.setAttribute('aria-pressed', String(masked()));
    visibility.setAttribute('aria-label', masked() ? 'Tutarları göster' : 'Tutarları gizle');
    visibility.querySelector('use').setAttribute('href', masked() ? '#i-eye-off' : '#i-eye');
    const recent = rows.filter(row => row.date <= today)
      .sort((a, b) => b.date.localeCompare(a.date) || b.updatedAt - a.updatedAt).slice(0, 3);
    select('recent-expenses').replaceChildren(...recent.map(row => {
      const item = element('li');
      const editRow = button('', () => openEditor('expenses', row.isRefund
        ? state().expenses.find(expense => expense.id === row.id) : row), 'recent-row');
      const title = row.title || spendingCategories[row.category];
      if (row.source === 'subscription') editRow.append(serviceLogo(title));
      editRow.append(element('span', (row.isRefund ? 'İade · ' : '') + title),
        element('small', row.date === today ? 'Bugün' : dateText(row.date)),
        element('strong', format(row.cents)));
      item.append(editRow);
      return item;
    }));
    if (!recent.length) select('recent-expenses').append(element('li', 'Henüz harcama yok.', 'insight-note'));
  }

  select('open-reports').addEventListener('click', () => {
    show('entries');
    selectPanel('view', 'expense-reports');
  });
  select('all-expenses').addEventListener('click', () => {
    month.value = 'all';
    categoryFilter.value = search.value = '';
    toggleSearch(false);
    entriesPager.reset();
    show('entries');
  });

  function categoryIcon(key) {
    const symbols = {
      groceries: 'shopping-cart', home: 'house', dining: 'utensils',
      transport: 'bus', health: 'cross', education: 'graduation-cap', leisure: 'star', petshop: 'paw-print',
      shopping: 'shopping-bag', subscription: 'calendar-sync', other: 'ellipsis',
    };
    const icon = element('span','','entry-icon');
    icon.style.setProperty('--accent',categoryColors[key]);
    const svg = document.createElementNS('http://www.w3.org/2000/svg','svg');
    svg.setAttribute('viewBox','0 0 24 24');
    svg.setAttribute('class','icon');
    svg.setAttribute('aria-hidden', 'true');
    const use = document.createElementNS(svg.namespaceURI, 'use');
    use.setAttribute('href', '#i-' + (symbols[key] ?? symbols.other));
    svg.append(use);
    icon.append(svg);
    return icon;
  }

  function renderEntries(rows, expenses, today) {
    const currentMonth = today.slice(0, 7);
    const selected = month.value;
    const available = [...new Set([currentMonth, ...rows.map(row => row.date.slice(0, 7))])].sort().reverse();
    month.replaceChildren(new Option('Tüm aylar', 'all'), ...available.map(key =>
      new Option(monthFormat.format(new Date(key + '-01T00:00:00Z')), key)));
    month.value = selected === 'all' || available.includes(selected) ? selected : currentMonth;
    if (selected !== month.value) entriesPager.reset();
    select('spending-filter-reset').hidden = !categoryFilter.value && !search.value && month.value === currentMonth;
    const terms = search.value.trim().toLocaleLowerCase('tr-TR').split(/\s+/).filter(Boolean);
    const shown = rows.filter(row => (month.value === 'all' || row.date.startsWith(month.value))
      && (!categoryFilter.value || row.category === categoryFilter.value)
      && terms.every(term => (row.title + ' ' + spendingCategories[row.category] + ' ' + (paymentMethods[row.paymentMethod]??'')+' '+ (masked()?'':String(row.cents/100))+' ' + row.date + ' ' + (row.source ?? '') + (row.isRefund ? ' iade' : ''))
        .toLocaleLowerCase('tr-TR').includes(term)))
      .sort((a, b) => b.date.localeCompare(a.date) || b.updatedAt - a.updatedAt);
    shownExpenses=shown;
    const pending = shown.filter(row => row.installment && row.date > today);
    const plannedTotal = pending.reduce((sum, row) => sum + row.cents, 0);
    const total = shown.reduce((sum, row) => sum + row.cents, 0) - plannedTotal;
    select('spending-list-note').textContent = shown.length ? shown.length+' kayıt · Net toplam ' + format(total)
      + (pending.length ? ' · Planlanan ' + format(plannedTotal) : '')
      : 'Bu seçimde harcama yok.';
    const items = [];
    for (const row of entriesPager.visible(shown)) {
      const item = element('li');
      const label = row.title || spendingCategories[row.category];
      const title = (row.isRefund ? 'İade · ' : '') + label;
      const control = button('', () => openEditor('expenses', row.isRefund ? expenses.get(row.id) : row), 'entry-line');
      const copy = element('span');
      const meta = [dateText(row.date).replace(' '+today.slice(0,4),''), row.title && spendingCategories[row.category],
        paymentMethods[row.paymentMethod]].filter(Boolean);
      if (row.source === 'goal') meta.push('Hedeften');
      if (row.source === 'savings') meta.push('Birikimden');
      if (row.installment && !row.isRefund) {
        meta.push(row.installment.number + '/' + row.installment.count + '. taksit');
        if (row.date > today) meta.push('Planlanan');
      }
      copy.append(element('strong',title),element('small',meta.join(' · ')));
      control.setAttribute('aria-label', [title, ...meta, format(row.cents), 'Düzenle'].join(' · '));
      control.append(row.source === 'subscription' ? serviceLogo(label) : categoryIcon(row.category),
        copy, element('strong', format(row.cents)), element('span','›','entry-arrow'));
      item.append(control);
      items.push(item);
    }
    select('spending-list').replaceChildren(...items);
  }

  let billingMonth, selectedDate;
  const subscriptionPager = setupPager('subscription-pages', 'subscriptions-list', render);
  const sort = select('subscription-sort');
  sort.addEventListener('change', () => {
    subscriptionPager.reset();
    render();
  });

  const sheet = select('billing-sheet');
  const daysGrid = select('billing-days');
  let turn, touchStart;

  function changeMonth(offset) {
    const previous = billingMonth;
    if (offset) {
      const first = new Date(previous + '-01T00:00:00Z');
      first.setUTCMonth(first.getUTCMonth() + offset);
      if (first.getUTCFullYear() < 1900 || first.getUTCFullYear() > 9999) return;
      billingMonth = first.toISOString().slice(0, 7);
    } else billingMonth = dayInIstanbul().slice(0, 7);
    turn?.cancel();
    const animate = previous !== billingMonth && !reducedMotion.matches && sheet.animate;
    const old = animate ? sheet.cloneNode(true) : null;
    selectedDate = undefined;
    subscriptionPager.reset();
    render();
    if (!old) return;

    // Keep the binding and the real controls stationary and interactive.
    const forward = billingMonth > previous;
    old.inert = true;
    old.setAttribute('aria-hidden', 'true');
    old.removeAttribute('id');
    for (const node of old.querySelectorAll('[id]')) node.removeAttribute('id');
    old.classList.add('billing-copy');
    if (forward) old.classList.add('billing-front');
    sheet.before(old);
    const leaf = forward ? old : sheet;
    turn = leaf.animate([
      { transform: 'perspective(1200px) rotateX(0deg)', filter: 'brightness(1)' },
      { transform: 'perspective(1200px) rotateX(58deg)', filter: 'brightness(.88)', offset: .65 },
      { transform: 'perspective(1200px) rotateX(91deg)', filter: 'brightness(.73)' },
    ], { duration: 410, direction: forward ? 'normal' : 'reverse', easing: 'cubic-bezier(.33,0,.24,1)' });
    const cleanup = () => old.remove();
    turn.finished.then(cleanup, cleanup);
  }

  select('billing-today').addEventListener('click', () => {
    if (!selectedDate) return changeMonth(0);
    selectedDate = undefined;
    subscriptionPager.reset();
    render();
  });
  select('billing-prev').addEventListener('click', () => changeMonth(-1));
  select('billing-next').addEventListener('click', () => changeMonth(1));
  select('billing-month').addEventListener('click', () => changeMonth(0));

  daysGrid.addEventListener('touchstart', event => {
    touchStart = event.touches.length === 1 ? event.touches[0] : null;
  }, { passive: true });
  daysGrid.addEventListener('touchcancel', () => { touchStart = null; });
  daysGrid.addEventListener('touchend', event => {
    if (!touchStart) return;
    const end = event.changedTouches[0];
    const dx = end.clientX - touchStart.clientX;
    const dy = end.clientY - touchStart.clientY;
    touchStart = null;
    if (Math.abs(dy) < 48 || Math.abs(dy) < Math.abs(dx) * 1.5) return;
    if (event.cancelable) event.preventDefault();
    changeMonth(dy < 0 ? 1 : -1);
  }, { passive: false });

  function renderBilling(today) {
    const month = billingMonth;
    const first = new Date(month + '-01T00:00:00Z');
    const label = monthFormat.format(first);
    const { events, total } = subscriptionMonth(state().subscriptions ?? [], state().expenses ?? [], month);
    select('billing-month').textContent = label;
    select('subscription-total').replaceChildren('Ay toplamı ', element('strong', format(total)));
    select('billing-prev').disabled = month === '1900-01';
    select('billing-next').disabled = month === '9999-12';
    const days = select('billing-days');
    if (!events.some(event => event.date === selectedDate)) selectedDate = undefined;
    function showDate(date) {
      selectedDate = selectedDate === date ? undefined : date;
      subscriptionPager.reset();
      render();
      days.querySelector('[data-date="' + date + '"]')?.focus({ preventScroll: true });
    }
    const start = (first.getUTCDay() + 6) % 7;
    const last = new Date(first);
    last.setUTCMonth(first.getUTCMonth() + 1, 0);
    const length = Math.ceil((start + last.getUTCDate()) / 7) * 7;
    const cells = [];
    for (let i = 0; i < length; i++) {
      const current = new Date(first);
      current.setUTCDate(i - start + 1);
      const date = current.toISOString().slice(0, 10);
      const number = String(current.getUTCDate());
      const entries = events.filter(event => event.date === date);
      let cell;
      if (entries.length) {
        cell = button('', () => showDate(date), 'billing-day');
        cell.dataset.date = date;
        cell.setAttribute('aria-pressed', String(selectedDate === date));
        cell.setAttribute('aria-label', dateText(date) + ' · ' + entries.length + ' abonelik · ' + entries.map(e =>
          e.title + (e.kind === 'paid' ? ' ödendi' : ' aboneliğini düzenle')).join(', '));
        const paid = entries.every(e => e.kind === 'paid');
        const badge = element('small', number);
        if (paid) badge.prepend(element('span', '✓ '));
        cell.append(serviceLogo(entries[0].title), badge);
        if (entries.length > 1) cell.append(element('b', String(entries.length)));
      } else {
        cell = element('span', number, 'billing-day');
        if (!date.startsWith(month)) cell.classList.add('outside');
      }
      if (date === today) cell.setAttribute('aria-current', 'date');
      cells.push(cell);
    }
    days.replaceChildren(...cells);
    // Keep future subscriptions editable from the calendar without listing them as payments.
    const selected = selectedDate ? events.filter(event => event.date === selectedDate) : events;
    const actions = select('billing-edit-actions');
    actions.replaceChildren();
    if (selectedDate && selected.length > 1) return selected;
    if (selectedDate) {
      for (const event of selected) {
        if (event.kind !== 'due') continue;
        const plan = state().subscriptions?.find(p => p.id === event.id && !p.deleted);
        if (plan) actions.append(button(plan.title + ' · Düzenle', () => openEditor('subscriptions', plan)));
      }
    }
    return selected.filter(event => event.kind === 'paid');
  }

  function renderSubscriptions(today) {
    const events = renderBilling(today);
    const current = billingMonth === today.slice(0, 7);
    const toggle = select('billing-today');
    toggle.hidden = current && !selectedDate;
    toggle.textContent = selectedDate ? 'Tümünü göster' : 'Bu aya dön';
    select('billing-list-title').textContent = selectedDate ? dateText(selectedDate)
      : current ? 'Bu ayın ödemeleri' : select('billing-month').textContent;
    const grouped = Boolean(selectedDate && events.length > 1);
    select('subscriptions-list').classList.toggle('billing-group', grouped);
    sort.hidden = grouped || events.length < 2;
    if (selectedDate) sort.after(toggle);
    else sort.parentElement.after(toggle);
    if (sort.value === 'price') events.sort((a, b) => b.cents - a.cents);
    if (sort.value === 'name') events.sort((a, b) => a.title.localeCompare(b.title, 'tr'));
    select('subscriptions-list').replaceChildren(...subscriptionPager.visible(events).map(subscriptionItem));

    function subscriptionItem(row) {
      const item = element('li');
      const planId = row.id.slice(0, 36);
      const plan = state().subscriptions?.find(p => p.id === planId && !p.deleted);
      const duplicate = plan && duplicatePlan(state(), plan);
      const paid = row.kind === 'paid';
      const key = paid && !duplicate && (!current || !plan) ? 'expenses' : 'subscriptions';
      const summary = button('', () => {
        const record = key === 'subscriptions' ? plan : state().expenses?.find(item => item.id === row.id && !item.deleted);
        if (record) openEditor(key, record);
      }, grouped ? 'billing-tile' : 'billing-item');
      if (grouped) {
        summary.append(serviceLogo(row.title), element('strong', row.title),
          element('span', paid ? format(row.cents) : 'Düzenle'));
        if (paid) summary.append(element('small', '✓ Ödendi'));
        if (duplicate) summary.append(element('small', 'Olası tekrar'));
        item.append(summary);
        return item;
      }
      const detail = dateText(row.date) + ' · ✓ Ödendi'
        + (duplicate ? ' · Olası tekrar' : '');
      summary.setAttribute('aria-label', row.title + ' · ' + format(row.cents) + ' · ' + detail + ' · Düzenle');
      const copy = element('span');
      copy.append(element('strong', row.title), element('span', detail, 'insight-note'));
      summary.append(serviceLogo(row.title), copy, element('strong', format(row.cents)));
      item.append(summary);
      return item;
    }
  }

  function render() {
    if (!active) return;
    const ledger = state();
    const today = dayInIstanbul();
    const newMonth = today.slice(0,7);
    if (!billingMonth || (billingMonth === displayedMonth && displayedMonth !== newMonth)) {
      subscriptionPager.reset();
      billingMonth = newMonth;
      selectedDate = undefined;
    }
    if (displayedMonth !== newMonth) {
      chartMonth = selectedDay = undefined;
      if (calendarMonth.value === displayedMonth) { calendarMonth.value = newMonth; calendarPager.reset(); }
      if (month.value === displayedMonth) { month.value = ''; entriesPager.reset(); }
      displayedMonth = newMonth;
    }
    const expenses = activeExpenses(ledger);
    const rows = expenseEntries(expenses);
    // Keep the month options available for category links from the overview.
    renderEntries(rows, new Map(expenses.map(row => [row.id, row])), today);
    renderOverview(rows, today);
    if (section === 'subscriptions') renderSubscriptions(today);
  }

  function resetEntryPage() { entriesPager.reset(); render(); }
  month.addEventListener('change', resetEntryPage);
  categoryFilter.addEventListener('change', resetEntryPage);
  search.addEventListener('input', resetEntryPage);
  select('spending-filter-reset').addEventListener('click', () => { month.value = ''; categoryFilter.value = search.value = ''; resetEntryPage(); });
  select('spending-visibility').addEventListener('click', () => select('visibility').click());
  return { render, syncArea, close() {
    if (editor.open) editor.close();
    if (budgetDialog.open) budgetDialog.close();
    csv.close();
    entriesPager.reset();
    calendarPager.reset();
    subscriptionPager.reset();
    select('duplicate-rows').replaceChildren();
    search.value = categoryFilter.value = month.value = '';
    toggleSearch(false);
    selectedDay = chartMonth = undefined;
    selectPanel('report','category-report');
    turn?.cancel();
    billingMonth = selectedDate = undefined;
    calendarMonth.value = displayedMonth = dayInIstanbul().slice(0,7);
    lastTemplate = edit = budgetSnapshot = statsLedger = cachedStats = undefined;
    shownExpenses = [];
  } };
}
