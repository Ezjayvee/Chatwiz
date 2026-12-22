import { once } from "node:events";
import { readdir, readFile } from "node:fs/promises";
import { createServer } from "node:net";
import { createRequire } from "node:module";

export async function freePort() {
  const probe = createServer().listen(0, "127.0.0.1");
  await once(probe, "listening");
  const { port } = probe.address();
  await new Promise(resolve => probe.close(resolve));
  return port;
}

export async function testDatabase(version = process.env.TEST_PG_VERSION) {
  const require = createRequire(version === "18"
    ? new URL("../.local-validation/pg18/package.json", import.meta.url) : import.meta.url);
  const { PGlite } = require("@electric-sql/pglite");
  const { postgis } = require("@electric-sql/pglite-postgis");
  const { PGLiteSocketServer } = require("@electric-sql/pglite-socket");
  const db = await PGlite.create("memory://", { extensions: { postgis } });
  const root = "packages/database/prisma/migrations";
  for (const entry of (await readdir(root)).sort()) {
    if (/^\d+_/.test(entry)) await db.exec(await readFile(root + "/" + entry + "/migration.sql", "utf8"));
  }
  const port = await freePort();
  const socket = new PGLiteSocketServer({ db, host: "127.0.0.1", port, maxConnections: 20 });
  await socket.start();
  const url = "postgresql://postgres:postgres@127.0.0.1:" + port + "/postgres?sslmode=disable&connection_limit=1&pgbouncer=true";
  return { db, url, async close() { await socket.stop(); await db.close(); } };
}
