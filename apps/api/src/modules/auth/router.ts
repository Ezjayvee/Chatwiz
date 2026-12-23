import { sharedStore } from "../../shared-rate";
import { Prisma, type PrismaClient, type TokenPurpose } from "@prisma/client";
import { Router, type Request } from "express";
import { rateLimit } from "express-rate-limit";
import { createMailer } from "../../mail";
import sharp from "sharp";
import { z } from "zod";
import { email, handle, hashPassword, newToken, password, token, tokenHash, verifyPassword } from "./security";
import { lockOrganization, preserveOrganizationAdmin } from "../organizations/router";

import { activeAccount, activeMembership, HttpError, sessionAccess, sessionCookie } from "../../session";
import { invalidate, postsKey } from "../../read-cache";

const viewer = {
  id: true, email: true, handle: true, emailVerifiedAt: true,
  profile: { select: { displayName: true, bio: true, contact: true } }
} satisfies Prisma.UserSelect;
const genericEmailResponse = { message: "If the account is eligible, check your email for the next step." };

export function createAuthRouter(db: PrismaClient, origin: string) {
  const router = Router();
  const secure = origin.startsWith("https://");
  const cookie = sessionCookie(origin);
  const sessions = sessionAccess(db, origin);
  const cookieOptions = { httpOnly: true, sameSite: "lax" as const, secure, path: "/" };
  const dummyHash = hashPassword(newToken());
  const sendMail = createMailer(origin);

  router.use("/auth", rateLimit({ store: sharedStore(db, "auth"),
    windowMs: 60_000,
    limit: 120,
    standardHeaders: "draft-8",
    legacyHeaders: false,
    message: { error: "Too many requests. Try again shortly." }
  }));
  const authLimit = rateLimit({ store: sharedStore(db, "login"),
    windowMs: 15 * 60_000,
    limit: 20,
    standardHeaders: "draft-8",
    legacyHeaders: false,
    message: { error: "Too many attempts. Try again later." }
  });

  async function getUserId(request: Request) {
    return (await sessions.read(request))?.id ?? null;
  }

  async function requireUser(request: Request) {
    const userId = await getUserId(request);
    if (!userId) throw new HttpError(401, "Sign in to continue.");
    return userId;
  }

  async function issueEmail(user: { id: string; email: string }, purpose: TokenPurpose) {
    const raw = newToken();
    const reset = purpose === "RESET_PASSWORD";
    const expiry = new Date(Date.now() + (reset ? 30 * 60_000 : 24 * 60 * 60_000));
    await db.authToken.upsert({
      where: { userId_purpose: { userId: user.id, purpose } },
      create: { hash: tokenHash(raw), userId: user.id, purpose, expiresAt: expiry },
      update: { hash: tokenHash(raw), expiresAt: expiry }
    });
    const link = new URL(reset ? "/reset-password" : "/verify-email", origin);
    link.hash = new URLSearchParams({ token: raw }).toString();
    await sendMail(user.email, reset ? "Reset your ChatWiz password" : "Verify your ChatWiz email",
      `Open this link to continue: ${link.href}\n\nIf you did not request this, you can ignore this email.`, link);
  }

  function sendAuthEmail(user: { id: string; email: string }, purpose: TokenPurpose) {
    void issueEmail(user, purpose).catch(() => console.error("Auth email could not be sent", purpose));
  }

  router.post("/auth/register", authLimit, () => {
    throw new HttpError(410, "Registration requires an organization invitation.");
  });

  router.post("/auth/login", authLimit, async (request, response) => {
    const input = z.object({ email, password: z.string().min(1).max(128) }).parse(request.body);
    const user = await db.user.findUnique({ where: { email: input.email } });
    const valid = await verifyPassword(user?.passwordHash ?? await dummyHash, input.password);
    if (!user || !valid) throw new HttpError(401, "Email or password is incorrect.");
    if (user.status === "BANNED" || (user.status === "SUSPENDED" && (!user.suspensionEnds || user.suspensionEnds > new Date()))) {
      throw new HttpError(403, "This account is restricted.");
    }
    if (!user.emailVerifiedAt) throw new HttpError(403, "Verify your email before signing in.");
    const membership = await db.orgMembership.findFirst({
      where: { userId: user.id, ...activeMembership }, select: { organizationId: true }
    });
    if (!membership) {
      throw new HttpError(403, "An active membership is required. Open your invitation or contact the administrator.");
    }
    const raw = newToken();
    const maxAge = 7 * 24 * 60 * 60_000;
    await db.$transaction(async (tx) => {
      await lockOrganization(tx, membership.organizationId);
      const unchanged = await tx.user.updateMany({
        where: { id: user.id, passwordHash: user.passwordHash, ...activeAccount(), organizations: { some: activeMembership } },
        data: { passwordHash: user.passwordHash }
      });
      if (!unchanged.count) throw new HttpError(401, "Please sign in again.");
      const previous = token.safeParse(request.cookies[cookie]);
      if (previous.success) await tx.session.deleteMany({ where: { hash: tokenHash(previous.data) } });
      await tx.session.deleteMany({ where: { userId: user.id, expiresAt: { lte: new Date() } } });
      await tx.session.create({ data: { hash: tokenHash(raw), userId: user.id, expiresAt: new Date(Date.now() + maxAge) } });
    });
    response.cookie(cookie, raw, { ...cookieOptions, maxAge }).json({ message: "Signed in." });
  });

  router.post("/auth/logout", async (request, response) => {
    const raw = token.safeParse(request.cookies[cookie]);
    if (raw.success) await db.session.deleteMany({ where: { hash: tokenHash(raw.data) } });
    response.clearCookie(cookie, cookieOptions).status(204).end();
  });

  router.get("/auth/session", async (request, response) => {
    const user = await sessions.read(request);
    response.json({ user: user ? { ...await db.user.findUniqueOrThrow({ where: { id: user.id }, select: viewer }), ...user } : null });
  });

  for (const [path, purpose] of [
    ["/auth/resend-verification", "VERIFY_EMAIL"],
    ["/auth/forgot-password", "RESET_PASSWORD"]
  ] as const) {
    router.post(path, authLimit, async (request, response) => {
      const input = z.object({ email }).parse(request.body);
      const user = await db.user.findUnique({ where: { email: input.email } });
      const eligible = user && (user.status === "ACTIVE" ||
        (user.status === "SUSPENDED" && user.suspensionEnds && user.suspensionEnds <= new Date()));
      if (eligible && Boolean(user.emailVerifiedAt) === (purpose === "RESET_PASSWORD")) {
        sendAuthEmail(user, purpose);
      }
      response.status(202).json(genericEmailResponse);
    });
  }

  async function consumeToken(raw: string, purpose: TokenPurpose, replacement?: string) {
    const hash = tokenHash(raw);
    const expiresAt = { gt: new Date() };
    const record = await db.authToken.findFirst({ where: { hash, purpose, expiresAt } });
    if (!record) throw new HttpError(400, "This link is invalid or expired.");
    await db.$transaction(async (tx) => {
      const updated = await tx.user.updateMany({
        where: { id: record.userId, ...activeAccount() },
        data: replacement ? { passwordHash: replacement } : { emailVerifiedAt: new Date() }
      });
      const claimed = await tx.authToken.deleteMany({ where: { hash, purpose, expiresAt } });
      if (!claimed.count || !updated.count) throw new HttpError(400, "This link is invalid or expired.");
      if (replacement) await tx.session.deleteMany({ where: { userId: record.userId } });
    });
  }

  router.post("/auth/verify-email", authLimit, async (request, response) => {
    await consumeToken(z.object({ token }).parse(request.body).token, "VERIFY_EMAIL");
    response.json({ message: "Email verified. You can now sign in." });
  });
  router.post("/auth/reset-password", authLimit, async (request, response) => {
    const input = z.object({ token, password }).parse(request.body);
    await consumeToken(input.token, "RESET_PASSWORD", await hashPassword(input.password));
    response.clearCookie(cookie, cookieOptions).json({ message: "Password updated. Sign in again." });
  });

  router.get("/me", async (request, response) => {
    const user = await sessions.require(request);
    response.json({ ...await db.user.findUniqueOrThrow({ where: { id: user.id }, select: viewer }), ...user });
  });
  router.patch("/me", async (request, response) => {
    const { id: userId, organizationId } = await sessions.require(request);
    const input = z.object({
      displayName: z.string().trim().min(1).max(60).optional(),
      contact: z.string().trim().max(120).optional(),
      bio: z.string().trim().max(500).optional()
    }).strict().parse(request.body);
    const profile = await db.profile.update({
      where: { userId }, data: input, select: { displayName: true, bio: true, contact: true }
    });
    if (input.displayName) await invalidate([postsKey(organizationId)]);
    response.json(profile);
  });
  router.put("/me/avatar", authLimit, async (request, response) => {
    const userId = await requireUser(request);
    const { content } = z.object({ content: z.base64().max(1_000_000) }).parse(request.body);
    let avatar: Buffer;
    try {
      const image = sharp(Buffer.from(content, "base64"), { limitInputPixels: 16_000_000 });
      const metadata = await image.metadata();
      if (!["jpeg", "png", "webp"].includes(metadata.format ?? "")) throw new Error("Invalid format");
      avatar = await image.autoOrient().resize(256, 256, { fit: "cover" }).webp({ quality: 80 }).toBuffer();
    } catch {
      throw new HttpError(400, "Choose a valid JPEG, PNG, or WebP image.");
    }
    await db.profile.update({ where: { userId }, data: { avatar: new Uint8Array(avatar) } });
    response.status(204).end();
  });
  router.delete("/me/avatar", async (request, response) => {
    const userId = await requireUser(request);
    await db.profile.update({ where: { userId }, data: { avatar: null } });
    response.status(204).end();
  });
  router.get("/me/privacy", async (request, response) => {
    response.json(await db.privacySettings.findUniqueOrThrow({
      where: { userId: await requireUser(request) },
      select: { visibility: true, allowMessages: true }
    }));
  });
  router.patch("/me/privacy", async (request, response) => {
    const userId = await requireUser(request);
    const input = z.object({
      visibility: z.enum(["MEMBERS", "PRIVATE"]).optional(),
      allowMessages: z.boolean().optional()
    }).strict().parse(request.body);
    response.json(await db.privacySettings.update({
      where: { userId }, data: input, select: { visibility: true, allowMessages: true }
    }));
  });
  router.get(["/users/:handle", "/users/:handle/avatar"], async (request, response) => {
    const viewerId = await requireUser(request);
    const profile = await db.user.findFirst({
      where: { organizations: { some: activeMembership }, handle: handle.parse(request.params.handle), ...activeAccount(), emailVerifiedAt: { not: null } },
      select: { id: true, handle: true, profile: viewer.profile, privacy: { select: { visibility: true } } }
    });
    if (!profile || (profile.id !== viewerId && (!profile.privacy || profile.privacy.visibility === "PRIVATE"))) {
      throw new HttpError(404, "Profile unavailable.");
    }
    if (request.path.toLowerCase().replace(/\/$/, "").endsWith("/avatar")) {
      const image = await db.profile.findUnique({ where: { userId: profile.id }, select: { avatar: true } });
      if (!image?.avatar) throw new HttpError(404, "Avatar unavailable.");
      response.type("image/webp").send(Buffer.from(image.avatar));
      return;
    }
    response.json({ id: profile.id, handle: profile.handle, ...profile.profile });
  });
  router.get("/me/data-requests", async (request, response) => {
    response.json(await db.dataRequest.findMany({
      where: { userId: await requireUser(request) }, orderBy: { createdAt: "desc" }, take: 50,
      omit: { userId: true }
    }));
  });
  router.post("/me/data-requests", authLimit, async (request, response) => {
    const { id: userId, organizationId } = await sessions.require(request);
    const input = z.object({ kind: z.enum(["ACCESS", "CORRECTION", "EXPORT"]), details: z.string().trim().max(1000).optional() }).parse(request.body);
    response.status(201).json(await db.dataRequest.create({ data: { userId, organizationId, ...input }, omit: { userId: true } }));
  });
  router.delete("/me", authLimit, async (request, response) => {
    const viewer = await sessions.require(request);
    const userId = viewer.id;
    const input = z.object({ password: z.string().min(1).max(128) }).parse(request.body);
    const user = await db.user.findUniqueOrThrow({ where: { id: userId }, select: { passwordHash: true } });
    if (!await verifyPassword(user.passwordHash, input.password)) throw new HttpError(403, "Password is incorrect.");
    await db.$transaction(async tx => {
      await lockOrganization(tx, viewer.organizationId);
      const adminMemberships = await tx.orgMembership.findMany({
        where: { userId, role: "ADMIN", status: "ACTIVE" },
        orderBy: { organizationId: "asc" }, select: { id: true, organizationId: true }
      });
      for (const membership of adminMemberships) {
        await lockOrganization(tx, membership.organizationId);
        await preserveOrganizationAdmin(tx, membership.organizationId, membership.id);
      }
      const announcements = await tx.orgPost.findMany({
        where: { author: { userId }, announcement: true }, select: { id: true, organizationId: true }
      });
      if (announcements.length) await tx.orgAuditEvent.createMany({
        data: announcements.map(post => ({ organizationId: post.organizationId, targetId: post.id, actorId: userId, action: "ACCOUNT_POST_REMOVED" }))
      });
      const owners = await tx.membership.findMany({ where: { userId, role: "OWNER" }, select: { groupId: true } });
      await tx.community.deleteMany({ where: { id: { in: owners.map(owner => owner.groupId) } } });
      await tx.report.deleteMany({ where: { OR: [{ reporterId: userId }, { target: "USER", targetId: userId }] } });
      await tx.messageEvidence.deleteMany({ where: { senderId: userId } });
      const result = await tx.user.deleteMany({ where: { id: userId, passwordHash: user.passwordHash } });
      if (!result.count) throw new HttpError(409, "Account changed. Please try again.");
    });
    await invalidate([postsKey(viewer.organizationId)]);
    response.clearCookie(cookie, cookieOptions).status(204).end();
  });
  return router;
}
