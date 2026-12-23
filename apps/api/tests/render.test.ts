import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import test from "node:test";
import { stagingConfig } from "../src/render-staging";

const database = "postgresql://tester:fixture@dpg-example-a/chatwiz_staging";
const env = {
  RENDER: "true", NODE_ENV: "production", ORG_SLUG: "chatwiz-staging",
  RENDER_EXTERNAL_URL: "https://chatwiz-test.onrender.com",
  DATABASE_URL: database, DIRECT_URL: database,
  STAGING_ADMIN_PASSWORD: randomUUID(), STAGING_MEMBER_PASSWORD: randomUUID()
};

test("Render staging uses its own origin and limits the API connection pool", () => {
  const config = stagingConfig(env);
  assert.equal(config.origin, env.RENDER_EXTERNAL_URL);
  assert.equal(config.pooled, database + "?connection_limit=3");
});

test("Render startup rejects other services and invalid test credentials", () => {
  for (const override of [
    { RENDER: undefined }, { VERCEL: "1" }, { NODE_ENV: "development" }, { ORG_SLUG: "chatwiz" },
    { RENDER_EXTERNAL_URL: "https://chatwiz-bice.vercel.app" },
    { RENDER_EXTERNAL_URL: "https://example.onrender.com.invalid" },
    { STAGING_ADMIN_PASSWORD: "short" }, { STAGING_MEMBER_PASSWORD: env.STAGING_ADMIN_PASSWORD }
  ]) assert.throws(() => stagingConfig({ ...env, ...override }));
});

test("Render startup rejects mismatched, external or non-staging migration targets", () => {
  assert.throws(() => stagingConfig({ ...env, DIRECT_URL: database.replace("example", "other") }));
  for (const url of [
    "", "invalid", database.replace("dpg-example-a", "db.example.supabase.co"),
    database.replace("-a/", "-a.singapore-postgres.render.com/"),
    database.replace("chatwiz_staging", "postgres"), database + "?schema=other"
  ]) assert.throws(() => stagingConfig({ ...env, DATABASE_URL: url, DIRECT_URL: url }));
});
