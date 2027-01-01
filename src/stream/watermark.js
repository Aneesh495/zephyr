/**
 * src/stream/watermark.js
 *
 * Watermark generation and out-of-order event time progression.
 * Implements bounded out-of-order lateness tracking and punctuated watermark extraction.
 *
 * Watermark invariant:
 * A watermark W(t) marks the exclusive lower bound of normal arrivals: T < W(t) is late.
 * Events arriving with T < W(t) are flagged as late events and routed to side-outputs.
 */

export class Watermark {
  /**
   * @param {bigint|number} timestamp
   */
  constructor(timestamp) {
    this.timestamp = BigInt(timestamp);
  }

  toString() {
    return `Watermark(${this.timestamp})`;
  }
}

export class BoundedOutOfOrderWatermarkGenerator {
  /**
   * @param {object} [options]
   * @param {number} [options.maxOutOfOrdernessMs=5000] Maximum allowed lateness (5s default)
   */
  constructor({ maxOutOfOrdernessMs = 5000 } = {}) {
    this.maxOutOfOrdernessMs = BigInt(maxOutOfOrdernessMs);
    if (this.maxOutOfOrdernessMs < 0n) {
      throw new RangeError("maxOutOfOrdernessMs must be nonnegative");
    }
    this.maxObservedTimestamp = 0n;
    this.currentWatermark = 0n;
    this.hasObservedTimestamp = false;
    this.hasWatermark = false;
  }

  /**
   * Evaluates an arriving event and updates maximum observed timestamp.
   *
   * @param {object} record Arriving stream event
   * @returns {{ isLate: boolean, watermark: Watermark|null }}
   */
  onEvent(record) {
    const ts = BigInt(record.timestamp);
    const isLate = this.hasWatermark && ts < this.currentWatermark;

    if (!this.hasObservedTimestamp || ts > this.maxObservedTimestamp) {
      this.maxObservedTimestamp = ts;
      this.hasObservedTimestamp = true;
    }

    return {
      isLate,
      watermark: null, // Emitted periodically or on checkpoint
    };
  }

  /**
   * Advances the watermark threshold based on observed event time.
   *
   * @returns {Watermark}
   */
  generateWatermark() {
    if (!this.hasObservedTimestamp) {
      return new Watermark(0n);
    }

    const candidate = this.maxObservedTimestamp - this.maxOutOfOrdernessMs;
    if (!this.hasWatermark || candidate > this.currentWatermark) {
      this.currentWatermark = candidate;
      this.hasWatermark = true;
    }

    return new Watermark(this.currentWatermark);
  }
}

export class PunctuatedWatermarkGenerator {
  /**
   * @param {function(object): (bigint|null)} extractWatermarkFn
   */
  constructor(extractWatermarkFn) {
    this.extractFn = extractWatermarkFn;
    this.currentWatermark = 0n;
    this.hasWatermark = false;
  }

  onEvent(record) {
    const wmTs = this.extractFn(record);
    if (wmTs !== null) {
      const candidate = BigInt(wmTs);
      if (!this.hasWatermark || candidate > this.currentWatermark) {
        this.currentWatermark = candidate;
        this.hasWatermark = true;
        return { isLate: false, watermark: new Watermark(this.currentWatermark) };
      }
    }

    const ts = BigInt(record.timestamp);
    const isLate = this.hasWatermark && ts < this.currentWatermark;
    return { isLate, watermark: null };
  }
}
