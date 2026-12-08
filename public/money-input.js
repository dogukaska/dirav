import { parseUnits, scaleFor } from './model.js';

const separator = '\u202f';
const groupDigits = digits => digits.replace(/\B(?=(\d{3})+(?!\d))/g, separator);
const formatter = new Intl.NumberFormat('tr-TR');
const aliases = { TRY: ['₺', 'TL', 'TRY'], GBP: ['£', 'GBP'], EUR: ['€', 'EUR'], USD: ['$', 'USD'], BTC: ['₿', 'BTC'], ETH: ['Ξ', 'ETH'] };

export function formatAmount(units, precision, minimum = 0) {
  const digits = String(units).padStart(precision + 1, '0');
  const whole = groupDigits(digits.slice(0, -precision));
  const fraction = digits.slice(-precision).replace(/0+$/, '').padEnd(minimum, '0');
  return fraction ? `${whole},${fraction}` : whole;
}

function pasteNumber(text, currency, unit) {
  let raw = text.trim();
  const tokens = aliases[currency] ?? [unit];
  for (const token of tokens) {
    if (!token) continue;
    if (raw.toUpperCase().startsWith(token)) raw = raw.slice(token.length).trim();
    if (raw.toUpperCase().endsWith(token)) raw = raw.slice(0, -token.length).trim();
  }
  if (/^\d{1,3}(,\d{3})+\.\d+$/.test(raw)) raw = raw.replaceAll(',', '').replace('.', ',');
  return /^[\d., \u00a0\u202f]+$/.test(raw) ? raw : null;
}

export function setupMoneyInput(input, { code = () => undefined, currency = code, unit = () => '', money = false, error, scale = () => scaleFor(code()) } = {}) {
  const read = () => parseUnits(input.value, { code: code(), groupThousands: money });
  const digits = () => String(scale()).length - 1;
  const minimum = money ? 2 : 0;
  input.setAttribute('role', 'spinbutton');
  input.setAttribute('aria-valuemin', '0');
  input.setAttribute('aria-keyshortcuts', 'ArrowUp ArrowDown');

  function update() {
    const units = read();
    if (units === null) input.removeAttribute('aria-valuenow');
    else input.setAttribute('aria-valuenow', String(units / scale()));
    input.setAttribute('aria-valuetext', input.value.trim() ? `${input.value} ${unit()}`.trim() : 'Boş');
  }

  function commit(units) {
    input.value = units ? formatAmount(units, digits(), minimum) : '';
    input.dispatchEvent(new Event('input', { bubbles: true }));
  }

  function nudge(amount) {
    if (input.disabled || (input.value.trim() && read() === null)) return;
    const next = Math.max(0, (read() ?? 0) + Math.round(amount * scale()));
    if (!Number.isSafeInteger(next) || (next && parseUnits(formatAmount(next, digits()), { code: code() }) === null)) return;
    commit(next);
  }

  input.addEventListener('focus', update);
  input.addEventListener('blur', () => {
    const units = read();
    if (units !== null) input.value = formatAmount(units, digits(), minimum);
    if (input.value.trim() && units === null) input.setAttribute('aria-invalid', 'true');
    update();
  });
  input.addEventListener('input', () => {
    const raw = input.value;
    const draft = /^([\d\u202f]+)(,\d*)?$/.exec(raw);
    if (draft) {
      const next = groupDigits(draft[1].replaceAll(separator, '')) + (draft[2] ?? '');
      if (next !== raw) {
        const before = raw.slice(0, input.selectionStart).replaceAll(separator, '').length;
        let caret = 0;
        for (let count = 0; count < before && caret < next.length; caret++) {
          if (next[caret] !== separator) count++;
        }
        input.value = next;
        input.setSelectionRange(caret, caret);
      }
    }
    if (!error || error.hidden) input.removeAttribute('aria-invalid');
    update();
  });
  input.addEventListener('beforeinput', event => {
    const at = input.selectionStart;
    if (at !== input.selectionEnd) return;
    const backward = event.inputType === 'deleteContentBackward' && input.value[at - 1] === separator;
    const forward = event.inputType === 'deleteContentForward' && input.value[at] === separator;
    if (!event.cancelable || (!backward && !forward)) return;
    event.preventDefault();
    input.setRangeText('', backward ? at - 2 : at, backward ? at : at + 2, 'end');
    input.dispatchEvent(new Event('input', { bubbles: true }));
  });
  input.addEventListener('paste', event => {
    const raw = event.clipboardData?.getData('text');
    if (!raw) return;
    const normalized = pasteNumber(raw, currency(), unit().toUpperCase());
    if (normalized === null || normalized === raw) return;
    event.preventDefault();
    input.setRangeText(normalized, input.selectionStart, input.selectionEnd, 'end');
    input.dispatchEvent(new Event('input', { bubbles: true }));
  });
  input.addEventListener('keydown', event => {
    if (!['ArrowUp', 'ArrowDown'].includes(event.key) || event.altKey || event.ctrlKey || event.metaKey) return;
    event.preventDefault();
    const step = digits() === 8 ? .001 : 1;
    nudge((event.key === 'ArrowUp' ? 1 : -1) * step * (event.shiftKey ? 10 : 1));
  });

  return { nudge, update };
}

export function setupGoalPresets(container, currency, field) {
  function render() {
    const dollar = currency.value === 'USD';
    const presets = dollar ? [100, 500, 1_000] : [1_000, 5_000, 10_000];
    container.replaceChildren(...presets.map(amount => {
      const button = document.createElement('button');
      button.type = 'button';
      button.className = 'money-preset';
      button.textContent = '+' + formatter.format(amount);
      button.setAttribute('aria-label', `${formatter.format(amount)} ${dollar ? 'USD' : 'TL'} ekle`);
      button.addEventListener('click', () => field.nudge(amount));
      return button;
    }));
  }
  currency.addEventListener('change', render);
  return render;
}
