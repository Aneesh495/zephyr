#!/usr/bin/env node
/**
 * bin/zephyr.js
 *
 * Unified CLI dispatcher for Zephyr.
 * Usage:
 *   zephyr server       Start standalone distributed engine daemon
 *   zephyr repl         Launch interactive Stream-SQL REPL
 *   zephyr --help       Show usage guide
 */

import { spawn } from "node:child_process";
import path from "node:path";
import { fileURLToPath } from "node:url";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const command = process.argv[2] || "server";

function run(script) {
  const child = spawn(process.execPath, [path.join(__dirname, script)], {
    stdio: "inherit",
  });
  child.on("error", (error) => {
    console.error(`Unable to start ${script}: ${error.message}`);
    process.exitCode = 1;
  });
  child.on("exit", (code, signal) => {
    if (signal) {
      process.exitCode = 1; // Fall back to failure if the signal does not terminate the launcher.
      process.kill(process.pid, signal);
    } else {
      process.exitCode = code ?? 1;
    }
  });
}

if (command === "server" || command === "start") {
  run("zephyr-server.js");
} else if (command === "repl") {
  run("zephyr-repl.js");
} else if (command === "--help" || command === "-h" || command === "help") {
  console.log(`
Zephyr CLI: High-Throughput Distributed Stream-Relational Engine & CEP Kernel

Usage:
  zephyr server       Start server daemon (TCP, HTTP REST, WebSocket, Storage)
  zephyr repl         Launch interactive Stream-SQL terminal
  zephyr --help       Show this guide
  `);
  process.exit(0);
} else {
  console.error(`Unknown command: ${command}. Run 'zephyr --help' for usage.`);
  process.exit(1);
}
