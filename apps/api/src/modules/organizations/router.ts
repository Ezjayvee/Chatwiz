import { sharedStore } from "../../shared-rate";
import { invalidate, unreadKey } from "../../read-cache";
import { Prisma, type PrismaClient } from "@prisma/client";
import { Router, type Request } from "express";
import { rateLimit } from "express-rate-limit";
import { z } from "zod";
import { stopSharing } from "../geolocation/retention";
import { createMailer } from "../../mail";
import { id, newest, page, pageInput, pageOptions } from "../../pagination";
import { activeAccount, HttpError, sessionAccess, workspaceSlug } from "../../session";
import { email, handle, hashPassword, newToken, password, policyVersion, token, tokenHash, verifyPassword } from "../auth/security";

const pending = () => ({ organization: { slug: workspaceSlug }, expiresAt: { gt: new Date() }, redeemedAt: null, revokedAt: null });
const orgSelect = { id: true, name: true, slug: true } satisfies Prisma.OrganizationSelect;
const inviteSelect = {
  id: true, recipientEmail: true, role: true, createdAt: true, expiresAt: true, redeemedAt: true, revokedAt: true
} satisfies Prisma.OrgInvitationSelect;
const directorySelect = {
  id: true, role: true, createdAt: true,
  user: { select: { handle: true, profile: { select: { displayName: true } } } }
} satisfies Prisma.OrgMembershipSelect;
const adminSelect = { ...directorySelect, status: true,
  user: { select: { ...directorySelect.user.select, email: true } }
} satisfies Prisma.OrgMembershipSelect;

async function joinOfficialGroup(tx: Prisma.TransactionClient, organizationId: string, memberId: string) {
  const chat = await tx.orgChat.findFirst({ where: { organizationId, official: true }, select: { id: true } });
  if (chat) await tx.orgChatParticipant.createMany({ data: [{ organizationId, memberId, chatId: chat.id }], skipDuplicates: true });
}

export async function lockOrganization(tx: Prisma.TransactionClient, organizationId: string) {
  await tx.$queryRaw(Prisma.sql`SELECT "id" FROM "Organization" WHERE "id" = ${organizationId}::uuid FOR UPDATE`);
}

export async function requireOrganizationMember(
  db: Prisma.TransactionClient, organizationId: string, userId: string, admin = false
) {
  const membership = await db.orgMembership.findFirst({
    where: { organization: { slug: workspaceSlug }, organizationId, userId, status: "ACTIVE", user: activeAccount() },
    select: { id: true, role: true }
  });
  if (!membership) throw new HttpError(404, "Organization unavailable.");
  if (admin && membership.role !== "ADMIN") throw new HttpError(403, "Organization admin permission is required.");
  return membership;
}

export async function preserveOrganizationAdmin(tx: Prisma.TransactionClient, organizationId: string, memberId: string) {
  const replacement = await tx.orgMembership.findFirst({
    where: { organizationId, id: { not: memberId }, status: "ACTIVE", role: "ADMIN", user: activeAccount() },
    select: { id: true }
  });
  if (!replacement) throw new HttpError(409, "Assign another active administrator first.");
}

export async function deliverInvitation(origin: string, recipient: string, name: string, raw: string) {
  const link = new URL("/join-organization", origin);
  link.hash = new URLSearchParams({ token: raw }).toString();
  await createMailer(origin)(recipient, "Your ChatWiz organization invitation",
    "You were invited to join " + name + ". Open this link to accept: " + link.href +
    "\n\nIf you were not expecting this invitation, you can ignore it.", link);
}

