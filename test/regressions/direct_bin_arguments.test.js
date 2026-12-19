import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { mkdtempSync, readdirSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { test } from "node:test";

// Running bin/zephyr-server.js or bin/zephyr-repl.js directly with --help or an
// unknown argument ignored the argument: the server started and created its
// data directory, and the REPL opened its prompt.
const bin = (name) => fileURLToPath(new URL(`../../bin/${name}`, import.meta.url));

function runInEmptyDir(t, script, args) {
  const dir = mkdtempSync(path.join(tmpdir(), "zephyr-direct-bin-"));
  t.after(() => rmSync(dir, { force: true, recursive: true }));
  const result = spawnSync(process.execPath, [bin(script), ...args], {
    cwd: dir,
    encoding: "utf8",
    input: "",
    timeout: 5000,
  });
  assert.ifError(result.error);
  return { result, entries: readdirSync(dir) };
}

for (const script of ["zephyr-server.js", "zephyr-repl.js"]) {
  const prog = script.replace(/\.js$/, "");

  test(`${prog} prints usage and exits 0 for --help and -h`, (t) => {
    for (const flag of ["--help", "-h"]) {
      const { result, entries } = runInEmptyDir(t, script, [flag]);
      assert.equal(result.status, 0, result.stderr);
      assert.match(result.stdout, new RegExp(`Usage: ${prog}`));
      assert.deepEqual(entries, []);
    }
  });

  test(`${prog} rejects unexpected arguments without starting`, (t) => {
    const { result, entries } = runInEmptyDir(t, script, ["--unknown"]);
    assert.equal(result.status, 1);
    assert.match(result.stderr, /Unexpected arguments/);
    assert.deepEqual(entries, []);
  });
}
