import { test } from 'node:test';
import assert from 'node:assert/strict';
import { pricePoints } from '../public/asset-chart.js';

test('a fresh quote replaces only the final daily observation', () => {
  const history = (code, day) => code === 'USD' ? day + 40 : undefined;
  const points = pricePoints('USD', 1, 3, history, {fresh:true, buy:45});
  assert.deepEqual(points, [{day:1,value:41}, {day:2,value:42}, {day:3,value:45}]);
  assert.equal(pricePoints('USD', 1, 3, history, {fresh:false, buy:45}).at(-1).value,43);
});

test('missing prices do not turn into zeroes or fabricated chart samples', () => {
  const missing = () => undefined;
  assert.deepEqual(pricePoints('GRA', 1, 30, missing), []);
  assert.deepEqual(pricePoints('GRA', 1, 30, missing, {fresh:false, buy:3200}), []);
  assert.deepEqual(pricePoints('GRA', 1, 30, missing, {fresh:true, buy:3200}), [{day:30,value:3200}]);
});
