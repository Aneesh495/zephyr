import assert from "node:assert/strict";
import { test } from "node:test";
import { setImmediate } from "node:timers/promises";
import { ZephyrProducer } from "../../src/client/producer.js";

test("close waits for both the active flush and records still buffered", async () => {
  const replies = new Map();
  const producer = new ZephyrProducer({
    maxBatchSize: 2,
    lingerMs: 60_000,
    tcpClient: {
      sendRpc: ({ data }) => new Promise((resolve) => replies.set(data, resolve)),
    },
  });
  const first = producer.send("events", "a");
  const second = producer.send("events", "b");
  const buffered = producer.send("events", "c");
  let closed = false;
  const closing = producer.close().then(() => { closed = true; });
  assert.deepEqual([...replies.keys()], ["a", "c"]);
  replies.get("c")("third");
  await setImmediate();
  assert.equal(closed, false);
  replies.get("a")("first");
  await setImmediate();
  assert.equal(closed, false);
  replies.get("b")("second");
  assert.deepEqual(await Promise.all([first, second, buffered]), ["first", "second", "third"]);
  await closing;
  assert.equal(closed, true);
  await assert.rejects(producer.send("events", "after close"), /closed/);
});
