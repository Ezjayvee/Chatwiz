import type { PrismaClient } from "@prisma/client";
import type { Store } from "express-rate-limit";
import { createHash } from "node:crypto";

export function sharedStore(db: PrismaClient, scope: string): Store | undefined {
  if (process.env.VERCEL !== "1" && process.env.SHARED_LIMITS !== "1") return;
  let windowMs: number;
  const keyFor = (id: string) => createHash("sha256").update(scope + ":" + id).digest("hex");
  return {
    prefix: scope + ":",
    init(options) { windowMs = options.windowMs; },
    async increment(id) {
      const [row] = await db.$queryRaw<{ totalHits: number; resetTime: Date }[]>`
        INSERT INTO "RateBucket" ("key", "hits", "expiresAt")
        VALUES (${keyFor(id)}, 1, timezone('UTC', now()) + ${windowMs} * interval '1 millisecond')
        ON CONFLICT ("key") DO UPDATE SET
          "hits" = CASE WHEN "RateBucket"."expiresAt" <= timezone('UTC', now()) THEN 1 ELSE "RateBucket"."hits" + 1 END,
          "expiresAt" = CASE WHEN "RateBucket"."expiresAt" <= timezone('UTC', now())
            THEN excluded."expiresAt" ELSE "RateBucket"."expiresAt" END
        RETURNING "hits" AS "totalHits", "expiresAt" AS "resetTime"`;
      return row;
    },
    async decrement(id) {
      await db.rateBucket.updateMany({ where: { key: keyFor(id), hits: { gt: 0 } }, data: { hits: { decrement: 1 } } });
    },
    async resetKey(id) { await db.rateBucket.deleteMany({ where: { key: keyFor(id) } }); }
  };
}
