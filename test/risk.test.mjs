import assert from 'node:assert/strict';
import { test } from 'node:test';
import * as R from '../public/risk.js';

const close = (a, b, eps = 1e-9) => assert.ok(Math.abs(a - b) <= eps, `${a} != ${b}`);

test('long liq price matches equity==maintenance condition', () => {
  const pos = { side: 'long', entry: 100, collateral: 1000, leverage: 10, mmr: 0.05 };
  const liq = R.liquidationPrice(pos);
  close(liq, 100 * 0.9 / 0.95, 1e-9);
  const qty = 100; // 10000/100
  close(R.equityAt(pos, liq), 0.05 * qty * liq, 1e-6);
  assert.equal(R.isLiquidated(pos, liq - 0.01), true);
  assert.equal(R.isLiquidated(pos, liq + 0.01), false);
});

test('short liq price matches equity==maintenance condition', () => {
  const pos = { side: 'short', entry: 100, collateral: 1000, leverage: 5, mmr: 0.03 };
  const liq = R.liquidationPrice(pos);
  close(liq, 100 * 1.2 / 1.03, 1e-9);
  assert.equal(R.isLiquidated(pos, liq + 0.01), true);
  assert.equal(R.isLiquidated(pos, liq - 0.01), false);
});

test('1x long with mmr has liq at 0', () => {
  assert.equal(R.liquidationPrice({ side: 'long', entry: 50, leverage: 1, mmr: 0.05 }), 0);
});

test('normCdf sanity', () => {
  close(R.normCdf(0), 0.5, 1e-7);
  close(R.normCdf(1.96), 0.975, 1e-3);
  close(R.normCdf(-1.96), 0.025, 1e-3);
});

test('touch probability grows with horizon and vol', () => {
  const a = R.touchProbability(100, 90, 0.6, 24);
  const b = R.touchProbability(100, 90, 0.6, 24 * 7);
  const c = R.touchProbability(100, 90, 1.2, 24);
  assert.ok(b > a && c > a);
  assert.ok(a > 0 && a < 1);
});

test('realized vol of constant series is 0 and of alternating series is positive', () => {
  close(R.realizedVol([1, 1, 1, 1]), 0);
  assert.ok(R.realizedVol([100, 101, 100, 101, 100]) > 0);
});

test('safe leverage respects target', () => {
  const L = R.safeLeverage({ side: 'long', spot: 100, mmr: 0.05, sigmaAnnual: 0.8, hours: 24, target: 0.05 });
  const liq = R.liquidationPrice({ side: 'long', entry: 100, leverage: L, mmr: 0.05 });
  assert.ok(R.touchProbability(100, liq, 0.8, 24) <= 0.05);
  const liq2 = R.liquidationPrice({ side: 'long', entry: 100, leverage: L + 0.1, mmr: 0.05 });
  assert.ok(R.touchProbability(100, liq2, 0.8, 24) > 0.05);
});

test('oracle health flags', () => {
  const h = R.oracleHealth({ ageSec: 3600, conf: 1, price: 100, refPrice: 95 });
  assert.deepEqual(h.flags.sort(), ['diverges', 'stale', 'wide-confidence']);
  assert.equal(R.oracleHealth({ ageSec: 5, conf: 0.01, price: 100, refPrice: 100.1 }).ok, true);
});
