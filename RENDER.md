# ChatWiz API staging

This branch runs Express and Socket.IO on one free Render web service with a new free PostgreSQL database in Singapore. Use synthetic data only. The Vercel frontend still uses its existing API. Staging accepts writes and socket connections from its own HTTPS origin.

## Deploy

1. In [Render Blueprints](https://dashboard.render.com/blueprints), create a Blueprint from `Ezjayvee/Chatwiz`. Select `staging/render-api` and the root `render.yaml`.
2. Check that the plan creates only `chatwiz-api-staging` and `chatwiz-db-staging` in Singapore, both Free. Stop if Render proposes paid resources or changes to existing services.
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

The [free tier](https://render.com/docs/free) can sleep after 15 idle minutes. PostgreSQL expires after 30 days. For teardown, remove only the staging service, staging database and Blueprint. No production rollback is needed.
