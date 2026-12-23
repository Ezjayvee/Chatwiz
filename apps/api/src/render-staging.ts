import type { PrismaClient } from "@prisma/client";
import { hashPassword } from "./modules/auth/security";

type Environment = Record<string, string | undefined>;
const slug = "chatwiz-staging";

export function stagingConfig(env: Environment) {
  if (env.RENDER !== "true" || env.NODE_ENV !== "production" || env.ORG_SLUG !== slug || env.VERCEL) {
    throw new Error("Expected the Render staging service.");
  }
  if (!env.RENDER_EXTERNAL_URL || !/^https:\/\/[a-z0-9-]+\.onrender\.com$/.test(env.RENDER_EXTERNAL_URL)) {
    throw new Error("Invalid Render staging origin.");
  }
  const raw = env.DATABASE_URL;
  if (!raw || raw !== env.DIRECT_URL || !URL.canParse(raw)) throw new Error("Expected matching Render database URLs.");
  const db = new URL(raw);
  if (!["postgres:", "postgresql:"].includes(db.protocol) || !/^dpg-[a-z0-9-]+$/.test(db.hostname)
    || db.pathname !== "/chatwiz_staging" || !db.username || !db.password || db.search || db.hash) {
    throw new Error("Refusing to migrate anything except the private Render staging database.");
  }
  const admin = env.STAGING_ADMIN_PASSWORD;
  const member = env.STAGING_MEMBER_PASSWORD;
  if (!admin || !member || admin === member || [admin, member].some(value => value.length < 24 || value.length > 128)) {
    throw new Error("Expected separate, generated staging passwords.");
  }
  db.searchParams.set("connection_limit", "3");
  return { origin: env.RENDER_EXTERNAL_URL, pooled: db.toString(), admin, member };
}

export async function seedStaging(db: PrismaClient, config: ReturnType<typeof stagingConfig>) {
  if (await db.organization.findUnique({ where: { slug }, select: { id: true } })) return;
  const adminHash = await hashPassword(config.admin);
  const memberHash = await hashPassword(config.member);
  await db.$transaction(async tx => {
    const organization = await tx.organization.create({ data: { name: "ChatWiz Staging", slug } });
    for (const role of ["ADMIN", "MEMBER"] as const) {
      const handle = "stage_" + role.toLowerCase();
      await tx.user.create({ data: {
        handle, email: handle + "@example.com", emailVerifiedAt: new Date(),
        passwordHash: role === "ADMIN" ? adminHash : memberHash,
        profile: { create: { displayName: role === "ADMIN" ? "Test Admin" : "Test Member" } },
        privacy: { create: {} }, organizations: { create: { organizationId: organization.id, role } }
      } });
    }
  });
}
