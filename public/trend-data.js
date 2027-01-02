import { dayInIstanbul, scaleFor } from './model.js';
import { coinbaseProduct } from './quote-feed.js';
import { historicalSymbol } from './purchase-prices.js';

const dayLength = 86_400_000;
const windowDays = 180;
const fx = code => code === 'USD' ? 'TRY' : historicalSymbol(code);
const coins = new Set(['BTC', 'ETH']);
const cachedPrices = new Map();
export const dayNumber = date => Date.parse(date + 'T00:00:00Z') / dayLength;
export const dateAt = day => new Date(day * dayLength).toISOString().slice(0, 10);

function needsRate(code) {
  return Boolean(fx(code)) || coins.has(code);
}

export function trendMovements(transactions) {
  return transactions.map(({ at, code, mode, purchase, sale, units }) => ({
    day: dayNumber(mode === 'add' && purchase ? purchase.date : dayInIstanbul(at)),
    at, code, mode, units,
    price: code === 'TRY' ? 1 : (mode === 'add' ? purchase?.price : sale?.price),
    fee: mode==='add' ? purchase?.fee??0 : sale?.fee??0,
  })).filter(row => Number.isFinite(row.day)).sort((a, b) => a.day - b.day || a.at - b.at);
}

async function fetchRows(url, signal, onError) {
  const saved = cachedPrices.get(url.href);
  if (saved) return saved;
  try {
    const response = await fetch(url, { credentials: 'omit', signal: AbortSignal.any([signal, AbortSignal.timeout(9_000)]) });
    if (!response.ok) throw new Error(String(response.status));
    const rows = await response.json();
    if (signal.aborted) return [];
    if (!Array.isArray(rows)) throw new TypeError('Geçersiz fiyat yanıtı');
    if (rows.length) {
      if (cachedPrices.size >= 36) cachedPrices.delete(cachedPrices.keys().next().value);
      cachedPrices.set(url.href, rows);
    }
    return rows;
  } catch {
    if (!signal.aborted) onError?.();
    return [];
  }
}

export async function loadTrendRates(movements, first, today, signal, currency = 'TRY', onError) {
  const windows = new Map();
  function windowFor(day) {
    const anchor = Math.floor(day / windowDays) * windowDays;
    if (!windows.has(anchor)) windows.set(anchor, new Set());
    return windows.get(anchor);
  }

  const relevant = new Set();
  const opening = new Map();
  for (const row of movements) {
    if (row.day > today) continue;
    if (currency === 'USD' && row.price != null) windowFor(row.day);
    if (!needsRate(row.code)) continue;
    if (!row.price) windowFor(row.day).add(row.code);
    if (row.day >= first) relevant.add(row.code);
    else opening.set(row.code, (opening.get(row.code) ?? 0) + (row.mode === 'add' ? row.units : -row.units));
  }
  for (const [code, units] of opening) {
    if (units !== 0) relevant.add(code);
  }
  if (relevant.size || currency === 'USD') {
    for (let day = first; day <= today; day++) {
      const codes = windowFor(day);
      for (const code of relevant) codes.add(code);
    }
  }

  const rates = new Map();
  function put(code, day, price) {
    if (!Number.isFinite(price) || price <= 0 || !Number.isFinite(day)) return;
    if (!rates.has(code)) rates.set(code, new Map());
    rates.get(code).set(day, price);
  }

  const requests = [];
  for (const [anchor, codes] of windows) {
    const end = Math.min(today, anchor + windowDays - 1);
    const symbols = new Set(['TRY']);
    for (const code of codes) {
      if (Boolean(fx(code))) symbols.add(fx(code));
      if (!coins.has(code)) continue;
      const url = new URL(coinbaseProduct(code) + '/candles');
      url.search = new URLSearchParams({ start: dateAt(anchor) + 'T00:00:00Z', end: dateAt(end + 1) + 'T00:00:00Z', granularity: '86400' });
      requests.push(() => fetchRows(url, signal, onError).then(rows => {
        for (const row of rows) {
          const day = row?.[0] * 1_000 / dayLength;
          // Today's candle is still open. Use its opening price until there is a live quote.
          if (Number.isInteger(day) && day >= anchor && day <= end) put(code, day, row[day === today ? 3 : 4]);
        }
      }));
    }
    for (const symbol of symbols) {
      const url = new URL('https://api.frankfurter.dev/v2/rates');
      url.search = new URLSearchParams({ from: dateAt(anchor - 7), to: dateAt(end), base: 'USD', quotes: symbol });
      requests.push(() => fetchRows(url, signal, onError).then(rows => {
        for (const row of rows) {
          if (row?.base !== 'USD' || row.quote !== symbol) continue;
          const day = dayNumber(row.date);
          if (day >= anchor - 7 && day <= end) put(row.quote, day, row.rate);
        }
      }));
    }
  }

  let cursor=0;
  await Promise.all(Array.from({length:Math.min(4,requests.length)},async()=>{
    while(!signal.aborted&&cursor<requests.length)await requests[cursor++]();
  }));

  function rateAt(symbol, date) {
    const series = rates.get(symbol);
    for (let offset = 0; series && offset <= 7; offset++) {
      const value = series.get(date - offset);
      if (value !== undefined) return value;
    }
  }

  return (code, day, denomination = 'TRY') => {
    if (code === denomination) return 1;
    const lira = rateAt('TRY', day);
    if (code === 'TRY') return lira === undefined ? undefined : 1 / lira;
    if (code === 'USD') return lira;
    if (denomination === 'TRY' && lira === undefined) return;
    const conversion = denomination === 'USD' ? 1 : lira;
    if (coins.has(code)) {
      const dollarPrice = rates.get(code)?.get(day);
      return dollarPrice === undefined ? undefined : dollarPrice * conversion;
    }
    const exchange = rateAt(fx(code), day);
    if (exchange === undefined) return;
    return conversion / exchange / (code === 'GRA' || code === 'GUMUS' ? 31.1034768 : 1);
  };
}

