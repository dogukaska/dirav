import { assets, defaultMarket } from './public/model.js';

const stream = 'wss://hrmsocketonly.haremaltin.com/socket.io/?EIO=4&transport=websocket';
const fallback = 'https://finans.truncgil.com/v4/today.json';
const liveAge = 90_000;
const updateAge = 420_000;
const haremSymbols = new Map([
  ...['USD', 'EUR', 'GBP', 'CHF', 'AUD', 'CAD', 'SAR', 'JPY', 'JOD', 'OMR', 'KWD', 'ILS', 'MAD', 'SEK', 'DKK', 'NOK']
    .map(code => [code, code + 'TRY']),
  ['GRA', 'KULCEALTIN'],
  ['CEYREKALTIN', 'CEYREK_YENI'],
  ['YARIMALTIN', 'YARIM_YENI'],
  ['TAMALTIN', 'TEK_YENI'],
  ['ATAALTIN', 'ATA_YENI'],
  ['GREMSEALTIN', 'GREMESE_YENI'],
  ['14AYARALTIN', 'AYAR14'],
  ['GUMUS', 'GUMUSTRY'],
]);
const sourceConfig = {
  harem: { name: 'Harem Altın', url: 'https://canlipiyasalar.haremaltin.com/' },
  truncgil: { name: 'Truncgil Finans', url: 'https://finans.truncgil.com/' },
};

function quote(buy, sell, time) {
  buy = Number(buy);
  sell = Number(sell);
  if (buy > 0 && sell >= buy && Number.isFinite(sell) && Number.isFinite(time) && time > 0) {
    return { buy, sell, time };
  }
}

function sourceTime(value, format) {
  if (typeof value !== 'string') return NaN;
  const match = value.match(format);
  if (!match) return NaN;
  const { year, month, day, clock } = match.groups;
  const date = year + '-' + month + '-' + day + 'T' + clock;
  const utc = new Date(date + 'Z');
  return Number.isFinite(+utc) && utc.toISOString().slice(0, 19) === date ? +utc - 10_800_000 : NaN;
}

function haremQuotes(data) {
  const results = {};
  for (const [code, symbol] of haremSymbols) {
    const row = data?.[symbol];
    if (!row) continue;
    const time = sourceTime(row.tarih, /^(?<day>\d{2})-(?<month>\d{2})-(?<year>\d{4}) (?<clock>\d{2}:\d{2}:\d{2})$/);
    const parsed = quote(row.alis, row.satis, time);
    if (parsed) results[code] = parsed;
  }
  return results;
}

function truncgilQuotes(data) {
  const time = sourceTime(data?.Update_Date, /^(?<year>\d{4})-(?<month>\d{2})-(?<day>\d{2}) (?<clock>\d{2}:\d{2}:\d{2})$/);
  const results = {};
  for (const code of assets.keys()) {
    const row = data?.[code];
    if (!row) continue;
    // This endpoint quotes JPY at 1/100 of the per-yen value in its legacy feed.
    const multiplier = code === 'JPY' ? 100 : 1;
    const parsed = quote(row.Buying * multiplier, row.Selling * multiplier, time);
    if (parsed) results[code] = parsed;
  }
  return results;
}

export function startMarket(update) {
  const quotes = { harem: {}, truncgil: {} };
  let socket, retryTimer, watchdog, firstPacket;
  let retryDelay = 1_500;
  let connected = false;
  let pending = true;

  function snapshot() {
    const now = Date.now();
    const prices = {};
    for (const code of assets.keys()) {
      const harem = quotes.harem[code];
      const other = quotes.truncgil[code];
      const haremFresh = harem && Math.abs(now - harem.time) <= liveAge;
      const otherFresh = other && Math.abs(now - other.time) <= updateAge;
      if (haremFresh || (harem && !otherFresh && (!other || harem.time >= other.time))) {
        prices[code] = { ...harem, source: 'harem', fresh: Boolean(haremFresh), live: Boolean(connected && haremFresh) };
      } else if (other) {
        prices[code] = { ...other, source: 'truncgil', fresh: Boolean(otherFresh), live: false };
      }
    }

    const primary = defaultMarket.map(code => prices[code]);
    const status = primary.every(row => row?.live) ? 'live'
      : primary.every(row => row?.fresh) ? (primary.some(row => row?.live) ? 'mixed' : 'updated')
      : primary.some(row => row?.fresh) ? 'partial'
      : primary.some(Boolean) ? 'stale'
      : pending ? 'pending' : 'unavailable';
    return { prices, status, sources: sourceConfig };
  }

  function publish(source, rows) {
    for (const [code, row] of Object.entries(rows)) {
      if (!quotes[source][code] || row.time >= quotes[source][code].time) quotes[source][code] = row;
    }
    update(snapshot());
  }

  function reconnect() {
    clearTimeout(retryTimer);
    clearTimeout(watchdog);
    clearTimeout(firstPacket);
    connected = false;
    const previous = socket;
    socket = undefined;
    previous?.close();
    pending = false;
    update(snapshot());
    retryTimer = setTimeout(connect, retryDelay);
    retryDelay = Math.min(retryDelay * 2, 30_000);
  }

  function connect() {
    const connection = socket = new WebSocket(stream);
    firstPacket = setTimeout(reconnect, 12_000);
    connection.addEventListener('close', () => {
      if (socket === connection) reconnect();
    });
    connection.addEventListener('message', ({ data }) => {
      if (socket !== connection || typeof data !== 'string') return;
      clearTimeout(watchdog);
      watchdog = setTimeout(reconnect, 55_000);
      if (data.startsWith('0')) connection.send('40');
      else if (data === '2') connection.send('3');
      else if (data.startsWith('42')) {
        let packet;
        try { packet = JSON.parse(data.slice(2)); } catch { return; }
        if (packet?.[0] !== 'price_changed') return;
        const rows = haremQuotes(packet[1]?.data);
        if (!Object.keys(rows).length) return;
        clearTimeout(firstPacket);
        connected = true;
        pending = false;
        retryDelay = 1_500;
        publish('harem', rows);
      }
    });
  }

  async function poll() {
    try {
      const url = fallback + '?dirav=' + Math.floor(Date.now() / 60_000);
      const response = await fetch(url, {
        cache: 'no-store',
        headers: { 'Accept-Encoding': 'gzip' },
        signal: AbortSignal.timeout(8_000),
      });
      if (!response.ok) throw new Error('Fiyat kaynağına ulaşılamadı.');
      publish('truncgil', truncgilQuotes(await response.json()));
    } catch {
      // Keep the last published quotes and their original timestamps.
    } finally {
      pending = false;
      update(snapshot());
    }
  }

  connect();
  poll();
  setInterval(poll, 60_000);
  setInterval(() => update(snapshot()), 15_000);
  return snapshot;
}
