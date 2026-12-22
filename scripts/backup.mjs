import "dotenv/config";
import { Prisma, PrismaClient } from "@prisma/client";
import { createCipheriv, createDecipheriv, randomBytes, randomUUID } from "node:crypto";
import { spawn } from "node:child_process";
import { createReadStream, createWriteStream, existsSync } from "node:fs";
import { mkdir, open, rename, unlink } from "node:fs/promises";
import { join, resolve } from "node:path";
import { pipeline } from "node:stream/promises";
import { setTimeout as sleep } from "node:timers/promises";

const header = Buffer.from("CWDB01");
const excluded = new Set(["RateBucket", "OrgLocation", "sessions", "auth_tokens", "OrgInvitation"]);
const tables = Prisma.dmmf.datamodel.models.map(model => model.dbName ?? model.name);
const directory = resolve(process.env.BACKUP_DIR || ".backups");

function key() {
  const value = process.env.BACKUP_KEY ?? "";
  if (!/^[a-f0-9]{64}$/i.test(value)) throw Error("Set BACKUP_KEY to a private 32-byte hexadecimal key.");
  return Buffer.from(value, "hex");
}

function connection(value) {
  if (!value) throw Error("Missing database connection.");
  const url = new URL(value);
  if (!["postgres:", "postgresql:"].includes(url.protocol) || url.port === "6543") {
    throw Error("Use a direct or session-mode PostgreSQL URL.");
  }
  const local = ["127.0.0.1", "localhost", "[::1]"].includes(url.hostname);
  const ssl = url.searchParams.get("sslmode") || (local ? "disable" : "require");
  if (!local && !["require", "verify-ca", "verify-full"].includes(ssl)) throw Error("Remote backups require TLS.");
  const dbName = decodeURIComponent(url.pathname.slice(1));
  if (!/^[a-zA-Z0-9_-]+$/.test(dbName)) throw Error("Invalid database name.");
  return { PGHOST: url.hostname.replace(/^\[|\]$/g, ""), PGPORT: url.port || "5432", PGDATABASE: dbName,
    PGUSER: decodeURIComponent(url.username), PGPASSWORD: decodeURIComponent(url.password),
    PGSSLMODE: ssl, PGCONNECT_TIMEOUT: "15" };
}

function run(program, args, config, input, output) {
  const bundled = join(process.env.LOCALAPPDATA ?? "", "Programs", "pgAdmin 4", "runtime");
  const folder = process.env.PG_BIN || (process.platform === "win32" && existsSync(join(bundled, program + ".exe")) ? bundled : "");
  const env = { ...config };
  for (const name of ["PATH", "SystemRoot", "HOME", "USERPROFILE", "TEMP", "TMP", "APPDATA", "PGSSLROOTCERT"]) {
    if (process.env[name]) env[name] = process.env[name];
  }
  const child = spawn(folder ? join(folder, program) : program, args, {
    env, windowsHide: true, stdio: [input ? "pipe" : "ignore", output ? "pipe" : "ignore", "pipe"]
  });
  let reason = "";
  child.stderr.on("data", chunk => {
    const message = chunk.toString();
    if (/server version mismatch/i.test(message)) reason = " Update the PostgreSQL client tools.";
    if (/authentication failed/i.test(message)) reason = " Check database authentication.";
    if (/does not exist/i.test(message)) reason = " Check schema and migration versions.";
    if (/permission denied/i.test(message)) reason = " Check database permissions.";
  });
  const closed = new Promise((resolve, reject) => {
    child.once("error", () => reject(Error("Cannot launch " + program + ". Configure PG_BIN.")));
    child.once("close", code => code === 0 ? resolve() : reject(Error(program + " failed (" + code + ")." + reason)));
  });
  const tasks = [closed];
  if (input) tasks.push(pipeline(input, child.stdin));
  if (output) tasks.push(pipeline(child.stdout, ...output));
  return Promise.all(tasks).catch(error => { child.kill(); throw error; });
}

