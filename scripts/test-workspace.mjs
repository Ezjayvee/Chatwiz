import { spawn } from "node:child_process";
import { once } from "node:events";
import { testDatabase } from "./test-database.mjs";

const database = await testDatabase();
try {
  const { url } = database;
  const tests = spawn(process.execPath, ["--import", "tsx", "--test", "--test-concurrency=1",
    "apps/api/tests/auth.integration.ts", "apps/api/tests/workspace.integration.ts"], {
    stdio: "inherit", env: { ...process.env, TEST_DATABASE_URL: url, DIRECT_URL: url, DATABASE_URL: url, DEV_EMAIL_LOG: "true" }
  });
  const [code] = await once(tests, "exit");
  process.exitCode = code ?? 1;
} finally {
  await database.close();
}
