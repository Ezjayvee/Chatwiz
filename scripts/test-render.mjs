import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { once } from "node:events";
import { io } from "socket.io-client";
import { createMailer } from "../apps/api/src/mail.ts";
import { cacheReady, cacheStatus } from "../apps/api/src/read-cache.ts";
import { seedStaging } from "../apps/api/src/render-staging.ts";
import { testDatabase } from "./test-database.mjs";

const test = await testDatabase();
const origin = "https://chatwiz-test.onrender.com";
const config = { origin, pooled: test.url, admin: randomUUID(), member: randomUUID() };
Object.assign(process.env, {
  NODE_ENV: "production", VERCEL: "0", RENDER: "true", SHARED_LIMITS: "1", SHARED_REALTIME: "0", REDIS_URL: "",
  APP_ORIGIN: origin, ORG_SLUG: "chatwiz-staging", DATABASE_URL: test.url, DIRECT_URL: test.url
});

try {
  const api = await import("../apps/api/src/index.ts");
  const server = api.default.default ?? api.default;
  const db = api.db ?? api.default.db;
  let socket;
  try {
    await seedStaging(db, config);
    await seedStaging(db, config);
    assert.equal(await db.user.count(), 2);
    await assert.rejects(createMailer(origin)("test@example.com", "Test", "Test", new URL(origin)), /disabled/);
    server.listen(0, "127.0.0.1");
    await once(server, "listening");
    const base = "http://127.0.0.1:" + server.address().port;
    async function request(path, status, cookie = "", data, method = data ? "POST" : "GET", source = origin) {
      const res = await fetch(base + "/api/v1" + path, {
        method, body: JSON.stringify(data),
        headers: { Origin: source, Cookie: cookie, "Content-Type": "application/json" }
      });
      assert.equal(res.status, status, path + " returned " + res.status);
      return res;
    }
    async function login(role) {
      const email = "stage_" + role + "@example.com";
      const res = await request("/auth/login", 200, "", { email, password: config[role] });
      const header = res.headers.get("set-cookie");
      for (const pattern of [/^__Host-chatwiz=/, /HttpOnly/, /Secure/, /SameSite=Lax/]) assert.match(header, pattern);
      const cookie = header.split(";")[0];
      const session = await (await request("/auth/session", 200, cookie)).json();
      assert.equal(session.user.role, role.toUpperCase());
      return cookie;
    }
    await request("/health/live", 200);
    await request("/health/ready", 200);
    await request("/conversations", 401);
    await request("/auth/login", 403, "", {}, "POST", "https://elsewhere.invalid");
    const admin = await login("admin");
    const member = await login("member");
    const health = await (await request("/admin/health", 200, admin)).json();
    assert.equal(health.cache.ready, cacheReady());
    await request("/admin/health", 403, member);
    const org = await db.organization.findFirstOrThrow();
    const posts = "/orgs/" + org.id + "/posts";
    const list = async cookie => (await (await request(posts, 200, cookie)).json()).items;
    assert.equal((await list(member)).length, 0);
    const post = await (await request(posts, 201, admin, { title: "Test announcement", body: "Welcome" })).json();
    assert.equal((await list(member))[0].id, post.id);
    const item = posts + "/" + post.id;
    await request(item + "/reaction", 204, member, { kind: "LIKE" }, "PUT");
    assert.equal((await list(member))[0].reaction, "LIKE");
    const beforeHit = cacheStatus().hits;
    const shared = (await list(admin))[0];
    assert.equal(shared.reaction, null);
    assert.equal(shared._count.reactions, 1);
    if (cacheReady()) assert.equal(cacheStatus().hits, beforeHit + 1);
    const emptySearch = await (await request(posts + "?q=missing", 200, member)).json();
    assert.equal(emptySearch.items.length, 0);
    await request("/me", 200, admin, { displayName: "Test Publisher" }, "PATCH");
    assert.equal((await list(member))[0].author.user.profile.displayName, "Test Publisher");
    await request(posts, 401);
    await request("/orgs/" + randomUUID() + "/posts", 404, member);
    await request(item, 200, admin, { pinned: true }, "PATCH");
    assert.equal((await list(member))[0].pinned, true);
    await request(item, 204, admin, undefined, "DELETE");
    assert.equal((await list(member)).length, 0);
    socket = io(base, { transports: ["websocket"], extraHeaders: { Cookie: admin, Origin: origin },
      timeout: 5000, reconnection: false });
    await new Promise((resolve, reject) => {
      socket.once("connect", resolve);
      socket.once("connect_error", reject);
    });
    const chat = await (await request("/conversations", 201, member, { handle: "stage_admin" })).json();
    const unread = async cookie => (await (await request("/conversations/unread", 200, cookie)).json()).total;
    assert.equal(await unread(admin), 0);
    const path = "/conversations/" + chat.id + "/messages";
    const message = { clientId: randomUUID(), body: "Staging test" };
    const [[event]] = await Promise.all([
      once(socket, "message:created", { signal: AbortSignal.timeout(5000) }),
      request(path, 201, member, message)
    ]);
    assert.equal(event.conversationId, chat.id);
    await request(path, 200, member, message);
    assert.equal(await unread(admin), 1);
    assert.equal(await unread(member), 0);
    const hits = cacheStatus().hits;
    assert.equal(await unread(admin), 1);
    if (cacheReady()) assert.equal(cacheStatus().hits, hits + 1);
    const history = await (await request(path, 200, admin)).json();
    assert.equal(history.items.length, 1);
    assert.equal(history.items[0].body, message.body);
    await request("/conversations/" + chat.id + "/activity", 204, admin,
      { messageId: history.items[0].id, read: true }, "PUT");
    assert.equal(await unread(admin), 0);
    const group = await (await request("/conversations", 201, admin, {
      name: "Test group", handles: ["stage_member"]
    })).json();
    const groupPath = "/conversations/" + group.id;
    await request(groupPath + "/messages", 201, admin, { body: "Members only", clientId: randomUUID() });
    assert.equal(await unread(member), 1);
    await request(groupPath + "/members/stage_member", 204, admin, undefined, "DELETE");
    assert.equal(await unread(member), 0);
    await request(groupPath + "/messages", 404, member);
    console.log("PASS feed invalidation, member reactions, unread isolation and read receipts");
    console.log("PASS Render staging seed, mail isolation, health, origin, roles, secure cookies, member send, Socket.IO and retry");
  } finally {
    socket?.disconnect();
    server.close();
    await db.$disconnect();
  }
} finally {
  await test.close();
}
