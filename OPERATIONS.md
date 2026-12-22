# ChatWiz operations

For Vercel, use [VERCEL.md](VERCEL.md) for service routing and scheduled cleanup.

## Deploying phases 2–4

Use a single API instance, Node.js 22 LTS, HTTPS and PostgreSQL with PostGIS. Keep database URLs, SMTP credentials and backup keys outside source control. Set `ORG_SLUG`, `APP_ORIGIN`, `PRIVACY_CONTROLLER` and `PRIVACY_CONTACT`. Have the privacy officer review the location purpose, wording, retention and access policy before member rollout.

1. Confirm your backup and restore procedure and the target database. Drain writes and stop the old API. On Windows a running API can lock the Prisma engine.
2. Run `npm ci`, `npm run db:generate` and `npm run db:migrate`. The two additive migrations are `20261222010000_member_location` and `20261222020000_events_and_notices`. They create tables with RLS enabled and add the notification read timestamp and pinned flag. The server role must have access to these tables. No historical location permission is imported.
3. Run `npm run build` and start the API and web app with `npm start`. Use the same API port at build and runtime. Proxy WebSocket upgrades and forward the original browser origin.
4. Check `/api/v1/health/ready`, sign in with a User and Admin, and verify the map, location withdrawal, event publication and RSVP. Roll back the application build if needed. Keep the additive schema in place. If the new API is stopped, ensure expired location data is still purged before serving the map again.

## Location data

`LOCATION_RETENTION_HOURS` defaults to 24 and accepts 1–720. The API filters expired coordinates during reads, rejects stale updates and deletes expired rows at startup and every minute while running. Each share stores one current fix. Consent and withdrawal are timestamped separately. Opt-out and membership deactivation delete the fix. Admin map requests, including refreshes every 30 seconds while visible, create an audit record without coordinates. OpenStreetMap serves tiles. A map that is already open can display the last result until its next refresh.

Sharing is optional and requires new consent and browser permission. Only the tab that started sharing sends updates every five minutes while visible. Closing or hiding the tab pauses updates. The last position remains visible until expiry or withdrawal. Continuous background tracking is outside the web release. Reassess the need for a native app and privacy review before adding background collection.

## Daily encrypted backup

Use a protected worker with PostgreSQL client tools on PATH, or set `PG_BIN` to their directory. The Windows script also detects pgAdmin's per-user runtime. Use a client matching the server major version. A client older than the server cannot dump it. See [PostgreSQL pg_dump](https://www.postgresql.org/docs/current/app-pgdump.html).

- Configure `DIRECT_URL` for a direct or session-mode connection to the source. Use TLS for remote databases. Grant the operator access to all application rows.
- Generate a private 32-byte key with `node -e "console.log(require('node:crypto').randomBytes(32).toString('hex'))"` in a secure terminal. Store it as `BACKUP_KEY` in the worker's secret store. Keep recovery copies separate from the archives. Retain the appropriate key for each archive.
- Point `BACKUP_DIR` at private durable storage outside the app host. Default `.backups/` is for local testing. Set the storage retention and deletion lifecycle with your privacy officer. Treat backups as sensitive even though they are encrypted.
- Run `npm run db:backup` once to validate access. Use a scheduler to run that command daily or run `npm run backup:daily` under a supervisor. The worker waits for 02:00 Manila time daily and exits on failure. Alert on nonzero exit and missing completed archives for 26 hours. Running `npm start` alone does not enable backups. Sleeping free-tier hosts can miss scheduled jobs.
- The custom-format data archive covers Prisma application tables in the public schema. It excludes active locations, authentication tokens, sessions and organization invitation links. Preserve migrations separately. It excludes provider settings, database roles and external assets. Never restore an untrusted archive.

## Restore drill

1. Create a **separate, empty** PostgreSQL database with PostGIS. Apply the migrations from the same application version using both URLs pointed at the empty target in an isolated shell. No application processes should be connected to the target.
2. Set `RESTORE_DATABASE_URL` to that empty target and `BACKUP_KEY` to the matching key. Run `npm run db:restore -- "path/to/archive.cwdb"`. The script refuses populated application tables and authenticates the archive before [pg_restore](https://www.postgresql.org/docs/current/app-pgrestore.html) runs in a single transaction.
3. Check membership counts, an active Admin, announcements, message history, events and RSVP integrity. Reconcile deletion requests since the backup, reissue necessary invitations and ask users to sign in again. Run readiness and role tests before switching traffic. Keep the previous database isolated until rollback is ruled out.
4. Exercise `npm run test:backup` periodically with disposable fixtures. The default PGlite fixture runs PostgreSQL 19. The backup drill automatically uses the PostgreSQL 18 fixture when installed. For PostgreSQL 18 tools, install it once.

```powershell
npm install --prefix .local-validation/pg18 --ignore-scripts --no-audit --no-fund @electric-sql/pglite@0.5.17 @electric-sql/pglite-socket@0.2.20 @electric-sql/pglite-postgis@0.2.17
npm run test:backup
```

## Health and capacity

- Monitor `GET /api/v1/health/live` for process liveness and `GET /api/v1/health/ready` for the workspace schema and database. Probe once per minute from outside the deployment. Record availability and alert on repeated failures against the 99% target.
- Admin → Service health shows process uptime, request and 5xx counts, latency buckets and location cleanup timestamps. Metrics reset at process restart. Slow and failed request logs contain the request ID, status and duration. No request bodies or coordinates are logged.
- `npm run test:load` runs only against an ephemeral database. It seeds 200 members, 100 announcements, eight concurrent feed readers and four concurrent DM pairs. It checks p95 below 3 seconds for feed API requests and 1 second from sending through Socket.IO notification and recipient history fetch. It verifies all 32 messages persisted. Results depend on the host. Measure browser rendering, uptime and realistic concurrency in staging before production rollout.
- Monitor growth of image data, the audit log and backups. Check provider limits before deployment. Vercel uses shared database rate limits and PostgreSQL LISTEN/NOTIFY. Reserve a session connection per active Socket.IO instance and use a single scheduled backup worker.
