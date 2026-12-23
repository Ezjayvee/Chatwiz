import { sharedStore } from "./shared-rate";
import { cacheStatus } from "./read-cache";
import type { PrismaClient } from "@prisma/client";
import { Router } from "express";
import { rateLimit } from "express-rate-limit";
import { sessionAccess } from "./session";
import { requireOrganizationMember } from "./modules/organizations/router";

const bounds = [25, 50, 100, 250, 500, 1000, 2000, 3000, 5000, Infinity];

function histogram() {
  const counts = bounds.map(() => 0);
  let count = 0;
  let errors = 0;
  return {
    add(ms: number, failed: boolean) {
      counts[bounds.findIndex(bound => ms <= bound)]++;
      count++;
      if (failed) errors++;
    },
    summary() {
      let cumulative = 0;
      const upper = bounds.find((_, i) => (cumulative += counts[i]) >= count * 0.95);
      return { count, errors, p95: !count ? "No samples" : upper === Infinity ? "> 5 s" : "≤ " + upper + " ms" };
    }
  };
}

export function createMonitoring(db: PrismaClient, origin: string) {
  const router = Router();
  const sessions = sessionAccess(db, origin);
  const all = histogram(), feed = histogram(), messages = histogram();
  let cleanupFailedAt: Date | null = null;
  let cleanupSucceededAt: Date | null = null;
  const healthLimit = rateLimit({ store: sharedStore(db, "health"), windowMs: 60_000, limit: 60, standardHeaders: true, legacyHeaders: false });
  router.get("/health/live", (_req, res) => { res.json({ status: "ok" }); });
  router.get("/health/ready", healthLimit, async (_req, res) => {
    try {
      await db.$queryRaw`SELECT b."hits", c."official", a."readAt", s."lastSeenAt", p."pinned", m."noticesReadAt" FROM "RateBucket" b, "OrgChat" c, "OrgChatParticipant" a, "sessions" s, "OrgLocation", "OrgEvent", "OrgNotice",
        "OrgRsvp", "OrgPost" p, "OrgMembership" m LIMIT 0`;
      res.json({ status: "ready" });
    } catch {
      res.status(503).json({ status: "unavailable" });
    }
  });
  router.get("/admin/health", async (req, res) => {
    const user = await sessions.require(req);
    await requireOrganizationMember(db, user.organizationId, user.id, true);
    res.json({ uptimeSeconds: Math.floor(process.uptime()), cache: cacheStatus(), requests: all.summary(), feed: feed.summary(),
      messages: messages.summary(), cleanupFailedAt, cleanupSucceededAt });
  });
  router.use((req, res, next) => {
    const start = performance.now();
    const path = req.path;
    res.once("finish", () => {
      const ms = performance.now() - start;
      const failed = res.statusCode >= 500;
      all.add(ms, failed);
      if (req.method === "GET" && /^\/orgs\/[^/]+\/posts$/.test(path)) feed.add(ms, failed);
      if (req.method === "POST" && /^\/conversations\/[^/]+\/messages$/.test(path)) messages.add(ms, failed);
      if (failed || ms > 3000) console.warn(JSON.stringify({ event: "api_request", requestId: res.get("X-Request-Id"),
        status: res.statusCode, durationMs: Math.round(ms) }));
    });
    next();
  });
  return { router, locationCleanup(success: boolean) {
    if (success) cleanupSucceededAt = new Date();
    else cleanupFailedAt = new Date();
  } };
}
