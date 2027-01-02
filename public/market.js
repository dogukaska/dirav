import { createMarket } from './quote-feed.js';


const cacheKey = 'dirav-quotes-2';

export function retainLastQuotes(current, previous) {
  if(!previous)return current;
  const preserve=(next={},old={})=>({...Object.fromEntries(Object.entries(old).filter(([code])=>!next[code]).map(([code,row])=>[code,{...row,fresh:false,live:false}])),...next});
  const prices=preserve(current.prices,previous.prices),crypto=preserve(current.crypto,previous.crypto);
  // The feed computes coverage from the seven TRY rows displayed in Piyasa.
  // A cached auxiliary currency or USD crypto pair cannot change that coverage.
  const status = current.status === 'unavailable' && Object.keys(prices).length ? 'stale' : current.status;
  return { ...current, prices, crypto, sources: { ...previous.sources, ...current.sources }, status };
}
export function watchMarket(update) {
  let snapshot;
  let stream;
  let lastReceived = 0;
  let lastSaved = 0;
  let savedPriceCount = 0;
  let request;
  const active = () => navigator.onLine && !document.hidden;

  function show(data, cached = false) {
    snapshot = data;
    const prices = new Map(Object.entries(data.prices).map(([code, price]) => [
      code, cached ? { ...price, fresh: false, live: false } : price,
    ]));
    const crypto = new Map(Object.entries(data.crypto ?? {}).map(([code, price]) => [
      code, cached ? { ...price, fresh: false } : price,
    ]));
    update({ ...data, prices, crypto, status: cached && (prices.size || crypto.size) ? 'stale' : data.status });
  }

  function store(data) {
    if (!Object.keys(data.prices).length && !Object.keys(data.crypto ?? {}).length
        && (Object.keys(snapshot?.prices ?? {}).length || Object.keys(snapshot?.crypto ?? {}).length)) {
      show(snapshot, true);
      return;
    }
    data=retainLastQuotes(data,snapshot);
    show(data);
    // Feeds finish independently. Persist newly available pairs before the next tick.
    const count = Object.keys(data.prices).length + Object.keys(data.crypto ?? {}).length;
    if (count && (count > savedPriceCount || Date.now() - lastSaved >= 10_000)) {
      savedPriceCount = count;
      try { localStorage.setItem(cacheKey, JSON.stringify(data)); } catch {}
      lastSaved = Date.now();
    }
  }

  try {
    const saved = JSON.parse(localStorage.getItem(cacheKey));
    if (saved?.prices && saved.sources) {
      if (Object.keys(saved.prices).length || Object.keys(saved.crypto ?? {}).length) show(saved, true);
    }
  } catch {}

  async function refresh() {
    if (!active() || request) return;
    request = new AbortController();
    try {
      const signal = AbortSignal.any([request.signal, AbortSignal.timeout(6_000)]);
      const response = await fetch('./api/market', { cache: 'no-store', signal });
      if (!response.ok) throw new Error('Fiyatlar alınamadı.');
      store(await response.json());
    } catch {
      show(snapshot ?? { prices: {}, sources: {}, status: 'unavailable' }, true);
    } finally {
      request = undefined;
    }
  }

  function stop() {
    stream?.close();
    stream = undefined;
    request?.abort();
  }

  function sync() {
    if (!active()) {
      stop();
      if (snapshot) show(snapshot, true);
      return;
    }
    if (!stream) {
      stream = new EventSource('./api/market/stream');
      stream.onmessage = ({ data }) => {
        try {
          store(JSON.parse(data));
          lastReceived = Date.now();
        } catch {}
      };
    }
    refresh();
  }

  function watch(syncConnection, stopConnection) {
    document.addEventListener('visibilitychange', syncConnection);
    window.addEventListener('online', syncConnection);
    window.addEventListener('offline', syncConnection);
    window.addEventListener('pageshow', syncConnection);
    window.addEventListener('pagehide', stopConnection);
    syncConnection();
  }

  if (document.documentElement.dataset.market === 'direct') {
    const feed = createMarket(store);
    watch(() => {
      if (active()) feed.start();
      else {
        feed.stop();
        if (snapshot) show(snapshot, true);
      }
    }, feed.stop);
    return feed.refresh;
  }

  watch(sync, stop);
  setInterval(() => {
    if (Date.now() - lastReceived > 8_000) refresh();
  }, 5_000);
  return refresh;
}
