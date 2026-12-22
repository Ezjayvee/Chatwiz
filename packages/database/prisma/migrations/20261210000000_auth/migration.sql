CREATE TYPE "Role" AS ENUM ('MEMBER', 'ADMIN');
CREATE TYPE "AccountStatus" AS ENUM ('ACTIVE', 'SUSPENDED', 'BANNED');
CREATE TYPE "TokenPurpose" AS ENUM ('VERIFY_EMAIL', 'RESET_PASSWORD');
CREATE TYPE "Visibility" AS ENUM ('PUBLIC', 'MEMBERS', 'PRIVATE');
CREATE TYPE "DataRequestKind" AS ENUM ('ACCESS', 'CORRECTION', 'EXPORT');

CREATE TABLE "users" (
  "id" UUID PRIMARY KEY,
  "email" TEXT NOT NULL,
  "handle" TEXT NOT NULL,
  "passwordHash" TEXT NOT NULL,
  "emailVerifiedAt" TIMESTAMP(3),
  "role" "Role" NOT NULL DEFAULT 'MEMBER',
  "status" "AccountStatus" NOT NULL DEFAULT 'ACTIVE',
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP
);
CREATE UNIQUE INDEX "users_email_key" ON "users" ("email");
CREATE UNIQUE INDEX "users_handle_key" ON "users" ("handle");

CREATE TABLE "profiles" (
  "userId" UUID PRIMARY KEY REFERENCES "users" ("id") ON DELETE CASCADE ON UPDATE CASCADE,
  "displayName" TEXT NOT NULL,
  "bio" TEXT NOT NULL DEFAULT '',
  "avatar" BYTEA
);
CREATE TABLE "privacy_settings" (
  "userId" UUID PRIMARY KEY REFERENCES "users" ("id") ON DELETE CASCADE ON UPDATE CASCADE,
  "visibility" "Visibility" NOT NULL DEFAULT 'MEMBERS',
  "allowMessages" BOOLEAN NOT NULL DEFAULT true,
  "locationOptIn" BOOLEAN NOT NULL DEFAULT false
);
CREATE TABLE "sessions" (
  "hash" TEXT PRIMARY KEY,
  "userId" UUID NOT NULL REFERENCES "users" ("id") ON DELETE CASCADE ON UPDATE CASCADE,
  "expiresAt" TIMESTAMP(3) NOT NULL
);
CREATE INDEX "sessions_userId_idx" ON "sessions" ("userId");
CREATE INDEX "sessions_expiresAt_idx" ON "sessions" ("expiresAt");

CREATE TABLE "auth_tokens" (
  "hash" TEXT PRIMARY KEY,
  "userId" UUID NOT NULL REFERENCES "users" ("id") ON DELETE CASCADE ON UPDATE CASCADE,
  "purpose" "TokenPurpose" NOT NULL,
  "expiresAt" TIMESTAMP(3) NOT NULL
);
CREATE UNIQUE INDEX "auth_tokens_userId_purpose_key" ON "auth_tokens" ("userId", "purpose");
CREATE INDEX "auth_tokens_expiresAt_idx" ON "auth_tokens" ("expiresAt");

CREATE TABLE "privacy_events" (
  "id" UUID PRIMARY KEY,
  "userId" UUID NOT NULL REFERENCES "users" ("id") ON DELETE CASCADE ON UPDATE CASCADE,
  "purpose" TEXT NOT NULL,
  "version" TEXT NOT NULL,
  "granted" BOOLEAN NOT NULL,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP
);
CREATE INDEX "privacy_events_userId_createdAt_idx" ON "privacy_events" ("userId", "createdAt");

CREATE TABLE "data_requests" (
  "id" UUID PRIMARY KEY,
  "userId" UUID NOT NULL REFERENCES "users" ("id") ON DELETE CASCADE ON UPDATE CASCADE,
  "kind" "DataRequestKind" NOT NULL,
  "details" TEXT NOT NULL DEFAULT '',
  "status" TEXT NOT NULL DEFAULT 'PENDING',
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP
);
CREATE INDEX "data_requests_userId_createdAt_idx" ON "data_requests" ("userId", "createdAt");

-- Supabase can expose public tables through PostgREST. The app's server role
-- owns or has explicit database privileges. Browser roles get no policies.
ALTER TABLE "users" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "profiles" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "privacy_settings" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "sessions" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "auth_tokens" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "privacy_events" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "data_requests" ENABLE ROW LEVEL SECURITY;
