import { Prisma, type PrismaClient } from "@prisma/client";
import { Router, type Request } from "express";
import { z } from "zod";
import { id, newest, page, pageInput, pageOptions } from "../../pagination";
import { HttpError, sessionAccess } from "../../session";
import { author } from "../threads/router";

export function createAdminRouter(db: PrismaClient, origin: string) {
  const router = Router();
  const sessions = sessionAccess(db, origin);
  const reason = z.string().trim().min(8).max(1000);
  async function admin(req: Request) {
    const user = await sessions.require(req);
    if (user.role !== "ADMIN") throw new HttpError(403, "Administrator permission is required.");
    return user;
  }
  function audit(tx: Prisma.TransactionClient, actorId: string, targetId: string, action: string, rationale: string) {
    return tx.auditEntry.create({ data: { actorId, targetId, action, reason: rationale }, select: { id: true } });
  }
  router.get("/me/warnings", async (req, res) => {
    const viewer = await sessions.require(req);
    res.json(await db.moderationAction.findMany({
      where: { target: "USER", targetId: viewer.id, action: "WARN" },
      select: { id: true, reason: true, createdAt: true }, orderBy: newest, take: 30
    }));
  });
  router.use("/admin", async (req, _res, next) => { await admin(req); next(); });
  router.get("/admin/stats", async (_req, res) => {
    const since = new Date(Date.now() - 7 * 86_400_000);
    const [accounts, verified, threads, groups, openReports, postsThisWeek, messagesThisWeek] = await Promise.all([
      db.user.count(), db.user.count({ where: { emailVerifiedAt: { not: null } } }),
      db.thread.count({ where: { hidden: false } }), db.community.count({ where: { hidden: false } }),
      db.report.count({ where: { status: "OPEN" } }), db.thread.count({ where: { createdAt: { gte: since } } }),
      db.message.count({ where: { createdAt: { gte: since } } })
    ]);
    res.json({ accounts, verified, threads, groups, openReports, postsThisWeek, messagesThisWeek });
  });
  router.get("/admin/users", async (req, res) => {
    const input = pageInput.extend({ q: z.string().trim().max(100).optional() }).parse(req.query);
    res.json(page(await db.user.findMany({
      where: input.q ? { OR: [{ handle: { contains: input.q, mode: "insensitive" } },
        { email: { contains: input.q, mode: "insensitive" } }] } : {},
      select: { id: true, handle: true, email: true, role: true, status: true, suspensionEnds: true, createdAt: true },
      orderBy: newest, ...pageOptions(input)
    }), input.limit));
  });
  router.get("/admin/threads", async (req, res) => {
    const input = pageInput.parse(req.query);
    res.json(page(await db.thread.findMany({
      select: { id: true, title: true, hidden: true, createdAt: true, author: { select: author } },
      orderBy: newest, ...pageOptions(input)
    }), input.limit));
  });
  router.get("/admin/groups", async (req, res) => {
    const input = pageInput.parse(req.query);
    res.json(page(await db.community.findMany({
      select: { id: true, name: true, visibility: true, hidden: true, createdAt: true }, orderBy: newest, ...pageOptions(input)
    }), input.limit));
  });
  router.get("/admin/reports", async (req, res) => {
    const input = pageInput.extend({ status: z.enum(["OPEN", "RESOLVED", "DISMISSED"]).optional() }).parse(req.query);
    res.json(page(await db.report.findMany({ where: { status: input.status }, orderBy: newest, ...pageOptions(input) }), input.limit));
  });
  router.get("/admin/reports/:id", async (req, res) => {
    const record = await db.report.findUnique({ where: { id: id.parse(req.params.id) } });
    if (!record) throw new HttpError(404, "Report unavailable.");
    res.json(record);
  });
  router.patch("/admin/reports/:id", async (req, res) => {
    const actor = await admin(req);
    const reportId = id.parse(req.params.id);
    const input = z.object({ status: z.enum(["OPEN", "RESOLVED", "DISMISSED"]), reason }).parse(req.body);
    res.json(await db.$transaction(async tx => {
      const record = await tx.report.update({ where: { id: reportId }, data: { status: input.status } });
      await audit(tx, actor.id, reportId, "REPORT_" + input.status, input.reason);
      return record;
    }));
  });
  router.get("/admin/reports/:id/message-evidence", async (req, res) => {
    const actor = await admin(req);
    const reportId = id.parse(req.params.id);
    const result = await db.$transaction(async tx => {
      const evidence = await tx.messageEvidence.findFirst({
        where: { reportId, expiresAt: { gt: new Date() }, report: { target: "MESSAGE" } },
        select: { body: true, sentAt: true, expiresAt: true }
      });
      if (!evidence) throw new HttpError(404, "Reported message evidence is unavailable.");
      await audit(tx, actor.id, reportId, "MESSAGE_EVIDENCE_VIEWED", "Opened evidence attached to a participant report.");
      return evidence;
    });
    res.json(result);
  });
  router.post("/admin/moderation-actions", async (req, res) => {
    const actor = await admin(req);
    const input = z.object({
      target: z.enum(["USER", "THREAD", "REPLY", "GROUP"]), targetId: id, reason,
      action: z.enum(["WARN", "SUSPEND", "BAN", "RESTORE", "HIDE", "UNHIDE"]),
      days: z.number().int().min(1).max(365).optional()
    }).strict().parse(req.body);
    const { target, targetId, action } = input;
    await db.$transaction(async tx => {
      if (target === "USER") {
        if (!["WARN", "SUSPEND", "BAN", "RESTORE"].includes(action)) throw new HttpError(400, "Choose a user action.");
        if (action === "SUSPEND" && !input.days) throw new HttpError(400, "Choose a suspension duration.");
        const user = await tx.user.findUnique({ where: { id: targetId }, select: { role: true } });
        if (!user) throw new HttpError(404, "User unavailable.");
        if (user.role === "ADMIN") throw new HttpError(403, "Administrator accounts are managed operationally.");
        if (action !== "WARN") {
          const status = action === "SUSPEND" ? "SUSPENDED" : action === "BAN" ? "BANNED" : "ACTIVE";
          const changed = await tx.user.updateMany({ where: { id: targetId, role: "MEMBER" }, data: {
            status, suspensionEnds: status === "SUSPENDED" ? new Date(Date.now() + input.days! * 86_400_000) : null
          } });
          if (!changed.count) throw new HttpError(409, "This account changed.");
          if (status !== "ACTIVE") await tx.session.deleteMany({ where: { userId: targetId } });
        }
      } else {
        if (!["HIDE", "UNHIDE"].includes(action)) throw new HttpError(400, "Choose a content action.");
        const where = { id: targetId };
        const data = { hidden: action === "HIDE" };
        if (target === "THREAD") await tx.thread.update({ where, data });
        else if (target === "REPLY") await tx.reply.update({ where, data });
        else await tx.community.update({ where, data });
      }
      await tx.moderationAction.create({ data: { actorId: actor.id, targetId, target, action, reason: input.reason } });
      await audit(tx, actor.id, targetId, target + "_" + action, input.reason);
    });
    res.status(204).end();
  });
  router.get("/admin/audit-log", async (req, res) => {
    const input = pageInput.parse(req.query);
    res.json(page(await db.auditEntry.findMany({ orderBy: newest, ...pageOptions(input) }), input.limit));
  });
  router.get("/admin/data-requests", async (req, res) => {
    const input = pageInput.parse(req.query);
    res.json(page(await db.dataRequest.findMany({ orderBy: newest, ...pageOptions(input),
      select: { id: true, kind: true, details: true, status: true, createdAt: true, user: { select: { email: true, handle: true } } }
    }), input.limit));
  });
  router.patch("/admin/data-requests/:id", async (req, res) => {
    const actor = await admin(req);
    const targetId = id.parse(req.params.id);
    const input = z.object({ status: z.enum(["PENDING", "IN_PROGRESS", "FULFILLED", "DECLINED"]), reason }).parse(req.body);
    await db.$transaction(async tx => {
      await tx.dataRequest.update({ where: { id: targetId }, data: { status: input.status } });
      await audit(tx, actor.id, targetId, "DATA_REQUEST_" + input.status, input.reason);
    });
    res.status(204).end();
  });
  return router;
}
