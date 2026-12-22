import assert from "node:assert/strict";
import { once } from "node:events";
import { readFile } from "node:fs/promises";
import { testDatabase } from "./test-database.mjs";

const test = await testDatabase();
const origin = "https://workspace.invalid";
Object.assign(process.env, {
  NODE_ENV: "production", VERCEL: "1", VERCEL_ENV: "production",
  APP_ORIGIN: origin, ORG_SLUG: "test-org", DATABASE_URL: test.url, DIRECT_URL: test.url
});
try {
  const api = await import("../apps/api/src/index.ts");
  const server = api.default.default ?? api.default;
  const db = api.db ?? api.default.db;
  assert.equal(server.listening, false);
  server.listen(0, "127.0.0.1");
  await once(server, "listening");
  try {
    const request = (path, options) => fetch("http://127.0.0.1:" + server.address().port + "/api/v1" + path, options);
    assert.equal((await request("/health/ready")).status, 200);
    assert.equal((await request("/conversations")).status, 401);
    assert.equal((await request("/auth/login", { method: "POST", headers: { Origin: "https://elsewhere.invalid" } })).status, 403);
    const headers = { Origin: origin, "X-Forwarded-For": "192.0.2.1" };
    for (let i = 0; i < 60; i++) assert.equal((await request("/health/ready", { headers })).status, 200);
    assert.equal((await request("/health/ready", { headers })).status, 429);
    assert.equal(await db.rateBucket.count(), 2);
    await db.rateBucket.updateMany({ data: { expiresAt: new Date(0) } });
    const sql = await readFile("scripts/supabase-cleanup.sql", "utf8");
    const jobs = [...sql.matchAll(/\$job\$([\s\S]*?)\$job\$/g)];
    assert.equal(jobs.length, 2);
    for (const [, body] of jobs) await test.db.exec(body);
    assert.equal(await db.rateBucket.count(), 0);
    console.log("PASS server export, schema, private API, origin, proxy IP limits and cleanup SQL");
  } finally {
    server.close();
    await db.$disconnect();
  }
} finally {
  await test.close();
}
