import { execFileSync } from "node:child_process";
import { PrismaClient } from "@prisma/client";
import { seedStaging, stagingConfig } from "../apps/api/src/render-staging.ts";

// Free web services run migrations on startup. Validate both URLs before any DB access.
const config = stagingConfig(process.env);
process.env.APP_ORIGIN = config.origin;
delete process.env.STAGING_ADMIN_PASSWORD;
delete process.env.STAGING_MEMBER_PASSWORD;
execFileSync(process.execPath, ["node_modules/prisma/build/index.js", "migrate", "deploy"], { stdio: "inherit" });
process.env.DATABASE_URL = config.pooled;
const db = new PrismaClient();
try {
  await seedStaging(db, config);
} finally {
  await db.$disconnect();
}
await import("../apps/api/src/server.ts");
