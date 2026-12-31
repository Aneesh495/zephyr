/**
 * test/unit/stream/tdigest.test.js
 *
 * Verifies TDigest online quantile estimation against exact uniform distributions
 * and tests incremental window accumulators.
 */

import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { TDigest } from "../../../src/stream/tdigest.js";
import {
  CountAccumulator,
  SumAccumulator,
  AvgAccumulator,
  MinAccumulator,
  MaxAccumulator,
  VarianceAccumulator,
} from "../../../src/stream/aggregator.js";

describe("T-Digest Streaming Quantiles & Incremental Accumulators", () => {
  it("accumulates running count, sum, average, min, max, and Welford variance", () => {
    const count = new CountAccumulator();
    const sum = new SumAccumulator();
    const avg = new AvgAccumulator();
    const min = new MinAccumulator();
    const max = new MaxAccumulator();
    const variance = new VarianceAccumulator();

    const values = [10, 20, 30, 40, 50];
    for (const v of values) {
      count.add(v);
      sum.add(v);
      avg.add(v);
      min.add(v);
      max.add(v);
      variance.add(v);
    }

    assert.strictEqual(count.value(), 5);
    assert.strictEqual(sum.value(), 150);
    assert.strictEqual(avg.value(), 30);
    assert.strictEqual(min.value(), 10);
    assert.strictEqual(max.value(), 50);

    const vStats = variance.value();
    assert.strictEqual(vStats.mean, 30);
    assert.strictEqual(vStats.variance, 250); // sample variance of [10,20,30,40,50] is 250
    assert.ok(Math.abs(vStats.stdDev - Math.sqrt(250)) < 1e-9);
  });

  it("accurately estimates P50, P90, and P99 quantiles via TDigest", () => {
    const td = new TDigest(100);

    // Feed uniform integers from 1 to 10,000
    for (let i = 1; i <= 10000; i++) {
      td.add(i);
    }

    const p50 = td.quantile(0.50);
    const p90 = td.quantile(0.90);
    const p99 = td.quantile(0.99);

    // Uniform distribution bounds
    assert.ok(Math.abs(p50 - 5000) <= 150, `P50 expected ~5000, got ${p50}`);
    assert.ok(Math.abs(p90 - 9000) <= 150, `P90 expected ~9000, got ${p90}`);
    assert.ok(Math.abs(p99 - 9900) <= 100, `P99 expected ~9900, got ${p99}`);
  });
});

describe("T-Digest numeric input contract", () => {
  it("rejects observations that would corrupt the digest's ranks", () => {
    for (const [value, weight] of [[NaN, 1], [Infinity, 1], [80, 0], [80, -1], [80, Infinity]]) {
      const digest = new TDigest();
      digest.add(10);
      assert.throws(() => digest.add(value, weight), RangeError);
      digest.add("30", "2");
      assert.equal(digest.quantile(1), 30);
      assert.equal(digest.totalWeight, 3);
    }
  });

  it("rejects non-finite compression and out-of-range quantiles", () => {
    for (const delta of [0, -10, NaN, Infinity]) {
      assert.throws(() => new TDigest(delta), RangeError);
    }
    const digest = new TDigest();
    digest.add(10);
    for (const q of [-0.1, 1.1, NaN, Infinity]) {
      assert.throws(() => digest.quantile(q), RangeError);
    }
    assert.equal(digest.quantile(0), 10);
    assert.equal(digest.quantile(1), 10);
  });
});

describe("Scaled online sample moments", () => {
  it("keeps the mean and standard deviation finite when squared deviations overflow", () => {
    const magnitude = 2 ** 900;
    for (const values of [[magnitude, -magnitude], [-magnitude, magnitude], [magnitude, 0, -magnitude]]) {
      const acc = new VarianceAccumulator();
      for (const value of values) acc.add(value);
      assert.equal(acc.value().mean, 0);
      assert.equal(acc.variance(), Infinity); // the mathematical variance is out of binary64 range
      const expected = values.length === 2 ? magnitude * Math.SQRT2 : magnitude;
      assert.ok(Number.isFinite(acc.stdDev()));
      assert.ok(Math.abs(acc.stdDev() / expected - 1) < 1e-14);
    }
  });

  it("preserves representable standard deviation when variance underflows", () => {
    const step = Number.MIN_VALUE * 4;
    const acc = new VarianceAccumulator();
    acc.add(0); acc.add(step);
    assert.equal(acc.value().mean, step / 2);
    assert.equal(acc.variance(), 0);
    assert.equal(acc.stdDev(), Math.round(Math.SQRT2 * 2) * Number.MIN_VALUE);
  });

  it("agrees with an independent two-pass centered oracle for dyadic controls", () => {
    for (const exponent of [-300, -12, 0, 12, 300]) {
      const unit = 2 ** exponent;
      for (let seed = 0; seed < 24; seed++) {
        const raw = Array.from({length: 7}, (_, i) => ((seed * 7 + i * 13) % 19) - 9);
        const mean = raw.reduce((sum, x) => sum + x, 0) / raw.length;
        const variance = raw.reduce((sum, x) => sum + (x - mean) ** 2, 0) / (raw.length - 1);
        const acc = new VarianceAccumulator();
        for (const x of raw) acc.add(x * unit);
        assert.ok(Math.abs(acc.value().mean / unit - mean) < 1e-12);
        assert.ok(Math.abs(acc.variance() / (unit * unit) - variance) < 1e-11);
        assert.ok(Math.abs(acc.stdDev() / unit - Math.sqrt(variance)) < 1e-12);
      }
    }
    const equal = new VarianceAccumulator();
    equal.add(Number.MAX_VALUE); equal.add(Number.MAX_VALUE);
    assert.equal(equal.value().mean, Number.MAX_VALUE);
    assert.equal(equal.stdDev(), 0);
  });
});
