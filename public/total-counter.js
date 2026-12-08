function digits(parts) {
  let place = parts.reduce((sum, part) => sum + (part.type === 'integer' ? part.value.length : 0), 0);
  let fraction = 0;
  return parts.flatMap(({ type, value }) => {
    if (type === 'integer') return [...value].map(text => ({ text, key: 'i' + --place }));
    if (type === 'fraction') return [...value].map(text => ({ text, key: 'f' + fraction++ }));
    return [{ text: value, type }];
  });
}

export function setupTotalCounter(visual, readout) {
  const reduceMotion = matchMedia('(prefers-reduced-motion: reduce)');
  let previous;
  let active = [];

  function finish() {
    for (const animation of active) animation.cancel();
    active = [];
    visual.querySelectorAll('.total-digit-out').forEach(node => node.remove());
  }
  reduceMotion.addEventListener('change', () => { if (reduceMotion.matches) finish(); });

  return (value, currency, formatter, animate) => {
    const parts = typeof value === 'number' ? formatter.formatToParts(value) : [];
    const formatted = parts.length ? parts.map(({ value }) => value).join('') : value;
    if (previous?.formatted === formatted && previous.currency === currency) return;
    finish();
    readout.textContent = formatted;
    const next = digits(parts);
    const moving = animate && !reduceMotion.matches && previous?.currency === currency
      && typeof previous.value === 'number' && typeof value === 'number';
    const before = new Map(moving ? previous.digits.filter(part => part.key).map(part => [part.key, part.text]) : []);
    const direction = value > previous?.value ? 1 : -1;
    previous = { currency, formatted, value, digits: next };

    if (!parts.length) {
      visual.textContent = formatted;
      return;
    }
    const fragment = document.createDocumentFragment();
    const decimals = document.createElement('span');
    decimals.className = 'total-decimals';
    let group = fragment;
    const rolling = [];
    for (const part of next) {
      if (part.type === 'decimal') {
        fragment.append(decimals);
        group = decimals;
      }
      const old = before.get(part.key);
      if (!moving || !part.key || old === part.text) {
        group.append(part.text);
        continue;
      }
      const cell = document.createElement('span');
      cell.className = 'total-digit';
      const incoming = document.createElement('span');
      incoming.className = 'total-digit-in';
      incoming.textContent = part.text;
      const outgoing = document.createElement('span');
      outgoing.className = 'total-digit-out';
      outgoing.textContent = old ?? '';
      cell.append(incoming, outgoing);
      group.append(cell);
      rolling.push({ incoming, outgoing });
    }
    visual.replaceChildren(fragment);
    for (const { incoming, outgoing } of rolling) {
      const timing = { duration: 240, easing: 'cubic-bezier(.2,.65,.25,1)' };
      const enter = incoming.animate([{ transform: `translateY(${direction * 100}%)`, opacity: .55 }, { transform: 'none', opacity: 1 }], timing);
      const leave = outgoing.animate([{ transform: 'none', opacity: 1 }, { transform: `translateY(${-direction * 100}%)`, opacity: .35 }], timing);
      leave.onfinish = () => {
        outgoing.remove();
        active = active.filter(animation => animation !== enter && animation !== leave);
      };
      active.push(enter, leave);
    }
  };
}
