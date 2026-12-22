# Deploy ChatWiz to Vercel

Use the extracted project root containing `vercel.json`. Keep the repository private. This configuration uses [Vercel Services](https://vercel.com/docs/services) (beta) with an Express service and a Next.js service on one HTTPS origin. See [service routing](https://vercel.com/docs/services/routing) and [WebSocket support](https://vercel.com/docs/functions/websockets). Check plan eligibility and usage limits before launch.

## 1. Prepare the project

- Import the root of a private Git repository into one Vercel project or use the current Vercel CLI from the extracted folder. Leave root-level framework, build and output overrides unset. Use Node 24.x and enable Fluid compute. Choose a function region close to the database. Keep the deployment protected until acceptance tests pass.
- Vercel runs the two service builds. The web build skips the local API proxy. The backend exports an HTTP server without starting local timers. Route both `/api/*` and `/socket.io` to the backend. Keep browser access on the same canonical domain so secure host-only cookies, request origin checks, email links and WebSocket authentication agree.
- Set environment variables in project settings before deploying. Use a separate database, email account and exact origin for previews or disable previews. Never commit actual environment files or use `NEXT_PUBLIC_` for secrets. Do not share production credentials with untrusted preview builds.

## 2. Configure production

| Setting | Value |
| --- | --- |
| APP_ORIGIN | Exact public HTTPS origin, including the domain, without a trailing slash. Redirect alternate hostnames to it. |
| ORG_SLUG | Existing workspace slug, currently `chatwiz`. |
| DATABASE_URL | Supabase transaction pooler for requests, port 6543 with `?pgbouncer=true&connection_limit=2&pool_timeout=10&sslmode=require`. For shared Supabase pooler URLs on Vercel the API selects port 6543 and caps Prisma at two connections per instance. Set `connection_limit=1` for a tighter cap. |
| DIRECT_URL | Same database through the session pooler on port 5432 with `?sslmode=require`. Used by migrations and one LISTEN connection for each backend instance with connected sockets. |
| SMTP_HOST, SMTP_PORT, SMTP_USER, SMTP_PASSWORD, SMTP_FROM | Real sending provider, verified sender, TLS on port 465 or STARTTLS on 587. Sandbox email stays in a test inbox. |
| DEV_EMAIL_LOG | `false` |
| PRIVACY_CONTROLLER, PRIVACY_CONTACT | Organization name and monitored privacy email address. |
| LOCATION_RETENTION_HOURS | `24` by default. Match the cleanup schedule. A change requires fresh consent. |

Copy the pooler URLs from [Supabase Connect](https://supabase.com/docs/guides/database/connecting-to-postgres). Percent-encode credentials. PostgreSQL notifications carry routing identifiers only. The listener verifies the [Supabase CA](https://supabase.com/docs/guides/platform/ssl-enforcement) in `apps/api/src/supabase-ca.ts`. Refresh it on CA rotation or before April 2031. A transaction-mode listener cannot maintain a subscription. Clients reconnect and fetch history after a function ends.

Run `npm ci`, `npm run db:generate` and `npm run check:vercel` in a clean checkout with the intended settings supplied privately. The last command reports variable names only and checks format. It does not authenticate to external services. Leave `API_PORT`, bootstrap details, restore URLs and backup keys out of the Vercel environment.

Run `npm run typecheck`, `npm test`, `npm run test:workspace`, `npm run test:vercel` and `npm run test:load` for local checks. The Vercel test exercises the exported API and cleanup queries on a disposable database. The actual Vercel gateway and WebSocket upgrade still need a deployment smoke test.

## 3. Database and jobs

- Before upgrading another database, make a recovery plan and confirm the target. Run `npm run db:migrate` once from a trusted shell, then `npx prisma migrate status`. Never run migrations automatically on preview builds. The ninth migration adds chat status fields, an official group flag and a table for shared request limits. The previous application can run against this additive schema. Existing workspaces do not need another bootstrap.
- Enable [Supabase Cron](https://supabase.com/docs/guides/cron) and run [scripts/supabase-cleanup.sql](scripts/supabase-cleanup.sql) once in its SQL Editor after reviewing the retention interval. This schedules location removal each minute and other expiry work hourly. Verify both jobs succeed in Cron history. Without these jobs expired positions are filtered from reads, but expired records can remain stored. Avoid duplicate schedulers when switching from the local server.
- Schedule encrypted daily backups on a separate protected worker with durable storage per [OPERATIONS.md](OPERATIONS.md). Test restore against an empty isolated database. Use external monitoring for availability and alerts. Function health counters describe one instance.

## 4. Verify before opening access

1. Check `/api/v1/health/live` and `/api/v1/health/ready` return HTTP 200. Confirm anonymous requests to `/api/v1/conversations` return 401.
2. Sign in with an active admin. Verify invitation delivery to a real inbox, login on the canonical host, password reset and sign out.
3. In two separate browser profiles, test chat, delivery and read status, blocked accounts, reconnect and group access. In Messages, an admin can create or open the official group. All active members join automatically. Only admins may post there.
4. Verify announcements, a 4 MB image, events, RSVP, notification counts, consent, location expiry, audit entries and immediate access revocation. The [default function request limit](https://vercel.com/docs/functions/limitations) is 4.5 MB.
5. Confirm cleanup job runs, backups, restore and latency using test accounts. Roll back both services together if necessary. Leave the additive migration in place.
