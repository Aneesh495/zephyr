/**
 * test/unit/stream/pipeline.test.js
 *
 * Verifies StreamPipeline execution DAG, chaining filter, map,
 * and window aggregation stages down to a terminal sink.
 */

import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { StreamPipeline, WindowAggregateStage } from "../../../src/stream/pipeline.js";
import { TumblingWindowAssigner } from "../../../src/stream/window.js";

describe("StreamPipeline Execution DAG", () => {
  it("chains filtering, transformation, and sink emission cleanly", () => {
    const sinkResults = [];

    const pipeline = StreamPipeline.fromSource("sensor_input")
      .filter((e) => e.temp > 20)
      .map((e) => ({ ...e, tempFahrenheit: (e.temp * 9) / 5 + 32 }))
      .toSink((e) => sinkResults.push(e));

    pipeline.ingest({ temp: 15, id: "s1" }); // Filtered out
    pipeline.ingest({ temp: 25, id: "s2" }); // Accepted: 25C -> 77F

    assert.strictEqual(sinkResults.length, 1);
    assert.strictEqual(sinkResults[0].id, "s2");
    assert.strictEqual(sinkResults[0].tempFahrenheit, 77);
  });

  it("routes late events without resurrecting or mutating window state", () => {
    const accepted = [], late = [];
    const stage = new WindowAggregateStage({
      assigner: new TumblingWindowAssigner(5000),
      keyExtractor: e => e.key,
      aggregateFn: events => events.reduce((sum, e) => sum + e.value, 0),
      watermarkLatenessMs: 0,
    });
    stage.on("late_event", event => late.push(event));
    stage.pipe({ process: event => accepted.push(event) });
    stage.process({ key: "a", timestamp: 1000n, value: 3 });
    stage.process({ key: "a", timestamp: 6000n, value: 5 });
    assert.equal(accepted.length, 1);
    stage.process({ key: "a", timestamp: 1000n, value: 100 });
    stage.process({ key: "a", timestamp: 5500n, value: 100 });
    stage.process({ key: "a", timestamp: 6000n, value: 7 });
    stage.process({ key: "a", timestamp: 11000n, value: 2 });
    assert.equal(late.length, 2);
    assert.deepEqual(accepted.map(e => [e.windowStart, e.value]), [[0n, 3], [5000n, 12]]);
  });

  it("evaluates window aggregations within a streaming pipeline", () => {
    const windowResults = [];

    const pipeline = StreamPipeline.fromSource("trades")
      .windowAggregate({
        assigner: new TumblingWindowAssigner(5000),
        keyExtractor: (e) => e.symbol,
        aggregateFn: (events) => {
          let sum = 0;
          for (const ev of events) sum += ev.price;
          return { count: events.length, total: sum };
        },
        watermarkLatenessMs: 0,
      })
      .toSink((res) => windowResults.push(res));

    pipeline.ingest({ symbol: "AAPL", price: 150, timestamp: 1000n });
    pipeline.ingest({ symbol: "AAPL", price: 155, timestamp: 2000n });
    // Advance watermark past 5000
    pipeline.ingest({ symbol: "AAPL", price: 160, timestamp: 6000n });

    assert.strictEqual(windowResults.length, 1);
    assert.strictEqual(windowResults[0].key, "AAPL");
    assert.strictEqual(windowResults[0].value.count, 2);
    assert.strictEqual(windowResults[0].value.total, 305);
  });
});
