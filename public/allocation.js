const svgNS = 'http://www.w3.org/2000/svg';
const colors = { GRA: '#c09446', USD: '#398571', GUMUS: '#77899a', GBP: '#856ba3', EUR: '#5079ad', BTC: '#cf7345', ETH: '#7979c6', TRY: '#799752' };
const other = ['#637975', '#aa7796', '#aa9764'];
const percent = new Intl.NumberFormat('tr-TR', { style: 'percent', maximumFractionDigits: 1 });
const shareText = share => share < .001 ? '<' + percent.format(.001) : percent.format(share);

export function setupAllocation() {
  const select = id => document.getElementById(id);
  const layout = select('allocation-layout');
  const ring = select('allocation-segments');
  const list = select('allocation-bars');
  const label = select('allocation-label');
  const amount = select('allocation-amount');
  const share = select('allocation-share');
  let entries = [];
  let format;
  let pinned;
  let preview;
  let total = 0;
  const elements = new Map();

  function readout() {
    const active = preview ?? pinned;
    const item = entries.find(entry => entry.code === active);
    label.textContent = item?.label ?? 'Toplam';
    amount.textContent = item?.amount ?? format(total);
    share.textContent = item ? shareText(item.value / total) : '';
    for (const { code } of entries) {
      const { button, part } = elements.get(code);
      button.setAttribute('aria-pressed', String(code === pinned));
      part.classList.toggle('dimmed', Boolean(item && code !== active));
    }
  }

  function selectPart(code) {
    pinned = code === pinned ? undefined : code;
    preview = undefined;
    readout();
  }

  function createPart({ code, label: name }) {
    const part = document.createElementNS(svgNS, 'circle');
    for (const [attribute, value] of Object.entries({ cx: 50, cy: 50, r: 41, pathLength: 100 })) part.setAttribute(attribute, value);
    part.setAttribute('class', 'allocation-arc');
    const tint = colors[code] ?? other[[...code].reduce((sum, char) => sum + char.charCodeAt(0), 0) % other.length];
    part.setAttribute('stroke', tint);
    const item = document.createElement('li');
    const button = document.createElement('button');
    button.type = 'button';
    button.className = 'allocation-item';
    const mark = document.createElement('span');
    mark.className = 'allocation-swatch';
    mark.setAttribute('aria-hidden', 'true');
    mark.style.backgroundColor = tint;
    const nameLabel = document.createElement('span');
    nameLabel.textContent = name;
    const shareLabel = document.createElement('strong');
    button.append(mark, nameLabel, shareLabel);
    item.append(button);
    for (const target of [button, part]) {
      target.addEventListener('pointerenter', event => {
        if (event.pointerType === 'mouse') { preview = code; readout(); }
      });
      target.addEventListener('pointerleave', () => { preview = undefined; readout(); });
      target.addEventListener('click', () => selectPart(code));
    }
    button.addEventListener('focus', () => { preview = code; readout(); });
    button.addEventListener('blur', () => { preview = undefined; readout(); });
    const nodes = { part, item, button, shareLabel };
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
    elements.get(entries[next].code).button.focus();
  });

  return (data, formatted) => {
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
      for (const code of elements.keys()) if (!active.has(code)) elements.delete(code);
      const nodes = entries.map(item => elements.get(item.code) ?? createPart(item));
      ring.replaceChildren(...nodes.map(row => row.part));
      list.replaceChildren(...nodes.map(row => row.item));
    }
    let at = 0;
    for (const { code, label: name, value, amount } of entries) {
      const { part, button, shareLabel } = elements.get(code);
      const portion = value / total;
      const turns = portion * 100;
      const gap = entries.length === 1 ? 0 : Math.min(1.1, turns / 3);
      part.setAttribute('stroke-dasharray', `${turns - gap} ${100 - turns + gap}`);
      part.setAttribute('stroke-dashoffset', String(-at - gap / 2));
      at += turns;
      shareLabel.textContent = shareText(portion);
      button.setAttribute('aria-label', `${name}, ${amount}, ${shareText(portion)}`);
    }
    readout();
  };
}
