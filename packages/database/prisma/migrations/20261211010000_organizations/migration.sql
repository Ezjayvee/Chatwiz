CREATE TYPE "OrgMembershipStatus" AS ENUM ('ACTIVE', 'INACTIVE');

CREATE TABLE "Organization" (
  "id" UUID PRIMARY KEY,
  "name" TEXT NOT NULL,
  "slug" TEXT NOT NULL UNIQUE,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP
);

CREATE TABLE "OrgMembership" (
  "id" UUID PRIMARY KEY,
  "organizationId" UUID NOT NULL REFERENCES "Organization"("id") ON DELETE CASCADE ON UPDATE CASCADE,
  "userId" UUID NOT NULL REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE CASCADE,
  "role" "Role" NOT NULL DEFAULT 'MEMBER',
  "status" "OrgMembershipStatus" NOT NULL DEFAULT 'ACTIVE',
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  UNIQUE ("organizationId", "userId")
);
CREATE INDEX "OrgMembership_userId_status_idx" ON "OrgMembership"("userId", "status");
CREATE INDEX "OrgMembership_organizationId_createdAt_id_idx" ON "OrgMembership"("organizationId", "createdAt", "id");

CREATE TABLE "OrgInvitation" (
  "id" UUID PRIMARY KEY,
  "organizationId" UUID NOT NULL REFERENCES "Organization"("id") ON DELETE CASCADE ON UPDATE CASCADE,
  "recipientEmail" TEXT NOT NULL,
  "tokenHash" TEXT NOT NULL UNIQUE,
  "role" "Role" NOT NULL DEFAULT 'MEMBER',
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "expiresAt" TIMESTAMP(3) NOT NULL,
  "redeemedAt" TIMESTAMP(3),
  "revokedAt" TIMESTAMP(3)
);
CREATE INDEX "OrgInvitation_organizationId_createdAt_id_idx" ON "OrgInvitation"("organizationId", "createdAt", "id");

CREATE TABLE "OrgAuditEvent" (
  "id" UUID PRIMARY KEY,
  "organizationId" UUID NOT NULL REFERENCES "Organization"("id") ON DELETE CASCADE ON UPDATE CASCADE,
  "actorId" UUID,
  "targetId" UUID NOT NULL,
  "action" TEXT NOT NULL,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP
);
CREATE INDEX "OrgAuditEvent_organizationId_createdAt_id_idx" ON "OrgAuditEvent"("organizationId", "createdAt", "id");

ALTER TABLE "Organization" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "OrgMembership" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "OrgInvitation" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "OrgAuditEvent" ENABLE ROW LEVEL SECURITY;
