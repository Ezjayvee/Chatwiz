import "dotenv/config";
import { PrismaClient } from "@prisma/client";
import { z } from "zod";
import { deliverInvitation, lockOrganization } from "../apps/api/src/modules/organizations/router";
import { email, newToken, tokenHash } from "../apps/api/src/modules/auth/security";

const name = z.string().trim().min(2).max(80).parse(process.env.ORG_NAME);
const slug = z.string().trim().regex(/^[a-z0-9-]{3,40}$/).parse(process.env.ORG_SLUG);
const recipientEmail = email.parse(process.env.ORG_ADMIN_EMAIL);
const origin = new URL(process.env.APP_ORIGIN ?? "http://localhost:3000").origin;
const raw = newToken();
const db = new PrismaClient();
try {
  const org = await db.$transaction(async tx => {
    const organization = await tx.organization.upsert({ where: { slug }, create: { name, slug }, update: {} });
    await lockOrganization(tx, organization.id);
    if (await tx.orgMembership.findFirst({ where: { organizationId: organization.id, role: "ADMIN" } })) {
      throw new Error("This organization already has an administrator.");
    }
    const now = new Date();
    await tx.orgInvitation.updateMany({
      where: { organizationId: organization.id, role: "ADMIN", redeemedAt: null, revokedAt: null },
      data: { revokedAt: now }
    });
    const invite = await tx.orgInvitation.create({ data: {
      organizationId: organization.id, recipientEmail, role: "ADMIN", tokenHash: tokenHash(raw),
      expiresAt: new Date(now.getTime() + 7 * 86_400_000)
    } });
    await tx.orgAuditEvent.create({ data: {
      organizationId: organization.id, targetId: invite.id, action: "INITIAL_ADMIN_INVITATION_ISSUED"
    } });
    return organization;
  });
  try {
    await deliverInvitation(origin, recipientEmail, org.name, raw);
  } catch {
    throw new Error("SMTP could not confirm delivery. Rerun the bootstrap command to replace the invitation after checking email settings.");
  }
  console.log("Administrator invitation issued for", org.slug);
} finally {
  await db.$disconnect();
}
