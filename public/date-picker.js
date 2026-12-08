import { dayInIstanbul, validDate } from './model.js';

const dayMs = 86_400_000;
const monthName = new Intl.DateTimeFormat('tr-TR', { month: 'long', year: 'numeric', timeZone: 'UTC' });
const dayName = new Intl.DateTimeFormat('tr-TR', { dateStyle: 'full', timeZone: 'UTC' });
const shortDay = new Intl.DateTimeFormat('tr-TR', { weekday: 'short', timeZone: 'UTC' });
const toDate = value => new Date(`${value}T00:00:00Z`);
const iso = date => date.toISOString().slice(0, 10);
const shiftDays = (date, by) => new Date(+date + by * dayMs);
const monthStart = date => {
  const first = new Date(date);
  first.setUTCDate(1);
  return first;
};
const offsetMonday = date => (date.getUTCDay() + 6) % 7;

function shiftMonth(date, step) {
  const next = monthStart(date);
  next.setUTCMonth(next.getUTCMonth() + step + 1, 0);
  next.setUTCDate(Math.min(next.getUTCDate(), date.getUTCDate()));
  return next;
}

export function setupPurchaseCalendar(input) {
  const option = id => document.getElementById(id);
  const anchor = option('purchase-date-field');
  const trigger = option('purchase-calendar-button');
  const popup = option('purchase-calendar');
  const title = option('purchase-calendar-title');
  const days = option('purchase-calendar-days');
  const todayButton = option('purchase-calendar-today');
  const nextMonth = option('purchase-calendar-next');
  const previousMonth = option('purchase-calendar-previous');
  if (typeof popup.showPopover !== 'function') return;
  anchor.dataset.calendar = '';
  trigger.hidden = popup.hidden = false;
  let active;
  let month;
  const max = () => input.max || dayInIstanbul();
  const min = () => input.min || '0001-01-01';
  const weekdays = option('purchase-calendar-weekdays');
  weekdays.replaceChildren(...Array.from({ length: 7 }, (_, i) => {
    const label = document.createElement('span');
    label.textContent = shortDay.format(shiftDays(toDate('2024-01-01'), i));
    return label;
  }));

  function place() {
    if (!popup.matches(':popover-open')) return;
    const rect = anchor.getBoundingClientRect();
    const width = popup.offsetWidth;
    const height = popup.offsetHeight;
    const top = rect.bottom + height + 16 <= window.innerHeight ? rect.bottom + 6 : rect.top - height - 6;
    const left = Math.min(Math.max(8, rect.left), window.innerWidth - width - 8);
    popup.style.left = `${left}px`;
    popup.style.top = `${Math.max(8, Math.min(top, window.innerHeight - height - 8))}px`;
  }

  function render(focusDay) {
    const start = shiftDays(month, -offsetMonday(month));
    const chosen = input.value;
    const today = dayInIstanbul();
    title.textContent = monthName.format(month);
    previousMonth.disabled = iso(month) <= iso(monthStart(toDate(min())));
    nextMonth.disabled = iso(month) >= iso(monthStart(toDate(max())));
    todayButton.disabled = today < min() || today > max();
    days.replaceChildren(...Array.from({ length: 42 }, (_, i) => {
      const date = shiftDays(start, i);
      const key = iso(date);
      const button = document.createElement('button');
      button.type = 'button';
      button.className = 'calendar-day';
      button.dataset.day = key;
      button.textContent = String(date.getUTCDate());
      button.setAttribute('aria-label', dayName.format(date));
      button.setAttribute('aria-pressed', String(key === chosen));
      button.disabled = !validDate(key) || key < min() || key > max();
      button.tabIndex = key === active ? 0 : -1;
      if (date.getUTCMonth() !== month.getUTCMonth()) button.dataset.neighbor = '';
      if (key === today) button.setAttribute('aria-current', 'date');
      return button;
    }));
    if (focusDay) days.querySelector('[tabindex="0"]')?.focus({ preventScroll: true });
    place();
  }

  function move(date, focusDay) {
    const value = iso(date);
    active = value < min() ? min() : value > max() ? max() : value;
    month = monthStart(toDate(active));
    render(focusDay);
  }

  function close(focus) {
    if (popup.matches(':popover-open')) popup.hidePopover();
    if (focus) trigger.focus({ preventScroll: true });
  }

  function choose(value) {
    if (!validDate(value) || value < min() || value > max()) return;
    input.value = value;
    input.dispatchEvent(new Event('input', { bubbles: true }));
    input.dispatchEvent(new Event('change', { bubbles: true }));
    close(true);
  }

  function show() {
    const date = validDate(input.value) ? input.value : dayInIstanbul();
    move(toDate(date), false);
    popup.showPopover();
    place();
    days.querySelector('[tabindex="0"]')?.focus({ preventScroll: true });
  }

  trigger.addEventListener('click', event => {
    event.preventDefault();
    if (popup.matches(':popover-open')) close(true);
    else show();
  });
  trigger.addEventListener('keydown', event => {
    if (event.key !== 'ArrowDown' || popup.matches(':popover-open')) return;
    event.preventDefault();
    show();
  });
  popup.addEventListener('toggle', () => trigger.setAttribute('aria-expanded', String(popup.matches(':popover-open'))));
  popup.addEventListener('keydown', event => {
    if (event.key !== 'Escape') return;
    event.preventDefault();
    event.stopPropagation();
    close(true);
  });
  days.addEventListener('click', event => {
    const value = event.target.closest('[data-day]')?.dataset.day;
    if (value) choose(value);
  });
  days.addEventListener('keydown', event => {
    const date = toDate(event.target.dataset.day ?? active);
    const offsets = { ArrowLeft: -1, ArrowRight: 1, ArrowUp: -7, ArrowDown: 7, Home: -offsetMonday(date), End: 6 - offsetMonday(date) };
    if (Object.hasOwn(offsets, event.key)) move(shiftDays(date, offsets[event.key]), true);
    else if (event.key === 'PageUp' || event.key === 'PageDown') move(shiftMonth(date, (event.key === 'PageUp' ? -1 : 1) * (event.shiftKey ? 12 : 1)), true);
    else return;
    event.preventDefault();
  });
  previousMonth.addEventListener('click', () => move(shiftMonth(toDate(active), -1), false));
  nextMonth.addEventListener('click', () => move(shiftMonth(toDate(active), 1), false));
  todayButton.addEventListener('click', () => choose(dayInIstanbul()));
  input.closest('dialog').addEventListener('close', () => close(false));
  window.addEventListener('resize', place);
  window.addEventListener('scroll', place, true);
}
