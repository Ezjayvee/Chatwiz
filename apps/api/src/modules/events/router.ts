import type { Prisma, PrismaClient } from "@prisma/client";
import { Router, type Request } from "express";
import { z } from "zod";
import { id, pageInput, page, pageOptions, newest, searchTerm } from "../../pagination";
import { activeAccount, sessionAccess, HttpError } from "../../session";
import { lockOrganization, requireOrganizationMember } from "../organizations/router";

const fields = z.object({
  title: z.string().trim().min(1).max(150),
  description: z.string().trim().min(1).max(4000),
  startsAt: z.iso.datetime({ offset: true }).transform(value => new Date(value))
    .refine(date => date.getTime() > Date.now(), "Choose a future date and time."),
  venue: z.string().trim().min(1).max(240),
  venueLat: z.number().min(-90).max(90).nullable().optional(),
  venueLng: z.number().min(-180).max(180).nullable().optional()
}).strict();
const completePoint = (data: { venueLat?: number | null; venueLng?: number | null }) =>
  typeof data.venueLat === typeof data.venueLng && (data.venueLat === null) === (data.venueLng === null);
const createEvent = fields.refine(completePoint, "Provide both venue coordinates.");
const editEvent = fields.partial().refine(data => Object.keys(data).length > 0)
  .refine(completePoint, "Provide both venue coordinates.");
const list = pageInput.extend({
  period: z.enum(["upcoming", "past"]).default("upcoming"),
  month: z.string().regex(/^\d{4}-(0[1-9]|1[0-2])$/).optional(),
  q: searchTerm
});
const select = (memberId: string) => ({
  id: true, title: true, description: true, venue: true, venueLat: true, venueLng: true, startsAt: true, cancelledAt: true, updatedAt: true,
  rsvps: { where: { memberId }, select: { answer: true } }
});
function periodFilter(input: z.infer<typeof list>) {
  if (!input.month) return input.period === "past" ? { lt: new Date() } : { gte: new Date() };
  const [year, month] = input.month.split("-").map(Number);
  // Calendar boundaries are local midnight in Manila, independent of the server timezone.
  return { gte: new Date(Date.UTC(year, month - 1, 1, -8)), lt: new Date(Date.UTC(year, month, 1, -8)) };
}

