import { Prisma, type PrismaClient } from "@prisma/client";
import { Router } from "express";
import { rateLimit } from "express-rate-limit";
import sharp from "sharp";
import { z } from "zod";
import { id, newest, page, pageInput, pageOptions } from "../../pagination";
import { HttpError, sessionAccess } from "../../session";

export const author = { handle: true, profile: { select: { displayName: true } } } satisfies Prisma.UserSelect;
export const threadSummary = {
  id: true, title: true, body: true, createdAt: true, author: { select: author },
  group: { select: { id: true, name: true } }, area: { select: { label: true } },
  images: { select: { id: true } },
  _count: { select: { replies: { where: { hidden: false } }, reactions: true } }
} satisfies Prisma.ThreadSelect;
export const visibleGroup = (userId?: string): Prisma.CommunityWhereInput => ({
  hidden: false, OR: [{ visibility: "PUBLIC" }, ...(userId ? [{ memberships: { some: { userId } } }] : [])]
});
export const visibleThread = (userId?: string): Prisma.ThreadWhereInput => ({
  hidden: false, OR: [{ groupId: null }, { group: visibleGroup(userId) }]
});

const threadFields = { title: z.string().trim().min(3).max(150), body: z.string().trim().min(1).max(12_000) };
const imageIds = z.array(id).max(4).refine(values => new Set(values).size === values.length);
const replyInput = z.object({ body: z.string().trim().min(1).max(4000) });

