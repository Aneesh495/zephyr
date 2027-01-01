/**
 * src/stream/join.js
 *
 * Temporal stream-to-stream equi-join operator with bounded time intervals.
 * Maintains sliding state buffers for left and right streams indexed by join key,
 * matching events that satisfy: |T_left - T_right| <= withinMs.
 */

export class StreamJoinOperator {
  /**
   * @param {object} options
   * @param {string} options.joinType "INNER" or "LEFT"
   * @param {number} options.withinMs Maximum allowable temporal distance in milliseconds
   * @param {function(object): string} options.leftKeyExtractor
   * @param {function(object): string} options.rightKeyExtractor
   */
  constructor({
    joinType = "INNER",
    withinMs = 60000,
    leftKeyExtractor = (e) => e.key,
    rightKeyExtractor = (e) => e.key,
  }) {
    if (joinType !== "INNER" && joinType !== "LEFT") {
      throw new RangeError("Unsupported temporal join type");
    }
    this.joinType = joinType;
    this.withinMs = BigInt(withinMs);
    if (this.withinMs < 0n) throw new RangeError("withinMs must be nonnegative");
    this.watermark = null;
    this.leftKeyExtractor = leftKeyExtractor;
    this.rightKeyExtractor = rightKeyExtractor;

    /** @type {Map<string, Array<object>>} */
    this.leftBuffer = new Map();
    /** @type {Map<string, Array<object>>} */
    this.rightBuffer = new Map();
    // Track each left occurrence, including repeated identical objects.
    // Flags remain aligned with the public event arrays through eviction.
    this.leftMatched = new Map();
  }

  /**
   * Ingests an event from the left stream and searches right buffer for matches.
   *
   * @param {object} leftEvent
   * @returns {Array<object>} Joined result records
   */
  processLeft(leftEvent) {
    const key = this.leftKeyExtractor(leftEvent);
    const leftTs = BigInt(leftEvent.timestamp);
    if (this.watermark !== null && leftTs < this.watermark) return [];

    // Buffer left event
    let leftList = this.leftBuffer.get(key);
    if (!leftList) {
      leftList = [];
      this.leftBuffer.set(key, leftList);
      if (this.joinType === "LEFT") this.leftMatched.set(key, []);
    }
    leftList.push(leftEvent);
    const flags = this.leftMatched.get(key);
    if (flags) flags.push(false);

    const matches = [];
    const rightList = this.rightBuffer.get(key);

    if (rightList) {
      for (const rightEvent of rightList) {
        const rightTs = BigInt(rightEvent.timestamp);
        const diff = leftTs >= rightTs ? leftTs - rightTs : rightTs - leftTs;

        if (diff <= this.withinMs) {
          if (flags) flags[flags.length - 1] = true;
          matches.push({
            left: leftEvent,
            right: rightEvent,
            timestamp: leftTs > rightTs ? leftTs : rightTs,
            key,
          });
        }
      }
    }

    return matches;
  }

  /**
   * Ingests an event from the right stream and searches left buffer for matches.
   *
   * @param {object} rightEvent
   * @returns {Array<object>} Joined result records
   */
  processRight(rightEvent) {
    const key = this.rightKeyExtractor(rightEvent);
    const rightTs = BigInt(rightEvent.timestamp);
    if (this.watermark !== null && rightTs < this.watermark) return [];

    // Buffer right event
    let rightList = this.rightBuffer.get(key);
    if (!rightList) {
      rightList = [];
      this.rightBuffer.set(key, rightList);
    }
    rightList.push(rightEvent);

    const matches = [];
    const leftList = this.leftBuffer.get(key);

    if (leftList) {
      const flags = this.leftMatched.get(key);
      for (let i = 0; i < leftList.length; i++) {
        const leftEvent = leftList[i];
        const leftTs = BigInt(leftEvent.timestamp);
        const diff = leftTs >= rightTs ? leftTs - rightTs : rightTs - leftTs;

        if (diff <= this.withinMs) {
          if (flags) flags[i] = true;
          matches.push({
            left: leftEvent,
            right: rightEvent,
            timestamp: leftTs > rightTs ? leftTs : rightTs,
            key,
          });
        }
      }
    }

    return matches;
  }

  /**
   * Advances a global event-time lower bound (both inputs). Events strictly
   * before watermark-withinMs cannot match any future admissible input.
   * LEFT emits one null-extended row per unmatched expired occurrence.
   * Input timestamps strictly below the watermark are ignored.
   * @param {bigint|number} watermark
   * @returns {Array<object>} Finalized LEFT rows; empty for INNER.
   */
  evictExpired(watermark) {
    const next = BigInt(watermark);
    if (this.watermark !== null && next <= this.watermark) return [];
    this.watermark = next;
    const cutoff = next - this.withinMs;
    const finalized = [];
    for (const [key, list] of this.leftBuffer) {
      const flags = this.leftMatched.get(key);
      const kept = [];
      const keptFlags = [];
      for (let i = 0; i < list.length; i++) {
        const event = list[i];
        const ts = BigInt(event.timestamp);
        if (ts >= cutoff) {
          kept.push(event);
          if (flags) keptFlags.push(flags[i]);
        } else if (flags && !flags[i]) {
          finalized.push({left:event, right:null, timestamp:ts, key});
        }
      }
      if (kept.length === 0) {
        this.leftBuffer.delete(key);
        this.leftMatched.delete(key);
      } else {
        this.leftBuffer.set(key, kept);
        if (flags) this.leftMatched.set(key, keptFlags);
      }
    }
    for (const [key, list] of this.rightBuffer) {
      const filtered = list.filter(e => BigInt(e.timestamp) >= cutoff);
      if (filtered.length === 0) this.rightBuffer.delete(key);
      else this.rightBuffer.set(key, filtered);
    }
    return finalized;
  }
}
