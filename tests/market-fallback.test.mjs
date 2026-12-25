import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createMarket } from '../public/quote-feed.js';

async function market(t, { fx = true, brokenBody = false, direct = true, coinbase = true } = {}) {
  const now = Date.now();
  const [date, time] = new Date(now + 3 * 3600000).toISOString().slice(0, 19).split('T');
  let socket;
  const previous = globalThis.WebSocket;
  globalThis.WebSocket = class extends EventTarget {
    constructor() { super(); socket = this; }
    close() {}
  };
  t.mock.method(globalThis, 'fetch', async url => {
    if (brokenBody && url.includes('truncgil') && url.includes('?dirav=')) {
      return new Response('{"Update_Date":');
    }
    if (url.includes('truncgil') && fx) return Response.json({
      Update_Date: date + ' ' + time, USD: { Buying: 40, Selling: 41 },
    });
    if (url.includes('binance') && direct) return Response.json([
      { symbol: 'BTCTRY', bidPrice: '4010', askPrice: '4011', closeTime: now },
      { symbol: 'ETHTRY', bidPrice: '500', askPrice: '510', closeTime: now },
    ]);
    if (url.includes('coinbase') && coinbase) return Response.json({
      bid: '100', ask: '101', time: new Date(now).toISOString(),
    });
    throw new Error('Feed offline');
  });
  const feed = createMarket(() => {});
  t.after(() => { feed.stop(); globalThis.WebSocket = previous; });
  feed.start();
  await new Promise(resolve => setImmediate(resolve));
  return {
    prices: () => feed.snapshot().prices,
    disconnect: () => socket.dispatchEvent(new Event('error')),
    connect: () => {
      const tarih = date.split('-').reverse().join('-') + ' ' + time;
      const data = { USDTRY: { alis: 42, satis: 43, tarih } };
      socket.dispatchEvent(new MessageEvent('message', { data: '42' + JSON.stringify(['price_changed', { data }]) }));
    },
  };
}

test('Harem returns to priority on a live quote and drops out immediately on error', async t => {
  const feed = await market(t);
  assert.equal(feed.prices().USD.source, 'truncgil');
  assert.equal(feed.prices().BTC.source, 'binance');
  feed.connect();
  assert.equal(feed.prices().USD.live, true);
  assert.equal(feed.prices().BTC.buy, 4200);
  assert.equal(feed.prices().ETH.source, 'coinbase');
  feed.disconnect();
  assert.equal(feed.prices().USD.buy, 40);
  assert.equal(feed.prices().BTC.buy, 4010);
  assert.equal(feed.prices().ETH.sell, 510);
});

test('direct crypto quotes survive loss of all USD feeds', async t => {
  const { prices } = await market(t, { fx: false, coinbase: false });
  assert.equal(prices().USD, undefined);
  assert.equal(prices().BTC.fresh, true);
  assert.equal(prices().ETH.buy, 500);
});

test('Coinbase conversion uses backup bid and ask when Binance and Harem are unavailable', async t => {
  const { prices } = await market(t, { direct: false });
  assert.equal(prices().BTC.buy, 4000);
  assert.equal(prices().ETH.sell, 4141);
  assert.equal(prices().ETH.source, 'coinbase');
});

test('a truncated FX response is retried before the next minute', async t => {
  const { prices } = await market(t, { brokenBody: true });
  assert.equal(prices().USD.source, 'truncgil');
  assert.equal(prices().USD.sell, 41);
  assert.equal(fetch.mock.calls.filter(call => call.arguments[0].includes('truncgil')).length, 2);
});
