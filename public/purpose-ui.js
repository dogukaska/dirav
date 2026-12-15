import { assertUnchanged, assets, parseUnits, scale } from './model.js';
import { movePurposeUnits, purposeTime, readPurposes } from './purpose-model.js';

const select = id => document.getElementById(id);
const activeGoals = ledger => (ledger.purposeGoals ?? []).filter(goal => goal.closedAt === undefined);
const node = (tag, className, text) => {
  const element = document.createElement(tag);
  if (className) element.className = className;
  if (text !== undefined) element.textContent = text;
  return element;
};

export function setupPurposeUI({ state, funds, scope, changeLedger, say, edit, spend, value, quantity, masked }) {
  const transfer = select('purpose-transfer-dialog');
  const completion = select('purpose-complete-dialog');
  const from = select('purpose-from');
  const to = select('purpose-to');
  const asset = select('purpose-asset');
  const cards = select('purpose-cards');
  const nodes = new Map();
  const formatters = new Map(['TRY', 'USD'].map(code => [code,
    new Intl.NumberFormat('tr-TR', { style: 'currency', currency: code, currencyDisplay: 'narrowSymbol' })]));
  let completing;
  let transferScope;
  let completionScope;

  function error(id, message = '') {
    const status = select(id);
    status.textContent = message;
    status.hidden = !message;
  }

  function submit(formId, dialog, errorId, operation) {
    select(formId).addEventListener('submit', async event => {
      event.preventDefault();
      const button = event.currentTarget.querySelector('button[type=submit]');
      if (button.disabled) return;
      button.disabled = true;
      error(errorId);
      try { await operation(); }
      catch (failure) { if (dialog.open) error(errorId, failure.message || 'İşlem kaydedilemedi.'); }
      finally { button.disabled = false; }
    });
  }

  function selectedFunds(id) {
    return id ? funds().pockets.get(id) ?? new Map() : funds().free;
  }

  function refreshTransfer() {
    const selected = asset.value;
    const available = selectedFunds(from.value);
    asset.replaceChildren(new Option('', ''), ...[...available].filter(([, units]) => units > 0)
      .map(([code]) => new Option(assets.get(code).name, code)));
    asset.value = available.has(selected) ? selected : asset.options[1]?.value ?? '';
    const code = asset.value;
    select('purpose-available').textContent = code
      ? masked() ? 'Aktarılabilir miktar gizli.' : 'Aktarılabilir ' + quantity(code, available.get(code))
      : 'Aktarılabilecek varlık yok.';
  }

  function openTransfer(goal, outgoing) {
    transferScope = scope();
    const options = [{ id: '', name: 'Serbest birikim' }, ...activeGoals(state())];
    from.replaceChildren(...options.map(row => new Option(row.name, row.id)));
    to.replaceChildren(...options.map(row => new Option(row.name, row.id)));
    from.value = outgoing ? goal.id : '';
    to.value = outgoing ? '' : goal.id;
    select('purpose-transfer-amount').value = '';
    error('purpose-transfer-error');
    refreshTransfer();
    transfer.showModal();
  }

  from.addEventListener('change', refreshTransfer);
  asset.addEventListener('change', refreshTransfer);
  submit('purpose-transfer-form', transfer, 'purpose-transfer-error', async () => {
    const key = transferScope;
    const code = asset.value;
    const units = parseUnits(select('purpose-transfer-amount').value, { code });
    if (!units) throw new Error('Geçerli bir miktar gir.');
    const source = from.value;
    const destination = to.value;
    await changeLedger(current => movePurposeUnits(current, source, destination, code, units), key);
    if (key === scope()) { transfer.close(); say('Birikim aktarıldı.'); }
  });

  function openCompletion(goal) {
    completing = goal;
    completionScope = scope();
    select('purpose-complete-note').textContent = goal.name + ' kapanacak. Kalan varlıklar serbest birikime aktarılacak.';
    error('purpose-complete-error');
    completion.showModal();
  }

  submit('purpose-complete-form', completion, 'purpose-complete-error', async () => {
    const key = completionScope;
    const expected = completing, id = expected.id;
    await changeLedger(current => {
      const goal = activeGoals(current).find(row => row.id === id);
      if (!goal) throw new Error('Bu hedef zaten tamamlanmış.');
      assertUnchanged(goal, expected);
      const at = purposeTime(current);
      return { ...current, ...readPurposes(current.purposeGoals.map(goal => goal.id === id
        ? { ...goal, closedAt: at, updatedAt: at } : goal), current.purposeMoves) };
    }, key);
    if (key === scope()) { completion.close(); say('Hedef tamamlandı.'); }
  });

  function card(goal) {
    const item = node('li', 'purpose-card');
    const title = node('h3');
    const amounts = node('p', 'goal-amounts');
    const progress = node('progress');
    progress.max = 1;
    const note = node('p', 'insight-note');
    const assetsNote = node('p', 'insight-note');
    const actions = node('div', 'purpose-actions');
    const addButton = (label, action) => {
      const control = node('button', 'quiet', label);
      control.type = 'button';
      control.addEventListener('click', () => {
        const current = activeGoals(state()).find(row => row.id === goal.id);
        if (current) action(current);
      });
      actions.append(control);
      return control;
    };
    addButton('Ayır', row => openTransfer(row, false));
    const spendButton = addButton('Hedeften harca', row => spend(row.id));
    const transferButton = addButton('Aktar', row => openTransfer(row, true));
    addButton('Düzenle', edit);
    addButton('Tamamla', openCompletion);
    item.append(title, amounts, progress, note, assetsNote, actions);
    return { item, title, amounts, progress, note, assetsNote, actions, spendButton, transferButton };
  }

  function render() {
    const ledger = state();
    const goals = [...(ledger.purposeGoals ?? [])].sort((a, b) => Number(a.closedAt !== undefined) - Number(b.closedAt !== undefined)
      || a.name.localeCompare(b.name, 'tr') || a.id.localeCompare(b.id));
    select('purpose-empty').hidden = Boolean(ledger.goal?.units || goals.length);
    const active = new Set(goals.map(goal => goal.id));
    for (const [id, view] of nodes) {
      if (!active.has(id)) { view.item.remove(); nodes.delete(id); }
    }
    for (const [index, goal] of goals.entries()) {
      if (!nodes.has(goal.id)) nodes.set(goal.id, card(goal));
      const view = nodes.get(goal.id);
      if (cards.children[index] !== view.item) cards.insertBefore(view.item, cards.children[index] ?? null);
      view.title.textContent = goal.name;
      const closed = goal.closedAt !== undefined;
      const held = selectedFunds(goal.id);
      const { total, missing, stale, positions } = value(goal.currency, held);
      const target = goal.units / scale;
      const formatter = formatters.get(goal.currency);
      const hide = masked();
      view.actions.hidden = closed;
      view.spendButton.disabled = view.transferButton.disabled = !held.size;
      view.progress.hidden = closed || hide || missing;
      view.progress.value = view.progress.hidden ? 0 : Math.min(1, total / target);
      view.progress.setAttribute('aria-label', goal.name + ' ilerlemesi');
      view.amounts.hidden = closed;
      view.amounts.textContent = closed ? '' : hide ? '••••' : (missing && !positions.length ? '—' : formatter.format(total)) + ' / ' + formatter.format(target);
      view.note.textContent = closed ? 'Tamamlandı' : hide ? '' : missing ? 'Kur eksik · ilerleme kısmi'
        : [total >= target ? 'Hedefe ulaşıldı' : 'Kalan ' + formatter.format(target - total), stale ? 'Son alınan fiyatlarla' : ''].filter(Boolean).join(' · ');
      view.assetsNote.textContent = closed || hide ? '' : [goal.date ? 'Hedef: '+goal.date.split('-').reverse().join('.') : '', ...[...held].map(([code, units]) => quantity(code, units))].filter(Boolean).join(' · ');
    }
  }

  return { render, close() { for (const dialog of [transfer, completion]) if (dialog.open) dialog.close(); } };
}

export function showPortfolioPage(page) {
  const changed = document.querySelector('[data-page]:not([hidden])')?.dataset.page !== page;
  for (const panel of document.querySelectorAll('[data-page]')) panel.hidden = panel.dataset.page !== page;
  for (const tab of document.querySelectorAll('[data-page-tab]')) tab.setAttribute('aria-pressed', String(tab.dataset.pageTab === page));
  if (page === 'history' && select('history-body').hidden) select('history-section-toggle').click();
  if (changed) window.scrollTo(0, 0);
}
