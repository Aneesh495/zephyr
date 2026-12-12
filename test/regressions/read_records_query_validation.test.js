import { describe, it, before, after } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import http from "node:http";
import { StorageEngine } from "../../src/storage/storage_engine.js";
import { HttpServer } from "../../src/net/http_server.js";

const PORT = 18093;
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

describe("read records query validation", () => {
  before(async () => {
    dir = fs.mkdtempSync(path.join(os.tmpdir(), "zephyr-read-"));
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

  it("rejects invalid offset and limit query parameters", async () => {
    await send("POST", "/api/v1/topics/rq/produce", JSON.stringify({ value: "a", partition: 0 }));
    await send("POST", "/api/v1/topics/rq/produce", JSON.stringify({ value: "b", partition: 0 }));
    for (const q of ["offset=-5", "offset=abc", "offset=1.5", "limit=-1", "limit=abc", "limit=0", "limit=1.5"]) {
      const res = await send("GET", "/api/v1/topics/rq/partitions/0/records?" + q);
      assert.equal(res.status, 400, q);
    }
  });

  it("still reads with default and valid offset and limit", async () => {
    const all = await send("GET", "/api/v1/topics/rq/partitions/0/records");
    assert.equal(all.status, 200);
    assert.equal(all.body.records.length, 2);
    const one = await send("GET", "/api/v1/topics/rq/partitions/0/records?offset=1&limit=1");
    assert.deepEqual(one.body.records.map((r) => r.value), ["b"]);
  });
});
