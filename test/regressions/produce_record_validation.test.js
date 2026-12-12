import { describe, it, before, after } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import http from "node:http";
import { StorageEngine } from "../../src/storage/storage_engine.js";
import { HttpServer } from "../../src/net/http_server.js";

const PORT = 18091;
let dir, engine, server;

function send(method, pathname, body) {
  return new Promise((resolve, reject) => {
    const req = http.request({ hostname: "127.0.0.1", port: PORT, path: pathname, method, headers: { Connection: "close" } }, (res) => {
      let data = "";
      res.on("data", (c) => (data += c));
      res.on("end", () => resolve({ status: res.statusCode, body: data ? JSON.parse(data) : {} }));
    });
    req.on("error", reject);
    if (body !== undefined) req.write(body);
    req.end();
  });
}

describe("produce record validation", () => {
  before(async () => {
    dir = fs.mkdtempSync(path.join(os.tmpdir(), "zephyr-produce-"));
    engine = new StorageEngine({ dataDir: dir, defaultPartitions: 2 });
    engine.open();
    server = new HttpServer({ port: PORT, storageEngine: engine });
    await server.start();
  });
  after(async () => {
    await server.close();
    engine.close();
    fs.rmSync(dir, { recursive: true, force: true });
  });

  it("rejects an empty body, a JSON array, and a body without value", async () => {
    for (const body of [undefined, "[1,2]", "{}", '{"key":"k"}', "null"]) {
      const res = await send("POST", "/api/v1/topics/pv/produce", body);
      assert.equal(res.status, 400, String(body));
    }
    const topics = await send("GET", "/api/v1/topics");
    assert.equal(topics.body.topics.some((t) => t.name === "pv"), false);
  });

  it("still stores records that include a value, including objects and empty strings", async () => {
    assert.equal((await send("POST", "/api/v1/topics/pv/produce", '{"key":"k","value":"v","partition":0}')).status, 200);
    assert.equal((await send("POST", "/api/v1/topics/pv/produce", '{"value":{"a":1},"partition":0}')).status, 200);
    assert.equal((await send("POST", "/api/v1/topics/pv/produce", '{"value":"","partition":0}')).status, 200);
    const read = await send("GET", "/api/v1/topics/pv/partitions/0/records");
    assert.deepEqual(read.body.records.map((r) => r.value), ["v", '{"a":1}', ""]);
  });
});
