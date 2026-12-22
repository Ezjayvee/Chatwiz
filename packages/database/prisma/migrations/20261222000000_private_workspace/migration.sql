-- AlterTable
ALTER TABLE "OrgPost" ADD COLUMN     "announcement" BOOLEAN NOT NULL DEFAULT false;

-- AlterTable
ALTER TABLE "profiles" ADD COLUMN     "contact" TEXT NOT NULL DEFAULT '';

-- CreateTable
CREATE TABLE "OrgChat" (
    "id" UUID NOT NULL,
    "organizationId" UUID NOT NULL,
    "directKey" TEXT,
    "name" TEXT,
    "creatorId" UUID,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "OrgChat_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "OrgChatParticipant" (
    "organizationId" UUID NOT NULL,
    "chatId" UUID NOT NULL,
    "memberId" UUID NOT NULL,
    "joinedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "OrgChatParticipant_pkey" PRIMARY KEY ("chatId","memberId")
);

-- CreateTable
CREATE TABLE "OrgChatMessage" (
    "id" UUID NOT NULL,
    "organizationId" UUID NOT NULL,
    "chatId" UUID NOT NULL,
    "senderId" UUID NOT NULL,
    "clientId" UUID NOT NULL,
    "body" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "OrgChatMessage_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "OrgChat_organizationId_updatedAt_id_idx" ON "OrgChat"("organizationId", "updatedAt", "id");

-- CreateIndex
CREATE INDEX "OrgChat_creatorId_idx" ON "OrgChat"("creatorId");

-- CreateIndex
CREATE UNIQUE INDEX "OrgChat_organizationId_directKey_key" ON "OrgChat"("organizationId", "directKey");

-- CreateIndex
CREATE UNIQUE INDEX "OrgChat_organizationId_id_key" ON "OrgChat"("organizationId", "id");

-- CreateIndex
CREATE INDEX "OrgChatParticipant_organizationId_memberId_chatId_idx" ON "OrgChatParticipant"("organizationId", "memberId", "chatId");

-- CreateIndex
CREATE INDEX "OrgChatMessage_organizationId_senderId_idx" ON "OrgChatMessage"("organizationId", "senderId");

-- CreateIndex
CREATE INDEX "OrgChatMessage_chatId_createdAt_id_idx" ON "OrgChatMessage"("chatId", "createdAt", "id");

-- CreateIndex
CREATE UNIQUE INDEX "OrgChatMessage_chatId_senderId_clientId_key" ON "OrgChatMessage"("chatId", "senderId", "clientId");

-- AddForeignKey
ALTER TABLE "OrgChat" ADD CONSTRAINT "OrgChat_organizationId_fkey" FOREIGN KEY ("organizationId") REFERENCES "Organization"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "OrgChat" ADD CONSTRAINT "OrgChat_creatorId_fkey" FOREIGN KEY ("creatorId") REFERENCES "OrgMembership"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "OrgChatParticipant" ADD CONSTRAINT "OrgChatParticipant_organizationId_chatId_fkey" FOREIGN KEY ("organizationId", "chatId") REFERENCES "OrgChat"("organizationId", "id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "OrgChatParticipant" ADD CONSTRAINT "OrgChatParticipant_organizationId_memberId_fkey" FOREIGN KEY ("organizationId", "memberId") REFERENCES "OrgMembership"("organizationId", "id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "OrgChatMessage" ADD CONSTRAINT "OrgChatMessage_organizationId_chatId_fkey" FOREIGN KEY ("organizationId", "chatId") REFERENCES "OrgChat"("organizationId", "id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "OrgChatMessage" ADD CONSTRAINT "OrgChatMessage_organizationId_senderId_fkey" FOREIGN KEY ("organizationId", "senderId") REFERENCES "OrgMembership"("organizationId", "id") ON DELETE CASCADE ON UPDATE CASCADE;

ALTER TABLE "OrgChat" ADD CONSTRAINT "OrgChat_kind" CHECK (num_nonnulls("name", "directKey") = 1);
ALTER TABLE "OrgChat" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "OrgChatParticipant" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "OrgChatMessage" ENABLE ROW LEVEL SECURITY;

-- Historical privacy requests stay outside the workspace administrator queue.
ALTER TABLE "data_requests" ADD COLUMN "organizationId" UUID;
CREATE INDEX "data_requests_organizationId_createdAt_id_idx" ON "data_requests"("organizationId", "createdAt", "id");
