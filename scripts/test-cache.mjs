import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { randomUUID } from "node:crypto";
import { once } from "node:events";
import { setTimeout as sleep } from "node:timers/promises";
import { cacheReady, cached, cacheStatus, invalidate, startCache, stopCache } from "../apps/api/src/read-cache.ts";
import { freePort } from "./test-database.mjs";

const port = await freePort();
const password = randomUUID();
const server = spawn(process.env.REDIS_SERVER || "redis-server", [
  "--bind", "127.0.0.1", "--port", String(port), "--requirepass", password,
  "--save", "", "--appendonly", "no"
], { windowsHide: true, stdio: ["ignore", "ignore", "inherit"] });
await once(server, "spawn");
try {
  const connect = startCache("redis://:" + password + "@127.0.0.1:" + port);
  for (let i = 0; i < 100 && !cacheReady() && server.exitCode === null; i++) await sleep(50);
  assert.ok(cacheReady(), "A disposable Redis 7+ server must start on loopback");
  await connect;
  const key = "test:" + randomUUID();
  let loads = 0;
  const read = () => cached(key, 1, async () => ++loads);
  assert.equal(await read(), 1);
  assert.equal(await read(), 1);
  await sleep(1100);
  assert.equal(await read(), 2);
  await invalidate([key]);
  const stale = await cached(key, 10, async () => {
    await invalidate([key]);
    return "stale";
  });
  assert.equal(stale, "stale");
  assert.equal(await read(), 3);
  assert.equal(cacheStatus().errors, 0);
  await import("./test-render.mjs");
  assert.equal(cacheStatus().errors, 0);
  const exit = once(server, "exit");
  server.kill();
  await exit;
  assert.equal(await read(), 4);
  console.log("PASS Redis hit, expiry, concurrent invalidation and outage fallback");
} finally {
  stopCache();
  if (server.exitCode === null && !server.killed) server.kill();
}
