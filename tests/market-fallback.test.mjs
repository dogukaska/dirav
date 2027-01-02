import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createMarket } from '../public/quote-feed.js';

async function market(t, { fx = true, brokenBody = 0, missingBrace = false, direct = true, coinbase = true } = {}) {
  const now = Date.now();
  const [date, time] = new Date(now + 3 * 3600000).toISOString().slice(0, 19).split('T');
  let socket, coins;
  const previous = globalThis.WebSocket;
  globalThis.WebSocket = class extends EventTarget {
    constructor(url) { super(); if (url.includes('binance')) coins = this; else socket = this; }
    close() {}
  };
  t.mock.method(globalThis, 'fetch', async url => {
    if (url.includes('truncgil') && brokenBody-- > 0) {
      return new Response('{"Update_Date":');
    }
    if (url.includes('truncgil') && fx) {
      const body = JSON.stringify({
        Update_Date: date + ' ' + time,
        ...Object.fromEntries(['USD', 'EUR', 'GBP', 'GRA', 'GUMUS'].map(code => [code, { Buying: 40, Selling: 41 }])),
      });
      return new Response(missingBrace ? body.slice(0, -1) : body);
    }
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
    tick: (symbol, E = Date.now()) => coins.dispatchEvent(new MessageEvent('message', {
      data: JSON.stringify({ data: { s: symbol, b: '4100', a: '4101', E } }),
    })),
    loseCoins: () => coins.dispatchEvent(new Event('close')),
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
  const { prices } = await market(t, { brokenBody: 1 });
  assert.equal(prices().USD.source, 'truncgil');
  assert.equal(prices().USD.sell, 41);
  assert.equal(fetch.mock.calls.filter(call => call.arguments[0].includes('truncgil')).length, 2);
});

test('streamed TRY prices take priority and lose live status immediately on disconnect', async t => {
  const feed = await market(t);
  feed.connect();
  feed.tick('BTCTRY', Date.now() - 20_000);
  assert.equal(feed.prices().BTC.buy, 4200);
  feed.tick('BTCTRY');
  assert.equal(feed.prices().BTC.buy, 4100);
  assert.equal(feed.prices().BTC.live, true);
  assert.equal(feed.prices().ETH.live, false);
  feed.loseCoins();
  assert.equal(feed.prices().BTC.live, false);
  assert.equal(feed.prices().BTC.source, 'coinbase');
});

test('cached auxiliary quotes cannot make a complete market partial', async () => {
  const { retainLastQuotes } = await import('../public/market.js');
  const { defaultMarket } = await import('../public/model.js');
  const prices = Object.fromEntries(defaultMarket.map(code => [code, { fresh: true }]));
  const old = { prices: { CHF: { fresh: true } }, crypto: { BTC: { fresh: true } } };
  const result = retainLastQuotes({ prices, status: 'updated' }, old);
  assert.equal(result.status, 'updated');
  assert.equal(result.prices.CHF.fresh, false);
  assert.equal(result.crypto.BTC.fresh, false);
});

test('backup polls arrive after 15 seconds when streams are unavailable', async t => {
  t.mock.timers.enable({ apis: ['setInterval'] });
  await market(t);
  const calls = () => fetch.mock.calls.filter(call => call.arguments[0].includes('truncgil')).length;
  assert.equal(calls(), 1);
  t.mock.timers.tick(15_000);
  await new Promise(resolve => setImmediate(resolve));
  assert.equal(calls(), 2);
});

test('a second incomplete transfer triggers delayed recovery within the first poll', async t => {
  t.mock.timers.enable({ apis: ['setTimeout'] });
  const feed = await market(t, { brokenBody: 2 });
  assert.equal(feed.prices().USD, undefined);
  t.mock.timers.tick(750);
  await new Promise(resolve => setImmediate(resolve));
  assert.equal(feed.prices().USD.buy, 40);
  assert.equal(feed.prices().GRA.fresh, true);
});

test('complete FX objects survive a missing final root brace without another request', async t => {
  const feed = await market(t, { missingBrace: true });
  assert.equal(feed.prices().USD.buy, 40);
  assert.equal(feed.prices().GUMUS.sell, 41);
  assert.equal(fetch.mock.calls.filter(call => call.arguments[0].includes('truncgil')).length, 1);
});
