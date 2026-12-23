import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { once } from "node:events";
import { io } from "socket.io-client";
import { createMailer } from "../apps/api/src/mail.ts";
import { seedStaging } from "../apps/api/src/render-staging.ts";
import { testDatabase } from "./test-database.mjs";

const test = await testDatabase();
const origin = "https://chatwiz-test.onrender.com";
const config = { origin, pooled: test.url, admin: randomUUID(), member: randomUUID() };
Object.assign(process.env, {
  NODE_ENV: "production", VERCEL: "0", RENDER: "true", SHARED_LIMITS: "1", SHARED_REALTIME: "0",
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
    async function request(path, status, cookie = "", data, source = origin) {
      const res = await fetch(base + "/api/v1" + path, {
        method: data ? "POST" : "GET", body: JSON.stringify(data),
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
    await request("/auth/login", 403, "", {}, "https://elsewhere.invalid");
    const admin = await login("admin");
    const member = await login("member");
    await request("/admin/health", 200, admin);
    await request("/admin/health", 403, member);
    socket = io(base, { transports: ["websocket"], extraHeaders: { Cookie: admin, Origin: origin },
      timeout: 5000, reconnection: false });
    await new Promise((resolve, reject) => {
      socket.once("connect", resolve);
      socket.once("connect_error", reject);
    });
    const chat = await (await request("/conversations", 201, member, { handle: "stage_admin" })).json();
    const path = "/conversations/" + chat.id + "/messages";
    const message = { clientId: randomUUID(), body: "Staging test" };
    const [[event]] = await Promise.all([
      once(socket, "message:created", { signal: AbortSignal.timeout(5000) }),
      request(path, 201, member, message)
    ]);
    assert.equal(event.conversationId, chat.id);
    await request(path, 200, member, message);
    assert.equal((await (await request("/conversations/unread", 200, admin)).json()).total, 1);
    const history = await (await request(path, 200, admin)).json();
    assert.equal(history.items.length, 1);
    assert.equal(history.items[0].body, message.body);
    console.log("PASS Render staging seed, mail isolation, health, origin, roles, secure cookies, member send, Socket.IO and retry");
  } finally {
    socket?.disconnect();
    server.close();
    await db.$disconnect();
  }
} finally {
  await test.close();
}
