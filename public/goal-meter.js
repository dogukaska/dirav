import { assets } from './model.js';

const categories = [
  ['metals', 'Altın ve gümüş'],
  ['currency', 'Döviz'],
  ['crypto', 'Kripto'],
  ['lira', 'Türk lirası'],
  ['remaining', 'Kalan'],
  ['unpriced', 'Kuru eksik'],
];

export function goalSegments(positions, target, missing) {
  const values = new Map();
  let total = 0;
  for (const { code, value } of positions) {
    const family = assets.get(code).family;
    const group = family === 'gold' || family === 'silver' ? 'metals'
      : family === 'btc' || family === 'eth' ? 'crypto'
      : code === 'TRY' ? 'lira' : 'currency';
    values.set(group, (values.get(group) ?? 0) + value);
    total += value;
  }
  const remaining = Math.max(0, target - total);
  if (remaining > 0) values.set(missing ? 'unpriced' : 'remaining', remaining);
  const span = Math.max(target, total);
  return categories.flatMap(([key, label]) => {
    const value = values.get(key);
    return value > 0 ? [{ key, label, share: value / span, value: key === 'unpriced' ? null : value }] : [];
  });
}

export function setupGoalMeter(meter, track, legend, readout) {
  const controls = categories.map(([key, label]) => {
    const segment = document.createElementNS(track.namespaceURI, 'path');
    segment.setAttribute('class', 'goal-segment');
    segment.setAttribute('d', 'M5 50 A45 45 0 0 1 95 50');
    segment.setAttribute('pathLength', '100');
    segment.dataset.group = key;
    const button = document.createElement('button');
    button.type = 'button';
    button.dataset.group = key;
    button.textContent = label;
    track.append(segment);
    legend.append(button);
    return { key, segment, button, text: '' };
  });
  let selected;

  function paintSelection() {
    for (const { key, segment, button } of controls) {
      button.setAttribute('aria-pressed', String(key === selected));
      segment.classList.toggle('is-selected', key === selected);
    }
    readout.textContent = controls.find(({ key }) => key === selected)?.text ?? '';
  }

  for (const { key, segment, button } of controls) {
    const toggle = () => {
      selected = selected === key ? undefined : key;
      paintSelection();
    };
    segment.addEventListener('click', toggle);
    button.addEventListener('click', toggle);
  }

  return (segments, formatter) => {
    if (!segments.some(({ key }) => key === selected)) selected = undefined;
    meter.hidden = !segments.length;
    let offset = 0;
    for (const control of controls) {
      const { key, segment, button } = control;
      const row = segments.find(item => item.key === key);
      button.hidden = !row;
      segment.toggleAttribute('hidden', !row);
      const width = (row?.share ?? 0) * 100;
      segment.setAttribute('stroke-dasharray', width + ' 100');
      segment.setAttribute('stroke-dashoffset', -offset);
      offset += width;
      control.text = row ? row.value === null ? 'Bazı varlıkların kuru eksik. Kalan tutar kesinleşmedi.'
        : row.label + ' · ' + formatter.format(row.value) : '';
      if (row) button.setAttribute('aria-label', control.text);
      else button.removeAttribute('aria-label');
    }
    paintSelection();
  };
}
