import assert from "node:assert/strict";
import { test } from "node:test";
import { ZephyrConsumer } from "../../src/client/consumer.js";

test("overlapping consumer polls fetch successive offsets", async () => {
  const offsets = [];
  let finishFirst;
  const first = new Promise((resolve) => { finishFirst = resolve; });
  const consumer = new ZephyrConsumer({
    topic: "orders",
    tcpClient: { sendRpc: async ({ offset }) => {
      offsets.push(offset);
      if (offsets.length === 1) await first;
      return { status: "OK", records: [{ offset }] };
    } },
  });

  const a = consumer.poll(1);
  const b = consumer.poll(1);
  finishFirst();
  const result = await Promise.all([a, b]);
  assert.deepEqual(offsets, ["0", "1"]);
  assert.deepEqual(result, [[{ offset: "0" }], [{ offset: "1" }]]);
  assert.equal(consumer.currentOffset, 2n);
});

test("an RPC rejection does not poison a queued consumer poll", async () => {
  const offsets = [];
  const consumer = new ZephyrConsumer({
    topic: "orders",
    tcpClient: { sendRpc: async ({ offset }) => {
      offsets.push(offset);
      if (offsets.length === 1) throw new Error("connection lost");
      return { status: "OK", records: [{ offset }] };
    } },
  });
  const rejected = assert.rejects(consumer.poll(1), /connection lost/);
  assert.deepEqual(await consumer.poll(1), [{ offset: "0" }]);
  await rejected;
  assert.deepEqual(offsets, ["0", "0"]);
  assert.equal(consumer.currentOffset, 1n);
});

test("closing a consumer prevents already queued polls from sending RPCs", async () => {
  const offsets = [];
  let finishFirst;
  let markStarted;
  const first = new Promise((resolve) => { finishFirst = resolve; });
  const started = new Promise((resolve) => { markStarted = resolve; });
  const consumer = new ZephyrConsumer({
    topic: "orders",
    tcpClient: { sendRpc: async ({ offset }) => {
      offsets.push(offset);
      if (offsets.length === 1) {
        markStarted();
        await first;
      }
      return { status: "OK", records: [{ offset }] };
    } },
  });
  const active = consumer.poll(1);
  await started;
  const queued = consumer.poll(1);
  consumer.close();
  finishFirst();
  assert.deepEqual(await active, [{ offset: "0" }]);
  assert.deepEqual(await queued, []);
  assert.deepEqual(offsets, ["0"]);
});
