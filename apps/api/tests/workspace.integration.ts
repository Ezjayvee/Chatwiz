import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { once } from "node:events";
import { spawn } from "node:child_process";
import { createServer } from "node:net";
import test from "node:test";
import { PrismaClient } from "@prisma/client";
import { io } from "socket.io-client";
import { hashPassword, newToken, tokenHash } from "../src/modules/auth/security";
import { checkAnnouncements } from "./organization-posts.integration";
import { checkEvents } from "./events.integration";
import { checkLocation } from "./location.integration";
import { checkChat } from "./community.integration";

export type Call = (cookie: string, path: string, method?: string, data?: unknown, expected?: number, file?: string) => Promise<Response>;

test("private workspace, announcements and messaging", { timeout: 60_000 }, async context => {
  const database = process.env.TEST_DATABASE_URL;
  assert.ok(database, "Use a disposable test database.");
  const db = new PrismaClient({ datasourceUrl: database });
  const probe = createServer().listen(0, "127.0.0.1");
  await once(probe, "listening");
  const address = probe.address();
  assert.ok(address && typeof address !== "string");
  await new Promise<void>(resolve => probe.close(() => resolve()));
  const origin = "http://127.0.0.1:" + address.port;
  const slug = "workspace-" + randomUUID().slice(0, 8);
  const server = spawn(process.execPath, ["--import", "tsx", "apps/api/src/server.ts"], {
    env: { ...process.env, NODE_ENV: "test", SHARED_LIMITS: "1", APP_ORIGIN: origin, API_PORT: String(address.port),
      ORG_SLUG: slug, DATABASE_URL: database, DEV_EMAIL_LOG: "true" }
  });
  server.stderr.pipe(process.stderr);
  const userIds: string[] = [];
  context.after(async () => {
    server.kill();
    await db.organization.deleteMany({ where: { slug: { in: [slug, slug + "-other"] } } });
    await db.user.deleteMany({ where: { id: { in: userIds } } });
    await db.$disconnect();
  });
  await Promise.race([once(server.stdout, "data"), once(server, "exit").then(() => assert.fail("API stopped"))]);
  const call: Call = async (cookie, path, method = "GET", data, expected = 200, file) => {
    const response = await fetch(origin + "/api/v1" + path, { method,
      headers: { Origin: origin, Cookie: cookie, ...(file
        ? { "Content-Type": "application/octet-stream", "X-Filename": encodeURIComponent(file) }
        : { "Content-Type": "application/json" }) },
      body: file ? new Uint8Array(data as Buffer) : JSON.stringify(data)
    });
    assert.equal(response.status, expected, method + " " + path + " returned " + response.status);
    return response;
  };
  await call("", "/health/live");
  await call("", "/health/ready");
  await call("", "/admin/health", "GET", undefined, 401);
  const org = await db.organization.create({ data: { slug, name: "Workspace" } });
  const other = await db.organization.create({ data: { slug: slug + "-other", name: "Other" } });
  const passwordHash = await hashPassword("Temporary workspace password");
  async function account(name: string, admin = false, organizationId = org.id) {
    const handle = name + "_" + slug.slice(-8);
    const token = newToken();
    const user = await db.user.create({ data: { email: handle + "@example.com", handle, passwordHash,
      emailVerifiedAt: new Date(), role: admin ? "MEMBER" : "ADMIN", profile: { create: { displayName: name } },
      privacy: { create: {} }, organizations: { create: { organizationId, role: admin ? "ADMIN" : "MEMBER" } },
      sessions: { create: { hash: tokenHash(token), expiresAt: new Date(Date.now() + 120000) } }
    }, include: { organizations: true } });
    userIds.push(user.id);
    return { handle, cookie: "chatwiz=" + token, memberId: user.organizations[0].id, id: user.id };
  }
  const admin = await account("admin", true);
  const alice = await account("alice");
  const bob = await account("bob");
  const outsider = await account("other", false, other.id);
  const path = "/orgs/" + org.id;
  await db.orgMembership.create({ data: { userId: alice.id, organizationId: other.id, role: "ADMIN" } });
  await call(alice.cookie, "/orgs/" + other.id + "/members", "GET", undefined, 404);
  await call(outsider.cookie, "/me", "GET", undefined, 401);
  await call(alice.cookie, path + "/admin/audit-log", "GET", undefined, 403);
  for (const route of ["/threads", "/search/threads", "/groups", "/admin/users", "/admin/reports", "/nearby/threads"]) {
    await call(admin.cookie, route, "GET", undefined, 404);
  }
  await call("", "/users/" + alice.handle, "GET", undefined, 401);
  await call(alice.cookie, "/me", "PATCH", { contact: "Desk 101" });
  assert.equal((await (await call(bob.cookie, "/users/" + alice.handle)).json()).contact, "Desk 101");
  const request = await (await call(alice.cookie, "/me/data-requests", "POST", { kind: "ACCESS" }, 201)).json();
  await call(alice.cookie, path + "/admin/data-requests", "GET", undefined, 403);
  assert.equal((await (await call(admin.cookie, path + "/admin/data-requests")).json()).items[0].id, request.id);
  await call(admin.cookie, path + "/admin/data-requests/" + request.id, "PATCH", { status: "IN_PROGRESS" }, 204);
  const invite = newToken();
  await db.orgInvitation.create({ data: { recipientEmail: outsider.handle + "@example.com", organizationId: org.id,
    expiresAt: new Date(Date.now() + 60000), tokenHash: tokenHash(invite) } });
  await call("", "/auth/invitations/redeem", "POST", { token: invite, existingPassword: "wrong" }, 403);
  const archived = await db.orgPost.create({ data: { organizationId: org.id, authorId: alice.memberId, title: "Old", body: "Legacy" } });
  await call(alice.cookie, path + "/posts/" + archived.id, "GET", undefined, 404);
  await checkAnnouncements(call, path, admin.cookie, alice.cookie);
  const socket = io(origin, { transports: ["websocket"], extraHeaders: { Cookie: bob.cookie, Origin: origin }, reconnection: false });
  context.after(() => { socket.disconnect(); });
  await new Promise<void>((resolve, reject) => {
    socket.once("connect", resolve);
    socket.once("connect_error", reject);
  });
  await call(alice.cookie, "/admin/health", "GET", undefined, 403);
  const health = await (await call(admin.cookie, "/admin/health")).json();
  assert.ok(health.feed.count > 0);
  await checkEvents(call, db, socket, admin.cookie, alice.cookie, org.id, other.id);
  await checkLocation(db, call, admin, alice, bob, org.id);
  await checkChat(call, path, socket, admin.cookie, alice, bob, outsider.handle);
  assert.equal(await db.orgLocation.count({ where: { memberId: bob.memberId } }), 0);
  await call("", "/auth/invitations/redeem", "POST", { token: invite, existingPassword: "Temporary workspace password" }, 201);
  await call(outsider.cookie, "/me", "GET", undefined, 401);
  const login = await call("", "/auth/login", "POST", { email: outsider.handle + "@example.com", password: "Temporary workspace password" });
  assert.ok(login.headers.get("set-cookie"));
});