export function createThreadsRouter(db: PrismaClient, origin: string) {
  const router = Router();
  const sessions = sessionAccess(db, origin);
  const limitUploads = rateLimit({ windowMs: 60_000, limit: 10, message: { error: "Too many uploads." } });
  async function membership(groupId: string | null, userId: string) {
    return groupId ? db.membership.findFirst({ where: { groupId, userId, group: { hidden: false } } }) : null;
  }
  async function canPost(groupId: string | null, userId: string) {
    if (groupId && !await membership(groupId, userId)) throw new HttpError(403, "Join the group to contribute.");
  }
  async function getThread(threadId: string, userId?: string) {
    const thread = await db.thread.findFirst({ where: { id: threadId, ...visibleThread(userId) } });
    if (!thread) throw new HttpError(404, "Thread unavailable.");
    return thread;
  }
  async function getReply(replyId: string, userId: string) {
    const reply = await db.reply.findFirst({
      where: { id: replyId, hidden: false, thread: visibleThread(userId) }, include: { thread: { select: { groupId: true } } }
    });
    if (!reply) throw new HttpError(404, "Reply unavailable.");
    return reply;
  }
  async function claim(tx: Prisma.TransactionClient, ids: string[], userId: string, threadId: string) {
    if (!ids.length) return;
    const result = await tx.threadImage.updateMany({
      where: { id: { in: ids }, ownerId: userId, threadId: null }, data: { threadId }
    });
    if (result.count !== ids.length) throw new HttpError(400, "An image is unavailable.");
  }
  router.get(["/threads", "/groups/:groupId/threads"], async (req, res) => {
    const viewer = await sessions.read(req);
    const groupId = req.params.groupId ? id.parse(req.params.groupId) : null;
    if (groupId && !await db.community.findFirst({ where: { id: groupId, ...visibleGroup(viewer?.id) } })) {
      throw new HttpError(404, "Group unavailable.");
    }
    const input = pageInput.parse(req.query);
    res.json(page(await db.thread.findMany({ where: { groupId, ...visibleThread(viewer?.id) },
      select: threadSummary, orderBy: newest, ...pageOptions(input) }), input.limit));
  });
  router.get("/search/threads", async (req, res) => {
    const viewer = await sessions.read(req);
    const { q, limit, cursor } = pageInput.extend({ q: z.string().trim().min(1).max(100) }).parse(req.query);
    const ids = await db.$queryRaw<{ id: string }[]>(Prisma.sql`
      SELECT t."id" FROM "Thread" t LEFT JOIN "Community" g ON t."groupId" = g."id"
      WHERE NOT t."hidden" AND (t."groupId" IS NULL OR (
        NOT g."hidden" AND (g."visibility" = 'PUBLIC' OR EXISTS (
          SELECT 1 FROM "Membership" m WHERE m."groupId" = g."id" AND m."userId" = ${viewer?.id ?? null}::uuid
        ))
      )) AND to_tsvector('simple', t."title" || ' ' || t."body") @@ websearch_to_tsquery('simple', ${q})
      ${cursor ? Prisma.sql`AND (t."createdAt", t."id") <
        (SELECT "createdAt", "id" FROM "Thread" WHERE "id" = ${cursor}::uuid)` : Prisma.empty}
      ORDER BY t."createdAt" DESC, t."id" DESC LIMIT ${limit + 1}
    `);
    const rows = await db.thread.findMany({ where: { ...visibleThread(viewer?.id), id: { in: ids.map(row => row.id) } },
      select: threadSummary, orderBy: newest });
    res.json(page(rows, limit));
  });
  router.post(["/threads", "/groups/:groupId/threads"], async (req, res) => {
    const viewer = await sessions.require(req);
    const groupId = req.params.groupId ? id.parse(req.params.groupId) : null;
    await canPost(groupId, viewer.id);
    const { images, ...input } = z.object({ ...threadFields, images: imageIds.default([]) }).strict().parse(req.body);
    const row = await db.$transaction(async tx => {
      const thread = await tx.thread.create({ data: { ...input, groupId, authorId: viewer.id } });
      await claim(tx, images, viewer.id, thread.id);
      return tx.thread.findUniqueOrThrow({ where: { id: thread.id }, select: threadSummary });
    });
    res.status(201).json(row);
  });
  router.get("/threads/:threadId", async (req, res) => {
    const viewer = await sessions.read(req);
    const threadId = id.parse(req.params.threadId);
    const thread = await db.thread.findFirst({
      where: { id: threadId, ...visibleThread(viewer?.id) }, select: threadSummary
    });
    if (!thread) throw new HttpError(404, "Thread unavailable.");
    const reaction = viewer ? await db.reaction.findUnique({ where: { userId_threadId: { userId: viewer.id, threadId } } }) : null;
    res.json({ ...thread, reaction: reaction?.kind ?? null });
  });
  router.patch("/threads/:threadId", async (req, res) => {
    const viewer = await sessions.require(req);
    const thread = await getThread(id.parse(req.params.threadId), viewer.id);
    if (thread.authorId !== viewer.id) throw new HttpError(403, "Only the author can edit this thread.");
    await canPost(thread.groupId, viewer.id);
    const { images, removeImages, ...input } = z.object({
      ...threadFields, images: imageIds.default([]), removeImages: imageIds.default([])
    }).strict().parse(req.body);
    res.json(await db.$transaction(async tx => {
      await tx.thread.update({ where: { id: thread.id }, data: input });
      await tx.threadImage.deleteMany({ where: { threadId: thread.id, id: { in: removeImages } } });
      await claim(tx, images, viewer.id, thread.id);
      if (await tx.threadImage.count({ where: { threadId: thread.id } }) > 4) throw new HttpError(400, "Up to four images are allowed.");
      return tx.thread.findUniqueOrThrow({ where: { id: thread.id }, select: threadSummary });
    }));
  });
  router.delete("/threads/:threadId", async (req, res) => {
    const viewer = await sessions.require(req);
    const thread = await getThread(id.parse(req.params.threadId), viewer.id);
    if (thread.authorId === viewer.id) await db.thread.deleteMany({ where: { id: thread.id, authorId: viewer.id } });
    else {
      const member = await membership(thread.groupId, viewer.id);
      if (!member || member.role === "MEMBER") throw new HttpError(403, "You cannot remove this thread.");
      await db.thread.update({ where: { id: thread.id }, data: { hidden: true } });
    }
    res.status(204).end();
  });
  router.get("/threads/:threadId/replies", async (req, res) => {
    const viewer = await sessions.read(req);
    const thread = await getThread(id.parse(req.params.threadId), viewer?.id);
    const input = pageInput.parse(req.query);
    const rows = await db.reply.findMany({ where: { threadId: thread.id, hidden: false, thread: visibleThread(viewer?.id) },
      select: { id: true, body: true, createdAt: true, author: { select: author }, _count: { select: { reactions: true } },
        reactions: { where: { userId: viewer?.id ?? "00000000-0000-0000-0000-000000000000" }, select: { kind: true } } },
      orderBy: newest, ...pageOptions(input) });
    res.json(page(rows.map(({ reactions, ...row }) => ({ ...row, reaction: reactions[0]?.kind ?? null })), input.limit));
  });
  router.post("/threads/:threadId/replies", async (req, res) => {
    const viewer = await sessions.require(req);
    const thread = await getThread(id.parse(req.params.threadId), viewer.id);
    await canPost(thread.groupId, viewer.id);
    res.status(201).json(await db.reply.create({ data: { ...replyInput.parse(req.body), threadId: thread.id, authorId: viewer.id }, select: { id: true } }));
  });
  router.patch("/replies/:replyId", async (req, res) => {
    const viewer = await sessions.require(req);
    const reply = await getReply(id.parse(req.params.replyId), viewer.id);
    if (reply.authorId !== viewer.id) throw new HttpError(403, "Only the author can edit this reply.");
    await canPost(reply.thread.groupId, viewer.id);
    await db.reply.update({ where: { id: reply.id }, data: replyInput.parse(req.body) });
    res.status(204).end();
  });
  router.delete("/replies/:replyId", async (req, res) => {
    const viewer = await sessions.require(req);
    const reply = await getReply(id.parse(req.params.replyId), viewer.id);
    if (reply.authorId === viewer.id) await db.reply.deleteMany({ where: { id: reply.id, authorId: viewer.id } });
    else {
      const member = await membership(reply.thread.groupId, viewer.id);
      if (!member || member.role === "MEMBER") throw new HttpError(403, "You cannot remove this reply.");
      await db.reply.update({ where: { id: reply.id }, data: { hidden: true } });
    }
    res.status(204).end();
  });
  for (const method of ["put", "delete"] as const) {
    router[method](["/threads/:threadId/reaction", "/replies/:replyId/reaction"], async (req, res) => {
      const viewer = await sessions.require(req);
      const thread = req.params.threadId ? await getThread(id.parse(req.params.threadId), viewer.id) : null;
      const reply = req.params.replyId ? await getReply(id.parse(req.params.replyId), viewer.id) : null;
      const target = thread ? { threadId: thread.id } : { replyId: reply!.id };
      if (method === "delete") await db.reaction.deleteMany({ where: { ...target, userId: viewer.id } });
      else {
        await canPost(thread?.groupId ?? reply?.thread.groupId ?? null, viewer.id);
        const { kind } = z.object({ kind: z.enum(["LIKE", "SUPPORT", "CELEBRATE"]) }).parse(req.body);
        const where = thread ? { userId_threadId: { userId: viewer.id, threadId: thread.id } }
          : { userId_replyId: { userId: viewer.id, replyId: reply!.id } };
        await db.reaction.upsert({ where, create: { ...target, userId: viewer.id, kind }, update: { kind } });
      }
      res.status(204).end();
    });
  }
  router.post("/media", limitUploads, async (req, res) => {
    const viewer = await sessions.require(req);
    const { content } = z.object({ content: z.base64().max(1_000_000) }).parse(req.body);
    let encoded: Buffer;
    try {
      const image = sharp(Buffer.from(content, "base64"), { limitInputPixels: 20_000_000 });
      if (!["jpeg", "png", "webp"].includes((await image.metadata()).format ?? "")) throw new Error("Invalid format");
      encoded = await image.autoOrient().resize({ width: 1440, height: 1440, fit: "inside", withoutEnlargement: true }).webp({ quality: 78 }).toBuffer();
    } catch {
      throw new HttpError(400, "Choose a valid JPEG, PNG or WebP image.");
    }
    await db.threadImage.deleteMany({ where: { ownerId: viewer.id, threadId: null, createdAt: { lt: new Date(Date.now() - 3_600_000) } } });
    if (await db.threadImage.count({ where: { ownerId: viewer.id, threadId: null } }) >= 12) throw new HttpError(429, "Attach or remove existing uploads first.");
    res.status(201).json(await db.threadImage.create({
      data: { ownerId: viewer.id, data: new Uint8Array(encoded) }, select: { id: true }
    }));
  });
  router.get("/media/:imageId", async (req, res) => {
    const viewer = await sessions.read(req);
    const image = await db.threadImage.findFirst({ where: { id: id.parse(req.params.imageId), OR: [
      { thread: visibleThread(viewer?.id) }, ...(viewer ? [{ ownerId: viewer.id, threadId: null }] : [])
    ] }, select: { data: true } });
    if (!image) throw new HttpError(404, "Image unavailable.");
    res.type("image/webp").send(Buffer.from(image.data));
  });
  router.delete("/media/:imageId", async (req, res) => {
    const viewer = await sessions.require(req);
    const result = await db.threadImage.deleteMany({ where: { id: id.parse(req.params.imageId), ownerId: viewer.id, threadId: null } });
    if (!result.count) throw new HttpError(404, "Image unavailable.");
    res.status(204).end();
  });
  return router;
}
