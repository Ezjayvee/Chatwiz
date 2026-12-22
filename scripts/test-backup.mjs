import { randomBytes, randomUUID } from "node:crypto";
import { spawn } from "node:child_process";
import { once } from "node:events";
import { existsSync } from "node:fs";
import { mkdtemp, readdir, readFile, unlink, rmdir } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import assert from "node:assert/strict";
import { testDatabase } from "./test-database.mjs";

const hasPg18 = existsSync(new URL("../.local-validation/pg18/node_modules/@electric-sql/pglite/package.json", import.meta.url));
const version = process.env.TEST_PG_VERSION ?? (hasPg18 ? "18" : "19");
const source = await testDatabase(version);
const target = await testDatabase(version);
const dir = await mkdtemp(join(tmpdir(), "chatwiz-test-"));
const key = randomBytes(32).toString("hex");
async function run(args, expect = 0, testKey = key) {
  console.log("Checking", args[0], "expected exit", expect);
  const child = spawn(process.execPath, ["scripts/backup.mjs", ...args], {
    windowsHide: true, timeout: 45_000,
    env: { ...process.env, BACKUP_DIR: dir, BACKUP_KEY: testKey, DIRECT_URL: source.url,
      DATABASE_URL: source.url, RESTORE_DATABASE_URL: target.url }
  });
  let output = "";
  child.stderr.on("data", chunk => { output += chunk.toString(); });
  child.stdout.resume();
  const [exit] = await once(child, "close");
  assert.equal(exit, expect, output);
  return output;
}
try {
  const org = randomUUID(), user = randomUUID(), member = randomUUID(), event = randomUUID();
  await source.db.query('INSERT INTO "Organization" ("id", "name", "slug") VALUES ($1,$2,$3)', [org, "Test organization", "demo"]);
  await source.db.query('INSERT INTO users ("id", "email", "handle", "passwordHash","emailVerifiedAt") VALUES ($1,$2,$3,$4,NOW())',
    [user, "fixture@example.com", "fixture", "test fixture"]);
  await source.db.query('INSERT INTO "OrgMembership" ("id","organizationId","userId","role") VALUES ($1,$2,$3,$4)', [member,org,user,"ADMIN"]);
  await source.db.query('INSERT INTO "OrgEvent" ("id","organizationId","title","description","venue","startsAt","updatedAt") VALUES ($1,$2,$3,$4,$5,NOW(),NOW())',
    [event,org,"Restore drill","Test","Hall"]);
  await source.db.query('INSERT INTO "OrgRsvp" ("eventId","memberId","organizationId","answer","updatedAt") VALUES ($1,$2,$3,$4,NOW())',
    [event,member,org,"GOING"]);
  await source.db.query('INSERT INTO "OrgLocation" ("id","organizationId","memberId","capturedAt","latitude","longitude","accuracy") VALUES ($1,$2,$3,NOW(),1,2,3)',
    [randomUUID(), org, member]);
  await run(["backup"]);
  const file = join(dir, (await readdir(dir))[0]);
  assert.ok(!(await readFile(file)).includes("fixture@example.com"));
  const wrong = await run(["restore", file], 1, randomBytes(32).toString("hex"));
  assert.match(wrong, /authenticate/i);
  await run(["restore", file]);
  assert.equal((await target.db.query('SELECT answer FROM public."OrgRsvp"')).rows[0].answer, "GOING");
  assert.equal((await target.db.query('SELECT * FROM public."OrgLocation"')).rows.length, 0);
  assert.match(await run(["restore", file], 1), /empty application tables/);
  console.log("PASS encrypted backup, wrong-key rejection, restore, location exclusion and non-empty database guard");
} finally {
  await source.close();
  await target.close();
  for (const entry of await readdir(dir)) await unlink(join(dir, entry));
  await rmdir(dir);
}
