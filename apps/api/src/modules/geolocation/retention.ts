import type { Prisma, PrismaClient } from "@prisma/client";
import { z } from "zod";

export const retentionHours = z.coerce.number().int().min(1).max(720).default(24).parse(process.env.LOCATION_RETENTION_HOURS);
export const retentionMs = retentionHours * 3_600_000;
export const version = "workspace-location-v1-" + retentionHours + "h";
export const purpose = (org: string) => "WORKSPACE_LOCATION:" + org;
export const cutoff = (now = Date.now()) => new Date(now - retentionMs);

export async function expireLocations(db: PrismaClient, now = Date.now()) {
  return db.orgLocation.deleteMany({ where: { capturedAt: { lte: cutoff(now) } } });
}

export async function stopSharing(tx: Prisma.TransactionClient, organizationId: string, memberId: string, userId: string) {
  const removed = await tx.orgLocation.deleteMany({ where: { organizationId, memberId } });
  if (removed.count) await tx.privacyEvent.create({
    data: { userId, purpose: purpose(organizationId), version, granted: false }
  });
}

