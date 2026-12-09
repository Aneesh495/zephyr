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

function printHelp() {
  console.log(`
Zephyr CLI: High-Throughput Distributed Stream-Relational Engine & CEP Kernel

Usage:
  zephyr server       Start server daemon (TCP, HTTP REST, WebSocket, Storage)
  zephyr repl         Launch interactive Stream-SQL terminal
  zephyr --help       Show this guide

Server configuration: ZEPHYR_DATA_DIR, ZEPHYR_TCP_PORT, ZEPHYR_HTTP_PORT.
  `);
}

const subcommands = new Map([
  ["server", "zephyr-server.js"],
  ["start", "zephyr-server.js"],
  ["repl", "zephyr-repl.js"],
]);
const args = process.argv.slice(3);
if (["--help", "-h", "help"].includes(command) ||
    (subcommands.has(command) && args.length === 1 && ["--help", "-h"].includes(args[0]))) {
  printHelp();
} else if (subcommands.has(command)) {
  if (args.length !== 0) {
    console.error(`Unexpected arguments for '${command}'. Run 'zephyr ${command} --help' for usage.`);
    process.exitCode = 1;
  } else {
    run(subcommands.get(command));
  }
} else {
  console.error(`Unknown command: ${command}. Run 'zephyr --help' for usage.`);
  process.exitCode = 1;
}
