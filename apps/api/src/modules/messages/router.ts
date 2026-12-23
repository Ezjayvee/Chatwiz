import { sharedStore } from "../../shared-rate";
import { cached, cacheSeconds, invalidate, unreadKey } from "../../read-cache";
import { Prisma, type PrismaClient } from "@prisma/client";
import { Router } from "express";
import { rateLimit } from "express-rate-limit";
import { z } from "zod";
import { id, newest, page, pageInput, pageOptions, searchTerm } from "../../pagination";
import { activeAccount, HttpError, sessionAccess } from "../../session";
import { handle } from "../auth/security";
import { lockOrganization, requireOrganizationMember } from "../organizations/router";

const direct = z.object({ handle }).strict();
const group = z.object({
  name: z.string().trim().min(1).max(80),
  handles: z.array(handle).min(1).max(500).refine(list => new Set(list).size === list.length)
}).strict();
const official = z.object({ official: z.literal(true), name: z.string().trim().min(1).max(80) }).strict();
const message = z.object({ body: z.string().trim().min(1).max(6000), clientId: id }).strict();
const identity = { handle: true, profile: { select: { displayName: true } } };
const messageFields = { id: true, body: true, createdAt: true } as const;
const messageSelect = { ...messageFields, sender: { select: { user: { select: { handle: true } } } } };
// Allow for pool contention and network latency on sends and receipts only.
const chatTransaction = { maxWait: 10_000, timeout: 15_000 };
const serialize = (row: Prisma.OrgChatMessageGetPayload<{ select: typeof messageSelect }>) =>
  ({ ...row, sender: row.sender.user });
const eligible = () => ({ status: "ACTIVE" as const, user: { ...activeAccount(), emailVerifiedAt: { not: null } } });

async function resolveMembers(tx: Prisma.TransactionClient, organizationId: string, handles: string[]) {
  const members = await tx.orgMembership.findMany({
    where: { organizationId, ...eligible(), user: { ...eligible().user, handle: { in: handles } } },
    select: { id: true, userId: true }
  });
  if (members.length !== handles.length) throw new HttpError(404, "Check the handles of the active members.");
  return members;
}

async function checkDirect(tx: Prisma.TransactionClient, sender: string, peer: string | undefined) {
  if (!peer || peer === sender) throw new HttpError(403, "Recipient unavailable.");
  const recipient = await tx.user.findFirst({
    where: { id: peer, privacy: { allowMessages: true },
      blocks: { none: { blockedId: sender } }, blockedBy: { none: { blockerId: sender } } },
    select: { id: true }
  });
  if (!recipient) throw new HttpError(403, "This member cannot receive direct messages from you.");
}

