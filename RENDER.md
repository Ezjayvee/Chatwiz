# ChatWiz API staging

This branch runs Express and Socket.IO on one free Render web service with a new free PostgreSQL database in Singapore. Use synthetic data only. The Vercel frontend still uses its existing API. Staging accepts writes and socket connections from its own HTTPS origin.

## Deploy

1. In [Render Blueprints](https://dashboard.render.com/blueprints), create a Blueprint from `Ezjayvee/Chatwiz`. Select `staging/render-api` and the root `render.yaml`.
2. Check that the plan creates only `chatwiz-api-staging`, `chatwiz-db-staging` and `chatwiz-cache-staging` in Singapore, all Free. Stop if Render proposes paid resources or changes to existing services.
3. Apply the Blueprint. Leave the generated credentials and internal database references in place. Never import the local environment, Supabase URLs, SMTP credentials or production data.
4. Check the service logs for successful migrations and API startup. Future code deployments are manual. Review Blueprint changes separately.

Startup validates the staging origin and both database URLs before applying existing Prisma migrations. The first run creates a test organization with two verified accounts. Passwords come from the service's Environment tab and are used only for initial creation. External database access and outbound mail are disabled.

| Account | Generated password variable |
| --- | --- |
| stage_admin@example.com | `STAGING_ADMIN_PASSWORD` |
| stage_member@example.com | `STAGING_MEMBER_PASSWORD` |

## Verify

- Run `npm run test:render` locally after `npm run db:generate`. It uses an in-memory database and tests roles, login, Socket.IO delivery and safe retries.
- On the assigned Render URL, expect HTTP 200 from `/api/v1/health/live` and `/api/v1/health/ready`. Expect HTTP 401 from `/api/v1/conversations` without a session.
- Use separate cookie jars for test logins. Send the service URL as the Origin header. Check Member to Admin delivery and confirm retrying the same client ID stores only one message.

## Redis read cache

The Blueprint supplies `REDIS_URL` from a private [Render Key Value](https://render.com/docs/key-value) instance. Use a dedicated instance for each environment. For local development, run `docker compose up -d redis`, set `REDIS_URL=redis://127.0.0.1:6379` locally and restart the API. Omit the variable to disable caching.

- The default first page of Posts is shared per organization for up to 60 seconds. Member reactions are fetched separately. Searches and pagination bypass Redis.
- Unread counts are scoped by organization and membership for up to 15 seconds. Writes invalidate affected entries after commit and before live updates. Sessions and permissions are checked against PostgreSQL on every request. Redis never stores direct messages, images, credentials or location coordinates.
- Check `cache.ready`, `hits`, `misses` and `errors` via the admin-only `/api/v1/admin/health` endpoint. Counters reset on API restart. Repeat a feed request to verify hits. Redis failure falls back to PostgreSQL.
- Run `npm run test:cache` with Redis 7+ on PATH or set `REDIS_SERVER` to the executable path. The test starts a temporary loopback instance and an in-memory database.

The [free tier](https://render.com/docs/free) allows one free Key Value instance per workspace. The web service can sleep after 15 idle minutes and PostgreSQL expires after 30 days. For teardown, remove only the staging service, cache, database and Blueprint. No production rollback is needed.
