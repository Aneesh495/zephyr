import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { copyFileSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { test } from "node:test";

test("the dispatcher preserves a child's signal termination", { skip: process.platform === "win32" }, (t) => {
  const dir = mkdtempSync(path.join(tmpdir(), "zephyr-cli-"));
  t.after(() => rmSync(dir, { force: true, recursive: true }));
  const launcher = path.join(dir, "zephyr.mjs");
  copyFileSync(new URL("../../bin/zephyr.js", import.meta.url), launcher);
  const child = path.join(dir, "zephyr-server.js");

  writeFileSync(child, "process.exit(7);");
  const exited = spawnSync(process.execPath, [launcher, "server"], { timeout: 5000 });
  assert.ifError(exited.error);
  assert.equal(exited.status, 7);

  writeFileSync(child, 'process.kill(process.pid, "SIGTERM");');
  const terminated = spawnSync(process.execPath, [launcher, "server"], { timeout: 5000 });
  assert.ifError(terminated.error);
  assert.equal(terminated.status, null);
  assert.equal(terminated.signal, "SIGTERM");
});
