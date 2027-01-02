const previewCount = 3;
const svgNS = 'http://www.w3.org/2000/svg';
const colors = { GRA: '#c09446', USD: '#398571', GUMUS: '#77899a', GBP: '#856ba3', EUR: '#5079ad', BTC: '#cf7345', ETH: '#7979c6', TRY: '#799752' };
const other = ['#637975', '#aa7796', '#aa9764'];
const percent = new Intl.NumberFormat('tr-TR', { style: 'percent', maximumFractionDigits: 1 });
const shareText = share => share < .001 ? '<' + percent.format(.001) : percent.format(share);

const compactFormats = new Map();
export function compactAmount(value, currency, digits = 3) {
  const key = currency + digits;
  if (!compactFormats.has(key)) {
    compactFormats.set(key, new Intl.NumberFormat('tr-TR', {
      style: 'currency', currency, currencyDisplay: 'narrowSymbol',
      notation: 'compact', maximumSignificantDigits: digits,
    }));
  }
  return compactFormats.get(key).format(value);
}

// Compare the rendered amount with the space left after padding, including after rotation.
function fitAmount(label) {
  if (!label.clientWidth) return;
  const { full, value, currency } = label.dataset;
  label.textContent = full;
  for (const digits of [3, 2, 1]) {
    if (label.scrollWidth <= label.clientWidth) break;
    label.textContent = compactAmount(Number(value), currency, digits);
  }
}

export function setupAllocation(prefix = 'allocation', palette = colors) {
  const select = name => document.getElementById(prefix + '-' + name);
  const layout = select('layout');
  const ring = select('segments');
  const list = select('bars');
  const label = select('label');
  const amount = select('amount');
  const share = select('share');
  const more = document.createElement('button');
  more.type = 'button';
  more.className = 'quiet';
  more.setAttribute('aria-controls', list.id);
  layout.append(more);
  let expanded = false;
  function updateList() {
    more.hidden = entries.length <= previewCount;
    more.textContent = expanded ? 'Daha az göster' : 'Tümünü göster (' + entries.length + ')';
    more.setAttribute('aria-expanded', String(expanded));
    entries.forEach(({code}, i) => { elements.get(code).item.hidden = i >= previewCount && !expanded; });
  }
  more.addEventListener('click', () => { expanded = !expanded; updateList(); });
  let entries = [];
  let format;
  let pinned;
  let preview;
  let total = 0;
  const elements = new Map();
  const observer = new ResizeObserver(changes => {
    for (const {target} of changes) fitAmount(target);
  });

  function readout() {
    const active = preview ?? pinned;
    const item = entries.find(entry => entry.code === active);
    label.textContent = item?.label ?? 'Toplam';
    amount.textContent = item?.amount ?? format(total);
    share.textContent = item ? shareText(item.value / total) : '';
    for (const { code } of entries) {
      const { button, part } = elements.get(code);
      if (!button.dataset.holding) button.setAttribute('aria-pressed', String(code === pinned));
      part.classList.toggle('dimmed', Boolean(item && code !== active));
    }
  }

  function selectPart(code) {
    pinned = code === pinned ? undefined : code;
    preview = undefined;
    readout();
  }

  function createPart({ code, label: name }) {
    const part = document.createElementNS(svgNS, 'path');
    for (const [attribute, value] of Object.entries({ d: 'M5 50 A45 45 0 0 1 95 50', pathLength: 100 })) part.setAttribute(attribute, value);
    part.setAttribute('class', 'allocation-arc');
    const tint = palette[code] ?? other[[...code].reduce((sum, char) => sum + char.charCodeAt(0), 0) % other.length];
    part.setAttribute('stroke', tint);
    const item = document.createElement('li');
    const button = document.createElement('button');
    button.type = 'button';
    button.className = 'allocation-item';
    if (prefix === 'allocation') {
      button.dataset.holding = code;
      button.setAttribute('aria-haspopup', 'dialog');
    }
    const mark = document.createElement('span');
    mark.className = 'allocation-swatch';
    mark.setAttribute('aria-hidden', 'true');
    mark.style.backgroundColor = tint;
    const nameLabel = document.createElement('span');
    nameLabel.textContent = name;
    const shareLabel = document.createElement('strong');
    const valueLabel = document.createElement('b');
    observer.observe(valueLabel);
    button.append(mark, nameLabel, valueLabel, shareLabel);
    item.append(button);
    for (const target of [button, part]) {
      target.addEventListener('pointerenter', event => {
        if (event.pointerType === 'mouse') { preview = code; readout(); }
      });
      target.addEventListener('pointerleave', () => { preview = undefined; readout(); });
      if (target === part || !button.dataset.holding) target.addEventListener('click', () => selectPart(code));
    }
    button.addEventListener('focus', () => { preview = code; readout(); });
    button.addEventListener('blur', () => { preview = undefined; readout(); });
    const nodes = { part, item, button, shareLabel, valueLabel };
    elements.set(code, nodes);
    return nodes;
  }

  list.addEventListener('keydown', event => {
    const index = entries.findIndex(({ code }) => elements.get(code).button === event.target);
    if (index < 0) return;
    if (event.key === 'Escape') {
      pinned = preview = undefined;
      readout();
      return;
    }
    const offsets = { ArrowUp: -1, ArrowDown: 1, ArrowLeft: -1, ArrowRight: 1 };
    let next;
    if (Object.hasOwn(offsets, event.key)) next = (index + offsets[event.key] + entries.length) % entries.length;
    else if (event.key === 'Home') next = 0;
    else if (event.key === 'End') next = entries.length - 1;
    else return;
    event.preventDefault();
    if (next >= previewCount && !expanded) { expanded = true; updateList(); }
    elements.get(entries[next].code).button.focus();
  });

  return (data, formatted, currency = 'TRY') => {
    format = formatted;
    const next = data.filter(item => item.value > 0).sort((a, b) => b.value - a.value);
    const changed = next.map(item => item.code).join() !== entries.map(item => item.code).join();
    entries = next;
    total = entries.reduce((sum, item) => sum + item.value, 0);
    layout.hidden = !entries.length;
    if (changed) {
      const active = new Set(entries.map(item => item.code));
      if (!active.has(pinned)) pinned = undefined;
      if (!active.has(preview)) preview = undefined;
      for (const [code, row] of elements) {
        if (active.has(code)) continue;
        observer.unobserve(row.valueLabel);
        elements.delete(code);
      }
      const nodes = entries.map(item => elements.get(item.code) ?? createPart(item));
      ring.replaceChildren(...nodes.map(row => row.part));
      list.replaceChildren(...nodes.map(row => row.item));
      updateList();
    }
    let at = 0;
    for (const { code, label: name, value, amount } of entries) {
      const { part, button, shareLabel, valueLabel } = elements.get(code);
      const portion = value / total;
      const turns = portion * 100;
      const gap = entries.length === 1 ? 0 : Math.min(1.1, turns / 3);
      part.setAttribute('stroke-dasharray', `${turns - gap} ${100 - turns + gap}`);
      part.setAttribute('stroke-dashoffset', String(-at - gap / 2));
      at += turns;
      if (valueLabel.dataset.full !== amount) {
        valueLabel.dataset.full = amount;
        valueLabel.dataset.value = prefix === 'allocation' ? value : value / 100;
        valueLabel.dataset.currency = currency;
        valueLabel.title = amount;
        valueLabel.textContent = amount;
        fitAmount(valueLabel);
      }
      shareLabel.textContent = shareText(portion);
      button.setAttribute('aria-label', `${name}, ${amount}, ${shareText(portion)}`);
    }
    readout();
  };
}
