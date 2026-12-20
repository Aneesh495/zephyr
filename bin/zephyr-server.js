#!/usr/bin/env node
/**
 * bin/zephyr-server.js
 *
 * Distributed standalone server daemon for Zephyr.
 * Boots the storage engine, TCP binary wire server, HTTP REST management gateway,
 * WebSocket pub/sub streamer, and worker thread pool.
 */

import path from "node:path";
import fs from "node:fs";
import { StorageEngine } from "../src/storage/storage_engine.js";
import { TcpServer } from "../src/net/tcp_server.js";
import { HttpServer } from "../src/net/http_server.js";
import { WebSocketServer } from "../src/net/ws_server.js";
import { WorkerPool } from "../src/concurrency/worker_pool.js";
import { globalMetrics } from "../src/common/metrics.js";

// Direct invocations such as `zephyr-server --help` used to ignore their
// arguments and start anyway. The dispatcher only guards `zephyr server --help`.
const cliArgs = process.argv.slice(2);
if (cliArgs.length === 1 && ["--help", "-h"].includes(cliArgs[0])) {
  console.log(`Usage: zephyr-server

Start the Zephyr server daemon (TCP, HTTP REST, WebSocket, Storage).

Server configuration: ZEPHYR_DATA_DIR, ZEPHYR_TCP_PORT, ZEPHYR_HTTP_PORT.`);
  process.exit(0);
}
if (cliArgs.length > 0) {
  console.error(`Unexpected arguments for 'zephyr-server': ${cliArgs.join(" ")}. Run 'zephyr-server --help' for usage.`);
  process.exit(1);
}


const DATA_DIR = process.env.ZEPHYR_DATA_DIR || path.join(process.cwd(), "data");
function readPort(name, fallback) {
  const raw = process.env[name];
  if (raw === undefined || raw === "") return fallback;
  // parseInt accepts "8080abc" and "80.5", and out-of-range values only fail
  // later inside listen() with a stack trace. Require a plain integer in range.
  if (!/^[0-9]+$/.test(raw.trim()) || Number(raw.trim()) > 65535) {
    console.error("[FATAL] " + name + " must be an integer between 0 and 65535, got " + JSON.stringify(raw));
    process.exit(1);
  }
  return Number(raw.trim());
}

const TCP_PORT = readPort("ZEPHYR_TCP_PORT", 9092);
const HTTP_PORT = readPort("ZEPHYR_HTTP_PORT", 8080);

console.log(`
  ========================================================================
     ______ ______ _____  _    ___     ______ 
    |___  /|  ____|  __ \\| |  | \\ \\   / /  _ \\
       / / | |__  | |__) | |__| |\\ \\_/ /| |_) |
      / /  |  __| |  ___/|  __  | \\   / |  _ < 
     / /__ | |____| |    | |  | |  | |  | |_) |
    /_____||______|_|    |_|  |_|  |_|  |____/ 
    High-Throughput Distributed Stream-Relational Engine & CEP Kernel
  ========================================================================
`);

async function main() {
  console.log(`[Zephyr Kernel] Initializing storage engine in: ${DATA_DIR}`);
  const storageEngine = new StorageEngine({ dataDir: DATA_DIR });
  storageEngine.open();

  console.log(`[Zephyr Concurrency] Initializing multi-threaded worker pool...`);
  const workerPool = new WorkerPool();
  try {
    await workerPool.start();
    console.log(`[Zephyr Concurrency] Worker pool initialized with ${workerPool.size} background workers.`);
  } catch {
    console.log(`[Zephyr Concurrency] Running in single-thread in-process fallback mode.`);
  }

  console.log(`[Zephyr Network] Starting binary TCP server on port ${TCP_PORT}...`);
  const tcpServer = new TcpServer({ storageEngine, port: TCP_PORT });
  await tcpServer.start();
  console.log(`[Zephyr Network] TCP binary wire gateway listening on 127.0.0.1:${tcpServer.server.address().port}`);

  console.log(`[Zephyr Network] Starting HTTP REST & WebSocket gateway on port ${HTTP_PORT}...`);
  const httpServer = new HttpServer({ storageEngine, port: HTTP_PORT });
  await httpServer.start();

  const wsServer = new WebSocketServer(httpServer.server);
  console.log(`[Zephyr Network] HTTP REST API & Web Dashboard listening on http://127.0.0.1:${httpServer.server.address().port}`);

  // Broadcast telemetry metrics to connected WebSocket clients every second
  setInterval(() => {
    wsServer.broadcastMetrics(globalMetrics.snapshot());
  }, 1000).unref();

  console.log(`[Zephyr Kernel] Engine online and ready for high-throughput stream ingestion.`);

  const shutdown = async () => {
    console.log(`\n[Zephyr Kernel] Initiating graceful shutdown sequence...`);
    await tcpServer.close();
    await httpServer.close();
    await workerPool.close();
    storageEngine.close();
    console.log(`[Zephyr Kernel] Engine cleanly stopped. Exiting.`);
    process.exit(0);
  };

  process.on("SIGINT", shutdown);
  process.on("SIGTERM", shutdown);
}

main().catch((err) => {
  console.error(`[FATAL] Zephyr server startup failed:`, err);
  process.exit(1);
});
