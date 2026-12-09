import { dayInIstanbul, parseUnits, scale, validDate } from './model.js';
import { setupAllocation } from './allocation.js';
import { activeExpenses, nextSubscriptionDue, recordSubscriptionPayment, saveSpendingRow,
  spendingCategories, spendingSummary } from './spending-model.js';

const money = new Intl.NumberFormat('tr-TR', { style: 'currency', currency: 'TRY' });
const dateFormat = new Intl.DateTimeFormat('tr-TR', { dateStyle: 'medium', timeZone: 'UTC' });
const monthFormat = new Intl.DateTimeFormat('tr-TR', { month: 'long', year: 'numeric', timeZone: 'UTC' });
const dateText = date => dateFormat.format(new Date(date + 'T00:00:00Z'));
const select = id => document.getElementById(id);
const subscriptionNames = { monthly: 'Aylık', yearly: 'Yıllık' };
const categoryColors = {
  groceries: '#5086ae', dining: '#bc8556', home: '#5c9381', transport: '#776ca4',
  shopping: '#b97996', health: '#68a4ad', leisure: '#a38648', subscription: '#546c9b', other: '#85919d',
};

function element(tag, text, className) {
  const node = document.createElement(tag);
  if (text) node.textContent = text;
  if (className) node.className = className;
  return node;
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

export function setupSpendingUI({ state, scope, changeLedger, say, masked, showSavings }) {
  const root = document.documentElement;
  const workspace = document.querySelector('main');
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
  const paintDistribution = setupAllocation('spending-distribution', categoryColors);
  const panels = [...document.querySelectorAll('[data-spending-page]')];
  const tabs = [...document.querySelectorAll('[data-spending-tab]')];
  let active = false;
  let section = 'overview';
  let edit;
  let areaTransition;
  let entrance;
  const pendingPayments = new Set();

  for (const field of [category, categoryFilter, select('linked-spending-category')]) {
    field.replaceChildren(...Object.entries(spendingCategories).map(([key, label]) => new Option(label, key)));
  }
  categoryFilter.prepend(new Option('Tümü', ''));
  categoryFilter.value = '';

  function format(cents) { return masked() ? '••••' : money.format(cents / 100); }

  function show(sectionName) {
    section = sectionName;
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
    select('area-switch').querySelector('span').textContent = active ? 'Birikimlerim' : 'Harcamalarım';
    if (active) {
      for (const page of document.querySelectorAll('[data-page]')) page.hidden = true;
    } else {
      if (editor.open) editor.close();
      showSavings();
    }
    show(section);
  }

  function transitionArea() {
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
        { opacity: .25, transform: `translateX(${spending ? 24 : -24}px) scale(.98)` },
        { opacity: 1, transform: 'none' },
      ], { duration: 300, easing: 'cubic-bezier(.22, .75, .24, 1)' });
      return;
    }
    root.dataset.areaTransition = spending ? 'forward' : 'back';
    const transition = document.startViewTransition(syncArea);
    areaTransition = transition;
    function cleanup() {
      if (areaTransition !== transition) return;
      delete root.dataset.areaTransition;
      areaTransition = undefined;
    }
    transition.finished.then(cleanup, cleanup);
  }

  select('area-switch').addEventListener('click', () => {
    const url = new URL(location.href);
    url.hash = active ? '' : 'harcamalar';
    history.pushState(null, '', url);
    transitionArea();
  });
  window.addEventListener('hashchange', transitionArea);
  for (const tab of tabs) tab.addEventListener('click', () => show(tab.dataset.spendingTab));

  function openEditor(key, row) {
    const subscription = key === 'subscriptions';
    edit = { key, row, account: scope() };
    select('spending-editor-title').textContent = row
      ? subscription ? 'Aboneliği düzenle' : 'Harcamayı düzenle'
      : subscription ? 'Abonelik ekle' : 'Harcama ekle';
    select('spending-title-label').textContent = subscription ? 'Abonelik adı' : 'Açıklama (isteğe bağlı)';
    select('spending-date-label').textContent = subscription ? 'İlk ödeme tarihi' : 'Harcama tarihi';
    select('spending-category-field').hidden = category.disabled = subscription;
    select('spending-interval-field').hidden = interval.disabled = !subscription;
    name.required = subscription;
    name.value = row?.title ?? '';
    amount.value = row ? String(row.cents / 100).replace('.', ',') : '';
    date.value = row?.firstDue ?? row?.date ?? dayInIstanbul();
    date.max = subscription ? '9999-12-31' : dayInIstanbul();
    const lastManual = activeExpenses(state()).reduce((latest, expense) =>
      !expense.source && (!latest || expense.updatedAt > latest.updatedAt) ? expense : latest, null);
    category.value = row?.category ?? lastManual?.category ?? 'groceries';
    interval.value = row?.interval ?? 'monthly';
    remove.hidden = !row;
    error('');
    editor.showModal();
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
    const { key, row, account } = edit;
    const subscription = key === 'subscriptions';
    const id = row?.id ?? crypto.randomUUID();
    let next;
    if (deleted) {
      next = { id, deleted: true, ...(row.source ? { source: row.source } : {}),
        ...(row.occurrence ? { occurrence: row.occurrence } : {}) };
    } else {
      const cents = spendingCents(amount.value);
      const title = name.value.trim();
      if (!cents) { error('En fazla iki ondalıklı geçerli bir tutar gir.'); amount.focus(); return; }
      if (!validDate(date.value) || (!subscription && date.value > dayInIstanbul())) {
        error('Geçerli bir tarih gir.'); date.focus(); return;
      }
      if (subscription && !title) { error('Abonelik adını gir.'); name.focus(); return; }
      next = { id, title, cents, ...(subscription
        ? { interval: interval.value, firstDue: date.value }
        : { date: date.value, category: category.value, ...(row?.source ? { source: row.source } : {}),
          ...(row?.occurrence ? { occurrence: row.occurrence } : {}) }) };
    }
    submit.disabled = remove.disabled = true;
    error('');
    try {
      await changeLedger(current => {
        if (row && !current[key]?.some(item => item.id === id && !item.deleted)) throw new Error('Bu kayıt artık mevcut değil.');
        return saveSpendingRow(current, key, next);
      }, account);
      if (scope() === account) {
        editor.close();
        say(deleted ? 'Kayıt silindi.' : subscription ? 'Abonelik kaydedildi.' : 'Harcama kaydedildi.');
      }
    } catch (failure) {
      if (scope() === account) error(failure.message);
    } finally {
      submit.disabled = remove.disabled = false;
    }
  }

  form.addEventListener('submit', event => { event.preventDefault(); saveEditor(); });
  remove.addEventListener('click', () => { if (edit?.row && window.confirm('Bu kaydı silmek istiyor musun?')) saveEditor(true); });

  function renderOverview(rows, plans, today) {
    const summary = spendingSummary(rows, today);
    select('spending-today').textContent = dateText(today);
    select('spending-today').dateTime = today;
    select('spending-total').textContent = format(summary.total);
    paintDistribution(masked() ? [] : summary.categories.map(row => ({
      code: row.key, label: spendingCategories[row.key], value: row.current, amount: format(row.current),
    })), format);
    const distributionNote = select('spending-distribution-note');
    distributionNote.hidden = !masked() && summary.total > 0;
    distributionNote.textContent = masked() ? 'Tutarlar gizli.' : 'Bu ay henüz harcama yok.';
    const comparison = select('spending-comparison');
    const hasPrevious = rows.some(row => row.date.startsWith(summary.previousDate.slice(0, 7)));
    const delta = summary.total - summary.previousTotal;
    comparison.textContent = !hasPrevious || masked() ? '' : delta
      ? 'Geçen ayın aynı dönemine göre ' + format(Math.abs(delta)) + (delta > 0 ? ' fazla' : ' az')
      : 'Geçen ayın aynı dönemiyle aynı';
    const insight = select('spending-insight');
    const rising = [...summary.categories].filter(row => row.change > 0).sort((a, b) => b.change - a.change)[0];
    const falling = [...summary.categories].filter(row => row.change < 0).sort((a, b) => a.change - b.change)[0];
    insight.hidden = !hasPrevious || masked() || !(rising || falling);
    const observations = [];
    if (rising) observations.push(spendingCategories[rising.key] + ' ' + format(rising.change)
      + ' arttı. Geçen ayki seviyeye dönersen bu kadar daha az harcarsın.');
    if (falling) observations.push(spendingCategories[falling.key] + ' ' + format(-falling.change) + ' azaldı.');
    insight.textContent = insight.hidden ? '' : observations.join(' ');
    select('spending-categories-empty').hidden = Boolean(summary.categories.length);
    select('spending-categories').replaceChildren(...summary.categories.map(row => {
      const item = element('li', '', 'spending-category-row');
      const control = button('', () => {
        month.value = today.slice(0, 7);
        categoryFilter.value = row.key;
        search.value = '';
        show('entries');
      }, 'spending-category-button');
      const title = element('strong', spendingCategories[row.key]);
      const detail = element('span', format(row.current));
      if (!masked() && hasPrevious && row.change) {
        detail.append(element('small', (row.change > 0 ? '+' : '−') + format(Math.abs(row.change))));
      }
      control.append(title, detail);
      item.append(control);
      return item;
    }));
    const visibility = select('spending-visibility');
    visibility.setAttribute('aria-pressed', String(masked()));
    visibility.setAttribute('aria-label', masked() ? 'Tutarları göster' : 'Tutarları gizle');
    visibility.querySelector('use').setAttribute('href', masked() ? '#i-eye-off' : '#i-eye');
    select('spending-monthly').textContent = plans.length ? 'Aylık karşılığı ' + format(monthlyEquivalent(plans)) : 'Henüz abonelik eklenmedi.';
    select('spending-upcoming').replaceChildren(...plans.filter(item => item.due).slice(0, 3).map(({ row, due }) => {
      const item = element('li', '', 'spending-row');
      item.append(element('strong', row.title), element('span', dueText(due, today), 'insight-note'));
      return item;
    }));
  }

  function renderEntries(rows, today) {
    const currentMonth = today.slice(0, 7);
    const selected = month.value;
    const available = [...new Set([currentMonth, ...rows.map(row => row.date.slice(0, 7))])].sort().reverse();
    month.replaceChildren(new Option('Tüm aylar', 'all'), ...available.map(key =>
      new Option(monthFormat.format(new Date(key + '-01T00:00:00Z')), key)));
    month.value = selected === 'all' || available.includes(selected) ? selected : currentMonth;
    const term = search.value.trim().toLocaleLowerCase('tr-TR');
    const shown = rows.filter(row => (month.value === 'all' || row.date.startsWith(month.value))
      && (!categoryFilter.value || row.category === categoryFilter.value)
      && (!term || (row.title + ' ' + spendingCategories[row.category]).toLocaleLowerCase('tr-TR').includes(term)))
      .sort((a, b) => b.date.localeCompare(a.date) || b.updatedAt - a.updatedAt);
    select('spending-list-note').textContent = shown.length ? 'Toplam ' + format(shown.reduce((sum, row) => sum + row.cents, 0))
      : 'Bu seçimde harcama yok.';
    select('spending-list').replaceChildren(...shown.map(row => {
      const item = element('li', '', 'spending-row');
      const copy = element('div');
      const meta = [dateText(row.date), spendingCategories[row.category]];
      if (row.source === 'goal') meta.push('Hedeften');
      if (row.source === 'subscription') meta.push('Abonelik ödemesi');
      copy.append(element('strong', row.title || spendingCategories[row.category]),
        element('p', meta.join(' · '), 'insight-note'));
      const controls = element('div', '', 'spending-row-actions');
      controls.append(element('strong', format(row.cents)), button('Düzenle', () => openEditor('expenses', row)));
      item.append(copy, controls);
      return item;
    }));
  }

  function monthlyEquivalent(plans) {
    return Math.round(plans.reduce((sum, { row }) => sum + row.cents / (row.interval === 'yearly' ? 12 : 1), 0));
  }

  function dueText(due, today) {
    if (!due) return 'Son ödeme kaydedildi';
    return due < today ? 'Gecikti · ' + dateText(due) : due === today ? 'Bugün' : dateText(due);
  }

  async function pay(id, due) {
    if (pendingPayments.has(id)) return;
    pendingPayments.add(id);
    const account = scope();
    try {
      await changeLedger(current => recordSubscriptionPayment(current, id, due), account);
      if (account === scope()) say('Abonelik ödemesi harcamalara eklendi.');
    } catch (failure) {
      if (account === scope()) say(failure.message);
    } finally {
      pendingPayments.delete(id);
      render();
    }
  }

  function renderSubscriptions(plans, today) {
    select('subscription-total').textContent = plans.length ? 'Aylık karşılığı ' + format(monthlyEquivalent(plans)) : 'Henüz abonelik eklenmedi.';
    select('subscriptions-list').replaceChildren(...plans.map(({ row, due }) => {
      const item = element('li', '', 'spending-row');
      const copy = element('div');
      copy.append(element('strong', row.title),
        element('p', subscriptionNames[row.interval] + ' · ' + format(row.cents), 'insight-note'),
        element('p', 'Sıradaki ödeme · ' + dueText(due, today), 'insight-note'));
      const controls = element('div', '', 'spending-row-actions');
      const markPaid = button('Ödendi', () => { markPaid.disabled = true; pay(row.id, due); });
      markPaid.disabled = !due || pendingPayments.has(row.id);
      controls.append(button('Düzenle', () => openEditor('subscriptions', row)), markPaid);
      item.append(copy, controls);
      return item;
    }));
  }

  function render() {
    if (!active) return;
    const ledger = state();
    const today = dayInIstanbul();
    const rows = activeExpenses(ledger);
    const plans = (ledger.subscriptions ?? []).filter(row => !row.deleted)
      .map(row => ({ row, due: nextSubscriptionDue(row, ledger.expenses) }))
      .sort((a, b) => (a.due ?? 'z').localeCompare(b.due ?? 'z') || a.row.title.localeCompare(b.row.title, 'tr'));
    // Keep the month options available for category links from the overview.
    renderEntries(rows, today);
    renderOverview(rows, plans, today);
    renderSubscriptions(plans, today);
  }

  month.addEventListener('change', render);
  categoryFilter.addEventListener('change', render);
  search.addEventListener('input', render);
  select('spending-visibility').addEventListener('click', () => select('visibility').click());
  return { render, syncArea, close() { if (editor.open) editor.close(); } };
}
