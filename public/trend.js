import { assets, dayInIstanbul } from './model.js';
import { dateAt, dayNumber, loadTrendRates, summarizeTrend, trendByAsset, trendMovements, trendPoints } from './trend-data.js';

const lira = new Intl.NumberFormat('tr-TR', { style: 'currency', currency: 'TRY' });
const signedLira = new Intl.NumberFormat('tr-TR', { style: 'currency', currency: 'TRY', signDisplay: 'exceptZero' });
const axisNumber = new Intl.NumberFormat('tr-TR', { notation: 'compact', maximumFractionDigits: 1 });
const shortDate = new Intl.DateTimeFormat('tr-TR', { day: 'numeric', month: 'short', timeZone: 'UTC' });
const longDate = new Intl.DateTimeFormat('tr-TR', { dateStyle: 'long', timeZone: 'UTC' });

function draw(canvas, points, selected) {
  const ctx = canvas.getContext('2d');
  const { width, height } = canvas.getBoundingClientRect();
  if (!ctx || !width || !height) return;
  const density = Math.min(devicePixelRatio, 2);
  canvas.width = Math.round(width * density);
  canvas.height = Math.round(height * density);
  ctx.setTransform(density, 0, 0, density, 0, 0);

  const numbers = points.flatMap(point => [point.value, point.net]).filter(value => value !== null);
  const min = Math.min(0, ...numbers);
  const max = Math.max(min + 1, ...numbers);
  const top = 13, bottom = height - 26, left = 55, right = width - 7;
  const x = index => points.length === 1 ? right - 3 : left + (right - left) * index / (points.length - 1);
  const y = value => bottom - (bottom - top) * (value - min) / (max - min);
  ctx.font = '11px system-ui, sans-serif';
  ctx.textBaseline = 'middle';
  const colors = getComputedStyle(canvas);
  ctx.fillStyle = colors.getPropertyValue('--muted').trim();
  ctx.strokeStyle = colors.getPropertyValue('--line').trim();
  for (const value of [min, (min + max) / 2, max]) {
    const py = y(value);
    ctx.beginPath();
    ctx.moveTo(left, py);
    ctx.lineTo(right, py);
    ctx.stroke();
    ctx.fillText(axisNumber.format(value), 0, py, left - 6);
  }
  if (points.length > 1) ctx.fillText(shortDate.format(new Date(dateAt(points[0].day))), left, height - 7);
  ctx.textAlign = 'right';
  ctx.fillText(shortDate.format(new Date(dateAt(points.at(-1).day))), right, height - 7);

  ctx.strokeStyle = colors.getPropertyValue('--trend-cursor').trim();
  ctx.beginPath();
  ctx.moveTo(x(selected), top);
  ctx.lineTo(x(selected), bottom);
  ctx.stroke();

  for (const field of ['net', 'value']) {
    ctx.strokeStyle = ctx.fillStyle = colors.getPropertyValue(`--trend-${field}`).trim();
    ctx.lineWidth = 2;
    ctx.setLineDash(field === 'net' ? [5, 4] : []);
    ctx.beginPath();
    let lineOpen = false;
    for (const [index, point] of points.entries()) {
      const value = point[field];
      if (value === null) {
        lineOpen = false;
        continue;
      }
      if (lineOpen) ctx.lineTo(x(index), y(value));
      else ctx.moveTo(x(index), y(value));
      lineOpen = true;
    }
    ctx.stroke();
    ctx.setLineDash([]);
    const value = points[selected][field];
    if (value !== null) {
      ctx.beginPath();
      ctx.arc(x(selected), y(value), 3, 0, Math.PI * 2);
      ctx.fill();
    }
  }
}

