import { sharedStore } from "../../shared-rate";
import type { PrismaClient, Prisma } from "@prisma/client";
import { Router, type Request } from "express";
import { rateLimit } from "express-rate-limit";
import { z } from "zod";
import { activeAccount, HttpError, sessionAccess } from "../../session";
import { lockOrganization, requireOrganizationMember } from "../organizations/router";

import { retentionHours, retentionMs, version, purpose, cutoff, stopSharing } from "./retention";

const point = z.object({
  latitude: z.number().min(-90).max(90),
  longitude: z.number().min(-180).max(180),
  accuracy: z.number().min(0).max(20_040_000),
  capturedAt: z.iso.datetime().transform(value => new Date(value))
    .refine(date => date.getTime() >= Date.now() - 120_000 && date.getTime() <= Date.now() + 15_000,
      "Choose a fresh position and check your device clock.")
});
const grant = point.extend({ memberId: z.uuid(), consent: z.literal(true), version: z.literal(version) }).strict();
const update = point.extend({ shareId: z.uuid() }).strict();
const statusFields = { id: true, grantedAt: true, capturedAt: true };
const status = (share: { id: string; grantedAt: Date; capturedAt: Date } | null) => ({
  serverTime: Date.now(), retentionHours, version, share: share && { ...share, expiresAt: new Date(share.capturedAt.getTime() + retentionMs) }
});

export function createLocationRouter(db: PrismaClient, origin: string) {
  const router = Router();
  const sessions = sessionAccess(db, origin);
  const throttle = rateLimit({ store: sharedStore(db, "location"), windowMs: 60_000, limit: 60, standardHeaders: "draft-8", legacyHeaders: false,
    message: { error: "Too many updates. Try again shortly." } });
  const base = "/me/location";
  type Viewer = Awaited<ReturnType<typeof sessions.require>>;

  async function locked<T>(req: Request, admin: boolean, action: (tx: Prisma.TransactionClient, viewer: Viewer) => Promise<T>) {
    const viewer = await sessions.require(req);
    return db.$transaction(async tx => {
      await lockOrganization(tx, viewer.organizationId);
      const member = await requireOrganizationMember(tx, viewer.organizationId, viewer.id, admin);
      if (member.id !== viewer.memberId) throw new HttpError(403, "Membership changed. Sign in again.");
      return action(tx, viewer);
    });
  }

  router.get(base, async (req, res) => {
    const { memberId, organizationId } = await sessions.require(req);
    const share = await db.orgLocation.findFirst({
      where: { memberId, organizationId, capturedAt: { gt: cutoff() } }, select: statusFields
    });
    res.json(status(share));
  });

  router.post(base, throttle, async (req, res) => {
    const { version: accepted, consent, memberId, ...fix } = grant.parse(req.body);
    const share = await locked(req, false, async (tx, viewer) => {
      if (memberId !== viewer.memberId) throw new HttpError(403, "Please reload before sharing.");
      const { organizationId } = viewer;
      await tx.orgLocation.deleteMany({ where: { memberId, capturedAt: { lte: cutoff() } } });
      const row = await tx.orgLocation.create({ data: { organizationId, memberId, ...fix }, select: statusFields });
      await tx.privacyEvent.create({ data: { userId: viewer.id, purpose: purpose(organizationId), version: accepted, granted: consent } });
      return row;
    });
    res.status(201).json(status(share));
  });

  router.put(base, throttle, async (req, res) => {
    const { shareId, ...fix } = update.parse(req.body);
    const share = await locked(req, false, async (tx, { organizationId, memberId }) => {
      // Old tabs and in-flight callbacks must never recreate a withdrawn share.
      const changed = await tx.orgLocation.updateMany({
        where: { organizationId, memberId, id: shareId, capturedAt: { gt: cutoff(), lt: fix.capturedAt } }, data: fix
      });
      if (!changed.count) throw new HttpError(409, "Sharing stopped or a newer location is already available.");
      return tx.orgLocation.findUniqueOrThrow({ where: { id: shareId }, select: statusFields });
    });
    res.json(status(share));
  });

  router.delete(base, async (req, res) => {
    await locked(req, false, (tx, user) => stopSharing(tx, user.organizationId, user.memberId, user.id));
    res.json(status(null));
  });

  router.post("/admin/location-map", throttle, async (req, res) => {
    const items = await locked(req, true, async (tx, { organizationId, id }) => {
      const rows = await tx.orgLocation.findMany({
        where: { organizationId, capturedAt: { gt: cutoff() }, member: {
          status: "ACTIVE", user: { ...activeAccount(), emailVerifiedAt: { not: null } }
        } },
        select: { memberId: true, latitude: true, longitude: true, accuracy: true, capturedAt: true,
          member: { select: { user: { select: { handle: true, profile: { select: { displayName: true } } } } } } },
        orderBy: { capturedAt: "desc" }
      });
      await tx.orgAuditEvent.create({
        data: { organizationId, actorId: id, targetId: organizationId, action: "LOCATION_MAP_VIEWED" }
      });
      return rows.map(({ member, ...fix }) => ({ ...fix, handle: member.user.handle,
        name: member.user.profile?.displayName ?? member.user.handle, expiresAt: new Date(fix.capturedAt.getTime() + retentionMs) }));
    });
    res.json({ items, serverTime: Date.now() });
  });
  return router;
}
