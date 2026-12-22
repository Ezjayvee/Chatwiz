CREATE TABLE "OrgLocation" (
  "id" UUID PRIMARY KEY,
  "organizationId" UUID NOT NULL,
  "memberId" UUID NOT NULL UNIQUE,
  "grantedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "capturedAt" TIMESTAMP(3) NOT NULL,
  "latitude" DOUBLE PRECISION NOT NULL CHECK ("latitude" BETWEEN -90 AND 90),
  "longitude" DOUBLE PRECISION NOT NULL CHECK ("longitude" BETWEEN -180 AND 180),
  "accuracy" DOUBLE PRECISION NOT NULL CHECK ("accuracy" BETWEEN 0 AND 20040000),
  UNIQUE ("organizationId", "memberId"),
  FOREIGN KEY ("organizationId", "memberId") REFERENCES "OrgMembership"("organizationId", "id") ON DELETE CASCADE ON UPDATE CASCADE
);
CREATE INDEX "OrgLocation_capturedAt_idx" ON "OrgLocation"("capturedAt");
ALTER TABLE "OrgLocation" ENABLE ROW LEVEL SECURITY;
