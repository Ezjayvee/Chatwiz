import { Prisma, type PrismaClient } from "@prisma/client";
import { Router } from "express";
import { z } from "zod";
import { id, newest, page, pageInput, pageOptions } from "../../pagination";
import { activeAccount, HttpError, sessionAccess } from "../../session";
import { author, visibleGroup } from "../threads/router";
import { handle } from "../auth/security";

const slug = z.string().trim().toLowerCase().regex(/^[a-z0-9-]{3,40}$/);
const groupInput = z.object({
  slug, name: z.string().trim().min(3).max(80), description: z.string().trim().max(2000),
  visibility: z.enum(["PUBLIC", "PRIVATE"])
}).strict();
const decision = z.object({ accept: z.boolean() }).strict();
const groupSelect = {
  id: true, slug: true, name: true, description: true, visibility: true, createdAt: true,
  _count: { select: { memberships: true } }
} satisfies Prisma.CommunitySelect;

export function createGroupsRouter(db: PrismaClient, origin: string) {
  const router = Router();
  const sessions = sessionAccess(db, origin);
  async function groupAction<T>(groupId: string, work: (tx: Prisma.TransactionClient) => Promise<T>) {
    return db.$transaction(async tx => {
      const rows = await tx.$queryRaw<{ id: string }[]>(Prisma.sql`SELECT "id" FROM "Community"
        WHERE "id" = ${groupId}::uuid AND NOT "hidden" FOR UPDATE`);
      if (!rows.length) throw new HttpError(404, "Group unavailable.");
      return work(tx);
    });
  }
  async function staff(tx: Prisma.TransactionClient, groupId: string, userId: string, ownerOnly = false) {
    const member = await tx.membership.findUnique({ where: { groupId_userId: { groupId, userId } } });
    if (!member || member.role === "MEMBER" || (ownerOnly && member.role !== "OWNER")) {
      throw new HttpError(403, "Group staff permission is required.");
    }
  }
  router.get("/groups", async (req, res) => {
    const user = await sessions.read(req);
    const input = pageInput.extend({ q: z.string().trim().max(80).optional() }).parse(req.query);
    const rows = await db.community.findMany({
      where: { ...visibleGroup(user?.id), ...(input.q ? { name: { contains: input.q, mode: "insensitive" } } : {}) },
      select: groupSelect, orderBy: newest, ...pageOptions(input)
    });
    res.json(page(rows, input.limit));
  });
  router.post("/groups", async (req, res) => {
    const user = await sessions.require(req);
    res.status(201).json(await db.community.create({
      data: { ...groupInput.parse(req.body), memberships: { create: { userId: user.id, role: "OWNER" } } },
      select: groupSelect
    }));
  });
  router.post("/groups/join-by-slug", async (req, res) => {
    const user = await sessions.require(req);
    const input = z.object({ slug }).parse(req.body);
    const group = await db.community.findFirst({ where: { slug: input.slug, hidden: false }, select: { id: true } });
    if (!group) throw new HttpError(404, "Group unavailable.");
    res.json(await join(group.id, user.id));
  });
  router.get("/groups/:id", async (req, res) => {
    const user = await sessions.read(req);
    const groupId = id.parse(req.params.id);
    const group = await db.community.findFirst({ where: { id: groupId, ...visibleGroup(user?.id) }, select: groupSelect });
    if (!group) throw new HttpError(404, "Group unavailable.");
    const role = user ? (await db.membership.findUnique({
      where: { groupId_userId: { groupId, userId: user.id } }, select: { role: true }
    }))?.role ?? null : null;
    res.json({ ...group, role });
  });
  router.patch("/groups/:id", async (req, res) => {
    const user = await sessions.require(req);
    const groupId = id.parse(req.params.id);
    const input = groupInput.omit({ slug: true }).partial().parse(req.body);
    res.json(await groupAction(groupId, async tx => {
      await staff(tx, groupId, user.id, true);
      return tx.community.update({ where: { id: groupId }, data: input, select: groupSelect });
    }));
  });
  router.delete("/groups/:id", async (req, res) => {
    const user = await sessions.require(req);
    const groupId = id.parse(req.params.id);
    await groupAction(groupId, async tx => {
      await staff(tx, groupId, user.id, true);
      await tx.community.delete({ where: { id: groupId } });
    });
    res.status(204).end();
  });
  async function join(groupId: string, userId: string) {
    return groupAction(groupId, async tx => {
      const existing = await tx.membership.findUnique({ where: { groupId_userId: { groupId, userId } } });
      if (existing) return { groupId, state: "ACCEPTED" };
      const group = await tx.community.findUniqueOrThrow({ where: { id: groupId }, select: { visibility: true } });
      if (group.visibility === "PUBLIC") {
        await tx.membership.create({ data: { groupId, userId } });
        return { groupId, state: "ACCEPTED" };
      }
      await tx.joinRequest.upsert({
        where: { groupId_userId: { groupId, userId } }, create: { groupId, userId },
        update: { state: "PENDING" }
      });
      return { groupId, state: "PENDING" };
    });
  }
  router.post("/groups/:id/join", async (req, res) => {
    const user = await sessions.require(req);
    res.json(await join(id.parse(req.params.id), user.id));
  });
  router.delete("/groups/:id/membership", async (req, res) => {
    const user = await sessions.require(req);
    const groupId = id.parse(req.params.id);
    await groupAction(groupId, async tx => {
      const member = await tx.membership.findUnique({ where: { groupId_userId: { groupId, userId: user.id } } });
      if (member?.role === "OWNER") throw new HttpError(409, "The owner must delete the group to leave it.");
      await tx.membership.deleteMany({ where: { groupId, userId: user.id } });
    });
    res.status(204).end();
  });
  router.get("/groups/:id/members", async (req, res) => {
    const user = await sessions.read(req);
    const groupId = id.parse(req.params.id);
    if (!await db.community.findFirst({ where: { id: groupId, ...visibleGroup(user?.id) } })) throw new HttpError(404, "Group unavailable.");
    const input = pageInput.parse(req.query);
    const rows = await db.membership.findMany({
      where: { groupId, group: visibleGroup(user?.id) }, orderBy: [{ createdAt: "desc" }, { userId: "desc" }],
      take: input.limit + 1, ...(input.cursor ? { cursor: { groupId_userId: { groupId, userId: input.cursor } }, skip: 1 } : {}),
      select: { userId: true, role: true, user: { select: author } }
    });
    res.json(page(rows.map(row => ({ ...row, id: row.userId })), input.limit));
  });
  for (const method of ["patch", "delete"] as const) {
    router[method]("/groups/:id/members/:userId", async (req, res) => {
      const user = await sessions.require(req);
      const groupId = id.parse(req.params.id);
      const userId = id.parse(req.params.userId);
      await groupAction(groupId, async tx => {
        await staff(tx, groupId, user.id, true);
        const member = await tx.membership.findUnique({ where: { groupId_userId: { groupId, userId } } });
        if (!member || member.role === "OWNER") throw new HttpError(409, "This membership cannot be changed.");
        if (method === "delete") await tx.membership.delete({ where: { groupId_userId: { groupId, userId } } });
        else {
          const { role } = z.object({ role: z.enum(["MEMBER", "MODERATOR"]) }).parse(req.body);
          await tx.membership.update({ where: { groupId_userId: { groupId, userId } }, data: { role } });
        }
      });
      res.status(204).end();
    });
  }
  router.post("/groups/:id/invitations", async (req, res) => {
    const user = await sessions.require(req);
    const groupId = id.parse(req.params.id);
    const input = z.object({ handle }).parse(req.body);
    await groupAction(groupId, async tx => {
      await staff(tx, groupId, user.id);
      const target = await tx.user.findFirst({ where: { handle: input.handle, ...activeAccount(), emailVerifiedAt: { not: null } }, select: { id: true } });
      if (!target || await tx.membership.findUnique({ where: { groupId_userId: { groupId, userId: target.id } } })) {
        throw new HttpError(409, "This user cannot be invited.");
      }
      const expiresAt = new Date(Date.now() + 7 * 86_400_000);
      await tx.invitation.upsert({ where: { groupId_userId: { groupId, userId: target.id } },
        create: { groupId, userId: target.id, inviterId: user.id, expiresAt },
        update: { inviterId: user.id, expiresAt, state: "PENDING" } });
    });
    res.status(204).end();
  });
  router.get("/me/group-invitations", async (req, res) => {
    const user = await sessions.require(req);
    res.json(await db.invitation.findMany({
      where: { userId: user.id, state: "PENDING", expiresAt: { gt: new Date() }, group: { hidden: false } },
      select: { id: true, group: { select: { id: true, name: true } }, expiresAt: true }, orderBy: { expiresAt: "asc" }, take: 50
    }));
  });
  router.patch("/group-invitations/:id", async (req, res) => {
    const user = await sessions.require(req);
    const inviteId = id.parse(req.params.id);
    const { accept } = decision.parse(req.body);
    const invite = await db.invitation.findFirst({ where: { id: inviteId, userId: user.id }, select: { groupId: true } });
    if (!invite) throw new HttpError(404, "Invitation unavailable.");
    await groupAction(invite.groupId, async tx => {
      const changed = await tx.invitation.updateMany({
        where: { id: inviteId, userId: user.id, state: "PENDING", expiresAt: { gt: new Date() } },
        data: { state: accept ? "ACCEPTED" : "DECLINED" }
      });
      if (!changed.count) throw new HttpError(409, "This invitation is no longer pending.");
      if (accept) {
        await tx.membership.upsert({ where: { groupId_userId: { groupId: invite.groupId, userId: user.id } },
          create: { groupId: invite.groupId, userId: user.id }, update: {} });
        await tx.joinRequest.updateMany({ where: { groupId: invite.groupId, userId: user.id, state: "PENDING" }, data: { state: "ACCEPTED" } });
      }
    });
    res.status(204).end();
  });
  router.get("/groups/:id/join-requests", async (req, res) => {
    const user = await sessions.require(req);
    const groupId = id.parse(req.params.id);
    const input = pageInput.parse(req.query);
    res.json(page(await groupAction(groupId, async tx => {
      await staff(tx, groupId, user.id);
      return tx.joinRequest.findMany({
        where: { groupId, state: "PENDING" }, select: { id: true, user: { select: author }, createdAt: true },
        orderBy: newest, ...pageOptions(input)
      });
    }), input.limit));
  });
  router.patch("/groups/:id/join-requests/:requestId", async (req, res) => {
    const user = await sessions.require(req);
    const groupId = id.parse(req.params.id);
    const requestId = id.parse(req.params.requestId);
    const { accept } = decision.parse(req.body);
    await groupAction(groupId, async tx => {
      await staff(tx, groupId, user.id);
      const request = await tx.joinRequest.findFirst({ where: { id: requestId, groupId, state: "PENDING" } });
      if (!request) throw new HttpError(404, "Join request unavailable.");
      await tx.joinRequest.update({ where: { id: requestId }, data: { state: accept ? "ACCEPTED" : "DECLINED" } });
      if (accept) await tx.membership.upsert({
        where: { groupId_userId: { groupId, userId: request.userId } },
        create: { groupId, userId: request.userId }, update: {}
      });
    });
    res.status(204).end();
  });
  return router;
}
