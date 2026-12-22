import type { PrismaClient } from "@prisma/client";
import type { Request } from "express";
import { token, tokenHash } from "./modules/auth/security";

export class HttpError extends Error {
  constructor(public readonly status: number, message: string) { super(message); }
}

export const sessionCookie = (origin: string) => origin.startsWith("https://") ? "__Host-chatwiz" : "chatwiz";
export const activeAccount = () => ({
  OR: [{ status: "ACTIVE" as const }, { status: "SUSPENDED" as const, suspensionEnds: { lte: new Date() } }]
});
export const workspaceSlug = process.env.ORG_SLUG ?? (process.env.NODE_ENV === "production" ? "" : "chatwiz");
if (!/^[a-z0-9-]{3,40}$/.test(workspaceSlug)) throw new Error("Set ORG_SLUG to the organization slug.");

export const activeMembership = { organization: { slug: workspaceSlug }, status: "ACTIVE" as const };
export async function readSession(db: PrismaClient, raw: unknown) {
  const parsed = token.safeParse(raw);
  if (!parsed.success) return Promise.resolve(null);
  const session = await db.session.findFirst({
    where: { hash: tokenHash(parsed.data), expiresAt: { gt: new Date() }, user: { ...activeAccount(), emailVerifiedAt: { not: null } } },
    select: { user: { select: { id: true, handle: true, organizations: {
      where: activeMembership, select: { id: true, organizationId: true, role: true }
    } } } }
  });
  const member = session?.user.organizations[0];
  if (!session || !member) return null;
  return { id: session.user.id, handle: session.user.handle, role: member.role,
    organizationId: member.organizationId, memberId: member.id };
}
export function sessionAccess(db: PrismaClient, origin: string) {
  const read = (request: Request) => readSession(db, request.cookies[sessionCookie(origin)]);
  return { read, async require(request: Request) {
    const user = await read(request);
    if (!user) throw new HttpError(401, "Sign in to continue.");
    return user;
  } };
}
