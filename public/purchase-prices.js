import { defaultAssets, validDate } from './model.js';

const gramsPerTroyOunce = 31.1034768;
const dailyRates = new Map();
const symbols = { GRA: 'XAU', GUMUS: 'XAG', EUR: 'EUR', GBP: 'GBP' };

export async function historicalQuote(code, date, signal) {
  if (code === 'TRY') return { price: 1, source: 'manual', priceDate: date };
  if (!defaultAssets.includes(code)) return null;

  let rates = dailyRates.get(date);
  if (!rates) {
    const url = new URL('https://api.frankfurter.dev/v2/rates');
    url.search = new URLSearchParams({ date, base: 'USD', quotes: 'TRY,EUR,GBP,XAU,XAG' });
    const response = await fetch(url, { credentials: 'omit', signal });
    if (!response.ok) return null;
    const data = await response.json();
    if (!Array.isArray(data)) return null;
    rates = new Map(data.filter(row => row.base === 'USD' && validDate(row.date)
      && row.date <= date && Number.isFinite(row.rate) && row.rate > 0).map(row => [row.quote, row]));
    if (rates.size) dailyRates.set(date, rates);
  }

  const lira = rates.get('TRY');
  const symbol = symbols[code];
  const rate = code === 'USD' ? { rate: 1, date: lira?.date } : rates.get(symbol);
  if (!lira || !rate || lira.date !== rate.date) return null;
  const divisor = code === 'GRA' || code === 'GUMUS' ? gramsPerTroyOunce : 1;
  const price = lira.rate / rate.rate / divisor;
  return Number.isFinite(price) && price > 0 ? { price, source: 'history', priceDate: lira.date } : null;
}