export function setupTrend(getLivePrice) {
  const select = id => document.getElementById(id);
  const range = select('trend-range');
  const canvas = select('trend-chart');
  const details = select('trend-details');
  const slider = select('trend-day');
  const note = select('trend-note');
  const period = select('period-summary');
  const periodToggle = select('period-toggle');
  const periodBody = select('period-body');
  const periodNote = select('period-note');
  const periodRange = select('period-range');
  const assetList = select('period-assets');
  const assetNote = select('period-assets-note');
  let movements = [];
  let movementsKey = '';
  let masked = false;
  let request;
  let rates;
  let first, today;
  let points = [];
  let selected;
  let lastDraw = 0;

  function paintPeriod(summary, status, rows = []) {
    periodRange.textContent = range.selectedOptions[0].textContent + ' · TL';
    for (const field of ['change', 'net', 'effect']) {
      const value = summary?.[field];
      select('period-' + field).textContent = masked ? '••••' : value == null ? '—' : signedLira.format(value);
    }
    periodNote.textContent = status;
    const entries = rows.sort(([code], [other]) => assets.get(code).name.localeCompare(assets.get(other).name, 'tr'));
    assetList.replaceChildren(...entries.map(([code, amount]) => {
      const row = document.createElement('div');
      const name = document.createElement('dt');
      const value = document.createElement('dd');
      name.textContent = assets.get(code).name;
      value.textContent = amount === null ? '—' : signedLira.format(amount);
      row.append(name, value);
      return row;
    }));
    assetList.parentElement.hidden = !entries.length;
    assetNote.textContent = entries.some(([, amount]) => amount === null) ? 'Bazı varlıkların dönem fiyatı eksik.' : '';
    period.hidden = !masked && !movements.length;
  }

  function updateReadout() {
    const point = points[selected];
    if (!point || details.hidden) return;
    const date = new Date(dateAt(point.day));
    const label = longDate.format(date);
    select('trend-date').textContent = label;
    select('trend-date').dateTime = dateAt(point.day);
    const value = point.value === null ? '—' : lira.format(point.value);
    const net = point.net === null ? '—' : lira.format(point.net);
    select('trend-value').textContent = value;
    select('trend-net').textContent = net;
    slider.setAttribute('aria-valuetext', `${label}. Piyasa değeri ${value}. Tahmini net eklenen ${net}.`);
    draw(canvas, points, selected);
  }

  function render() {
    if (!rates || masked) return;
    lastDraw = Date.now();
    const last = selected === undefined || selected === points.length - 1;
    const [opening, ...visible] = trendPoints(movements, first - 1, today, rates, getLivePrice);
    points = visible;
    const summary = summarizeTrend(opening, points);
    const summaryStatus = summary.partial ? 'Net etki kısmi. Bazı hareketlerin fiyatı eksik.'
      : Object.values(summary).includes(null) ? 'Bazı tutarlar için fiyat bilgisi eksik.' : '';
    paintPeriod(summary, summaryStatus, trendByAsset(opening, points.at(-1)));
    selected = last ? points.length - 1 : Math.min(selected, points.length - 1);
    details.hidden = false;
    range.disabled = false;
    slider.max = points.length - 1;
    slider.value = selected;
    slider.disabled = points.length <= 1;
    const missingValues = points.some(point => point.value === null);
    const missingFlows = points.some(point => point.net === null);
    note.textContent = missingValues || missingFlows ? 'Fiyatı eksik günler veya hareketler grafikte boş kalır.' : '';
    updateReadout();
  }

  async function reload() {
    request?.abort();
    rates = undefined;
    selected = undefined;
    points = [];
    details.hidden = true;
    canvas.width = 0;
    ['trend-date', 'trend-value', 'trend-net'].forEach(id => { select(id).textContent = ''; });
    slider.removeAttribute('aria-valuetext');
    today = dayNumber(dayInIstanbul());
    const earliest = movements[0]?.day;
    const usable = Number.isFinite(earliest) && earliest <= today;
    range.disabled = masked || !usable;
    paintPeriod(undefined, masked ? 'Tutarlar gizli.' : usable ? 'Geçmiş fiyatlar yükleniyor…' : 'Bu dönem için hareket bulunamadı.');
    if (range.disabled) {
      note.textContent = masked ? 'Tutarlar gizli.' : 'İlk işlemini eklediğinde grafik burada görünecek.';
      return;
    }
    first = Math.max(earliest, today - Number(range.value) + 1);
    note.textContent = 'Geçmiş fiyatlar yükleniyor…';
    const controller = request = new AbortController();
    const loaded = await loadTrendRates(movements, first - 1, today, controller.signal);
    if (controller.signal.aborted) return;
    rates = loaded;
    render();
  }

  periodToggle.addEventListener('click', () => {
    periodBody.hidden = !periodBody.hidden;
    periodToggle.setAttribute('aria-expanded', String(!periodBody.hidden));
  });
  range.addEventListener('change', reload);
  slider.addEventListener('input', () => { selected = Number(slider.value); updateReadout(); });
  canvas.addEventListener('pointerdown', event => {
    if (points.length < 2) return;
    const { left, width } = canvas.getBoundingClientRect();
    const ratio = (event.clientX - left - 55) / (width - 62);
    selected = Math.round(Math.max(0, Math.min(1, ratio)) * (points.length - 1));
    slider.value = selected;
    updateReadout();
  });
  new ResizeObserver(() => { if (points.length && !details.hidden) draw(canvas, points, selected); }).observe(canvas);
  window.addEventListener('dirav-themechange', updateReadout);
  window.addEventListener('online', reload);

  return {
    update(transactions, hidden) {
      const next = trendMovements(transactions);
      const key = JSON.stringify(next);
      if (key === movementsKey && masked === hidden) return;
      movements = next;
      movementsKey = key;
      masked = hidden;
      reload();
    },
    updateMarket() {
      if (today !== dayNumber(dayInIstanbul())) reload();
      else if (Date.now() - lastDraw >= 1_000) render();
    },
  };
}
