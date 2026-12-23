# ChatWiz UI/UX audit

## 1. Summary

Sa 375×780, kailangan pang mag-scroll para makita ang unang conversation. Unahin ang inbox at ilipat sa hiwalay na view ang New chat.
Ipakita kung nakumpirma ng server ang Stop sharing. Kailangan din ng confirmation bago magbago ang access ng member.
Keep the existing consent flow, Admin-only publishing, pin ordering, chat receipts, calendar, list and Socket.IO updates.

**Scope** — [Live site](https://chatwiz-bice.vercel.app/) signed out in Chrome, then local React screens with synthetic Admin and User data, mocked network and routing, and source review. Measurements depend on font and data. No production sign-in, location capture, writes or deployment. Hindi ito WCAG certification.

## 2. Findings before implementation

S = isolated change, M = shared component or flow, L = coordinated changes across layers. H1–H10 refer to [Nielsen’s heuristics](https://www.nngroup.com/articles/ten-usability-heuristics/).

H1 status visibility · H2 familiar language · H3 user control · H4 consistency · H5 error prevention · H6 recognition · H7 efficiency · H8 minimalism · H9 error recovery · H10 help.

| Module | Issue | Severity | Effort | Impact | Fix |
|---|---|---|---|---|---|
| Location · both | Failed Stop shows “Check location settings” globally and “Failed to fetch” on Location. Server deletion can be unconfirmed. H1/3/9 | 🔴 High | M | High | Pause local updates, show last confirmed time and expiry, offer Retry. Say “Off” only after confirmation. |
| Admin · Users | Same-style buttons immediately grant Admin or deactivate. Deactivation ends sessions and location sharing. H3/5 | 🔴 High | S | High | Confirm action with @handle and consequences. Default focus on Cancel. Keep server checks. |
| Messages · both | With seven recipients, first chat starts at y=824 User / 934 Admin. Selected thread is below the list. H7/8 | 🔴 High | M | High | Inbox first, separate New chat and full mobile thread with Back. Restore list position and focus. |
| Messages · both | Every new latest ID jumps to end, including while reading history. A visible incoming message can then be marked read. H1/3 | 🔴 High | M | High | Follow only near bottom or on own send. Preserve anchor on prepend. Add “New messages ↓” button. |
| All · forms | Input boundary #a5ada8 on white is 2.30:1. Focus #437c67 on sharing bar #164936 is 2.12:1. H4 | 🔴 High | S | High | Strengthen field edges and use a contrasting focus ring on dark surfaces. Add skip link and sticky offsets. |
| Events · Admin | Venue pin placement depends on map click. H7 | 🔴 High | S | High | Add keyboard-operable “Use map center” and announce coordinates. Keep venue independent of GPS consent. |
| Auth · both | useViewer drops session errors. Invite acceptance may stay disabled, Messages may show just the title. H1/9 | 🔴 High | M | High | Single shared session state with loading, signed out, forbidden and retry paths. |
| Posts · both | Attachment alt is a filename. Images have no reserved space or failure fallback. H2/10 | 🔴 High | L | High | Admin supplies text alternative or decorative choice. Reserve preview area, lazy-load, show accessible open/retry action. |
| Navigation · both | Three rows, 170px header with badges. Nav links 33px, secondary buttons 41px, global Stop 39px. H4/7/8 | 🟠 Medium | M | High | Bottom navigation for Posts, Messages, Events, More. Preserve visible sharing bar, unread counts and role-specific links. |
| Auth · both | Login recovery links are 24px high. Missing invitation token shows instructions without recovery action. H9/10 | 🟠 Medium | S | Med | Expand hit areas. Link to How to join and explain how to request a fresh invitation. |
| Posts · both | Four-line clamp without clear continuation. Pin missing on detail. Failed directory fetch silently hides Admin composer. H1/6 | 🟠 Medium | S | Med | Show Read announcement, repeat pin on detail and expose role lookup retry. Target 65ch body width. |
| Messages · both | Composer locks until POST returns. Sender and date repeat on each bubble. H1/8 | 🟠 Medium | M | High | Group consecutive messages by sender/day within 5 minutes. Pending → Sent → Delivered → Read. Keep failed text and retry with same clientId. |
| Location · Admin | Overlapping 16px markers. Refresh can recenter selected member. H3/6 | 🟠 Medium | M | Med | Cluster projected points per zoom, expand to list for identical coordinates. Recenter on explicit selection only. |
| Events · both | RSVP requires opening detail. Calendar cells measure 33–43px wide at 320–390px. Loading reads as zero events. H1/7 | 🟠 Medium | M | High | Place RSVP beside detail link, rollback on error. Use 7×44px grid with reduced gutters or week view. Announce loading before counts. |
| Users · both | Directory only offers Next/First. Private profile errors always suggest Sign in. H2/6/9 | 🟠 Medium | M | Med | Retain cursor history. Separate network failure from unavailable profile. Provide Back to members without exposing private data. |
| Notifications · both | List has no loading cue. Refresh errors can remove the unread badge. H1/9 | 🟠 Medium | M | Med | Stable labelled count, loading rows, reconnect status and Retry. Announce new updates once, preserve focus and current page. |
| All · both | Light-only hardcoded colors. H4 | 🟠 Medium | M | Med | Semantic tokens, system preference and Light/Dark override. Test every state in both modes. |
| Admin · Users | Raw status codes in request controls. H2 | 🟡 Low | S | Low | Show “In progress” while preserving IN_PROGRESS in API payload. |

### State coverage before implementation

✓ present, △ partial or generic, — missing, n/a not applicable. Permission includes signed-out and role-restricted direct links.

| Module | Loading | Empty | Error | Offline | Permission |
|---|---|---|---|---|---|
| Auth and invite | ✓ | n/a | △ | — | △ |
| Announcements | ✓ | ✓ | △ | — | △ |
| Chat | △ | ✓ | △ | △ | ✓ |
| Location and map | ✓ | ✓ | △ | — | ✓ |
| Events | — | ✓ | △ | — | △ |
| Admin and directory | — | △ | △ | — | △ |
| Notifications | — | ✓ | △ | — | △ |

**Standards** — [WCAG 2.2 AA target size](https://www.w3.org/WAI/WCAG22/Understanding/target-size-minimum.html) is 24×24 CSS px with exceptions. ChatWiz requires 44×44. Check [3:1 for necessary control cues](https://www.w3.org/WAI/WCAG22/Understanding/non-text-contrast.html), [4.5:1 for normal text](https://www.w3.org/WAI/WCAG22/Understanding/contrast-minimum.html) and [keyboard access](https://www.w3.org/WAI/WCAG22/Understanding/keyboard.html).

## 3. Design system

| Token | Light | Dark |
|---|---|---|
| Canvas / card | #FCF9F5 / #FFFFFF | #211A16 / #2E241F |
| Text / field edge | #35261E / #947961 | #FFF8EF / #C7A98E |
| Primary / on primary | #EDC49E / #432713 | #E6B78C / #432713 |
| Active navigation / text | #F5E5D4 / #804926 | #503928 / #F5C99E |
| Error text | #A0372B | #FFB7AC |

- Light is the default. The theme picker remembers explicit Light, Dark or System choices.
- Keep system UI, 14/16/20/28px in rem, 1.5 body line height, 1.6 for posts. Spacing 4/8/12/16/24/32px. Cards use 16px radius and buttons use 12px.
- One primary action per group. Visible labels, associated field errors, 44px controls, 3px focus outline. Use a text cue for selected and error states.
- Native modal dialog with title, Escape, Cancel and focus return. Use polite status for success, persistent inline errors for failures. Never put message text or coordinates in a global toast.

## 4. React implementation

- [Session gate](apps/web/components/session.tsx), [navigation](apps/web/components/site-nav.tsx), [theme picker](apps/web/components/theme-picker.tsx), [styles](apps/web/app/styles.css), [sharing](apps/web/components/location-sharing.tsx) and [dialog](apps/web/components/dialog.tsx). Server permissions remain authoritative.
- [Chat history](apps/web/app/messages/page.tsx) and [composer](apps/web/components/message-composer.tsx) reuse unread badges, typing expiry, focused visible read tracking and existing POST deduplication. Retry reuses the client ID. Confirmed rows merge by server ID. Pending text is held in memory while the thread is open.
- [Event cards](apps/web/components/events.tsx) share RSVP controls with detail, outside the link. Responses use PUT /events/:id/rsvp. Errors revert the selection and refresh data. The editor and roster remain Admin-only.
- [Announcements](apps/web/components/organization-posts.tsx), [member map](apps/web/components/member-map.tsx) and [notifications](apps/web/app/notifications/page.tsx). Maintain cursor pagination, audited refreshes and Socket.IO fallback. Clear sensitive state on logout, expiry or access loss.

## 5. Implementation order and deployment

1. Shared UI, theme, session recovery, location withdrawal feedback and Admin confirmation. Frontend build only.
2. Mobile chat, calendar/list RSVP, event pin controls, map clustering, posts and notifications reuse Next.js, React, Tailwind, Leaflet and Socket.IO. No added runtime dependencies.
3. [Migration](packages/database/prisma/migrations/20261223000000_announcement_image_alt_text/migration.sql) adds nullable OrgAttachment.altText. Regenerate Prisma Client at build time. Apply migration before starting the updated [API](apps/api/src/modules/threads/organization-router.ts), then release the frontend. Legacy images need manual descriptions. Users can react. Legacy thread routes redirect and comments are disabled per [README](README.md).

## 6. Verification checklist

**Local results** — 14 unit tests, TypeScript and Next production build passed. Both integration suites passed using disposable PGlite on rerun. An initial run failed the existing server-time assertion in location.integration.ts. The assertion was unchanged.

| Chrome checks with synthetic data | Result |
|---|---|
| Accessibility tree and keyboard | No unnamed controls among sampled buttons, links, text fields, search fields, checkboxes and comboboxes on login, inbox, Events, Admin members and Location at 320px. Escape closed confirmation, returned focus to Deactivate and made no request. |
| Theme | Warm light palette contrast ratios are 4.06:1 for field edges on white, 8.44:1 for primary button text and 5.88:1 for active navigation text. |
| 375×780, User, seven sample recipients | Header 170 → 61px. First conversation y=824 → 205px. Bottom actions 54px high. |
| Mobile calendar at 320 / 375 / 390px | Day widths 44 / 49 / 51px. |
| Chat, new message while reading | Scroll stayed at 55px. Jump reached bottom. Failed send and retry reused one ID and produced one confirmed bubble. |
| Admin and privacy | Cancel restored focus with no request. Confirm issued one PATCH. User denied map and Admin. Failed Stop showed uncertainty, retry confirmed removal. |
| Events, map, notifications, posts | RSVP rollback, map-center pin, coincident markers, update toast, required description and decorative payload verified. |

**Remaining release checks** — run the full flows below on the target devices and staging accounts.

- [ ] axe and Lighthouse on both themes. Keyboard through navigation, modal and pin placement. NVDA or VoiceOver announces counts, errors and focus return once.
- [ ] 320/375/390px, desktop, 200% zoom and open keyboard. No clipped composer, covered focus or page overflow. Verify 44px targets.
- [ ] Two test accounts. User cannot publish, access the Admin map or manage roles. Cancel sends no mutation. Test session failure and recovery.
- [ ] Simulate slow chat, failed send, retry, history reading and reconnect. Verify one saved message, typing expiry, unread count and visible-only receipts.
- [ ] Deny GPS, opt in with synthetic position, hide tab, fail Stop, retry and verify map removal at next refresh. Check expiry, overlap and missing tiles.
- [ ] RSVP from list and calendar, cancel during request, verify rollback. Check pinned post, missing image and new notification while viewing older items.
- [ ] Observe a User finding unread chat and responding to an event, then an Admin locating a member and cancelling a role change. Record mis-taps and time to completion.