export function trendPoints(movements, first, today, history, livePrice, currency = 'TRY') {
  const points = [];
  const holdings = new Map();
  let net = 0;
  let netKnown = true;
  let next = 0;
  const liveAt = (code, day, denomination) => day === today ? livePrice(code, denomination) : undefined;
  const valueAt = (code, day) => liveAt(code, day, currency) ?? history(code, day, currency);
  for (let day = first; day <= today; day++) {
    let flow = 0;
    let priced = 0;
    let unpriced = 0;
    while (next < movements.length && movements[next].day <= day) {
      const { code, mode, units, price, fee = 0, day: eventDay } = movements[next++];
      const delta = mode === 'add' ? units : -units;
      holdings.set(code, (holdings.get(code) ?? 0) + delta);
      let amount;
      if (price != null) {
        const rate = currency === 'USD' ? liveAt('USD', eventDay, 'TRY') ?? history('USD', eventDay, 'TRY') : 1;
        if (rate !== undefined) amount = (delta / scaleFor(code) * price + fee) / rate;
      } else {
        const estimate = history(code, eventDay, currency) ?? liveAt(code, eventDay, currency);
        if (estimate !== undefined) amount = delta / scaleFor(code) * estimate;
      }
      if (amount === undefined) {
        netKnown = false;
        unpriced++;
      } else {
        net += amount;
        flow += amount;
        priced++;
      }
    }
    let value = 0;
    const byAsset = day === first || day === today ? new Map() : undefined;
    for (const [code, units] of holdings) {
      if (units === 0) continue;
      const rate = valueAt(code, day);
      const worth = rate === undefined || units < 0 ? null : units / scaleFor(code) * rate;
      byAsset?.set(code, worth);
      if (worth === null) {
        value = null;
        if (!byAsset) break;
      } else if (value !== null) value += worth;
    }
    points.push({ day, value, net: netKnown ? net : null, flow, priced, unpriced, byAsset });
  }
  return points;
}

export function summarizeTrend(opening, points) {
  const closing = points.at(-1);
  const change = opening.value === null || closing.value === null ? null : closing.value - opening.value;
  let net = 0;
  let priced = 0;
  let unpriced = 0;
  for (const point of points) {
    net += point.flow;
    priced += point.priced;
    unpriced += point.unpriced;
  }
  return {
    change,
    net: unpriced && !priced ? null : net,
    effect: change === null || unpriced ? null : change - net,
    partial: Boolean(unpriced && priced),
  };
}

export function trendByAsset(opening, closing) {
  const codes = new Set([...opening.byAsset.keys(), ...closing.byAsset.keys()]);
  return [...codes].map(code => {
    const before = opening.byAsset.has(code) ? opening.byAsset.get(code) : 0;
    const after = closing.byAsset.has(code) ? closing.byAsset.get(code) : 0;
    return [code, before === null || after === null ? null : after - before];
  });
}
