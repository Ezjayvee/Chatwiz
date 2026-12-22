import assert from "node:assert/strict";
import type { PrismaClient } from "@prisma/client";
import type { Socket } from "socket.io-client";
import type { Call } from "./workspace.integration";

export async function checkEvents(call: Call, db: PrismaClient, socket: Socket, admin: string, member: string, org: string, other: string) {
  const startsAt = new Date(Date.UTC(new Date().getUTCFullYear() + 1, 2, 31, 16, 30)).toISOString();
  const input = { title: "Annual planning", description: "Team workshop", venue: "Main hall", startsAt };
  const foreign = await db.orgEvent.create({ data: { organizationId: other, ...input } });
  await db.orgEvent.create({ data: { organizationId: org, ...input, startsAt: new Date(0) } });
  await call("", "/events", "GET", undefined, 401);
  await call(admin, "/events/" + foreign.id, "GET", undefined, 404);
  await call(member, "/events", "POST", input, 403);
  await call(admin, "/events", "POST", { ...input, startsAt: new Date(0).toISOString() }, 400);
  await call(admin, "/events", "POST", { ...input, venueLat: 14.2 }, 400);
  await call(admin, "/events", "POST", { ...input, venueLat: -92, venueLng: 123 }, 400);
  const live = new Promise<void>((resolve, reject) => {
    const timeout = setTimeout(() => reject(new Error("Missing workspace notification")), 5000);
    socket.once("workspace:changed", () => { clearTimeout(timeout); resolve(); });
  });
  const event = await (await call(admin, "/events", "POST", input, 201)).json();
  await live;
  const path = "/events/" + event.id;
  assert.equal((await (await call(member, "/events?period=past")).json()).items.length, 1);
  assert.equal((await (await call(member, "/events?month=" + startsAt.slice(0, 4) + "-04&q=HALL")).json()).items[0].id, event.id);
  assert.equal((await (await call(member, "/events?month=" + startsAt.slice(0, 7))).json()).items.length, 0);
  await call(member, path, "PATCH", { venue: "New venue" }, 403);
  await call(member, path, "DELETE", undefined, 403);
  await call(member, path + "/rsvp", "PUT", { answer: "INVALID" }, 400);
  for (const answer of ["GOING", "NOT_GOING", "MAYBE"]) await call(member, path + "/rsvp", "PUT", { answer }, 204);
  await call(member, path + "/rsvps", "GET", undefined, 403);
  const roster = await (await call(admin, path + "/rsvps")).json();
  assert.equal(roster.length, 1);
  assert.equal(roster[0].answer, "MAYBE");
  await call(admin, path, "PATCH", { venue: "New venue", venueLat: 14, venueLng: 121 });
  assert.equal((await (await call(member, path)).json()).venueLng, 121);
  assert.equal((await (await call(member, path)).json()).venue, "New venue");
  await call(admin, path, "DELETE");
  await call(member, path + "/rsvp", "PUT", { answer: "GOING" }, 409);
  const notices = await (await call(member, "/me/notifications")).json();
  assert.deepEqual(notices.items.map((item: { kind: string }) => item.kind),
    ["EVENT_CANCELLED", "EVENT_UPDATED", "EVENT_CREATED", "ANNOUNCEMENT"]);
  assert.equal(notices.unread, 4);
  await call(member, "/me/notifications/read", "PUT", { through: notices.items[0].id }, 204);
  assert.equal((await (await call(member, "/me/notifications")).json()).unread, 0);
  assert.equal((await (await call(admin, "/me/notifications")).json()).unread, 4);
}
