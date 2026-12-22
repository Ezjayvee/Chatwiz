import "dotenv/config";
import assert from "node:assert/strict";
import { once } from "node:events";
import { spawn } from "node:child_process";
import { createServer } from "node:net";
import test from "node:test";
import { PrismaClient } from "@prisma/client";
import { hashPassword, newToken, tokenHash } from "../src/modules/auth/security";

test("invite-only accounts, organization isolation, membership changes, reset and deletion", { timeout: 30_000 }, async context => {
  assert.ok(process.env.TEST_DATABASE_URL, "Set TEST_DATABASE_URL to a disposable migrated database.");
  const db = new PrismaClient({ datasourceUrl: process.env.TEST_DATABASE_URL });
  const portProbe = createServer().listen(0, "127.0.0.1");
  await once(portProbe, "listening");
  const address = portProbe.address();
  assert.ok(address && typeof address !== "string");
  await new Promise<void>((resolve, reject) => portProbe.close(error => error ? reject(error) : resolve()));
  const origin = `http://127.0.0.1:${address.port}`;
  const slug = "test-org-" + Date.now();
  const server = spawn(process.execPath, ["--import", "tsx", "apps/api/src/server.ts"], {
    env: { ...process.env, NODE_ENV: "test", ORG_SLUG: slug, APP_ORIGIN: origin, API_PORT: String(address.port),
      DATABASE_URL: process.env.TEST_DATABASE_URL, DEV_EMAIL_LOG: "true" }
  });
  let output = "";
  server.stdout.on("data", (chunk: Buffer) => { output += chunk.toString(); });
  const handle = `test_${Date.now()}`;
  const email = `${handle}@example.com`;
  const otherSlug = slug + "-other";
  const adminEmail = "admin-" + email;
  context.after(async () => {
    server.kill();
    try {
      await db.organization.deleteMany({ where: { slug: { in: [slug, otherSlug] } } });
      await db.user.deleteMany({ where: { email: { in: [email, adminEmail] } } });
    } finally {
      await db.$disconnect();
    }
  });
  const password = "A disposable long password";
  const newPassword = "A replacement long password";
  let cookie = "";
  async function call(path: string, method = "GET", body?: unknown, requestOrigin = origin) {
    return fetch(`${origin}/api/v1${path}`, {
      method,
      body: body === undefined ? undefined : JSON.stringify(body),
      headers: { "Content-Type": "application/json", Origin: requestOrigin, Cookie: cookie }
    });
  }
  async function emailToken(path: string) {
    const prefix = origin + path + "#";
    for (let attempt = 0; attempt < 100; attempt++) {
      const link = output.split(/\s+/).find(word => word.startsWith(prefix));
      if (link) {
        const raw = new URLSearchParams(new URL(link).hash.slice(1)).get("token");
        assert.ok(raw);
        return raw;
      }
      await new Promise(resolve => setTimeout(resolve, 25));
    }
    assert.fail("Development email link did not arrive for " + path);
  }
  {
    await Promise.race([
      once(server.stdout, "data"),
      once(server, "exit").then(([code]) => { throw new Error(`API exited with code ${code}`); })
    ]);
    const input = { email, handle, password, displayName: "Test member", privacyAcknowledged: true };
    assert.equal((await call("/auth/register", "POST", input, "https://foreign.example")).status, 403);
    assert.equal((await call("/auth/register", "POST", input)).status, 410);
    assert.equal(await db.user.findUnique({ where: { email } }), null);
    const organization = await db.organization.create({ data: { slug, name: "Integration organization" } });
    const other = await db.organization.create({ data: { slug: otherSlug, name: "Private organization" } });
    const admin = await db.user.create({ data: {
      email: adminEmail, handle: "admin_" + handle, passwordHash: await hashPassword(password), emailVerifiedAt: new Date()
    } });
    const adminMember = await db.orgMembership.create({ data: { organizationId: organization.id, userId: admin.id, role: "ADMIN" } });
    const path = "/orgs/" + organization.id;
    const administrator = await call("/auth/login", "POST", { email: adminEmail, password });
    assert.equal(administrator.status, 200);
    const adminCookie = administrator.headers.get("set-cookie")?.split(";")[0] ?? "";
    cookie = adminCookie;
    const denied = await call("/orgs/" + other.id + "/members");
    assert.equal(denied.status, 404);
    assert.equal((await denied.json()).error.requestId, denied.headers.get("x-request-id"));
    assert.equal((await call(path + "/admin/members/" + adminMember.id, "PATCH", { role: "MEMBER" })).status, 409);
    assert.equal((await call("/me", "DELETE", { password })).status, 409);
    assert.equal((await call(path + "/admin/invitations", "POST", { email })).status, 201);
    const inviteToken = await emailToken("/join-organization");
    const preview = await call("/auth/invitations/preview", "POST", { token: inviteToken });
    assert.equal(preview.status, 200);
    assert.notEqual((await preview.json()).emailHint, email);
    assert.equal((await call("/auth/invitations/redeem", "POST", { token: inviteToken })).status, 403);
    cookie = "";
    assert.equal((await call("/auth/invitations/redeem", "POST", { token: inviteToken, account: { ...input, email: "wrong@example.com" } })).status, 403);
    const claim = { token: inviteToken, account: input };
    const claims = await Promise.all([call("/auth/invitations/redeem", "POST", claim), call("/auth/invitations/redeem", "POST", claim)]);
    assert.equal(claims.filter(response => response.status === 201).length, 1);
    assert.ok(claims.some(response => response.status === 404 || response.status === 409));
    assert.equal((await call("/auth/invitations/preview", "POST", { token: inviteToken })).status, 404);
    const user = await db.user.findUniqueOrThrow({ where: { email } });
    assert.ok(user.emailVerifiedAt);
    const login = await call("/auth/login", "POST", { email, password });
    assert.equal(login.status, 200);
    cookie = login.headers.get("set-cookie")?.split(";")[0] ?? "";
    assert.ok(cookie.startsWith("chatwiz="));
    const memberCookie = cookie;
    const directory = await call(path + "/members");
    assert.equal(directory.status, 200);
    assert.ok((await directory.json()).items.every((member: { user: object }) => !("email" in member.user)));
    assert.equal((await call(path + "/admin/invitations")).status, 403);
    assert.equal((await call("/orgs/" + other.id + "/members")).status, 404);
    const member = await db.orgMembership.findUniqueOrThrow({
      where: { organizationId_userId: { organizationId: organization.id, userId: user.id } }
    });
    cookie = adminCookie;
    assert.equal((await call(path + "/admin/members/" + member.id, "PATCH", { status: "INACTIVE" })).status, 200);
    cookie = memberCookie;
    assert.equal((await call(path + "/members")).status, 401);
    assert.equal((await call("/auth/login", "POST", { email, password })).status, 403);
    cookie = adminCookie;
    assert.equal((await call(path + "/admin/members/" + member.id, "PATCH", { status: "ACTIVE" })).status, 200);
    const audit = await call(path + "/admin/audit-log");
    assert.equal(audit.status, 200);
    assert.ok((await audit.json()).items.some((event: { action: string }) => event.action === "MEMBER_STATUS_INACTIVE"));
    cookie = memberCookie;
    assert.equal((await call("/me")).status, 401);
    cookie = (await call("/auth/login", "POST", { email, password })).headers.get("set-cookie")!.split(";")[0];
    const secondToken = newToken();
    await db.orgInvitation.create({ data: {
      organizationId: other.id, recipientEmail: email, tokenHash: tokenHash(secondToken), expiresAt: new Date(Date.now() + 60_000)
    } });
    assert.equal((await call("/auth/invitations/redeem", "POST", { token: secondToken })).status, 404);
    assert.equal((await call("/orgs/" + other.id + "/members")).status, 404);
    assert.equal((await call("/orgs/" + other.id + "/admin/members")).status, 404);
    assert.equal((await call("/me/privacy", "PATCH", { visibility: "PRIVATE" })).status, 200);
    assert.equal((await call(`/users/${handle}`)).status, 200);
    const firstSession = cookie;
    cookie = "";
    assert.equal((await call(`/users/${handle}`)).status, 401);
    assert.equal((await call("/auth/forgot-password", "POST", { email })).status, 202);
    const reset = await emailToken("/reset-password");
    assert.equal((await call("/auth/reset-password", "POST", { token: reset, password: newPassword })).status, 200);
    assert.equal((await call("/auth/reset-password", "POST", { token: reset, password })).status, 400);
    cookie = firstSession;
    assert.equal((await call("/me")).status, 401);
    assert.equal((await call("/auth/login", "POST", { email, password })).status, 401);
    const loginAgain = await call("/auth/login", "POST", { email, password: newPassword });
    cookie = loginAgain.headers.get("set-cookie")?.split(";")[0] ?? "";
    assert.equal(loginAgain.status, 200);
    assert.equal((await call("/auth/logout", "POST")).status, 204);
    assert.equal((await call("/me")).status, 401);
    const finalLogin = await call("/auth/login", "POST", { email, password: newPassword });
    cookie = finalLogin.headers.get("set-cookie")?.split(";")[0] ?? "";
    assert.equal((await call("/me", "DELETE", { password: newPassword })).status, 204);
    assert.equal(await db.user.findUnique({ where: { email } }), null);
  }
});
