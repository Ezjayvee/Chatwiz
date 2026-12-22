import { PGlite } from "@electric-sql/pglite";
import { PGLiteSocketServer } from "@electric-sql/pglite-socket";
import { postgis } from "@electric-sql/pglite-postgis";

const db = await PGlite.create(process.env.LOCAL_DB_PATH ?? ".local-postgres", { extensions: { postgis } });
const socket = new PGLiteSocketServer({
  db, host: "127.0.0.1", port: Number(process.env.LOCAL_DB_PORT ?? 55439), maxConnections: 20
});
await socket.start();
console.log("Local ChatWiz PostgreSQL is listening on", socket.getServerConn());
for (const signal of ["SIGINT", "SIGTERM"]) {
  process.once(signal, async () => {
    await socket.stop();
    await db.close();
    process.exit(0);
  });
}
