import assert from "node:assert/strict";
import test from "node:test";
import { runtimeDatabaseOptions } from "../src/database";

const pool = "postgresql://test@aws-0-example.pooler.supabase.com";

test("Vercel API uses transaction pooling and keeps the separate session URL intact", () => {
  const session = pool + ":5432/postgres?sslmode=require&schema=public&connection_limit=12";
  const env = { VERCEL: "1", DATABASE_URL: session, DIRECT_URL: session };
  const url = new URL(runtimeDatabaseOptions(env).datasourceUrl!);
  assert.equal(url.port, "6543");
  assert.equal(url.searchParams.get("pgbouncer"), "true");
  assert.equal(url.searchParams.get("connection_limit"), "2");
  assert.equal(url.searchParams.get("pool_timeout"), "10");
  assert.equal(url.searchParams.get("sslmode"), "require");
  assert.equal(url.searchParams.get("schema"), "public");
  assert.equal(env.DATABASE_URL, session);
  assert.equal(env.DIRECT_URL, session);
});

test("existing transaction pool can keep a tighter cap and a custom timeout", () => {
  const env = { VERCEL: "1", DATABASE_URL: pool + ":6543/postgres?connection_limit=1&pool_timeout=5" };
  const url = new URL(runtimeDatabaseOptions(env).datasourceUrl!);
  assert.equal(url.searchParams.get("connection_limit"), "1");
  assert.equal(url.searchParams.get("pool_timeout"), "5");
  assert.equal(url.searchParams.get("pgbouncer"), "true");
});

test("local processes and other PostgreSQL endpoints keep their configured URLs", () => {
  assert.deepEqual(runtimeDatabaseOptions({ DATABASE_URL: pool + ":5432/postgres" }), {});
  for (const host of ["localhost", "db.example.supabase.co", "pooler.supabase.com.example.org"]) {
    assert.deepEqual(runtimeDatabaseOptions({ VERCEL: "1", DATABASE_URL: "postgresql://" + host + ":5432/test" }), {});
  }
});