export function createOrganizationsRouter(db: PrismaClient, origin: string) {
  const router = Router();
  const sessions = sessionAccess(db, origin);
  const invitationLimit = rateLimit({ store: sharedStore(db, "invite"),
    windowMs: 15 * 60_000, limit: 30, standardHeaders: "draft-8", legacyHeaders: false,
    handler: (_req, _res, next) => next(new HttpError(429, "Too many invitation requests."))
  });
  async function context(req: Request, admin = false) {
    const user = await sessions.require(req);
    const organizationId = id.parse(req.params.orgId);
    return { user, organizationId, member: await requireOrganizationMember(db, organizationId, user.id, admin) };
  }

  router.post("/auth/invitations/preview", invitationLimit, async (req, res) => {
    const input = z.object({ token }).strict().parse(req.body);
    const invite = await db.orgInvitation.findFirst({
      where: { tokenHash: tokenHash(input.token), ...pending() },
      select: { recipientEmail: true, expiresAt: true, organization: { select: { name: true } } }
    });
    if (!invite) throw new HttpError(404, "This invitation is unavailable or expired.");
    const [local, domain] = invite.recipientEmail.split("@");
    res.json({ organization: invite.organization.name, emailHint: local.slice(0, 1) + "***@" + domain, expiresAt: invite.expiresAt });
  });

  router.post("/auth/invitations/redeem", invitationLimit, async (req, res) => {
    const input = z.object({
      token, existingPassword: z.string().min(1).max(128).optional(), account: z.object({
        email, handle, password, displayName: z.string().trim().min(1).max(60), privacyAcknowledged: z.literal(true)
      }).strict().optional()
    }).strict().parse(req.body);
    const viewer = await sessions.read(req);
    const invite = await db.orgInvitation.findFirst({ where: { tokenHash: tokenHash(input.token), ...pending() } });
    if (!invite) throw new HttpError(404, "This invitation is unavailable or expired.");
    if (!viewer && !input.existingPassword && (!input.account || input.account.email !== invite.recipientEmail)) {
      throw new HttpError(403, "Use the email address that received this invitation.");
    }
    const existingUser = input.existingPassword ? await db.user.findFirst({
      where: { email: invite.recipientEmail, emailVerifiedAt: { not: null }, ...activeAccount() },
      select: { id: true, passwordHash: true }
    }) : null;
    if (input.existingPassword && (!existingUser || !await verifyPassword(existingUser.passwordHash, input.existingPassword))) {
      throw new HttpError(403, "Check the invited account and password.");
    }
    const passwordHash = viewer || existingUser ? null : await hashPassword(input.account!.password);
    const organization = await db.$transaction(async tx => {
      await lockOrganization(tx, invite.organizationId);
      const accepted = await tx.orgInvitation.updateMany({ where: { id: invite.id, ...pending() }, data: { redeemedAt: new Date() } });
      if (!accepted.count) throw new HttpError(409, "This invitation is no longer available.");
      let userId: string;
      if (viewer || existingUser) {
        const account = await tx.user.findFirst({
          where: { id: viewer?.id ?? existingUser!.id, passwordHash: existingUser?.passwordHash, email: invite.recipientEmail, emailVerifiedAt: { not: null }, ...activeAccount() },
          select: { id: true }
        });
        if (!account) throw new HttpError(403, "Sign in with the verified email address that received this invitation.");
        userId = account.id;
        if (!viewer) await tx.session.deleteMany({ where: { userId } });
      } else {
        const existing = await tx.user.findUnique({ where: { email: invite.recipientEmail }, select: { id: true } });
        if (existing) throw new HttpError(409, "An account already uses that email. Use the existing account option.");
        const account = input.account!;
        const created = await tx.user.create({
          data: {
            email: invite.recipientEmail, handle: account.handle, passwordHash: passwordHash!, emailVerifiedAt: new Date(),
            profile: { create: { displayName: account.displayName } }, privacy: { create: {} },
            privacyEvents: { create: { purpose: "POLICY_ACKNOWLEDGED", version: policyVersion, granted: true } }
          }, select: { id: true }
        });
        userId = created.id;
      }
      const existing = await tx.orgMembership.findUnique({ where: { organizationId_userId: { organizationId: invite.organizationId, userId } } });
      if (existing) throw new HttpError(409, "An organization membership already exists. Contact your organization admin.");
      const member = await tx.orgMembership.create({ data: { organizationId: invite.organizationId, userId, role: invite.role } });
      await joinOfficialGroup(tx, invite.organizationId, member.id);
      await tx.orgAuditEvent.create({
        data: { organizationId: invite.organizationId, actorId: userId, targetId: member.id, action: "INVITATION_REDEEMED" }
      });
      return tx.organization.findUniqueOrThrow({ where: { id: invite.organizationId }, select: orgSelect });
    });
    res.status(201).json({ organization, signInRequired: !viewer });
  });

  router.get("/me/organizations", async (req, res) => {
    const viewer = await sessions.require(req);
    const input = pageInput.parse(req.query);
    res.json(page(await db.orgMembership.findMany({
      where: { organizationId: viewer.organizationId, userId: viewer.id, status: "ACTIVE" }, select: { id: true, role: true, organization: { select: orgSelect } },
      orderBy: newest, ...pageOptions(input)
    }), input.limit));
  });

  router.get("/orgs/:orgId/members", async (req, res) => {
    const { organizationId, member } = await context(req);
    const input = pageInput.parse(req.query);
    const list = page(await db.orgMembership.findMany({
      where: { organizationId, status: "ACTIVE", user: activeAccount() }, select: directorySelect,
      orderBy: newest, ...pageOptions(input)
    }), input.limit);
    const organization = await db.organization.findUniqueOrThrow({ where: { id: organizationId }, select: orgSelect });
    res.json({ ...list, organization, myRole: member.role, myMemberId: member.id });
  });

  router.get("/orgs/:orgId/admin/members", async (req, res) => {
    const { organizationId } = await context(req, true);
    const input = pageInput.parse(req.query);
    res.json(page(await db.orgMembership.findMany({
      where: { organizationId }, select: adminSelect, orderBy: newest, ...pageOptions(input)
    }), input.limit));
  });

  router.patch("/orgs/:orgId/admin/members/:memberId", async (req, res) => {
    const { organizationId, user } = await context(req, true);
    const memberId = id.parse(req.params.memberId);
    const input = z.object({ role: z.enum(["MEMBER", "ADMIN"]).optional(), status: z.enum(["ACTIVE", "INACTIVE"]).optional() })
      .strict().refine(values => values.role !== undefined || values.status !== undefined, "Provide a membership change.").parse(req.body);
    const result = await db.$transaction(async tx => {
      await lockOrganization(tx, organizationId);
      await requireOrganizationMember(tx, organizationId, user.id, true);
      const member = await tx.orgMembership.findFirst({ where: { id: memberId, organizationId } });
      if (!member) throw new HttpError(404, "Member unavailable.");
      if (member.role === "ADMIN" && member.status === "ACTIVE" && (input.role === "MEMBER" || input.status === "INACTIVE")) {
        await preserveOrganizationAdmin(tx, organizationId, member.id);
      }
      if (input.role && input.role !== member.role) await tx.orgAuditEvent.create({
        data: { organizationId, actorId: user.id, targetId: member.id, action: "MEMBER_ROLE_" + input.role }
      });
      if (input.status && input.status !== member.status) await tx.orgAuditEvent.create({
        data: { organizationId, actorId: user.id, targetId: member.id, action: "MEMBER_STATUS_" + input.status }
      });
      if (member.status === "INACTIVE" && input.status === "ACTIVE") {
        await joinOfficialGroup(tx, organizationId, memberId);
        // Rejoining a group must not grant access to messages sent during deactivation.
        await tx.orgChatParticipant.updateMany({
          where: { organizationId, memberId, chat: { name: { not: null } } }, data: { joinedAt: new Date(), deliveredAt: null, readAt: null, typingUntil: null }
        });
      }
      if (input.status === "INACTIVE") {
        await tx.orgChatParticipant.deleteMany({ where: { organizationId, memberId, chat: { official: true } } });
        await stopSharing(tx, organizationId, memberId, member.userId);
        await tx.session.deleteMany({ where: { userId: member.userId } });
      }
      return tx.orgMembership.update({ where: { id: member.id }, data: input, select: adminSelect });
    });
    if (input.status) await invalidate([unreadKey(organizationId, memberId)]);
    res.json(result);
  });

  router.get("/orgs/:orgId/admin/invitations", async (req, res) => {
    const { organizationId } = await context(req, true);
    const input = pageInput.parse(req.query);
    res.json(page(await db.orgInvitation.findMany({
      where: { organizationId }, select: inviteSelect, orderBy: newest, ...pageOptions(input)
    }), input.limit));
  });

  router.post("/orgs/:orgId/admin/invitations", invitationLimit, async (req, res) => {
    const { organizationId, user } = await context(req, true);
    const { email: recipientEmail } = z.object({ email }).strict().parse(req.body);
    const raw = newToken();
    const invite = await db.$transaction(async tx => {
      await lockOrganization(tx, organizationId);
      await requireOrganizationMember(tx, organizationId, user.id, true);
      if (await tx.orgMembership.findFirst({ where: { organizationId, user: { email: recipientEmail } } })) {
        throw new HttpError(409, "This account already has a membership. Update it from the member list.");
      }
      await tx.orgInvitation.updateMany({ where: { organizationId, recipientEmail, ...pending() }, data: { revokedAt: new Date() } });
      const record = await tx.orgInvitation.create({
        data: { organizationId, recipientEmail, tokenHash: tokenHash(raw), expiresAt: new Date(Date.now() + 7 * 86_400_000) },
        select: { ...inviteSelect, organization: { select: { name: true } } }
      });
      await tx.orgAuditEvent.create({ data: { organizationId, actorId: user.id, targetId: record.id, action: "INVITATION_ISSUED" } });
      return record;
    });
    const { organization, ...publicInvite } = invite;
    try {
      await deliverInvitation(origin, recipientEmail, organization.name, raw);
    } catch {
      throw new HttpError(502, "The mail service could not confirm delivery. Issue another invitation to replace this link.");
    }
    res.status(201).json(publicInvite);
  });

  router.delete("/orgs/:orgId/admin/invitations/:inviteId", async (req, res) => {
    const { organizationId, user } = await context(req, true);
    const inviteId = id.parse(req.params.inviteId);
    await db.$transaction(async tx => {
      await lockOrganization(tx, organizationId);
      await requireOrganizationMember(tx, organizationId, user.id, true);
      const updated = await tx.orgInvitation.updateMany({ where: { id: inviteId, organizationId, ...pending() }, data: { revokedAt: new Date() } });
      if (!updated.count) throw new HttpError(404, "Pending invitation unavailable.");
      await tx.orgAuditEvent.create({ data: { organizationId, actorId: user.id, targetId: inviteId, action: "INVITATION_REVOKED" } });
    });
    res.status(204).end();
  });

  router.get("/orgs/:orgId/admin/data-requests", async (req, res) => {
    const { organizationId } = await context(req, true);
    const input = pageInput.parse(req.query);
    res.json(page(await db.dataRequest.findMany({
      where: { organizationId }, orderBy: newest, ...pageOptions(input),
      select: { id: true, kind: true, details: true, status: true, createdAt: true, user: { select: { handle: true } } }
    }), input.limit));
  });

  router.patch("/orgs/:orgId/admin/data-requests/:id", async (req, res) => {
    const { organizationId, user } = await context(req, true);
    const targetId = id.parse(req.params.id);
    const { status } = z.object({ status: z.enum(["PENDING", "IN_PROGRESS", "FULFILLED", "DECLINED"]) }).strict().parse(req.body);
    await db.$transaction(async tx => {
      await lockOrganization(tx, organizationId);
      await requireOrganizationMember(tx, organizationId, user.id, true);
      await tx.dataRequest.update({ where: { id: targetId, organizationId }, data: { status } });
      await tx.orgAuditEvent.create({ data: { organizationId, actorId: user.id, targetId, action: "DATA_REQUEST_" + status } });
    });
    res.status(204).end();
  });

  router.get("/orgs/:orgId/admin/audit-log", async (req, res) => {
    const { organizationId } = await context(req, true);
    const input = pageInput.parse(req.query);
    res.json(page(await db.orgAuditEvent.findMany({ where: { organizationId }, orderBy: newest, ...pageOptions(input) }), input.limit));
  });
  return router;
}