async function backup() {
  const config = connection(process.env.DIRECT_URL);
  const iv = randomBytes(12);
  const cipher = createCipheriv("aes-256-gcm", key(), iv);
  cipher.setAAD(header);
  await mkdir(directory, { recursive: true, mode: 0o700 });
  const file = join(directory, "chatwiz-" + new Date().toISOString().replace(/[:.]/g, "-") + "-" + randomUUID() + ".cwdb");
  const temp = file + ".partial";
  try {
    const start = await open(temp, "wx", 0o600);
    try { await start.writeFile(Buffer.concat([header, iv])); } finally { await start.close(); }
    const include = tables.filter(table => !excluded.has(table)).map(table => '--table=public."' + table + '"');
    await run("pg_dump", ["--no-password", "--format=custom", "--data-only", "--rows-per-insert=25", "--strict-names", ...include],
      config, null, [cipher, createWriteStream(temp, { flags: "a" })]);
    const end = await open(temp, "a");
    try { await end.writeFile(cipher.getAuthTag()); await end.sync(); } finally { await end.close(); }
    await rename(temp, file);
    console.log("Encrypted backup saved", file);
  } catch (error) {
    await unlink(temp).catch(() => {});
    throw error;
  }
}

async function restore(file) {
  if (!file || !process.env.RESTORE_DATABASE_URL) throw Error("Provide the backup file and RESTORE_DATABASE_URL of an empty migrated database.");
  const config = connection(process.env.RESTORE_DATABASE_URL);
  const db = new PrismaClient({ datasourceUrl: process.env.RESTORE_DATABASE_URL });
  try {
    const checks = tables.map(table => 'EXISTS (SELECT 1 FROM public."' + table + '" LIMIT 1)');
    const [row] = await db.$queryRawUnsafe("SELECT (" + checks.join(" OR ") + ") AS populated");
    if (row.populated) throw Error("Restore requires empty application tables.");
  } finally { await db.$disconnect(); }
  const archive = await open(file, "r");
  try {
    // Authenticate before sending any archive commands to PostgreSQL.
    const size = (await archive.stat()).size;
    if (size <= header.length + 28) throw Error("Invalid archive.");
    const prefix = Buffer.alloc(header.length + 12);
    const tag = Buffer.alloc(16);
    await archive.read(prefix, 0, prefix.length, 0);
    await archive.read(tag, 0, 16, size - 16);
    if (!prefix.subarray(0, header.length).equals(header)) throw Error("Unknown archive version.");
    const decrypt = () => {
      const decipher = createDecipheriv("aes-256-gcm", key(), prefix.subarray(header.length));
      decipher.setAAD(header);
      decipher.setAuthTag(tag);
      const source = createReadStream(file, { fd: archive.fd, autoClose: false, start: prefix.length, end: size - 17 });
      source.on("error", error => decipher.destroy(error));
      return source.pipe(decipher);
    };
    for await (const chunk of decrypt()) void chunk;
    await run("pg_restore", ["--no-password", "--data-only", "--no-owner", "--no-privileges", "--single-transaction",
      "--exit-on-error", "--dbname", config.PGDATABASE], config, decrypt());
    console.log("Restore completed in a single transaction.");
  } finally { await archive.close(); }
}

async function daily() {
  key();
  connection(process.env.DIRECT_URL);
  for (;;) {
    const next = new Date();
    next.setUTCHours(18, 0, 0, 0);
    if (next.getTime() <= Date.now()) next.setUTCDate(next.getUTCDate() + 1);
    console.log("Next daily backup", next.toISOString());
    await sleep(Math.max(0, next.getTime() - Date.now()));
    await backup();
  }
}

try {
  const command = process.argv[2];
  if (command === "restore") await restore(process.argv[3]);
  else if (command === "daily") await daily();
  else if (command === "backup") await backup();
  else throw Error("Choose backup, daily or restore.");
} catch (error) {
  console.error("Backup operation failed.", error instanceof TypeError || error.name?.startsWith("Prisma")
    ? "Check the connection and migrations." : error.message);
  process.exitCode = 1;
}