export function createEventsRouter(db: PrismaClient, origin: string, notify: () => Promise<void>) {
  const router = Router();
  const sessions = sessionAccess(db, origin);
  type Viewer = Awaited<ReturnType<typeof sessions.require>>;

  async function write<T>(req: Request, admin: boolean, fn: (tx: Prisma.TransactionClient, viewer: Viewer) => Promise<T>) {
    const viewer = await sessions.require(req);
    return db.$transaction(async tx => {
      await lockOrganization(tx, viewer.organizationId);
      await requireOrganizationMember(tx, viewer.organizationId, viewer.id, admin);
      return fn(tx, viewer);
    });
  }

  router.get("/events", async (req, res) => {
    const { organizationId, memberId } = await sessions.require(req);
    const input = list.parse(req.query);
    const match = { contains: input.q, mode: "insensitive" as const };
    const where = { organizationId, startsAt: periodFilter(input),
      ...(input.q && { OR: [{ title: match }, { venue: match }, { description: match }] }) };
    const order = input.month || input.period === "upcoming" ? "asc" : "desc";
    const rows = await db.orgEvent.findMany({ where, select: select(memberId),
      orderBy: [{ startsAt: order }, { id: order }], ...pageOptions(input) });
    res.json(page(rows, input.limit));
  });

  router.get("/events/:id", async (req, res) => {
    const { organizationId, memberId } = await sessions.require(req);
    res.json(await db.orgEvent.findFirstOrThrow({
      where: { id: id.parse(req.params.id), organizationId }, select: select(memberId)
    }));
  });

  for (const method of ["post", "patch", "delete"] as const) {
    router[method](method === "post" ? "/events" : "/events/:id", async (req, res) => {
      const result = await write(req, true, async (tx, viewer) => {
        const { organizationId, memberId } = viewer;
        const kind = method === "post" ? "EVENT_CREATED" : method === "patch" ? "EVENT_UPDATED" : "EVENT_CANCELLED";
        const event = method === "post"
          ? await tx.orgEvent.create({ data: { organizationId, ...createEvent.parse(req.body) }, select: select(memberId) })
          : await tx.orgEvent.update({
            where: { id: id.parse((req.params as { id: string }).id), organizationId, cancelledAt: null, startsAt: { gt: new Date() } },
            data: method === "delete" ? { cancelledAt: new Date() } : editEvent.parse(req.body),
            select: select(memberId)
          });
        await tx.orgAuditEvent.create({ data: { organizationId, action: kind, actorId: viewer.id, targetId: event.id } });
        await tx.orgNotice.create({ data: { organizationId, eventId: event.id, kind } });
        return event;
      });
      await notify();
      res.status(method === "post" ? 201 : 200).json(result);
    });
  }

  router.put("/events/:id/rsvp", async (req, res) => {
    const eventId = id.parse(req.params.id);
    const { answer } = z.object({ answer: z.enum(["GOING", "MAYBE", "NOT_GOING"]) }).strict().parse(req.body);
    await write(req, false, async (tx, { organizationId, memberId }) => {
      const event = await tx.orgEvent.findFirstOrThrow({ where: { id: eventId, organizationId } });
      if (event.cancelledAt || event.startsAt.getTime() <= Date.now()) throw new HttpError(409, "RSVPs are closed.");
      await tx.orgRsvp.upsert({
        where: { eventId_memberId: { eventId, memberId } }, create: { organizationId, eventId, memberId, answer }, update: { answer }
      });
    });
    res.status(204).end();
  });

  router.get("/events/:id/rsvps", async (req, res) => {
    const viewer = await sessions.require(req);
    const { organizationId } = viewer;
    await requireOrganizationMember(db, organizationId, viewer.id, true);
    const eventId = id.parse(req.params.id);
    await db.orgEvent.findFirstOrThrow({ where: { id: eventId, organizationId }, select: { id: true } });
    const rows = await db.orgRsvp.findMany({
      where: { organizationId, eventId, member: { status: "ACTIVE", user: activeAccount() } },
      select: { answer: true, member: { select: { user: { select: { handle: true, profile: { select: { displayName: true } } } } } } },
      orderBy: [{ answer: "asc" }, { updatedAt: "desc" }]
    });
    res.json(rows.map(({ answer, member }) => ({ answer, handle: member.user.handle, name: member.user.profile?.displayName })));
  });

  router.get("/me/notifications", async (req, res) => {
    const { organizationId, memberId } = await sessions.require(req);
    const input = pageInput.parse(req.query);
    const member = await db.orgMembership.findUniqueOrThrow({ where: { id: memberId }, select: { createdAt: true, noticesReadAt: true } });
    const where = { organizationId, createdAt: { gte: member.createdAt } };
    const [rows, unread] = await db.$transaction([
      db.orgNotice.findMany({ where, orderBy: newest, ...pageOptions(input), select: {
        id: true, kind: true, createdAt: true, eventId: true, postId: true,
        event: { select: { title: true } }, post: { select: { title: true } }
      } }),
      db.orgNotice.count({ where: { organizationId, createdAt: { gte: member.createdAt, gt: member.noticesReadAt ?? undefined } } })
    ]);
    res.json({ ...page(rows.map(({ event, post, ...row }) => ({ ...row, title: event?.title ?? post?.title,
      unread: !member.noticesReadAt || row.createdAt > member.noticesReadAt })), input.limit), unread });
  });

  router.put("/me/notifications/read", async (req, res) => {
    const { organizationId, memberId } = await sessions.require(req);
    const { through } = z.object({ through: id }).strict().parse(req.body);
    const notice = await db.orgNotice.findFirstOrThrow({ where: { id: through, organizationId }, select: { createdAt: true } });
    await db.orgMembership.updateMany({ where: { id: memberId, organizationId, status: "ACTIVE",
      OR: [{ noticesReadAt: null }, { noticesReadAt: { lt: notice.createdAt } }] }, data: { noticesReadAt: notice.createdAt } });
    res.status(204).end();
  });
  return router;
}
