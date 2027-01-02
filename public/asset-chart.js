import { dayInIstanbul } from './model.js';
import { dateAt, dayNumber, loadTrendRates } from './trend-data.js';

const byId = id => document.getElementById(id);
const stamp = new Intl.DateTimeFormat('tr-TR', {dateStyle:'medium', timeStyle:'short', timeZone:'Europe/Istanbul'});
const percent = new Intl.NumberFormat('tr-TR', {style:'percent', maximumFractionDigits:2, signDisplay:'exceptZero'});
const date = day => dateAt(day).split('-').reverse().join('.');

// A cached market quote must never be presented as today's new observation.
export function pricePoints(code, first, today, history, quote) {
  const points = [];
  for (let day = first; day <= today; day++) {
    const value = day === today && quote?.fresh ? quote.buy : history(code, day);
    if (Number.isFinite(value) && value > 0) points.push({day, value});
  }
  return points;
}

export function setupAssetChart(dialog, formatter) {
  const panel = byId('price-panel');
  const chart = byId('price-chart');
  const change = byId('price-change');
  const range = byId('price-range');
  const retry = byId('price-retry');
  let failed = false;
  const buttons = panel.querySelectorAll('[data-days]');
  const slider = byId('price-slider');
  const guide = byId('price-guide');
  const dot = byId('price-end');
  let points = [], coords = [], caption, cursor;
  let days = 30, code, quote, today, history, request;

  function inspect(index) {
    cursor = index;
    const i = index ?? points.length - 1;
    const point = points[i];
    if (!point) return;
    const [x, y] = coords[i];
    dot.setAttribute('cx', x);
    dot.setAttribute('cy', y);
    guide.toggleAttribute('hidden', index == null);
    guide.setAttribute('x1', x);
    guide.setAttribute('x2', x);
    slider.value = i;
    const text = date(point.day) + ' · ' + formatter.format(point.value);
    slider.setAttribute('aria-valuetext', text);
    change.textContent = index == null ? caption : text;
  }
  function pointAt(event) {
    const {x} = new DOMPoint(event.clientX, event.clientY).matrixTransform(chart.getScreenCTM().inverse());
    const closest = coords.reduce((best, pos, i) => Math.abs(pos[0]-x) < Math.abs(coords[best][0]-x) ? i : best, 0);
    inspect(closest);
  }
  chart.addEventListener('pointerdown', pointAt);
  chart.addEventListener('pointermove', pointAt);
  chart.addEventListener('pointerleave', () => inspect());
  slider.addEventListener('input', () => inspect(Number(slider.value)));
  slider.addEventListener('blur', () => inspect());

  function draw() {
    retry.hidden = !failed;
    slider.hidden = true;
    chart.toggleAttribute('hidden', true);
    range.textContent = '';
    panel.dataset.tone = 'neutral';
    if (!history) {
      change.textContent = 'Fiyat geçmişi yükleniyor…';
      return;
    }
    points = pricePoints(code, today - days, today, history, quote);
    if (points.length < 2) {
      change.textContent = failed ? 'Fiyat geçmişi alınamadı.'
        : days < 365 ? 'Bu dönemde yeterli fiyat yok. Daha uzun bir dönem seçebilirsin.'
        : 'Son bir yılda grafik için yeterli fiyat yok.';
      return;
    }
    const first = points[0], last = points.at(-1);
    const delta = last.value - first.value;
    panel.dataset.tone = delta > 0 ? 'gain' : delta < 0 ? 'loss' : 'neutral';
    caption = 'Fiyat değişimi · ' + percent.format(delta / first.value);
    const values = points.map(p => p.value);
    const low = Math.min(...values), high = Math.max(...values);
    range.textContent = date(first.day) + ' – ' + date(last.day) + ' · En düşük ' + formatter.format(low) + ' · En yüksek ' + formatter.format(high);
    if (failed) range.textContent += ' · Bazı fiyatlar alınamadı.';
    coords = points.map(p => [
      5 + 310 * (p.day - first.day) / (last.day - first.day),
      high === low ? 64 : 118 - 108 * (p.value - low) / (high - low)
    ]);
    const line = 'M' + coords.join(' L');
    byId('price-line').setAttribute('d', line);
    byId('price-area').setAttribute('d', line + ' V128 H5 Z');
    slider.max = points.length - 1;
    slider.hidden = false;
    inspect(cursor);
    chart.removeAttribute('hidden');
  }

  async function load() {
    request?.abort();
    request = new AbortController();
    const {signal} = request;
    failed = false;
    cursor = undefined;
    points = [];
    history = undefined;
    today = dayNumber(dayInIstanbul());
    for (const b of buttons) b.setAttribute('aria-pressed', String(Number(b.dataset.days) === days));
    draw();
    const first = today - days;
    let requestFailed = false;
    const rates = await loadTrendRates([{code, day:first}], first, today, signal, 'TRY', () => {
      requestFailed = true;
    });
    if (signal.aborted || !dialog.open) return;
    failed = requestFailed;
    history = rates;
    draw();
  }

  for (const b of buttons) b.addEventListener('click', () => {
    days = Number(b.dataset.days);
    load();
  });
  retry.addEventListener('click', load);
  byId('asset-refresh').addEventListener('click', () => { if (!panel.hidden) load(); });
  dialog.addEventListener('close', () => { request?.abort(); code = undefined; });
  return (asset, price) => {
    const reset = asset !== code || today !== dayNumber(dayInIstanbul());
    const redraw = quote?.fresh !== price?.fresh || quote?.buy !== price?.buy;
    code = asset;
    quote = price;
    byId('unit-price').textContent = price ? formatter.format(price.buy) : '—';
    byId('unit-stamp').textContent = asset === 'TRY' ? 'Türk lirası' : !price ? 'Fiyat alınamadı'
      : 'Birim alış fiyatı · ' + (price.live ? 'Canlı' : price.fresh ? 'Güncel' : 'Son alınan')
        + (price.time ? ' · ' + stamp.format(price.time) : '');
    panel.hidden = asset === 'TRY';
    if (panel.hidden) return;
    if (reset) load();
    else if (redraw) draw();
  };
}
