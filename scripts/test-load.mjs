import assert from "node:assert/strict";
import { randomBytes, randomUUID, createHash } from "node:crypto";
import { once } from "node:events";
import { spawn } from "node:child_process";
import { PrismaClient } from "@prisma/client";
import { io } from "socket.io-client";
import { freePort, testDatabase } from "./test-database.mjs";

const database = await testDatabase();
const port = await freePort();
const origin = "http://127.0.0.1:" + port;
const db = new PrismaClient({ datasourceUrl: database.url });
const api = spawn(process.execPath, ["--import", "tsx", "apps/api/src/server.ts"], {
  env: { ...process.env, NODE_ENV: "test", DATABASE_URL: database.url, DIRECT_URL: database.url,
    API_PORT: String(port), APP_ORIGIN: origin, ORG_SLUG: "load-test", DEV_EMAIL_LOG: "true" }
});
api.stderr.pipe(process.stderr);
const sockets = [];
const times = { feed: [], delivery: [] };
async function request(actor, path, data) {
  const res = await fetch(origin + "/api/v1" + path, {
    method: data ? "POST" : "GET", body: JSON.stringify(data),
    headers: { Origin: origin, Cookie: actor.cookie, "Content-Type": "application/json" }
  });
  assert.ok(res.ok, "HTTP " + res.status + " on " + path);
  return res.json();
}
async function connect(actor) {
  const socket = io(origin, { transports: ["websocket"], extraHeaders: { Cookie: actor.cookie, Origin: origin }, reconnection: false });
  sockets.push(socket);
  await new Promise((resolve, reject) => {
    socket.once("connect", resolve);
    socket.once("connect_error", reject);
  });
  return socket;
}

try {
  await Promise.race([once(api.stdout, "data"), once(api, "exit").then(() => assert.fail("API stopped"))]);
  const org = await db.organization.create({ data: { name: "Test", slug: "load-test" } });
  const actors = Array.from({ length: 200 }, (_, i) => ({
    id: randomUUID(), memberId: randomUUID(), handle: "demo_" + i, token: randomBytes(32).toString("base64url")
  })).map(actor => ({ ...actor, cookie: "chatwiz=" + actor.token }));
  await db.user.createMany({ data: actors.map(({ id, handle }) => ({
    id, email: handle + "@example.com", handle, passwordHash: "test fixture", emailVerifiedAt: new Date()
  })) });
  await db.orgMembership.createMany({ data: actors.map(({ id, memberId }, i) => ({
    id: memberId, organizationId: org.id, userId: id, role: i === 0 ? "ADMIN" : "MEMBER"
  })) });
  await db.privacySettings.createMany({ data: actors.map(actor => ({ userId: actor.id })) });
  await db.session.createMany({ data: actors.map(({ id, token }) => ({
    userId: id, hash: createHash("sha256").update(token).digest("hex"), expiresAt: new Date(Date.now() + 300_000)
  })) });
  await db.orgPost.createMany({ data: Array.from({ length: 100 }, (_, i) => ({
    organizationId: org.id, authorId: actors[0].memberId, title: "Bulletin " + i,
    body: "Planning notes. ".repeat(50), announcement: true, pinned: i === 0
  })) });
  const pairs = [];
  for (let i = 0; i < 4; i++) {
    const sender = actors[i], recipient = actors[i + 4];
    const { id } = await request(sender, "/conversations", { handle: recipient.handle });
    pairs.push({ sender, recipient, id, socket: await connect(recipient) });
  }
  async function chatLoad({ sender, recipient, id, socket }) {
    const path = "/conversations/" + id + "/messages";
    for (let i = 0; i < 8; i++) {
      const signal = new Promise((resolve, reject) => {
        const timer = setTimeout(() => reject(Error("Missing Socket.IO delivery")), 10_000);
        socket.once("message:created", event => { clearTimeout(timer); resolve(event.conversationId); });
      });
      const start = performance.now();
      const sent = await request(sender, path, { body: "Message " + i, clientId: randomUUID() });
      assert.equal(await signal, id);
      const history = await request(recipient, path);
      assert.equal(history.items[0].id, sent.id);
      times.delivery.push(performance.now() - start);
    }
  }
  async function feedLoad(index) {
    for (let i = 0; i < 10; i++) {
      const start = performance.now();
      const result = await request(actors[10 + index * 10 + i], "/orgs/" + org.id + "/posts");
      times.feed.push(performance.now() - start);
      assert.equal(result.items.length, 20);
      assert.ok(result.items[0].pinned);
    }
  }
  await Promise.all([...pairs.map(chatLoad), ...Array.from({ length: 8 }, (_, i) => feedLoad(i))]);
  assert.equal(await db.orgChatMessage.count(), 32);
  for (const [name, samples] of Object.entries(times)) {
    samples.sort((a,b) => a-b);
    const p95 = samples[Math.ceil(samples.length * .95) - 1];
    console.log(name, { requests: samples.length, p95Ms: Math.ceil(p95), maxMs: Math.ceil(samples.at(-1)) });
    assert.ok(p95 < (name === "feed" ? 3000 : 1000), name + " p95 exceeded target");
  }
} finally {
  for (const socket of sockets) socket.disconnect();
  api.kill();
  await db.$disconnect();
  await database.close();
}
