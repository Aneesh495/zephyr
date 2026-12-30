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


test('large finite total weight does not remove the compression bound', () => {
  const digest = new TDigest(100);
  digest.add(0, 5e307);
  digest.add(100, 5e307);
  assert.equal(digest.quantile(0), 0);
  assert.equal(digest.quantile(1), 100);
  assert.equal(digest.centroids.length, 2);
  assert.equal(digest.totalWeight, 1e308);
});

test('reject cumulative weight overflow before mutating buffered or compressed samples', () => {
  for (const compressed of [false, true]) {
    const digest = new TDigest();
    digest.add(5, 1e308);
    if (compressed) assert.equal(digest.quantile(0.5), 5);
    assert.throws(() => digest.add(10, 1e308), RangeError);
    assert.equal(digest.quantile(0.5), 5);
    assert.equal(digest.totalWeight, 1e308);
    digest.add(5, 1e307);
    assert.equal(digest.quantile(0.5), 5);
    assert.ok(Number.isFinite(digest.totalWeight));
  }
});


test('large-weight quantile ranks agree with a scaled finite reference', () => {
  for (const delta of [1, 10, 100]) {
    const small = new TDigest(delta);
    const large = new TDigest(delta);
    for (const [value, weight] of [[-20, 2], [0, 1], [10, 3], [40, 2]]) {
      small.add(value, weight * 1e4);
      large.add(value, weight * 1e307);
    }
    for (let i = 0; i <= 20; i++) {
      assert.ok(Math.abs(small.quantile(i / 20) - large.quantile(i / 20)) < 1e-10);
    }
  }
});
