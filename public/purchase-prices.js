import { assets, cryptoAssets, validDate } from './model.js';
import { coinbaseProduct } from './quote-feed.js';

const gramsPerTroyOunce = 31.1034768;
const dailyRates = new Map();
export function historicalSymbol(code) {
  if (code === 'GRA') return 'XAU';
  if (code === 'GUMUS') return 'XAG';
  const asset = assets.get(code);
  return asset && !cryptoAssets.includes(code) && asset.unit === code ? code : undefined;
}

async function exchangeRates(date, symbol, signal) {
  const key = date + '|' + symbol;
  let rates = dailyRates.get(key);
  if (!rates) {
    const url = new URL('https://api.frankfurter.dev/v2/rates');
    url.search = new URLSearchParams({ date, base: 'USD', quotes: symbol === 'TRY' ? 'TRY' : 'TRY,' + symbol });
    const response = await fetch(url, { credentials: 'omit', signal });
    if (!response.ok) return null;
    const data = await response.json();
    if (!Array.isArray(data)) return null;
    rates = new Map(data.filter(row => row.base === 'USD' && validDate(row.date)
      && row.date <= date && Number.isFinite(row.rate) && row.rate > 0).map(row => [row.quote, row]));
    if (rates.size) { if (dailyRates.size >= 180) dailyRates.delete(dailyRates.keys().next().value); dailyRates.set(key, rates); }
  }
  return rates;
}

async function cryptoOpening(code, date, signal) {
  const start = new Date(date + 'T00:00:00+03:00');
  const end = new Date(+start + 3_600_000);
  const url = new URL(coinbaseProduct(code) + '/candles');
  url.search = new URLSearchParams({ start: start.toISOString(), end: end.toISOString(), granularity: '3600' });
  const response = await fetch(url, { credentials: 'omit', signal });
  if (!response.ok) return null;
  const candles = await response.json();
  if (!Array.isArray(candles)) return null;
  return candles.find(row => row?.[0] === +start / 1000)?.[3];
}

export async function historicalQuote(code, date, signal) {
  if (code === 'TRY') return { price: 1, source: 'manual', priceDate: date };
  const crypto = cryptoAssets.includes(code);
  const symbol = historicalSymbol(code);
  if (!crypto && !symbol) return null;
  const [rates, opening] = await Promise.all([exchangeRates(date, crypto || code === 'USD' ? 'TRY' : symbol, signal), crypto ? cryptoOpening(code, date, signal) : null]);
  if (!rates) return null;
  const lira = rates.get('TRY');
  if (crypto) {
    const price = opening * lira?.rate;
    return Number.isFinite(price) && price > 0 ? { price, source: 'cryptoHistory', priceDate: date } : null;
  }
  const rate = code === 'USD' ? { rate: 1, date: lira?.date } : rates.get(symbol);
  if (!lira || !rate || lira.date !== rate.date) return null;
  const divisor = code === 'GRA' || code === 'GUMUS' ? gramsPerTroyOunce : 1;
  const price = lira.rate / rate.rate / divisor;
  return Number.isFinite(price) && price > 0 ? { price, source: 'history', priceDate: lira.date } : null;
}
