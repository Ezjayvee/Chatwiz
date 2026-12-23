import { randomUUID } from "node:crypto";
import type { createClient } from "@redis/client";

type Client = ReturnType<typeof createClient>;
let client: Client | undefined;
let bypassUntil = 0;
export const cacheSeconds = { posts: 60, unread: 15 } as const;
const reservationSeconds = 5;
const metrics = { hits: 0, misses: 0, errors: 0 };
const prefix = "chatwiz:v1:";
export const postsKey = (org: string) => prefix + org + ":posts";
export const unreadKey = (org: string, member: string) => prefix + org + ":unread:" + member;
export const cacheReady = () => !!client?.isReady && Date.now() >= bypassUntil;
export const cacheStatus = () => ({ ready: cacheReady(), ...metrics });

export async function startCache(url: string) {
  try {
    const { createClient } = await import("@redis/client");
    client = createClient({
      url, disableOfflineQueue: true, commandsQueueMaxLength: 256,
      commandOptions: { timeout: 75, rejectInFlight: true },
      socket: { connectTimeout: 1000, reconnectStrategy: retries => Math.min(500 * (retries + 1), 15000) }
    });
    client.on("error", () => { metrics.errors++; });
    await client.connect();
  } catch {
    metrics.errors++;
    console.warn("Read cache unavailable. Using PostgreSQL.");
  }
}

export function stopCache() {
  if (client?.isOpen) client.destroy();
  client = undefined;
}

// A committed write deletes the reservation too, so a slow reader cannot refill stale data.
const fill = `
  if redis.call('GET', KEYS[1]) == ARGV[1] then
    return redis.call('SET', KEYS[1], ARGV[2], 'EX', ARGV[3])
  end
  return 0`;

export async function cached<T>(key: string, seconds: number, load: () => Promise<T>): Promise<T> {
  const redis = client;
  if (!redis || !cacheReady()) return load();
  const token = "~" + randomUUID();
  try {
    const current = await redis.set(key, token, {
      condition: "NX", GET: true, expiration: { type: "EX", value: reservationSeconds }
    });
    if (current !== null && !current.startsWith("~")) {
      const result = JSON.parse(current) as T;
      metrics.hits++;
      return result;
    }
    metrics.misses++;
    if (current !== null) return load();
  } catch {
    metrics.errors++;
    return load();
  }
  const result = await load();
  try {
    const payload = JSON.stringify(result);
    if (Buffer.byteLength(payload) <= 512 * 1024) {
      await redis.eval(fill, { keys: [key], arguments: [token, payload, String(seconds)] });
    }
  } catch { metrics.errors++; }
  return result;
}

export async function invalidate(keys: string[]) {
  if (!keys.length || (!client && !process.env.REDIS_URL)) return;
  if (client?.isReady) {
    try {
      await client.del(keys);
      return;
    } catch { metrics.errors++; }
  }
  // After a missed invalidation, bypass old values through their maximum remaining lifetime.
  bypassUntil = Date.now() + (Math.max(...Object.values(cacheSeconds)) + reservationSeconds) * 1000;
}
