import assert from 'node:assert/strict';
import { test } from 'node:test';
import { decodePriceUpdateV2, MARKETS, fetchPythOnchain } from '../public/data.js';

test('decodes a synthetic PriceUpdateV2 (Full verification)', () => {
  const b = new Uint8Array(134); const dv = new DataView(b.buffer);
  let o = 40; b[o] = 1; o += 1;
  const id = MARKETS.SOL.feed; for (let i = 0; i < 32; i++) b[o + i] = parseInt(id.slice(i * 2, i * 2 + 2), 16); o += 32;
  dv.setBigInt64(o, 7198104934n, true); o += 8; dv.setBigUint64(o, 2636310n, true); o += 8;
  dv.setInt32(o, -8, true); o += 4; dv.setBigInt64(o, 1796229000n, true);
  const d = decodePriceUpdateV2(b);
  assert.equal(d.feedId, id); assert.ok(Math.abs(d.price - 71.98104934) < 1e-9); assert.equal(d.publishTime, 1796229000); assert.equal(d.verification, 'full');
});

test('live: reads Pyth accounts from Solana mainnet', { skip: !process.env.LIVE }, async () => {
  const r = await fetchPythOnchain();
  assert.ok(r.SOL && r.SOL.price > 0);
});
