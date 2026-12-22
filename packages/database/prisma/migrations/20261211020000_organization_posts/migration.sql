CREATE UNIQUE INDEX "OrgMembership_organizationId_id_key" ON "OrgMembership"("organizationId", "id");
ALTER TABLE "OrgAuditEvent" ADD COLUMN "reason" TEXT;

CREATE TABLE "OrgPost" (
  "id" UUID PRIMARY KEY,
  "organizationId" UUID NOT NULL REFERENCES "Organization"("id") ON DELETE CASCADE ON UPDATE CASCADE,
  "authorId" UUID NOT NULL,
  "title" TEXT NOT NULL,
  "body" TEXT NOT NULL,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updatedAt" TIMESTAMP(3) NOT NULL,
  FOREIGN KEY ("organizationId", "authorId") REFERENCES "OrgMembership"("organizationId", "id") ON DELETE CASCADE ON UPDATE CASCADE
);
CREATE UNIQUE INDEX "OrgPost_organizationId_id_key" ON "OrgPost"("organizationId", "id");
CREATE INDEX "OrgPost_organizationId_createdAt_id_idx" ON "OrgPost"("organizationId", "createdAt", "id");
CREATE INDEX "OrgPost_organizationId_authorId_idx" ON "OrgPost"("organizationId", "authorId");

CREATE TABLE "OrgComment" (
  "id" UUID PRIMARY KEY,
  "organizationId" UUID NOT NULL,
  "postId" UUID NOT NULL,
  "authorId" UUID NOT NULL,
  "body" TEXT NOT NULL,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updatedAt" TIMESTAMP(3) NOT NULL,
  FOREIGN KEY ("organizationId", "postId") REFERENCES "OrgPost"("organizationId", "id") ON DELETE CASCADE ON UPDATE CASCADE,
  FOREIGN KEY ("organizationId", "authorId") REFERENCES "OrgMembership"("organizationId", "id") ON DELETE CASCADE ON UPDATE CASCADE
);
CREATE UNIQUE INDEX "OrgComment_organizationId_id_key" ON "OrgComment"("organizationId", "id");
CREATE INDEX "OrgComment_organizationId_postId_createdAt_id_idx" ON "OrgComment"("organizationId", "postId", "createdAt", "id");
CREATE INDEX "OrgComment_organizationId_authorId_idx" ON "OrgComment"("organizationId", "authorId");

CREATE TABLE "OrgReaction" (
  "id" UUID PRIMARY KEY,
  "organizationId" UUID NOT NULL,
  "memberId" UUID NOT NULL,
  "postId" UUID,
  "commentId" UUID,
  "kind" "ReactionKind" NOT NULL,
  CONSTRAINT "OrgReaction_one_target" CHECK (num_nonnulls("postId", "commentId") = 1),
  FOREIGN KEY ("organizationId", "memberId") REFERENCES "OrgMembership"("organizationId", "id") ON DELETE CASCADE ON UPDATE CASCADE,
  FOREIGN KEY ("organizationId", "postId") REFERENCES "OrgPost"("organizationId", "id") ON DELETE CASCADE ON UPDATE CASCADE,
  FOREIGN KEY ("organizationId", "commentId") REFERENCES "OrgComment"("organizationId", "id") ON DELETE CASCADE ON UPDATE CASCADE
);
CREATE UNIQUE INDEX "OrgReaction_memberId_postId_key" ON "OrgReaction"("memberId", "postId");
CREATE UNIQUE INDEX "OrgReaction_memberId_commentId_key" ON "OrgReaction"("memberId", "commentId");
CREATE INDEX "OrgReaction_organizationId_memberId_idx" ON "OrgReaction"("organizationId", "memberId");
CREATE INDEX "OrgReaction_organizationId_postId_idx" ON "OrgReaction"("organizationId", "postId");
CREATE INDEX "OrgReaction_organizationId_commentId_idx" ON "OrgReaction"("organizationId", "commentId");

CREATE TABLE "OrgAttachment" (
  "id" UUID PRIMARY KEY,
  "organizationId" UUID NOT NULL,
  "uploaderId" UUID NOT NULL,
  "postId" UUID,
  "name" TEXT NOT NULL,
  "mediaType" TEXT NOT NULL,
  "byteLength" INTEGER NOT NULL CHECK ("byteLength" BETWEEN 1 AND 5242880),
  "data" BYTEA NOT NULL,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  FOREIGN KEY ("organizationId", "uploaderId") REFERENCES "OrgMembership"("organizationId", "id") ON DELETE CASCADE ON UPDATE CASCADE,
  FOREIGN KEY ("organizationId", "postId") REFERENCES "OrgPost"("organizationId", "id") ON DELETE CASCADE ON UPDATE CASCADE
);
CREATE INDEX "OrgAttachment_organizationId_uploaderId_postId_idx" ON "OrgAttachment"("organizationId", "uploaderId", "postId");
CREATE INDEX "OrgAttachment_organizationId_postId_idx" ON "OrgAttachment"("organizationId", "postId");
CREATE INDEX "OrgAttachment_postId_createdAt_idx" ON "OrgAttachment"("postId", "createdAt");

ALTER TABLE "OrgPost" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "OrgComment" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "OrgReaction" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "OrgAttachment" ENABLE ROW LEVEL SECURITY;
