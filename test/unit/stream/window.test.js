/**
 * test/unit/stream/window.test.js
 *
 * Verifies Tumbling and Sliding window assigners, slice calculation,
 * and watermark-driven window evaluation.
 */

import { describe, it } from "node:test";
import assert from "node:assert/strict";
import {
  TumblingWindowAssigner,
  SlidingWindowAssigner,
  WindowStateManager,
} from "../../../src/stream/window.js";

describe("Streaming Window State Manager", () => {
  it("assigns events to tumbling windows and triggers upon watermark completion", () => {
    // 5-second tumbling window
    const assigner = new TumblingWindowAssigner(5000);
    const manager = new WindowStateManager(assigner);

    // Add event at t = 1000
    manager.addEvent("sensor-1", { timestamp: 1000n, val: 10 });
    // Add event at t = 3000
    manager.addEvent("sensor-1", { timestamp: 3000n, val: 20 });
    // Add event at t = 6000 (belongs to next window 5000-10000)
    manager.addEvent("sensor-1", { timestamp: 6000n, val: 30 });

    // Watermark advances to 4000: neither window is complete
    const t1 = manager.advanceWatermark(4000n);
    assert.strictEqual(t1.length, 0);

    // Watermark advances to 5000: first window [0..5000) triggers
    const t2 = manager.advanceWatermark(5000n);
    assert.strictEqual(t2.length, 1);
    assert.strictEqual(t2[0].window.start, 0n);
    assert.strictEqual(t2[0].window.end, 5000n);
    assert.strictEqual(t2[0].events.length, 2);

    // Watermark advances to 10000: second window [5000..10000) triggers
    const t3 = manager.advanceWatermark(10000n);
    assert.strictEqual(t3.length, 1);
    assert.strictEqual(t3[0].window.start, 5000n);
    assert.strictEqual(t3[0].events.length, 1);
  });

  it("floors aligned tumbling windows before the offset and at exact boundaries", () => {
    const assigner = new TumblingWindowAssigner(10, 3);
    for (const [timestamp, start] of [[-8n, -17n], [-7n, -7n], [0n, -7n], [2n, -7n], [3n, 3n], [12n, 3n], [13n, 13n]]) {
      const [window] = assigner.assignWindows(timestamp);
      assert.equal(window.start, start);
      assert.equal(window.end, start + 10n);
      assert.equal(window.covers(timestamp), true);
    }
  });

  it("closes a pre-offset event at the next aligned boundary", () => {
    const manager = new WindowStateManager(new TumblingWindowAssigner(10, 3));
    const event = { timestamp: 2n, val: 42 };
    manager.addEvent("key", event);
    assert.deepEqual(manager.advanceWatermark(2n), []);
    assert.deepEqual(manager.advanceWatermark(3n).map(({ events }) => events), [[event]]);
  });

  it("assigns events to multiple overlapping sliding windows", () => {
    // 10-second window advancing every 5 seconds
    const assigner = new SlidingWindowAssigner(10000, 5000);

    // Event at t = 6000 belongs to [0..10000) and [5000..15000)
    const wins = assigner.assignWindows(6000n);
    assert.strictEqual(wins.length, 2);

    const spans = wins.map((w) => `${w.start}-${w.end}`);
    assert.ok(spans.includes("0-10000"));
    assert.ok(spans.includes("5000-15000"));
  });

  it("rejects nonpositive sliding window size and advance", () => {
    // A negative advance used to walk window starts downward forever and exhaust memory.
    for (const advance of [0, -1, -5000]) {
      assert.throws(() => new SlidingWindowAssigner(10000, advance), /Window advance must be positive/);
    }
    for (const size of [0, -1, -10000]) {
      assert.throws(() => new SlidingWindowAssigner(size, 5000), /Window size must be positive/);
    }
    assert.strictEqual(new SlidingWindowAssigner(10000, 5000).assignWindows(6000n).length, 2);
  });
});

describe("Signed sliding window membership", () => {
  it("matches a finite independent grid enumeration on both sides of zero", () => {
    for (let size = 1n; size <= 6n; size++) {
      for (let advance = 1n; advance <= 6n; advance++) {
        const assigner = new SlidingWindowAssigner(size, advance);
        for (let timestamp = -20n; timestamp <= 20n; timestamp++) {
          const expected = [];
          for (let k = -30n; k <= 30n; k++) {
            const start = k * advance;
            if (start <= timestamp && timestamp < start + size) expected.unshift(start);
          }
          const actual = assigner.assignWindows(timestamp);
          assert.deepEqual(actual.map(w => w.start), expected,
            `size=${size}, advance=${advance}, timestamp=${timestamp}`);
          assert.ok(actual.every(w => w.covers(timestamp)));
        }
      }
    }
  });

  it("retains exact alignment for large signed BigInt values", () => {
    const assigner = new SlidingWindowAssigner(7, 3);
    for (const ts of [-(10n ** 30n) - 1n, 10n ** 30n + 1n]) {
      const starts = assigner.assignWindows(ts).map(w => w.start);
      assert.ok(starts.length >= 2);
      assert.ok(starts.every(start => start % 3n === 0n && start <= ts && ts < start + 7n));
      assert.ok(starts[0] + 3n > ts);
    }
  });
});
