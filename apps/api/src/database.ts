import type { Prisma } from "@prisma/client";

export function runtimeDatabaseOptions(env: Record<string, string | undefined> = process.env): Prisma.PrismaClientOptions {
  if (env.VERCEL !== "1" || !env.DATABASE_URL) return {};
  const url = new URL(env.DATABASE_URL);
  if (!url.hostname.endsWith(".pooler.supabase.com") || !["", "5432", "6543"].includes(url.port)) return {};

  // Short-lived API instances must not reserve Supavisor sessions needed by LISTEN.
  url.port = "6543";
  url.searchParams.set("pgbouncer", "true");
  if (url.searchParams.get("connection_limit") !== "1") url.searchParams.set("connection_limit", "2");
  if (!url.searchParams.has("pool_timeout")) url.searchParams.set("pool_timeout", "10");
  return { datasourceUrl: url.toString() };
}
