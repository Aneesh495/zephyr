/**
 * src/stream/aggregator.js
 *
 * Incremental stateful window accumulators computing Count, Sum, Average,
 * Min, Max, and one-pass Welford variance in O(1) space and time.
 */

export class CountAccumulator {
  constructor() {
    this.count = 0n;
  }
  add() {
    this.count += 1n;
  }
  value() {
    return Number(this.count);
  }
}

export class SumAccumulator {
  constructor() {
    this.sum = 0;
  }
  add(val) {
    this.sum += Number(val);
  }
  value() {
    return this.sum;
  }
}

export class AvgAccumulator {
  constructor() {
    this.count = 0;
    this.sum = 0;
  }
  add(val) {
    this.count += 1;
    this.sum += Number(val);
  }
  value() {
    return this.count > 0 ? this.sum / this.count : 0;
  }
}

export class MinAccumulator {
  constructor() {
    this.min = Infinity;
  }
  add(val) {
    const v = Number(val);
    if (v < this.min) this.min = v;
  }
  value() {
    return this.min === Infinity ? 0 : this.min;
  }
}

export class MaxAccumulator {
  constructor() {
    this.max = -Infinity;
  }
  add(val) {
    const v = Number(val);
    if (v > this.max) this.max = v;
  }
  value() {
    return this.max === -Infinity ? 0 : this.max;
  }
}

/**
 * Power-of-two scaled Welford sample moments. Keep the working mean and M2
 * in units of the largest binary exponent seen. Materialize variance and
 * standard deviation separately, because a square may overflow or underflow
 * even when its root is a representable finite number.
 */
export class VarianceAccumulator {
  constructor() {
    this.count = 0;
    this.mean = 0;
    this.M2 = 0;
    this._scale = 0;
    this._mean = 0;
    this._m2 = 0;
    this._legacyNonfinite = false;
  }

  add(val) {
    const x = Number(val);
    this.count += 1;
    if (!Number.isFinite(x) || this._legacyNonfinite) {
      // Preserve the original propagation of non-finite observations.
      this._legacyNonfinite = true;
      const delta = x - this.mean;
      this.mean += delta / this.count;
      this.M2 += delta * (x - this.mean);
      return;
    }
    const magnitude = Math.abs(x);
    if (magnitude > 0) {
      // log2(MAX_VALUE) can round to 1024; 2^1023 remains finite.
      const scale = 2 ** Math.min(1023, Math.floor(Math.log2(magnitude)));
      if (scale > this._scale) {
        const factor = this._scale / scale;
        this._mean *= factor;
        this._m2 = (this._m2 * factor) * factor;
        this._scale = scale;
      }
    }
    const normalized = this._scale === 0 ? 0 : x / this._scale;
    const delta = normalized - this._mean;
    this._mean += delta / this.count;
    this._m2 += delta * (normalized - this._mean);
    this.mean = this._mean * this._scale;
    this.M2 = (this._m2 * this._scale) * this._scale;
  }

  variance() {
    if (this.count < 2) return 0;
    if (this._legacyNonfinite) return this.M2 / (this.count - 1);
    return (this._m2 / (this.count - 1) * this._scale) * this._scale;
  }

  stdDev() {
    if (this.count < 2) return 0;
    if (this._legacyNonfinite) return Math.sqrt(this.variance());
    return Math.sqrt(Math.max(0, this._m2 / (this.count - 1))) * this._scale;
  }

  value() {
    return {
      count: this.count,
      mean: this.mean,
      variance: this.variance(),
      stdDev: this.stdDev(),
    };
  }
}
