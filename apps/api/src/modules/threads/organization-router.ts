import { sharedStore } from "../../shared-rate";
import { cacheReady, cached, cacheSeconds, invalidate, postsKey } from "../../read-cache";
import { Prisma, type PrismaClient } from "@prisma/client";
import { raw, Router, type Request } from "express";
import { rateLimit } from "express-rate-limit";
import { z } from "zod";
import { id, newest, page, pageInput, pageOptions, searchTerm } from "../../pagination";
import { HttpError, sessionAccess } from "../../session";
import { attachmentLifetime, maximumAttachmentBytes, validateAttachment } from "../attachments/validation";
import { lockOrganization, requireOrganizationMember } from "../organizations/router";
const author = { handle: true, profile: { select: { displayName: true } } };

const owner = { id: true, user: { select: author } } satisfies Prisma.OrgMembershipSelect;
const attachment = { id: true, name: true, altText: true, mediaType: true, byteLength: true } satisfies Prisma.OrgAttachmentSelect;
const fileIds = z.array(id).max(4).refine(values => new Set(values).size === values.length);
const descriptions = z.array(z.object({
  id, altText: z.union([z.literal(""), z.string().trim().min(1).max(300).refine(text => !text.includes("\u0000"))])
}).strict()).max(4).refine(rows => new Set(rows.map(row => row.id)).size === rows.length).default([]);
const postFields = { title: z.string().trim().min(3).max(150), body: z.string().trim().min(1).max(12_000) };
const reactionInput = z.object({ kind: z.enum(["LIKE", "SUPPORT", "CELEBRATE"]) }).strict();
const reasonInput = z.object({ reason: z.string().trim().min(8).max(500) }).strict();
const base = "/orgs/:orgId";
const stagedSince = () => new Date(Date.now() - attachmentLifetime);

function postSelect(memberId: string) {
  return {
    id: true, pinned: true, title: true, body: true, createdAt: true, updatedAt: true, author: { select: owner },
    attachments: { where: { mediaType: "image/webp" }, select: attachment, orderBy: [{ createdAt: "asc" }, { id: "asc" }] },
    reactions: { where: { memberId }, select: { kind: true }, take: 1 },
    _count: { select: { reactions: true } }
  } satisfies Prisma.OrgPostSelect;
}

function serialize<T extends { reactions: { kind: string }[] }>({ reactions, ...row }: T) {
  return { ...row, reaction: reactions[0]?.kind ?? null };
}

