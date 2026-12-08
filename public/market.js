const cacheKey = 'dirav-quotes-2';

export function watchMarket(update) {
  let snapshot;
  let stream;
  let lastReceived = 0;
  let lastSaved = 0;
  let request;
  const active = () => navigator.onLine && !document.hidden;

  function show(data, cached = false) {
    snapshot = data;
    const prices = new Map(Object.entries(data.prices));
    if (cached) {
      for (const price of prices.values()) {
        price.fresh = false;
        price.live = false;
      }
    }
    update({ ...data, prices, status: cached && prices.size ? 'stale' : data.status });
  }

  function store(data) {
    if (!Object.keys(data.prices).length && Object.keys(snapshot?.prices ?? {}).length) {
      show(snapshot, true);
      return;
    }
    show(data);
    if (Date.now() - lastSaved >= 10_000 && Object.keys(data.prices).length) {
      try { localStorage.setItem(cacheKey, JSON.stringify(data)); } catch {}
      lastSaved = Date.now();
    }
  }

  try {
    const saved = JSON.parse(localStorage.getItem(cacheKey));
    if (saved?.prices && saved.sources) show(saved, true);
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

  document.addEventListener('visibilitychange', sync);
  window.addEventListener('online', sync);
  window.addEventListener('offline', sync);
  window.addEventListener('pageshow', sync);
  window.addEventListener('pagehide', stop);
  setInterval(() => {
    if (Date.now() - lastReceived > 8_000) refresh();
  }, 5_000);
  sync();
  return refresh;
}
