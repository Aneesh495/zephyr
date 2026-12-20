import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";

const server = path.join(path.dirname(fileURLToPath(import.meta.url)), "../../bin/zephyr-server.js");

function start(env) {
  const dataDir = fs.mkdtempSync(path.join(os.tmpdir(), "zephyr-port-"));
  return new Promise((resolve) => {
    const child = spawn(process.execPath, [server], {
      env: { ...process.env, ZEPHYR_DATA_DIR: dataDir, ...env },
      stdio: ["ignore", "pipe", "pipe"],
    });
    let output = "";
    let started = false;
    const timer = setTimeout(() => {
      if (started) child.kill("SIGTERM");
    }, 4000);
    const onData = (chunk) => {
      output += chunk.toString();
      if (!started && output.includes("Engine online")) {
        started = true;
        child.kill("SIGTERM");
      }
    };
    child.stdout.on("data", onData);
    child.stderr.on("data", onData);
    child.on("exit", (code) => {
      clearTimeout(timer);
      fs.rmSync(dataDir, { recursive: true, force: true });
      resolve({ code, output, started });
    });
  });
}

describe("server port validation", () => {
  for (const bad of ["abc", "70000", "-1", "80.5", "8080abc"]) {
    it("rejects ZEPHYR_HTTP_PORT=" + bad + " with one error line", async () => {
      const result = await start({ ZEPHYR_HTTP_PORT: bad, ZEPHYR_TCP_PORT: "19093" });
      assert.equal(result.started, false);
      assert.equal(result.code, 1);
      assert.match(result.output, /\[FATAL\] ZEPHYR_HTTP_PORT must be an integer between 0 and 65535/);
      assert.doesNotMatch(result.output, /RangeError|ERR_SOCKET_BAD_PORT/);
    });
  }

  it("rejects an invalid ZEPHYR_TCP_PORT", async () => {
    const result = await start({ ZEPHYR_TCP_PORT: "nope", ZEPHYR_HTTP_PORT: "18081" });
    assert.equal(result.code, 1);
    assert.match(result.output, /\[FATAL\] ZEPHYR_TCP_PORT must be an integer between 0 and 65535/);
  });

  it("starts on a valid configured port", async () => {
    const result = await start({ ZEPHYR_HTTP_PORT: "0", ZEPHYR_TCP_PORT: "0" });
    assert.equal(result.started, true);
    assert.equal(result.code, 0);
    assert.match(result.output, /TCP binary wire gateway listening on 127\.0\.0\.1:[1-9][0-9]*/);
    assert.match(result.output, /listening on http:\/\/127\.0\.0\.1:[1-9][0-9]*/);
  });
});
