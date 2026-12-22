-- CreateEnum
CREATE TYPE "Attendance" AS ENUM ('GOING', 'MAYBE', 'NOT_GOING');

-- AlterTable
ALTER TABLE "OrgMembership" ADD COLUMN     "noticesReadAt" TIMESTAMP(3);

-- AlterTable
ALTER TABLE "OrgPost" ADD COLUMN     "pinned" BOOLEAN NOT NULL DEFAULT false;

-- CreateTable
CREATE TABLE "OrgEvent" (
    "id" UUID NOT NULL,
    "organizationId" UUID NOT NULL,
    "title" TEXT NOT NULL,
    "description" TEXT NOT NULL,
    "venue" TEXT NOT NULL,
    "venueLat" DOUBLE PRECISION,
    "venueLng" DOUBLE PRECISION,
    CONSTRAINT "OrgEvent_venue_coordinates" CHECK (
      num_nonnulls("venueLat", "venueLng") IN (0, 2)
      AND ("venueLat" IS NULL OR "venueLat" BETWEEN -90 AND 90)
      AND ("venueLng" IS NULL OR "venueLng" BETWEEN -180 AND 180)
    ),
    "startsAt" TIMESTAMP(3) NOT NULL,
    "cancelledAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "OrgEvent_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "OrgRsvp" (
    "organizationId" UUID NOT NULL,
    "eventId" UUID NOT NULL,
    "memberId" UUID NOT NULL,
    "answer" "Attendance" NOT NULL,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "OrgRsvp_pkey" PRIMARY KEY ("eventId","memberId")
);

-- CreateTable
CREATE TABLE "OrgNotice" (
    "id" UUID NOT NULL,
    "organizationId" UUID NOT NULL,
    "eventId" UUID,
    "postId" UUID,
    "kind" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "OrgNotice_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "OrgEvent_organizationId_startsAt_id_idx" ON "OrgEvent"("organizationId", "startsAt", "id");

-- CreateIndex
CREATE UNIQUE INDEX "OrgEvent_organizationId_id_key" ON "OrgEvent"("organizationId", "id");

-- CreateIndex
CREATE INDEX "OrgRsvp_organizationId_memberId_idx" ON "OrgRsvp"("organizationId", "memberId");

-- CreateIndex
CREATE INDEX "OrgNotice_organizationId_createdAt_id_idx" ON "OrgNotice"("organizationId", "createdAt", "id");

-- CreateIndex
CREATE INDEX "OrgNotice_organizationId_eventId_idx" ON "OrgNotice"("organizationId", "eventId");

-- CreateIndex
CREATE INDEX "OrgNotice_organizationId_postId_idx" ON "OrgNotice"("organizationId", "postId");

-- CreateIndex
CREATE INDEX "OrgPost_organizationId_announcement_pinned_createdAt_id_idx" ON "OrgPost"("organizationId", "announcement", "pinned", "createdAt", "id");

-- AddForeignKey
ALTER TABLE "OrgEvent" ADD CONSTRAINT "OrgEvent_organizationId_fkey" FOREIGN KEY ("organizationId") REFERENCES "Organization"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "OrgRsvp" ADD CONSTRAINT "OrgRsvp_organizationId_eventId_fkey" FOREIGN KEY ("organizationId", "eventId") REFERENCES "OrgEvent"("organizationId", "id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "OrgRsvp" ADD CONSTRAINT "OrgRsvp_organizationId_memberId_fkey" FOREIGN KEY ("organizationId", "memberId") REFERENCES "OrgMembership"("organizationId", "id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "OrgNotice" ADD CONSTRAINT "OrgNotice_organizationId_eventId_fkey" FOREIGN KEY ("organizationId", "eventId") REFERENCES "OrgEvent"("organizationId", "id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "OrgNotice" ADD CONSTRAINT "OrgNotice_organizationId_postId_fkey" FOREIGN KEY ("organizationId", "postId") REFERENCES "OrgPost"("organizationId", "id") ON DELETE CASCADE ON UPDATE CASCADE;

ALTER TABLE "OrgNotice" ADD CONSTRAINT "OrgNotice_target" CHECK (num_nonnulls("eventId", "postId") = 1);
ALTER TABLE "OrgEvent" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "OrgRsvp" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "OrgNotice" ENABLE ROW LEVEL SECURITY;
