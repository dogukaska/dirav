import { assets, dayInIstanbul } from './model.js';
import { dateAt, dayNumber, loadTrendRates, summarizeTrend, trendByAsset, trendMovements, trendPoints } from './trend-data.js';

const units = { TRY: 'TL', USD: 'USD' };
const formatters = new Map(Object.keys(units).map(currency => {
  const options = { style: 'currency', currency, currencyDisplay: 'narrowSymbol' };
  return [currency, { plain: new Intl.NumberFormat('tr-TR', options),
    signed: new Intl.NumberFormat('tr-TR', { ...options, signDisplay: 'exceptZero' }) }];
}));
const axisNumber = new Intl.NumberFormat('tr-TR', { notation: 'compact', maximumFractionDigits: 1 });
const shortDate = new Intl.DateTimeFormat('tr-TR', { day: 'numeric', month: 'short', timeZone: 'UTC' });
const longDate = new Intl.DateTimeFormat('tr-TR', { dateStyle: 'long', timeZone: 'UTC' });

function draw(canvas, points, selected, fields) {
  const ctx = canvas.getContext('2d');
  const { width, height } = canvas.getBoundingClientRect();
  if (!ctx || !width || !height) return;
  const density = Math.min(devicePixelRatio, 2);
  canvas.width = Math.round(width * density);
  canvas.height = Math.round(height * density);
  ctx.setTransform(density, 0, 0, density, 0, 0);

  const numbers = points.flatMap(point => fields.map(field => point[field])).filter(value => value !== null);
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

  for (const field of fields) {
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
  const toggle = select('trend-toggle');
  const body = select('trend-body');
  const datePicker = select('trend-date-select');
  let chartVisible = false;
  toggle.addEventListener('click', () => {
    body.hidden = !body.hidden;
    toggle.setAttribute('aria-expanded', String(!body.hidden));
    if (!body.hidden && !rates) reload();
    if (body.hidden) { request?.abort(); rates = undefined; }
  });
  const range = select('trend-range');
  const periodButtons = [...document.querySelectorAll('[data-trend-range]')];
  function paintControls() {
    for (const button of periodButtons) {
      button.disabled = range.disabled;
      button.setAttribute('aria-pressed', String(button.dataset.trendRange === range.value));
    }
  }
  for (const button of periodButtons) button.addEventListener('click', () => {
    range.value = button.dataset.trendRange;
    paintControls();
    reload();
  });
  const currencyControl = select('trend-currency');
  let currency = 'TRY';
  try { if (localStorage.getItem('dirav-trend-currency') === 'USD') currency = 'USD'; } catch {}
  currencyControl.value = currency;
  const canvas = select('trend-chart');
  const details = select('trend-details');
  const slider = select('trend-day');
  const note = select('trend-note');
  const switches = [...details.querySelectorAll('[data-trend-series]')];
  const seriesNames = { value: 'Piyasa değeri', net: 'Tahmini net eklenen' };
  let shownSeries = ['value', 'net'];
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
    const { signed } = formatters.get(currency);
    const preview = select('trend-change-preview');
    preview.hidden = masked || summary?.change == null;
    preview.textContent = preview.hidden ? '' : signed.format(summary.change) + ' · Dönem değer değişimi';
    preview.dataset.tone = summary?.change > 0 ? 'gain' : summary?.change < 0 ? 'loss' : 'neutral';
    periodRange.textContent = range.selectedOptions[0].textContent + ' · ' + units[currency];
    for (const field of ['change', 'net', 'effect']) {
      const value = summary?.[field];
      select('period-' + field).textContent = masked ? '••••' : value == null ? '—' : signed.format(value);
    }
    periodNote.textContent = status;
    const entries = rows.sort(([code], [other]) => assets.get(code).name.localeCompare(assets.get(other).name, 'tr'));
    assetList.replaceChildren(...entries.map(([code, amount]) => {
      const row = document.createElement('div');
      const name = document.createElement('dt');
      const value = document.createElement('dd');
      name.textContent = assets.get(code).name;
      value.textContent = amount === null ? '—' : signed.format(amount);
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
    datePicker.value = dateAt(point.day);
    select('trend-unit').textContent = units[currency];
    for (const field of Object.keys(seriesNames)) {
      const item = select('trend-' + field);
      item.hidden = !shownSeries.includes(field);
      item.textContent = point[field] === null ? '—' : formatters.get(currency).plain.format(point[field]);
    }
    const labels = shownSeries.map(field => seriesNames[field] + ' ' + select('trend-' + field).textContent);
    slider.setAttribute('aria-valuetext', [label, ...labels].join('. '));
    canvas.hidden = slider.hidden = !shownSeries.length;
    canvas.setAttribute('aria-label', shownSeries.map(field => seriesNames[field]).join(' ve ') + ' · ' + units[currency] + ' zaman grafiği');
    const missing = points.some(point => shownSeries.some(field => point[field] === null));
    note.textContent = !shownSeries.length ? 'Grafikte göstermek için bir çizgi seç.'
      : missing ? 'Fiyatı eksik günler veya hareketler grafikte boş kalır.' : '';
    if (shownSeries.length) draw(canvas, points, selected, shownSeries);
  }

  function render() {
    if (!rates || masked) return;
    lastDraw = Date.now();
    const last = selected === undefined || selected === points.length - 1;
    const [opening, ...visible] = trendPoints(movements, first - 1, today, rates, getLivePrice, currency);
    points = visible;
    const summary = summarizeTrend(opening, points);
    const summaryStatus = summary.partial ? 'Net etki kısmi. Bazı hareketlerin fiyatı eksik.'
      : Object.values(summary).includes(null) ? 'Bazı tutarlar için fiyat bilgisi eksik.' : '';
    paintPeriod(summary, summaryStatus, trendByAsset(opening, points.at(-1)));
    selected = last ? points.length - 1 : Math.min(selected, points.length - 1);
    details.hidden = false;
    range.disabled = false;
    paintControls();
    datePicker.min = dateAt(first); datePicker.max = dateAt(today);
    slider.max = points.length - 1;
    slider.value = selected;
    slider.disabled = points.length <= 1;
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
    paintControls();
    paintPeriod(undefined, masked ? 'Tutarlar gizli.' : usable ? 'Geçmiş fiyatlar yükleniyor…' : 'Bu dönem için hareket bulunamadı.');
    if (range.disabled) {
      note.textContent = masked ? 'Tutarlar gizli.' : 'İlk işlemini eklediğinde grafik burada görünecek.';
      return;
    }
    if (body.hidden || !chartVisible) { note.textContent = 'Geçmiş fiyatlar grafik görünür olduğunda yüklenir.'; return; }
    first = Math.max(earliest, today - Number(range.value) + 1);
    note.textContent = 'Geçmiş fiyatlar yükleniyor…';
    const controller = request = new AbortController();
    try {
      const loaded = await loadTrendRates(movements, first - 1, today, controller.signal, currency);
      if (controller.signal.aborted) return;
      rates = loaded;
      render();
    } catch {
      if (!controller.signal.aborted) note.textContent = 'Geçmiş fiyatlar alınamadı. Dönemi değiştirerek tekrar dene.';
    } finally { if (request === controller) request = undefined; }
  }

  periodToggle.addEventListener('click', () => {
    periodBody.hidden = !periodBody.hidden;
    periodToggle.setAttribute('aria-expanded', String(!periodBody.hidden));
  });
  for (const button of switches) {
    button.addEventListener('click', () => {
      button.setAttribute('aria-pressed', String(button.getAttribute('aria-pressed') !== 'true'));
      shownSeries = switches.filter(item => item.getAttribute('aria-pressed') === 'true').map(item => item.dataset.trendSeries);
      updateReadout();
    });
  }
  range.addEventListener('change', () => { paintControls(); reload(); });
  currencyControl.addEventListener('change', () => {
    currency = currencyControl.value;
    try { localStorage.setItem('dirav-trend-currency', currency); } catch {}
    reload();
  });
  datePicker.addEventListener('change', () => {
    const index = dayNumber(datePicker.value) - first;
    if (!Number.isFinite(index) || !points.length) return;
    selected = Math.max(0, Math.min(points.length-1,index));
    slider.value = selected; updateReadout();
  });
  slider.addEventListener('input', () => { selected = Number(slider.value); updateReadout(); });
  canvas.addEventListener('pointerdown', event => {
    if (points.length < 2) return;
    const { left, width } = canvas.getBoundingClientRect();
    const ratio = (event.clientX - left - 55) / (width - 62);
    selected = Math.round(Math.max(0, Math.min(1, ratio)) * (points.length - 1));
    slider.value = selected;
    updateReadout();
  });
  if (typeof IntersectionObserver === 'function') {
    new IntersectionObserver(([entry]) => {
      chartVisible = entry.isIntersecting;
      if (chartVisible && !body.hidden && !rates && (!request || request.signal.aborted)) reload();
    }).observe(select('trend-title').closest('section'));
  } else chartVisible = true;
  paintControls();
  new ResizeObserver(() => { if (points.length && !details.hidden) draw(canvas, points, selected, shownSeries); }).observe(canvas);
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
      if (body.hidden || !chartVisible) return;
      if (today !== dayNumber(dayInIstanbul())) reload();
      else if (Date.now() - lastDraw >= 1_000) render();
    },
  };
}
