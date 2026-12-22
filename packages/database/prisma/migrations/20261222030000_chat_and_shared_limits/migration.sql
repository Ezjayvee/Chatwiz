BEGIN;
ALTER TABLE "sessions" ADD COLUMN "lastSeenAt" TIMESTAMP(3);
ALTER TABLE "OrgChatParticipant"
  ADD COLUMN "deliveredAt" TIMESTAMP(3),
  ADD COLUMN "readAt" TIMESTAMP(3),
  ADD COLUMN "typingUntil" TIMESTAMP(3);
ALTER TABLE "OrgChat" ADD COLUMN "official" BOOLEAN NOT NULL DEFAULT false,
  ADD CONSTRAINT "official_group_only" CHECK (NOT "official" OR "name" IS NOT NULL);
CREATE UNIQUE INDEX "one_official_group" ON "OrgChat" ("organizationId") WHERE "official";

CREATE TABLE "RateBucket" (
  "key" TEXT PRIMARY KEY,
  "hits" INTEGER NOT NULL,
  "expiresAt" TIMESTAMP(3) NOT NULL
);
CREATE INDEX "RateBucket_expiresAt_idx" ON "RateBucket" ("expiresAt");
ALTER TABLE "RateBucket" ENABLE ROW LEVEL SECURITY;
COMMIT;
