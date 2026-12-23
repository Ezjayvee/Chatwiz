import { spawn } from "node:child_process";
import { once } from "node:events";
import { testDatabase } from "./test-database.mjs";

const database = await testDatabase();
try {
  const { url } = database;
  // Reproduce the production P2028 on a member reply only in this disposable database.
  await database.db.exec(`
    CREATE FUNCTION delay_member_reply() RETURNS trigger LANGUAGE plpgsql AS $$
    BEGIN
      PERFORM pg_sleep(5.3);
      RETURN NEW;
    END; $$;
    CREATE TRIGGER slow_chat_insert BEFORE INSERT ON "OrgChatMessage"
      FOR EACH ROW WHEN (NEW."body" = 'Member reply') EXECUTE FUNCTION delay_member_reply();
  `);
  const tests = spawn(process.execPath, ["--import", "tsx", "--test", "--test-concurrency=1",
    "apps/api/tests/auth.integration.ts", "apps/api/tests/workspace.integration.ts"], {
    stdio: "inherit", env: { ...process.env, TEST_DATABASE_URL: url, DIRECT_URL: url, DATABASE_URL: url, DEV_EMAIL_LOG: "true" }
  });
  const [code] = await once(tests, "exit");
  process.exitCode = code ?? 1;
} finally {
  await database.close();
}
