import { describe, it, before, after } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import http from "node:http";
import { StorageEngine } from "../../src/storage/storage_engine.js";
import { HttpServer } from "../../src/net/http_server.js";

const PORT = 18092;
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

describe("produce partition client errors", () => {
  before(async () => {
    dir = fs.mkdtempSync(path.join(os.tmpdir(), "zephyr-part-"));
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

  it("answers invalid partitions with 400 instead of 500", async () => {
    for (const partition of [-1, 1.5, "1", 1000]) {
      const res = await send("POST", "/api/v1/topics/pp/produce", JSON.stringify({ value: "v", partition }));
      assert.equal(res.status, 400, String(partition));
    }
  });

  it("still accepts a valid explicit partition and an omitted partition", async () => {
    const ok = await send("POST", "/api/v1/topics/pp/produce", JSON.stringify({ value: "v", partition: 1 }));
    assert.equal(ok.status, 200);
    assert.equal(ok.body.partition, 1);
    assert.equal((await send("POST", "/api/v1/topics/pp/produce", JSON.stringify({ value: "w" }))).status, 200);
  });
});
