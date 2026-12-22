import { Prisma, type PrismaClient } from "@prisma/client";
import { Router } from "express";
import { z } from "zod";
import { id, newest, page, pageInput } from "../../pagination";
import { HttpError, sessionAccess } from "../../session";
import { policyVersion } from "../auth/security";
import { threadSummary, visibleThread } from "../threads/router";

const cell = z.object({ latCell: z.number().int().min(-900).max(899), lonCell: z.number().int().min(-1800).max(1799) });
const nearby = cell.extend({ radiusKm: z.union([z.literal(5), z.literal(10), z.literal(25), z.literal(50), z.literal(100)]),
  cursor: id.optional(), limit: pageInput.shape.limit });

const localities = [
  ["Metro Manila", 14.60, 120.98], ["Baguio", 16.40, 120.60], ["Angeles", 15.15, 120.59],
  ["Malolos", 14.85, 120.81], ["Antipolo", 14.59, 121.18], ["Calamba", 14.21, 121.17],
  ["Batangas City", 13.76, 121.06], ["Lucena", 13.94, 121.62], ["Naga", 13.62, 123.19],
  ["Legazpi", 13.14, 123.73], ["Puerto Princesa", 9.74, 118.74], ["Iloilo City", 10.72, 122.56],
  ["Bacolod", 10.67, 122.95], ["Cebu City", 10.32, 123.90], ["Dumaguete", 9.31, 123.30],
  ["Tagbilaran", 9.65, 123.85], ["Tacloban", 11.25, 125.00], ["Ormoc", 11.01, 124.61],
  ["Davao City", 7.07, 125.61], ["General Santos", 6.12, 125.17], ["Cagayan de Oro", 8.48, 124.65],
  ["Butuan", 8.95, 125.54], ["Zamboanga City", 6.92, 122.08], ["Cotabato City", 7.22, 124.25]
] as const;

export function areaLabel(latCell: number, lonCell: number) {
  const latitude = (latCell + 0.5) / 10;
  const longitude = (lonCell + 0.5) / 10;
  const closest = localities.map(([name, lat, lon]) => ({ name, distance: Math.hypot(latitude - lat, longitude - lon) }))
    .sort((left, right) => left.distance - right.distance)[0];
  return closest && closest.distance <= 0.45 ? "Near " + closest.name : "Approximate area";
}

export function createGeolocationRouter(db: PrismaClient, origin: string) {
  const router = Router();
  const sessions = sessionAccess(db, origin);
  router.put("/me/location-consent", async (req, res) => {
    const user = await sessions.require(req);
    const { enabled } = z.object({ enabled: z.boolean() }).strict().parse(req.body);
    await db.$transaction(async tx => {
      const changed = await tx.privacySettings.updateMany({
        where: { userId: user.id, locationOptIn: !enabled }, data: { locationOptIn: enabled }
      });
      if (changed.count) await tx.privacyEvent.create({
        data: { userId: user.id, purpose: "NEARBY_LOCATION", version: policyVersion, granted: enabled }
      });
      if (!enabled) await tx.threadArea.deleteMany({ where: { thread: { authorId: user.id } } });
    });
    res.json({ locationOptIn: enabled });
  });
  router.put("/threads/:id/area", async (req, res) => {
    const viewer = await sessions.require(req);
    const threadId = id.parse(req.params.id);
    const point = cell.strict().parse(req.body);
    const label = areaLabel(point.latCell, point.lonCell);
    await db.$transaction(async tx => {
      const locked = await tx.$queryRaw<{ locationOptIn: boolean }[]>(Prisma.sql`
        SELECT "locationOptIn" FROM "privacy_settings" WHERE "userId" = ${viewer.id}::uuid FOR UPDATE
      `);
      if (!locked[0]?.locationOptIn) throw new HttpError(403, "Enable location in Nearby first.");
      const thread = await tx.thread.findFirst({ where: { id: threadId, authorId: viewer.id, groupId: null, hidden: false } });
      if (!thread) throw new HttpError(404, "Public thread unavailable.");
      await tx.threadArea.upsert({ where: { threadId }, create: { threadId, ...point, label }, update: { ...point, label } });
    });
    res.json({ label });
  });
  router.delete("/threads/:id/area", async (req, res) => {
    const viewer = await sessions.require(req);
    await db.threadArea.deleteMany({ where: { threadId: id.parse(req.params.id), thread: { authorId: viewer.id } } });
    res.status(204).end();
  });
  router.post("/nearby/threads", async (req, res) => {
    const viewer = await sessions.require(req);
    const point = nearby.strict().parse(req.body);
    if (!await db.privacySettings.findFirst({ where: { userId: viewer.id, locationOptIn: true } })) {
      throw new HttpError(403, "Enable location to browse Nearby.");
    }
    const matches = await db.$queryRaw<{ id: string }[]>(Prisma.sql`
      SELECT t."id" FROM "ThreadArea" a JOIN "Thread" t ON t."id" = a."threadId"
      WHERE NOT t."hidden" AND t."groupId" IS NULL
        AND public.chatwiz_near(a."latCell", a."lonCell", ${point.latCell}::integer, ${point.lonCell}::integer, ${point.radiusKm * 1000}::float8)
        ${point.cursor ? Prisma.sql`AND (t."createdAt", t."id") <
          (SELECT "createdAt", "id" FROM "Thread" WHERE "id" = ${point.cursor}::uuid)` : Prisma.empty}
      ORDER BY t."createdAt" DESC, t."id" DESC LIMIT ${point.limit + 1}
    `);
    const rows = await db.thread.findMany({
      where: { ...visibleThread(), groupId: null, area: { isNot: null }, id: { in: matches.map(match => match.id) } },
      select: threadSummary, orderBy: newest
    });
    res.json(page(rows, point.limit));
  });
  return router;
}
