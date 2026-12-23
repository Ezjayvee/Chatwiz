# ChatWiz

For the hosted setup, follow the [Vercel deployment guide](VERCEL.md). Local development uses two processes.

ChatWiz is a private, single-organization web app built with Next.js, Express, Socket.IO, Prisma and PostgreSQL. Phases 1 through 4 follow the Organization Communication Platform BRD draft dated 22 December 2026.

## Local development

Use Node.js 22 LTS and npm. Copy `.env.example` to `.env` for a new installation only. Keep existing environment files and credentials private. Configure the following before starting.

- Set `ORG_SLUG` to the exact slug of the one organization served by this deployment. Development defaults to `chatwiz`. Production requires an explicit slug.
- Set `ORG_NAME` and `ORG_ADMIN_EMAIL` for initial setup. Configure SMTP or set `DEV_EMAIL_LOG=true` on a loopback development origin to print links in the terminal. Never share these links.
- Set `APP_ORIGIN` to the browser origin, typically `http://localhost:3000`. Use the same `API_PORT` during build and runtime. Next.js forwards API and Socket.IO traffic to that loopback port.
- Provide a PostgreSQL database with PostGIS for the existing migrations. Use a runtime connection for `DATABASE_URL` and a direct or session-mode migration connection for `DIRECT_URL`. The server needs access to the application tables with RLS enabled. Keep database access server-side.

```powershell
npm install
docker compose up -d postgres
npm run db:generate
npm run db:migrate
npm run org:bootstrap
npm run dev
```

Run bootstrap only when the selected organization has no administrator. Rerunning it before acceptance replaces the prior bootstrap invitation. Open the emailed link, create an account or confirm an existing verified account with its current password, then sign in. Use **Admin** → **Invitations** to invite members.

For a local database without Docker, run `npm run db:local` in a separate terminal instead of the Compose command. This stores data under `.local-postgres/`. Use these development settings only for that local database.

```dotenv
DATABASE_URL=postgresql://postgres:postgres@127.0.0.1:55439/postgres?sslmode=disable&connection_limit=1&pgbouncer=true
DIRECT_URL=postgresql://postgres:postgres@127.0.0.1:55439/postgres?sslmode=disable
```

## Upgrade impact

For announcement image descriptions, deploy migration `20261223000000_announcement_image_alt_text` before starting the updated API. Regenerate Prisma Client during the build. Deploy the API before or together with the web app. The new optional `imageDescriptions` field on announcement creation and editing contains up to four `{ id, altText }` entries. Existing clients can omit it. A null description means an older attachment has not been described. An empty string marks a decorative image. No new environment variables or runtime dependencies are required.

Back up the database, stop the API and confirm the correct organization slug before upgrading. On Windows a running API can lock the Prisma engine DLL. Generate Prisma Client and deploy migrations before starting the new API and web build together. Migration `20261222000000_private_workspace` adds workspace chat tables, a profile contact field, a privacy request scope, and a flag for announcements. It does not drop legacy data.

- Only active, verified members of the configured organization can access the workspace. The organization role is authoritative. The stored MEMBER role corresponds to User. A legacy global Admin role grants no workspace privileges.
- The previous public feed, community groups, Nearby, global moderation API, and comments are disabled. Their web entry points redirect to the private workspace. Earlier organization posts, attachments, and direct conversations stay in the database outside the new feed and chat history. Review legacy posts before manually republishing. Existing privacy requests remain available to their submitters and require separate operator follow-up.
- Admins publish and manage announcements. The editor supports bold, italic and strikethrough with a preview. Up to four JPEG, PNG or WebP images of 4 MB each are converted to WebP. Members may react. Deleting an account removes its authored announcements and messages.
- Direct messages are participant-only. Existing blocks and direct-message opt-outs remain effective. Group creators and Admins manage rosters. Only participants can read a chat. Adding a participant, rejoining or reactivating an account starts a new visible group history window. Earlier group messages remain stored. Deactivation revokes sessions and reactivation requires a fresh login.
- Local development uses a single API instance. Vercel instances use PostgreSQL notifications and shared rate limits. Configure HTTPS, `NODE_ENV=production`, WebSocket upgrades, SMTP, `PRIVACY_CONTROLLER` and `PRIVACY_CONTACT` before launch. Check provider quotas, review the privacy notice and validate backup and restore procedures before production use.

## Location, events and notifications

- **Location** starts off. An explicit opt-in and browser permission share one latest position with Admins. The sharing tab sends updates every five minutes while visible. Use **Stop sharing** from any page. The default retention limit is 24 hours. Admins can filter the member map by name or handle. Every map request is audited.
- **Events** has upcoming, past and monthly calendar views in Manila time. Admins can schedule, edit, pin a venue, cancel and review the response list. Members can change their RSVP until the event starts or is cancelled. Venue pins are visible to members and independent of member location sharing.
- **Notifications** records new announcements and event changes. Socket.IO updates the unread counter while online. Mark all as read from the latest page. Admins can pin announcements in the editor. Search is available for announcements, events and the current conversation.
- **Admin** includes API health metrics. See [Operations](OPERATIONS.md) for migrations, encrypted daily backup configuration, restore drills, availability checks and rollout limitations. Backup scheduling requires a separate worker or scheduler and a private key.

## Verification

```powershell
npm test
npm run test:workspace
npm run test:load
npm run typecheck
npm run build
```

`test:workspace` runs all migrations against an in-memory PGlite/PostGIS database, starts temporary loopback APIs and uses development email links. It covers invitation redemption, roles, password resets, organization boundaries, announcements, uploads, reactions, audit events, direct and group chat permissions, message retries, Socket.IO and deactivation. It replaces the old community and organization-post test commands. `npm run test:integration` still runs the auth suite alone with a disposable migrated `TEST_DATABASE_URL`.

## BRD coverage

| BRD area | Implemented scope |
| --- | --- |
| BR-U01–U06 | Invitations, active status, password recovery, roles, editable profile and last active Admin protection |
| BR-P01–P07 | Admin announcements, rich text, images, pinning, reactions, notifications and pagination |
| BR-M01–M03, M06–M07 | Direct and group chats, live notifications, participant-only search and active membership |
| BR-L01–L08 | Optional consent, indicator, withdrawal, audited Admin map, search, accuracy, capture time and expiry |
| BR-E01–E05 | Admin event management, list and calendar, RSVP, change notifications and optional venue pin |
| Hardening | Backup worker, restore drill, health monitoring and isolated load test |

BR-M04, M05 and M08 include sent, delivered and read receipts, presence, typing and a single admin-created official group with automatic membership. Only admins post there. Group receipts use counts for current eligible recipients. Production latency, uptime and onboarding targets require deployment measurements.