export function createMessagesRouter(db: PrismaClient, origin: string, publish: (id: string, users: string[], event?: "chat:changed" | "chat:activity") => Promise<void>) {
  const router = Router();
  const sessions = sessionAccess(db, origin);
  type Viewer = Awaited<ReturnType<typeof sessions.require>>;
  const requests = rateLimit({ store: sharedStore(db, "chat"), windowMs: 60_000, limit: 600, standardHeaders: "draft-8", legacyHeaders: false,
    keyGenerator: (_req, res) => res.locals.viewer.memberId, message: { error: "Too many requests. Try again shortly." } });
  const limit = rateLimit({ store: sharedStore(db, "send"), windowMs: 60_000, limit: 90, standardHeaders: "draft-8", legacyHeaders: false,
    keyGenerator: (_req, res) => res.locals.viewer.memberId, message: { error: "Too many messages. Try again shortly." } });
  router.use(["/conversations", "/me/blocks"], async (req, res, next) => {
    res.locals.viewer = await sessions.require(req);
    next();
  }, requests, (req, res, next) => req.method === "GET" ? next() : limit(req, res, next));

  async function write<T>(viewer: Viewer, action: (tx: Prisma.TransactionClient, viewer: Viewer) => Promise<T>, sending = false) {
    return db.$transaction(async tx => {
      // Sends in separate chats can proceed together. Roster changes wait for in-flight sends.
      if (sending) await tx.$queryRaw`SELECT "id" FROM "Organization" WHERE "id" = ${viewer.organizationId}::uuid FOR SHARE`;
      else await lockOrganization(tx, viewer.organizationId);
      const member = await requireOrganizationMember(tx, viewer.organizationId, viewer.id);
      return action(tx, { ...viewer, role: member.role });
    }, sending ? chatTransaction : undefined);
  }

  router.get("/conversations/recipients", async (req, res) => {
    const viewer: Viewer = res.locals.viewer;
    const { cursor, limit, q } = pageInput.pick({ limit: true }).extend({
      cursor: handle.optional(), q: searchTerm
    }).strict().parse(req.query);
    const match = { contains: q, mode: "insensitive" as const };
    const rows = await db.user.findMany({
      where: {
        ...eligible().user, id: { not: viewer.id },
        organizations: { some: { organizationId: viewer.organizationId, status: "ACTIVE" } },
        ...(cursor && { handle: { gt: cursor } }),
        ...(q && { AND: [{ OR: [{ handle: match }, { profile: { displayName: match } }] }] })
      },
      select: identity, orderBy: { handle: "asc" }, take: limit + 1
    });
    res.json({ items: rows.slice(0, limit), nextCursor: rows.length > limit ? rows[limit - 1].handle : null });
  });

  router.get("/conversations/unread", async (_req, res) => {
    const { organizationId, memberId }: Viewer = res.locals.viewer;
    // Count only history visible since this member joined. Delivery alone does not clear unread messages.
    const rows = await cached(unreadKey(organizationId, memberId), cacheSeconds.unread, () => db.$queryRaw<{ chatId: string; unread: number }[]>`
      SELECT p."chatId", COUNT(*)::int AS unread
      FROM "OrgChatParticipant" p
      JOIN "OrgChatMessage" m ON m."chatId" = p."chatId" AND m."organizationId" = p."organizationId"
      WHERE p."organizationId" = ${organizationId}::uuid AND p."memberId" = ${memberId}::uuid
        AND m."senderId" <> p."memberId" AND m."createdAt" >= p."joinedAt"
        AND (p."readAt" IS NULL OR m."createdAt" > p."readAt")
      GROUP BY p."chatId"`);
    res.json({ memberId, total: rows.reduce((total, row) => total + row.unread, 0),
      byChat: Object.fromEntries(rows.map(row => [row.chatId, row.unread])) });
  });

  router.get("/conversations", async (req, res) => {
    const viewer: Viewer = res.locals.viewer;
    const input = pageInput.extend({ manage: z.literal("1").optional(), chatId: id.optional() }).parse(req.query);
    if (input.manage && viewer.role !== "ADMIN") throw new HttpError(403, "Administrator permission required.");
    const rows = await db.orgChat.findMany({
      where: { organizationId: viewer.organizationId, id: input.chatId, ...(input.manage ? { name: { not: null } }
        : { participants: { some: { memberId: viewer.memberId } } }) },
      select: { id: true, name: true, official: true, creatorId: true, _count: { select: { participants: true } }, participants: {
        // Only the open chat needs a full group roster.
        where: input.chatId ? undefined : { chat: { name: null } },
        select: { memberId: true, member: { select: { user: { select: identity } } } }
      } },
      orderBy: [{ updatedAt: "desc" }, { id: "desc" }], ...pageOptions(input)
    });
    res.json(page(rows.map(chat => ({
      id: chat.id, name: chat.name, memberCount: chat._count.participants,
      joined: !input.manage || chat.participants.some(row => row.memberId === viewer.memberId),
      official: chat.official, canPost: !chat.official || viewer.role === "ADMIN",
      canManage: !chat.official && !!chat.name && (chat.creatorId === viewer.memberId || viewer.role === "ADMIN"),
      members: chat.participants.map(row => ({ ...row.member.user, owner: row.memberId === chat.creatorId }))
    })), input.limit));
  });

  router.post("/conversations", async (req, res) => {
    const input = z.union([direct, group, official]).parse(req.body);
    const result = await write(res.locals.viewer, async (tx, viewer) => {
      const { organizationId, memberId } = viewer;
      if ("official" in input) {
        if (viewer.role !== "ADMIN") throw new HttpError(403, "Administrator permission required.");
        const existing = await tx.orgChat.findFirst({ where: { organizationId, official: true }, select: { id: true } });
        if (existing) return { chat: existing, recipients: [] };
        const chat = await tx.orgChat.create({ data: { ...input, organizationId, creatorId: memberId }, select: { id: true } });
        const members = await tx.orgMembership.findMany({ where: { organizationId, status: "ACTIVE" }, select: { id: true, userId: true } });
        await tx.orgChatParticipant.createMany({ data: members.map(row => ({ organizationId, chatId: chat.id, memberId: row.id })) });
        await tx.orgAuditEvent.create({ data: { organizationId, actorId: viewer.id, targetId: chat.id, action: "OFFICIAL_GROUP_CREATED" } });
        return { chat, recipients: members.map(row => row.userId) };
      }
      const handles = "handle" in input ? [input.handle] : input.handles;
      if (handles.includes(viewer.handle)) throw new HttpError(400, "You are already included.");
      const peers = await resolveMembers(tx, organizationId, handles);
      const ids = [memberId, ...peers.map(peer => peer.id)];
      let directKey = null;
      if ("handle" in input) {
        await checkDirect(tx, viewer.id, peers[0].userId);
        directKey = ids.sort().join(":");
        const existing = await tx.orgChat.findUnique({
          where: { organizationId_directKey: { organizationId, directKey } }, select: { id: true }
        });
        if (existing) return { chat: existing, recipients: [] };
      }
      const chat = await tx.orgChat.create({ data: {
        organizationId, directKey, ...("name" in input ? { name: input.name, creatorId: memberId } : {})
      }, select: { id: true } });
      await tx.orgChatParticipant.createMany({ data: ids.map(id => ({ organizationId, chatId: chat.id, memberId: id })) });
      return { chat, recipients: peers.map(peer => peer.userId) };
    });
    if (result.recipients.length) await publish(result.chat.id, result.recipients, "chat:changed");
    res.status(201).json(result.chat);
  });

  for (const method of ["put", "delete"] as const) {
    router[method]("/conversations/:id/members/:handle", async (req, res) => {
      const chatId = id.parse(req.params.id);
      const target = handle.parse(req.params.handle);
      const { recipients, memberId } = await write(res.locals.viewer, async (tx, viewer) => {
        const { organizationId } = viewer;
        const chat = await tx.orgChat.findFirst({
          where: { id: chatId, organizationId, name: { not: null } }, select: { creatorId: true, official: true }
        });
        if (!chat) throw new HttpError(404, "Group unavailable.");
        if (chat.official) throw new HttpError(409, "Official group membership is automatic.");
        if (chat.creatorId !== viewer.memberId && viewer.role !== "ADMIN") throw new HttpError(403, "Group manager required.");
        const peer = await tx.orgMembership.findFirst({
          where: { organizationId, user: { handle: target } }, select: { id: true, userId: true }
        });
        if (!peer) throw new HttpError(404, "Member unavailable.");
        if (peer.id === chat.creatorId) throw new HttpError(409, "The group creator must stay in the group.");
        const key = { chatId, memberId: peer.id };
        if (method === "put") {
          await resolveMembers(tx, organizationId, [target]);
          await tx.orgChatParticipant.upsert({ where: { chatId_memberId: key }, create: { organizationId, ...key }, update: {} });
        } else {
          await tx.orgChatParticipant.deleteMany({ where: key });
        }
        await tx.orgChat.update({ where: { id: chatId }, data: { updatedAt: new Date() } });
        await tx.orgAuditEvent.create({ data: { organizationId, actorId: viewer.id, targetId: chatId,
          action: method === "put" ? "CHAT_MEMBER_ADDED" : "CHAT_MEMBER_REMOVED", reason: peer.id } });
        const rows = await tx.orgChatParticipant.findMany({ where: { chatId, member: eligible() },
          select: { member: { select: { userId: true } } } });
        return { recipients: [...rows.map(row => row.member.userId), peer.userId], memberId: peer.id };
      });
      await invalidate([unreadKey(res.locals.viewer.organizationId, memberId)]);
      await publish(chatId, recipients, "chat:changed");
      res.status(204).end();
    });
  }

  router.get("/conversations/:id/messages", async (req, res) => {
    const viewer: Viewer = res.locals.viewer;
    const chatId = id.parse(req.params.id);
    const input = pageInput.extend({ q: searchTerm }).parse(req.query);
    const access = { chatId, memberId: viewer.memberId, organizationId: viewer.organizationId };
    const participant = await db.orgChatParticipant.findFirst({ where: access, select: { joinedAt: true } });
    if (!participant) throw new HttpError(404, "Conversation unavailable.");
    const where = { chatId, ...(input.q && { body: { contains: input.q, mode: "insensitive" as const } }), createdAt: { gte: participant.joinedAt }, chat: { participants: { some: { ...access, member: eligible() } } } };
    if (input.cursor && !await db.orgChatMessage.findFirst({ where: { ...where, id: input.cursor }, select: { id: true } })) {
      throw new HttpError(404, "Message unavailable.");
    }
    const rows = await db.orgChatMessage.findMany({ where, select: messageSelect, orderBy: newest, ...pageOptions(input) });
    res.json(page(rows.map(serialize), input.limit));
  });

  router.post("/conversations/:id/messages", async (req, res) => {
    const chatId = id.parse(req.params.id);
    const { body, clientId } = message.parse(req.body);
    const result = await write(res.locals.viewer, async (tx, viewer) => {
      const { organizationId, memberId: senderId } = viewer;
      await tx.$queryRaw`SELECT "id" FROM "OrgChat" WHERE "id" = ${chatId}::uuid AND "organizationId" = ${organizationId}::uuid FOR UPDATE`;
      const chat = await tx.orgChat.findFirst({
        where: { id: chatId, organizationId, participants: { some: { memberId: senderId } } },
        select: { official: true, directKey: true, participants: { where: { member: eligible() }, select: { memberId: true, member: { select: { userId: true } } } } }
      });
      if (!chat) throw new HttpError(404, "Conversation unavailable.");
      if (chat.official && viewer.role !== "ADMIN") throw new HttpError(403, "Only admins can post here.");
      const recipients = chat.participants.map(row => row.member.userId);
      if (chat.directKey) await checkDirect(tx, viewer.id, recipients.find(id => id !== viewer.id));
      const key = { chatId, senderId, clientId };
      const existing = await tx.orgChatMessage.findUnique({ where: { chatId_senderId_clientId: key }, select: messageFields });
      if (existing) {
        if (existing.body !== body) throw new HttpError(409, "Message ID already used.");
        return { row: existing, recipients: [], unreadKeys: [] };
      }
      const row = await tx.orgChatMessage.create({ data: { ...key, organizationId, body }, select: messageFields });
      await tx.orgChat.update({ where: { id: chatId }, data: { updatedAt: new Date() } });
      const unreadKeys = chat.participants.filter(p => p.memberId !== senderId).map(p => unreadKey(organizationId, p.memberId));
      return { row, recipients, unreadKeys };
    }, true);
    // The transaction already committed. A missed live notification must not turn a saved send into an error.
    if (result.recipients.length) {
      await invalidate(result.unreadKeys);
      try { await publish(chatId, result.recipients); }
      catch { console.error("Message saved but realtime notification failed."); }
    }
    // The authenticated sender is already known. Avoid two relation reads inside the transaction.
    res.status(result.recipients.length ? 201 : 200).json({ ...result.row, sender: { handle: res.locals.viewer.handle } });
  });

  router.get("/conversations/:id/activity", async (req, res) => {
    const viewer: Viewer = res.locals.viewer;
    const chatId = id.parse(req.params.id);
    const chat = await db.orgChat.findFirst({
      where: { id: chatId, organizationId: viewer.organizationId, participants: { some: { memberId: viewer.memberId } } },
      select: { participants: {
        where: { memberId: { not: viewer.memberId }, member: { ...eligible(), user: {
          ...eligible().user, blocks: { none: { blockedId: viewer.id } }, blockedBy: { none: { blockerId: viewer.id } }
        } } },
        select: { joinedAt: true, deliveredAt: true, readAt: true, typingUntil: true,
          member: { select: { user: { select: { handle: true, sessions: {
            where: { lastSeenAt: { gt: new Date(Date.now() - 70_000) }, expiresAt: { gt: new Date() } },
            select: { lastSeenAt: true }, take: 1
          } } } } }
        }
      } }
    });
    if (!chat) throw new HttpError(404, "Conversation unavailable.");
    res.json(chat.participants.map(({ member, typingUntil, ...row }) => ({
      ...row, handle: member.user.handle, online: !!member.user.sessions.length,
      typingMs: Math.max(0, (typingUntil?.getTime() ?? 0) - Date.now())
    })));
  });

  router.put("/conversations/:id/activity", async (req, res) => {
    const chatId = id.parse(req.params.id);
    const input = z.union([
      z.object({ typing: z.boolean() }).strict(),
      z.object({ messageId: id, read: z.boolean() }).strict()
    ]).parse(req.body);
    const recipients = await write(res.locals.viewer, async (tx, viewer) => {
      const where = { chatId, organizationId: viewer.organizationId, memberId: viewer.memberId };
      const self = await tx.orgChatParticipant.findFirst({ where, select: { joinedAt: true, chat: { select: { official: true, directKey: true } } } });
      if (!self) throw new HttpError(404, "Conversation unavailable.");
      const peers = await tx.orgChatParticipant.findMany({
        where: { chatId, memberId: { not: viewer.memberId }, member: eligible() },
        select: { member: { select: { userId: true } } }
      });
      const users = peers.map(peer => peer.member.userId);
      if ("typing" in input) {
        if (self.chat.official && viewer.role !== "ADMIN") throw new HttpError(403, "Administrator permission required.");
        if (self.chat.directKey) await checkDirect(tx, viewer.id, users[0]);
        await tx.orgChatParticipant.updateMany({ where, data: { typingUntil: input.typing ? new Date(Date.now() + 5000) : null } });
      } else {
        const row = await tx.orgChatMessage.findFirst({
          where: { chatId, id: input.messageId, createdAt: { gte: self.joinedAt }, senderId: { not: viewer.memberId } },
          select: { createdAt: true }
        });
        if (!row) throw new HttpError(404, "Message unavailable.");
        const at = row.createdAt;
        const delivered = await tx.orgChatParticipant.updateMany({
          where: { ...where, OR: [{ deliveredAt: null }, { deliveredAt: { lt: at } }] }, data: { deliveredAt: at }
        });
        const read = input.read && await tx.orgChatParticipant.updateMany({
          where: { ...where, OR: [{ readAt: null }, { readAt: { lt: at } }] }, data: { readAt: at }
        });
        if (!delivered.count && (!read || !read.count)) return [];
      }
      return users;
    }, true);
    if ("read" in input && input.read) {
      const { organizationId, memberId }: Viewer = res.locals.viewer;
      await invalidate([unreadKey(organizationId, memberId)]);
    }
    if (recipients.length) await publish(chatId, recipients, "chat:activity");
    res.status(204).end();
  });

  router.get("/me/blocks", async (req, res) => {
    const viewer: Viewer = res.locals.viewer;
    res.json(await db.block.findMany({ where: { blockerId: viewer.id,
      blocked: { organizations: { some: { organizationId: viewer.organizationId } } } },
      select: { blocked: { select: { handle: true } } } }));
  });
  for (const method of ["put", "delete"] as const) {
    router[method]("/me/blocks/:handle", async (req, res) => {
      const target = handle.parse(req.params.handle);
      await write(res.locals.viewer, async (tx, viewer) => {
        const [peer] = await resolveMembers(tx, viewer.organizationId, [target]);
        if (peer.userId === viewer.id) throw new HttpError(404, "Member unavailable.");
        const key = { blockerId: viewer.id, blockedId: peer.userId };
        if (method === "put") await tx.block.upsert({ where: { blockerId_blockedId: key }, create: key, update: {} });
        else await tx.block.deleteMany({ where: key });
      });
      res.status(204).end();
    });
  }
  return router;
}
