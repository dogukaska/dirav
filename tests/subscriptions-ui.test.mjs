import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { test } from 'node:test';
import vm from 'node:vm';
import { serviceKey, serviceIcons } from '../public/services.js';
import { subscriptionMonth } from '../public/spending-model.js';

test('a plain launch restores spending without pushing history or overriding explicit links', async () => {
  const source = await readFile(new URL('../public/theme.js', import.meta.url), 'utf8');
  function launch(saved, hash = '') {
    const location = { hash };
    const documentElement = { dataset: {} };
    vm.runInNewContext(source, {
      location, history: { replaceState(_, title, value) { location.hash = value; } },
      localStorage: { getItem(key) {
        if (saved === null) throw new Error('Storage disabled');
        if (key === 'dirav-area') return saved;
      } },
      document: { documentElement, querySelector: () => ({}), querySelectorAll: () => [], addEventListener() {} },
      window: { dispatchEvent() {} }, Event, matchMedia: () => ({ addEventListener() {} }),
    });
    return location.hash;
  }
  assert.equal(launch('spending'), '#harcamalar');
  assert.equal(launch('savings'), '');
  assert.equal(launch('spending', '#birikimler'), '#birikimler');
  assert.equal(launch('savings', '#harcamalar'), '#harcamalar');
  for (const value of [undefined, 'other', null]) assert.equal(launch(value), '');
});

test('brand matching uses complete words and ships every icon offline', async () => {
  for (const [name, key] of [['OpenAI Codex', 'codex'], ['Cloud', 'claude'], ['Claude Pro', 'claude'],
    ['Google Antigravity', 'antigravity'], ['Anti-Gravity', 'antigravity'], ['ANTİGRAVİTY', 'antigravity'],
    ['Grok Bot', 'grokbot'], ['Grokbot', 'grokbot'], ['Grok', 'grok'], ['iCloud+', 'icloud'],
    ['SPOTİFY Aile', 'spotify'], ['Adobe Creative Cloud', 'adobe'], ['Duolingo Max', 'duolingo'], ['Super Duo Lingo', 'duolingo'], ['DUOLİNGO', 'duolingo'], ['Maximum', undefined]]) {
    assert.equal(serviceKey(name), key);
  }
  const worker = await readFile(new URL('../sw.js', import.meta.url), 'utf8');
  for (const path of serviceIcons) {
    assert.ok(worker.includes('./public/' + path));
    const bytes = await readFile(new URL('../public/' + path, import.meta.url));
    assert.equal(bytes.toString('ascii', 1, 4), 'PNG');
  }
});

test('same-day charges, early payments, cancellations and final installments use billing dates', () => {
  const first = { id: 'a'.repeat(36), firstDue: '2028-01-31', title: 'A', cents: 350, interval: 'monthly', installments: 2 };
  const second = { ...first, id: 'b'.repeat(36), title: 'B', interval: 'yearly', firstDue: '2028-02-29', installments: undefined };
  const plans = [first, second];
  const payment = { id: first.id + '@2028-02-29@1', source: 'subscription', title: 'A', date: '2028-01-30', occurrence: '2028-02-29', cents: 300 };
  const feb = subscriptionMonth(plans, [payment], '2028-02');
  assert.equal(feb.remaining, 350);
  assert.deepEqual(feb.events.map(e => [e.date, e.kind, e.cents]), [
    ['2028-02-29', 'due', 350], ['2028-02-29', 'paid', 300],
  ]);
  assert.equal(subscriptionMonth(plans, [{ ...payment, deleted: true }], '2028-02').remaining, 350);
  assert.equal(subscriptionMonth([{ ...first, deleted: true }], [payment], '2028-02').remaining, 0);
  assert.deepEqual(subscriptionMonth(plans, [], '2028-03').events, []);
  assert.equal(subscriptionMonth(plans, [], '2029-02').events[0].date, '2029-02-28');
});

test('the local logo catalog matches multiword names and stays available offline', async () => {
  const { extraLogos } = await import('../public/extra-logos.js');
  const worker = await readFile(new URL('../sw.js', import.meta.url), 'utf8');
  assert.ok(worker.includes('./public/extra-logos.js'));
  for (const key of Object.keys(extraLogos)) assert.equal(serviceKey(key), key);
  assert.equal(serviceKey('YouTube Music Premium'), 'youtubemusic');
  assert.equal(serviceKey('Nord VPN Max'), 'nordvpn');
  assert.equal(serviceKey('Zoomer'), undefined);
  assert.equal(serviceKey('Max'), 'max');
});
