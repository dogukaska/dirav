import { assets, cryptoAssets, defaultMarket } from './model.js';

const stream = 'wss://hrmsocketonly.haremaltin.com/socket.io/?EIO=4&transport=websocket';
const fallback = 'https://finans.truncgil.com/v4/today.json';
export const coinbaseProduct = code => `https://api.exchange.coinbase.com/products/${code}-USD`;
const tryPairs = cryptoAssets.map(code => code + 'TRY');
const binanceTicker = 'https://data-api.binance.vision/api/v3/ticker/24hr?symbols='
  + encodeURIComponent(JSON.stringify(tryPairs));
const cryptoStream = 'wss://data-stream.binance.vision/stream?streams='
  + tryPairs.map(pair => pair.toLowerCase() + '@ticker').join('/');
const fxAssets = defaultMarket.filter(code => !cryptoAssets.includes(code));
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
  binance: { name: 'Binance', url: 'https://www.binance.com/tr/markets' },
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
    if (cryptoAssets.includes(code)) continue;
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
  const quotes = { harem: {}, truncgil: {}, coinbase: {}, binance: {} };
  let pollTimer, request;
  let running = false;
  let pending = true;
  const fxSocket = channel(stream, 'harem', (data, connection) => {
    if (data.startsWith('0')) connection.send('40');
    else if (data === '2') connection.send('3');
    else if (data.startsWith('42')) {
      const [event, packet] = JSON.parse(data.slice(2));
      if (event === 'price_changed') return haremQuotes(packet?.data);
    }
  });
  const coinSocket = channel(cryptoStream, 'binance', data => {
    const ticker = JSON.parse(data).data;
    const code = cryptoAssets[tryPairs.indexOf(ticker?.s)];
    const row = code && quote(ticker.b, ticker.a, ticker.E);
    if (row && Math.abs(Date.now() - row.time) <= 10_000) return { [code]: { ...row, streamed: true } };
  });

  function snapshot() {
    const now = Date.now();
    const prices = {};
    const crypto = {};
    for (const code of assets.keys()) {
      const harem = quotes.harem[code];
      const other = quotes.truncgil[code];
      const haremFresh = harem && Math.abs(now - harem.time) <= liveAge;
      const otherFresh = other && Math.abs(now - other.time) <= updateAge;
      if ((fxSocket.connected && haremFresh) || (harem && !otherFresh && (!other || harem.time >= other.time))) {
        prices[code] = { ...harem, source: 'harem', fresh: Boolean(haremFresh), live: Boolean(fxSocket.connected && haremFresh) };
      } else if (other) {
        prices[code] = { ...other, source: 'truncgil', fresh: Boolean(otherFresh), live: false };
      }
    }
    const usd = prices.USD;
    for (const code of cryptoAssets) {
      const row = quotes.coinbase[code];
      if (row) crypto[code] = { ...row, fresh: Math.abs(now - row.time) <= updateAge };
      const converted = row && usd && {
        buy: row.buy * usd.buy, sell: row.sell * usd.sell, time: Math.min(row.time, usd.time),
        source: 'coinbase', fresh: crypto[code].fresh && usd.fresh, live: false,
      };
      // Direct TRY quotes remain usable even when both FX feeds are down.
      const direct = quotes.binance[code];
      const directFresh = direct && Math.abs(now - direct.time) <= updateAge;
      const live = Boolean(coinSocket.connected && direct?.streamed && Math.abs(now - direct.time) <= 10_000);
      if (direct && (live || !converted || (directFresh && (!usd.live || !converted.fresh))
          || (!converted.fresh && direct.time > converted.time))) {
        prices[code] = { ...direct, source: 'binance', fresh: directFresh, live };
      } else if (converted) {
        prices[code] = converted;
      }
    }

    const primary = defaultMarket.map(code => prices[code]);
    const status = primary.every(row => row?.live) ? 'live'
      : primary.every(row => row?.fresh) ? (primary.some(row => row?.live) ? 'mixed' : 'updated')
      : pending ? 'pending'
      : primary.some(row => row?.fresh) ? 'partial'
      : primary.some(Boolean) ? 'stale'
      : 'unavailable';
    return { prices, crypto, status, sources: sourceConfig };
  }

  function publish(source, rows) {
    for (const [code, row] of Object.entries(rows)) {
      if (!quotes[source][code] || row.time >= quotes[source][code].time) quotes[source][code] = row;
    }
    update(snapshot());
  }

  function channel(url, source, decode) {
    let socket, retryTimer, watchdog;
    let delay = 1_500;
    let connected = false;

    function close() {
      clearTimeout(retryTimer);
      clearTimeout(watchdog);
      connected = false;
      const previous = socket;
      socket = undefined;
      previous?.close();
    }

    function retry() {
      const wasConnected = connected;
      close();
      if (!running) return;
      if (wasConnected) {
        update(snapshot());
        poll();
      }
      retryTimer = setTimeout(connect, delay);
      delay = Math.min(delay * 2, 30_000);
    }

    function connect() {
      if (!running || socket) return;
      clearTimeout(retryTimer);
      let connection;
      try { connection = socket = new WebSocket(url); }
      catch { retry(); return; }
      watchdog = setTimeout(retry, 12_000);
      const lost = () => { if (socket === connection) retry(); };
      connection.addEventListener('error', lost);
      connection.addEventListener('close', lost);
      connection.addEventListener('message', ({ data }) => {
        if (socket !== connection || typeof data !== 'string') return;
        let rows;
        try { rows = decode(data, connection); } catch { return; }
        if (!rows || !Object.keys(rows).length) return;
        // Heartbeats alone do not prove that price data is flowing.
        clearTimeout(watchdog);
        watchdog = setTimeout(retry, source === 'binance' ? 10_000 : 55_000);
        connected = true;
        delay = 1_500;
        publish(source, rows);
      });
    }

    return { connect, close, get connected() { return connected; } };
  }

  async function poll(full = true) {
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
      if (!url.startsWith(fallback)) return response.json();
      // Some responses lose only the root closing brace in transit. Accept
      // complete nested objects only. Never complete a value or a quote.
      const body = (await response.text()).trimEnd();
      try { return JSON.parse(body); }
      catch (error) {
        if (!body.endsWith('}') || body.endsWith('}}')) throw error;
        return JSON.parse(body + '}');
      }
    }
    async function pollFx() {
      // A feed can return HTTP 200 and still lose the body mid-transfer.
      // After two failed transfers, allow the connection to recover and
      // request a new copy, still within the original eight-second deadline.
      const interval = Math.floor(Date.now() / 15_000);
      for (let attempt = 0; attempt < 3; attempt++) {
        if (attempt === 2) await new Promise(resolve => setTimeout(resolve, 750));
        const url = attempt === 1 ? fallback : fallback + '?dirav=' + (attempt ? Date.now() : interval);
        if (request !== controller || controller.signal.aborted) return;
        let rows;
        try { rows = truncgilQuotes(await json(url)); } catch { continue; }
        if (request !== controller) return;
        publish('truncgil', rows);
        if (fxAssets.every(code => rows[code] && Math.abs(Date.now() - rows[code].time) <= updateAge)) return;
      }
    }
    const { prices } = snapshot();
    const needsFX = fxAssets.some(code => !prices[code]?.live);
    const needsCrypto = cryptoAssets.some(code => !prices[code]?.live);
    await Promise.allSettled([
      (full || needsFX) && pollFx(),
      needsCrypto && json(binanceTicker).then(data => {
        if (request !== controller || !Array.isArray(data)) return;
        const rows = {};
        for (const ticker of data) {
          const code = cryptoAssets[tryPairs.indexOf(ticker?.symbol)];
          if (!code) continue;
          const row = quote(ticker.bidPrice, ticker.askPrice, ticker.closeTime);
          if (row) rows[code] = row;
        }
        publish('binance', rows);
      }),
      ...cryptoAssets.map(async code => {
        if (!full && prices[code]?.fresh && prices[code].source === 'binance') return;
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
    pending = true;
    coinSocket.connect();
    fxSocket.connect();
    poll();
    let ticks = 0;
    pollTimer = setInterval(() => poll(++ticks % 4 === 0), 15_000);
  }

  function stop() {
    running = false;
    fxSocket.close();
    coinSocket.close();
    clearInterval(pollTimer);
    const previous = request;
    request = undefined;
    previous?.abort();
  }

  function refresh() {
    if (!running) return;
    fxSocket.connect();
    coinSocket.connect();
    return poll();
  }

  return { start, stop, refresh, snapshot };
}
