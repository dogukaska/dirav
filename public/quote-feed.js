import { assets, cryptoAssets, defaultMarket } from './model.js';

const stream = 'wss://hrmsocketonly.haremaltin.com/socket.io/?EIO=4&transport=websocket';
const fallback = 'https://finans.truncgil.com/v4/today.json';
export const coinbaseProduct = code => `https://api.exchange.coinbase.com/products/${code}-USD`;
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
  coinbase: { name: 'Coinbase', url: 'https://exchange.coinbase.com/' },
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
    if (code === 'USD') continue;
    const row = data?.[code];
    if (!row) continue;
    // This endpoint quotes JPY at 1/100 of the per-yen value in its legacy feed.
    const multiplier = code === 'JPY' ? 100 : 1;
    const parsed = quote(row.Buying * multiplier, row.Selling * multiplier, time);
    if (parsed) results[code] = parsed;
  }
  return results;
}

export function createMarket(update, { headers } = {}) {
  const quotes = { harem: {}, truncgil: {}, coinbase: {} };
  let socket, retryTimer, watchdog, firstPacket;
  let pollTimer, clockTimer, request;
  let running = false;
  let retryDelay = 1_500;
  let connected = false;
  let pending = true;

  function snapshot() {
    const now = Date.now();
    const prices = {};
    const crypto = {};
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
    const usd = prices.USD;
    for (const [code, row] of Object.entries(quotes.coinbase)) {
      const fresh = Math.abs(now - row.time) <= updateAge;
      crypto[code] = { ...row, fresh };
      if (usd) {
        prices[code] = { buy: row.buy * usd.buy, sell: row.sell * usd.sell, time: Math.min(row.time, usd.time),
          source: 'coinbase', fresh: fresh && usd.fresh, live: false };
      }
    }

    const primary = defaultMarket.map(code => prices[code]);
    const status = primary.every(row => row?.live) ? 'live'
      : primary.every(row => row?.fresh) ? (primary.some(row => row?.live) ? 'mixed' : 'updated')
      : primary.some(row => row?.fresh) ? 'partial'
      : primary.some(Boolean) ? 'stale'
      : pending ? 'pending' : 'unavailable';
    return { prices, crypto, status, sources: sourceConfig };
  }

  function publish(source, rows) {
    for (const [code, row] of Object.entries(rows)) {
      if (!quotes[source][code] || row.time >= quotes[source][code].time) quotes[source][code] = row;
    }
    update(snapshot());
  }

  function disconnect() {
    clearTimeout(retryTimer);
    clearTimeout(watchdog);
    clearTimeout(firstPacket);
    connected = false;
    const previous = socket;
    socket = undefined;
    previous?.close();
  }

  function reconnect() {
    disconnect();
    if (!running) return;
    pending = false;
    update(snapshot());
    retryTimer = setTimeout(connect, retryDelay);
    retryDelay = Math.min(retryDelay * 2, 30_000);
  }

  function connect() {
    if (!running || socket) return;
    let connection;
    try {
      connection = socket = new WebSocket(stream);
    } catch {
      reconnect();
      return;
    }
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
    if (!running || request) return;
    const controller = request = new AbortController();
    const timeout = setTimeout(() => controller.abort(), 8_000);
    async function json(url) {
      const response = await fetch(url, {
        cache: 'no-store',
        credentials: 'omit',
        headers,
        signal: controller.signal,
      });
      if (!response.ok) throw new Error('Fiyat kaynağına ulaşılamadı.');
      return response.json();
    }
    await Promise.allSettled([
      json(fallback + '?dirav=' + Math.floor(Date.now() / 60_000)).then(data => {
        if (request === controller) publish('truncgil', truncgilQuotes(data));
      }),
      ...cryptoAssets.map(async code => {
        const data = await json(coinbaseProduct(code) + '/ticker');
        const row = quote(data?.bid, data?.ask, Date.parse(data?.time));
        if (row && request === controller) publish('coinbase', { [code]: row });
      }),
    ]);
    clearTimeout(timeout);
    if (request === controller) {
      request = undefined;
      pending = false;
      update(snapshot());
    }
  }

  function start() {
    if (running) return;
    running = true;
    connect();
    poll();
    pollTimer = setInterval(poll, 60_000);
    clockTimer = setInterval(() => update(snapshot()), 15_000);
  }

  function stop() {
    running = false;
    disconnect();
    clearInterval(pollTimer);
    clearInterval(clockTimer);
    const previous = request;
    request = undefined;
    previous?.abort();
  }

  function refresh() {
    if (!running) return;
    if (!connected) {
      disconnect();
      retryDelay = 1_500;
      connect();
    }
    return poll();
  }

  return { start, stop, refresh, snapshot };
}