export function createOrganizationPostsRouter(db: PrismaClient, origin: string, notify: () => Promise<void>) {
  const router = Router();
  const sessions = sessionAccess(db, origin);
  const limitUploads = rateLimit({ store: sharedStore(db, "upload"),
    windowMs: 60_000, limit: 12, standardHeaders: "draft-8", legacyHeaders: false,
    handler: (_req, _res, next) => next(new HttpError(429, "Too many uploads. Try again shortly."))
  });
  async function context(req: Request, admin = false) {
    const user = await sessions.require(req);
    const organizationId = id.parse(req.params.orgId);
    return { user, organizationId, member: await requireOrganizationMember(db, organizationId, user.id, admin) };
  }
  async function write<T>(req: Request, action: (
    tx: Prisma.TransactionClient, scope: Awaited<ReturnType<typeof context>>
  ) => Promise<T>, admin = true) {
    const scope = await context(req, admin);
    const result = await db.$transaction(async tx => {
      await lockOrganization(tx, scope.organizationId);
      const member = await requireOrganizationMember(tx, scope.organizationId, scope.user.id, admin);
      return action(tx, { ...scope, member });
    });
    await invalidate([postsKey(scope.organizationId)]);
    return result;
  }
  async function getPost(tx: Prisma.TransactionClient, organizationId: string, postId: string) {
    const row = await tx.orgPost.findUnique({ where: { organizationId_id: { organizationId, id: postId }, announcement: true }, select: { id: true, authorId: true, pinned: true } });
    if (!row) throw new HttpError(404, "Post unavailable.");
    return row;
  }
  async function claim(tx: Prisma.TransactionClient, organizationId: string, memberId: string, postId: string, ids: string[]) {
    if (!ids.length) return;
    const linked = await tx.orgAttachment.updateMany({
      where: { mediaType: "image/webp", id: { in: ids }, organizationId, uploaderId: memberId, postId: null, createdAt: { gt: stagedSince() } },
      data: { postId }
    });
    if (linked.count !== ids.length) throw new HttpError(400, "One or more attachments are unavailable.");
  }

  async function describeImages(tx: Prisma.TransactionClient, organizationId: string, postId: string, rows: z.infer<typeof descriptions>) {
    for (const { id, altText } of rows) {
      const result = await tx.orgAttachment.updateMany({
        where: { id, organizationId, postId, mediaType: "image/webp" }, data: { altText }
      });
      if (!result.count) throw new HttpError(400, "Image unavailable for this announcement.");
    }
  }

  router.get(base + "/posts", async (req, res) => {
    const { organizationId, memberId } = await sessions.require(req);
    if (id.parse(req.params.orgId) !== organizationId) throw new HttpError(404, "Organization unavailable.");
    const input = pageInput.extend({ q: searchTerm }).parse(req.query);
    if (!input.cursor && !input.q && input.limit === 20 && cacheReady()) {
      // Share the announcement page across members, never their own reactions.
      const feed = await cached(postsKey(organizationId), cacheSeconds.posts, async () => {
        const rows = await db.orgPost.findMany({
          where: { organizationId, announcement: true },
          select: { ...postSelect(memberId), reactions: false },
          orderBy: [{ pinned: "desc" }, ...newest], ...pageOptions(input)
        });
        return page(rows, input.limit);
      });
      const ids = feed.items.filter(row => row._count.reactions).map(row => row.id);
      const reactions = ids.length ? await db.orgReaction.findMany({
        where: { organizationId, memberId, postId: { in: ids } }, select: { postId: true, kind: true }
      }) : [];
      const mine = new Map(reactions.map(row => [row.postId, row.kind]));
      res.json({ ...feed, items: feed.items.map(row => ({ ...row, reaction: mine.get(row.id) ?? null })) });
      return;
    }
    const term = { contains: input.q, mode: "insensitive" as const };
    if (input.cursor) await getPost(db, organizationId, input.cursor);
    const rows = await db.orgPost.findMany({
      where: { organizationId, announcement: true, ...(input.q && { OR: [{ title: term }, { body: term }] }) },
      select: postSelect(memberId), orderBy: [{ pinned: "desc" }, ...newest], ...pageOptions(input)
    });
    res.json(page(rows.map(serialize), input.limit));
  });
  router.post(base + "/posts", async (req, res) => {
    const { attachments, imageDescriptions, ...values } = z.object({
      ...postFields, pinned: z.boolean().default(false), attachments: fileIds.default([]), imageDescriptions: descriptions
    }).strict().parse(req.body);
    const row = await write(req, async (tx, { organizationId, member }) => {
      const post = await tx.orgPost.create({ data: { ...values, organizationId, authorId: member.id, announcement: true }, select: { id: true } });
      await claim(tx, organizationId, member.id, post.id, attachments);
      await describeImages(tx, organizationId, post.id, imageDescriptions);
      await tx.orgNotice.create({ data: { organizationId, postId: post.id, kind: "ANNOUNCEMENT" } });
      return tx.orgPost.findUniqueOrThrow({ where: { id: post.id }, select: postSelect(member.id) });
    });
    await notify();
    res.status(201).json(serialize(row));
  });
  router.get(base + "/posts/:postId", async (req, res) => {
    const { organizationId, member } = await context(req);
    const row = await db.orgPost.findUnique({
      where: { organizationId_id: { organizationId, id: id.parse(req.params.postId) }, announcement: true }, select: postSelect(member.id)
    });
    if (!row) throw new HttpError(404, "Post unavailable.");
    res.json(serialize(row));
  });
  router.patch(base + "/posts/:postId", async (req, res) => {
    const postId = id.parse(req.params.postId);
    const { attachments, removeAttachments, imageDescriptions, ...values } = z.object({
      pinned: z.boolean().optional(), title: postFields.title.optional(), body: postFields.body.optional(),
      attachments: fileIds.default([]), removeAttachments: fileIds.default([]), imageDescriptions: descriptions
    }).strict().parse(req.body);
    const row = await write(req, async (tx, { organizationId, member, user }) => {
      const existing = await getPost(tx, organizationId, postId);
      if (values.pinned !== undefined && existing.pinned !== values.pinned) await tx.orgAuditEvent.create({ data: {
        organizationId, actorId: user.id, targetId: postId, action: values.pinned ? "POST_PINNED" : "POST_UNPINNED"
      } });
      const removed = await tx.orgAttachment.deleteMany({ where: { organizationId, postId, id: { in: removeAttachments } } });
      if (removed.count !== removeAttachments.length) throw new HttpError(400, "One or more attachments are unavailable.");
      await claim(tx, organizationId, member.id, postId, attachments);
      await describeImages(tx, organizationId, postId, imageDescriptions);
      if (await tx.orgAttachment.count({ where: { organizationId, postId } }) > 4) throw new HttpError(400, "A post can include up to four attachments.");
      return tx.orgPost.update({
        where: { organizationId_id: { organizationId, id: postId } },
        data: { ...values, updatedAt: new Date() }, select: postSelect(member.id)
      });
    });
    res.json(serialize(row));
  });
  router.delete(base + "/posts/:postId", async (req, res) => {
    const postId = id.parse(req.params.postId);
    await write(req, async (tx, { organizationId, member, user }) => {
      const post = await getPost(tx, organizationId, postId);
      const reason = post.authorId === member.id ? null : reasonInput.parse(req.body).reason;
      await tx.orgAuditEvent.create({ data: { organizationId, actorId: user.id, targetId: postId, reason, action: "POST_REMOVED" } });
      await tx.orgPost.delete({ where: { id: postId } });
    });
    res.status(204).end();
  });
  for (const method of ["put", "delete"] as const) {
    router[method](base + "/posts/:postId/reaction", async (req, res) => {
      const postId = id.parse(req.params.postId);
      const reaction = method === "put" ? reactionInput.parse(req.body) : undefined;
      await write(req, async (tx, { organizationId, member }) => {
        await getPost(tx, organizationId, postId);
        const key = { memberId: member.id, postId };
        if (!reaction) await tx.orgReaction.deleteMany({ where: { organizationId, ...key } });
        else await tx.orgReaction.upsert({
          where: { memberId_postId: key }, create: { organizationId, ...key, ...reaction }, update: reaction
        });
      }, false);
      res.status(204).end();
    });
  }

  router.post(base + "/attachments", limitUploads, async (req, _res, next) => { await context(req, true); next(); },
    raw({ type: "application/octet-stream", limit: maximumAttachmentBytes, inflate: false }), async (req, res) => {
      if (!req.is("application/octet-stream")) throw new HttpError(415, "Upload the file as application/octet-stream.");
      const file = await validateAttachment(req.get("X-Filename"), req.body);
      const result = await write(req, async (tx, { organizationId, member }) => {
        const staging = { organizationId, uploaderId: member.id, postId: null };
        await tx.orgAttachment.deleteMany({ where: { ...staging, createdAt: { lte: stagedSince() } } });
        if (await tx.orgAttachment.count({ where: staging }) >= 8) throw new HttpError(429, "Attach or discard earlier uploads first.");
        return tx.orgAttachment.create({
          data: { organizationId, uploaderId: member.id, name: file.name, mediaType: file.mediaType,
            data: new Uint8Array(file.data), byteLength: file.data.length }, select: attachment
        });
      });
      res.status(201).json(result);
    });
  router.get(base + "/attachments/:attachmentId", async (req, res) => {
    const { organizationId, member } = await context(req);
    const row = await db.orgAttachment.findFirst({
      where: { id: id.parse(req.params.attachmentId), organizationId, mediaType: "image/webp", OR: [
        { post: { announcement: true } }, ...(member.role === "ADMIN" ? [{ postId: null, uploaderId: member.id, createdAt: { gt: stagedSince() } }] : [])
      ] }, select: { name: true, data: true }
    });
    if (!row) throw new HttpError(404, "Attachment unavailable.");
    res.type("image/webp").send(Buffer.from(row.data));
  });
  router.delete(base + "/attachments/:attachmentId", async (req, res) => {
    const attachmentId = id.parse(req.params.attachmentId);
    await write(req, async (tx, { organizationId, member }) => {
      const result = await tx.orgAttachment.deleteMany({ where: { id: attachmentId, organizationId, uploaderId: member.id, postId: null } });
      if (!result.count) throw new HttpError(404, "Staged attachment unavailable.");
    });
    res.status(204).end();
  });
  return router;
}
