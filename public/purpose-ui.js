import { assets, parseUnits, scale } from './model.js';
import { movePurposeUnits, purposeCategories, purposeTime, readPurposes } from './purpose-model.js';

const select = id => document.getElementById(id);
const activeGoals = ledger => (ledger.purposeGoals ?? []).filter(goal => goal.closedAt === undefined);
const node = (tag, className, text) => {
  const element = document.createElement(tag);
  if (className) element.className = className;
  if (text !== undefined) element.textContent = text;
  return element;
};

export function setupPurposeUI({ state, funds, scope, changeLedger, say, spend, value, quantity, masked }) {
  const editor = select('purpose-dialog');
  const transfer = select('purpose-transfer-dialog');
  const completion = select('purpose-complete-dialog');
  const name = select('purpose-name');
  const category = select('purpose-category');
  const currency = select('purpose-currency');
  const target = select('purpose-amount');
  const from = select('purpose-from');
  const to = select('purpose-to');
  const asset = select('purpose-asset');
  const cards = select('purpose-cards');
  const nodes = new Map();
  const formatters = new Map(['TRY', 'USD'].map(code => [code,
    new Intl.NumberFormat('tr-TR', { style: 'currency', currency: code, currencyDisplay: 'narrowSymbol' })]));
  let editing;
  let completing;
  let editingScope;
  let transferScope;
  let completionScope;
  category.replaceChildren(...Object.entries(purposeCategories).map(([key, label]) => new Option(label, key)));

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

  function openEditor(goal) {
    editing = goal?.id;
    editingScope = scope();
    name.value = goal?.name ?? '';
    category.value = goal?.category ?? 'car';
    currency.value = goal?.currency ?? 'TRY';
    target.value = goal ? String(goal.units / scale).replace('.', ',') : '';
    select('purpose-dialog-title').textContent = goal ? 'Amaçlı hedefi düzenle' : 'Amaçlı hedef ekle';
    error('purpose-error');
    editor.showModal();
  }

  select('new-purpose').addEventListener('click', () => openEditor());
  submit('purpose-form', editor, 'purpose-error', async () => {
    const units = parseUnits(target.value, { groupThousands: true });
    const title = name.value.trim();
    if (!title || !units || units % (scale / 100)) throw new Error('Hedef adı ve en fazla iki ondalıklı geçerli bir tutar gir.');
    const key = editingScope;
    const isEdit = Boolean(editing);
    const id = editing ?? crypto.randomUUID();
    const fields = { id, name: title, category: category.value, currency: currency.value, units };
    await changeLedger(current => {
      const goals = current.purposeGoals ?? [];
      if (isEdit && !activeGoals(current).some(goal => goal.id === id)) throw new Error('Bu hedef tamamlanmış.');
      return { ...current, ...readPurposes([...goals.filter(goal => goal.id !== id),
        { ...fields, updatedAt: purposeTime(current) }], current.purposeMoves) };
    }, key);
    if (key === scope()) { editor.close(); say('Hedef kaydedildi.'); }
  });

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
    completing = goal.id;
    completionScope = scope();
    select('purpose-complete-note').textContent = goal.name + ' kapanacak. Kalan varlıklar serbest birikime aktarılacak.';
    error('purpose-complete-error');
    completion.showModal();
  }

  submit('purpose-complete-form', completion, 'purpose-complete-error', async () => {
    const key = completionScope;
    const id = completing;
    await changeLedger(current => {
      if (!activeGoals(current).some(goal => goal.id === id)) throw new Error('Bu hedef zaten tamamlanmış.');
      const at = purposeTime(current);
      return { ...current, ...readPurposes(current.purposeGoals.map(goal => goal.id === id
        ? { ...goal, closedAt: at, updatedAt: at } : goal), current.purposeMoves) };
    }, key);
    if (key === scope()) { completion.close(); say('Hedef tamamlandı.'); }
  });

  function card(goal) {
    const item = node('li', 'purpose-card');
    const title = node('h3');
    const kind = node('p', 'insight-note');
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
    addButton('Düzenle', openEditor);
    addButton('Tamamla', openCompletion);
    item.append(title, kind, amounts, progress, note, assetsNote, actions);
    return { item, title, kind, amounts, progress, note, assetsNote, actions, spendButton, transferButton };
  }

  function render() {
    const ledger = state();
    const goals = [...(ledger.purposeGoals ?? [])].sort((a, b) => Number(a.closedAt !== undefined) - Number(b.closedAt !== undefined)
      || a.name.localeCompare(b.name, 'tr') || a.id.localeCompare(b.id));
    const count = activeGoals(ledger).length;
    select('purpose-overview').textContent = count ? count + ' aktif amaçlı hedef' : 'Aktif amaçlı hedef yok.';
    select('purpose-empty').hidden = Boolean(goals.length);
    const active = new Set(goals.map(goal => goal.id));
    for (const [id, view] of nodes) {
      if (!active.has(id)) { view.item.remove(); nodes.delete(id); }
    }
    for (const [index, goal] of goals.entries()) {
      if (!nodes.has(goal.id)) nodes.set(goal.id, card(goal));
      const view = nodes.get(goal.id);
      if (cards.children[index] !== view.item) cards.insertBefore(view.item, cards.children[index] ?? null);
      view.title.textContent = goal.name;
      view.kind.textContent = purposeCategories[goal.category];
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
      view.assetsNote.textContent = closed || hide ? '' : [...held].map(([code, units]) => quantity(code, units)).join(' · ');
    }
  }

  return { render, close() { for (const dialog of [editor, transfer, completion]) if (dialog.open) dialog.close(); } };
}

export function showPortfolioPage(page) {
  const changed = document.querySelector('[data-page]:not([hidden])')?.dataset.page !== page;
  for (const panel of document.querySelectorAll('[data-page]')) panel.hidden = panel.dataset.page !== page;
  for (const tab of document.querySelectorAll('[data-page-tab]')) tab.setAttribute('aria-pressed', String(tab.dataset.pageTab === page));
  if (page === 'history' && select('history-body').hidden) select('history-section-toggle').click();
  if (changed) window.scrollTo(0, 0);
}
