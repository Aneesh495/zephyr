import test from 'node:test';
import assert from 'node:assert/strict';
import { TDigest } from '../../src/stream/tdigest.js';

test('interpolation across large opposite-signed samples stays finite', () => {
  const digest = new TDigest();
  digest.add(-1e308);
  digest.add(1e308);
  assert.equal(digest.quantile(0.75), 0);
  assert.equal(digest.quantile(1), 1e308);
});

test('compressing large weighted observations does not multiply them to infinity', () => {
  const digest = new TDigest(0.1);
  digest.add(1e308, 8);
  digest.add(1.6e308, 8);
  const value = digest.quantile(0.5);
  assert.ok(Number.isFinite(value));
  assert.ok(Math.abs(value / 1.3e308 - 1) < 1e-14);
});
