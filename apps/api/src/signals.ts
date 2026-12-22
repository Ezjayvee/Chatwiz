import type { PrismaClient } from "@prisma/client";
import { supabaseCA } from "./supabase-ca";
import postgres from "postgres";
import { z } from "zod";
import { workspaceSlug } from "./session";

const signal = z.object({
  conversationId: z.uuid().optional(),
  users: z.array(z.uuid()).max(100).optional(),
  event: z.enum(["chat:changed", "chat:activity", "message:created", "workspace:changed"])
});
type Signal = z.infer<typeof signal>;

export function createSignals(db: PrismaClient, deliver: (event: Signal) => Promise<void>) {
  const shared = process.env.VERCEL === "1" || process.env.SHARED_REALTIME === "1";
  const channel = "chatwiz_" + workspaceSlug;
  let listener: ReturnType<typeof postgres> | undefined;
  let ready: Promise<unknown> | undefined;
  let clients = 0;
  function release() {
    if (--clients) return;
    const current = listener;
    listener = undefined;
    ready = undefined;
    void current?.end({ timeout: 1 }).catch(() => {});
  }
  async function subscribe() {
    if (!shared) return () => {};
    clients++;
    try {
      if (!listener) {
        // LISTEN needs a session connection. Never forward Prisma's pool options as PostgreSQL settings.
        const url = new URL(process.env.DIRECT_URL!);
        url.search = "";
        const ssl = url.hostname.endsWith(".pooler.supabase.com") ? { ca: supabaseCA } : true;
        listener = postgres(url.toString(), { ssl, max: 1, connect_timeout: 5 });
        ready = listener.listen(channel, raw => {
          try { void deliver(signal.parse(JSON.parse(raw))); }
          catch { console.error("Invalid workspace update."); }
        });
      }
      await ready;
      return release;
    } catch (error) {
      release();
      throw error;
    }
  }
  async function publish(data: Signal) {
    if (!shared) return deliver(data);
    // Bound notification size and keep message content out of the channel.
    try {
      for (let i = 0; i < (data.users?.length ?? 1); i += 100) {
        const payload = JSON.stringify({ ...data, users: data.users?.slice(i, i + 100) });
        await db.$executeRaw`SELECT pg_notify(${channel}, ${payload})`;
      }
    } catch {
      console.error("Workspace signal failed. Clients will refresh from the database.");
      await deliver(data);
    }
  }
  return { publish, subscribe };
}
