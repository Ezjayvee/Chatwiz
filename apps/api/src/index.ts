import "dotenv/config";
import cookieParser from "cookie-parser";
import express from "express";
import helmet from "helmet";
import { randomUUID } from "node:crypto";
import { createServer } from "node:http";
import { PrismaClient } from "@prisma/client";
import { runtimeDatabaseOptions } from "./database";
import { startCache, stopCache } from "./read-cache";
import { createAuthRouter } from "./modules/auth/router";
import { createMessagesRouter } from "./modules/messages/router";
import { createOrganizationsRouter } from "./modules/organizations/router";
import { createOrganizationPostsRouter } from "./modules/threads/organization-router";
import { HttpError } from "./session";
import { createRealtime } from "./realtime";
import { createMonitoring } from "./monitoring";
import { createEventsRouter } from "./modules/events/router";
import { createLocationRouter } from "./modules/geolocation/workspace";
import { ZodError } from "zod";

const db = new PrismaClient(runtimeDatabaseOptions());
const origin = new URL(process.env.APP_ORIGIN ?? "http://localhost:3000").origin;
if ((process.env.NODE_ENV === "production" || process.env.VERCEL_ENV === "production") && !origin.startsWith("https://")) {
  throw new Error("Production requires an HTTPS APP_ORIGIN.");
}
const app = express();
const monitoring = createMonitoring(db, origin);
const server = createServer(app);
if (process.env.REDIS_URL) {
  void startCache(process.env.REDIS_URL);
  server.once("close", stopCache);
}
const { publish, notify } = createRealtime(server, db, origin);
app.disable("x-powered-by");
app.set("trust proxy", process.env.VERCEL === "1" || process.env.RENDER === "true" ? 1 : "loopback");
app.use(helmet());
app.use("/api/v1", (request, response, next) => {
  response.set("Cache-Control", "no-store");
  response.set("X-Request-Id", randomUUID());
  if (!["GET", "HEAD", "OPTIONS"].includes(request.method) && request.get("origin") !== origin) {
    return next(new HttpError(403, "Request origin is invalid."));
  }
  next();
}, express.json({ limit: "1mb" }), cookieParser(), monitoring.router, createAuthRouter(db, origin),
createOrganizationsRouter(db, origin),
createLocationRouter(db, origin),
createOrganizationPostsRouter(db, origin, notify),
createEventsRouter(db, origin, notify),
createMessagesRouter(db, origin, publish));
app.use((_request, response) => { response.status(404).json({ error: "Endpoint unavailable." }); });
const handleError: express.ErrorRequestHandler = (error, request, response, _next) => {
  const organizationRoute = /^\/api\/v1\/(orgs\/|auth\/invitations\/|me\/organizations(?:\?|$))/.test(request.originalUrl);
  function reply(status: number, code: string, message: string) {
    response.status(status).json({
      error: organizationRoute ? { code, message, requestId: response.get("X-Request-Id") } : message
    });
  }
  if (error instanceof ZodError) {
    reply(400, "INVALID_INPUT", error.issues[0]?.message ?? "Invalid input.");
    return;
  }
  if (error instanceof HttpError) {
    const codes: Record<number, string> = {
      401: "UNAUTHENTICATED", 403: "FORBIDDEN", 404: "NOT_FOUND",
      409: "CONFLICT", 410: "GONE", 429: "RATE_LIMITED", 502: "EMAIL_DELIVERY_UNCONFIRMED"
    };
    reply(error.status, codes[error.status] ?? "REQUEST_FAILED", error.message);
    return;
  }
  if (error.status === 400 || error.status === 413) {
    reply(error.status, "INVALID_BODY", "Invalid or oversized request body.");
    return;
  }
  if (error.code === "P2002") {
    reply(409, "CONFLICT", "A record with these details already exists.");
    return;
  }
  if (error.code === "P2025" || error.code === "P2003") {
    reply(404, "NOT_FOUND", "The requested record is unavailable.");
    return;
  }
  console.error("API request failed", error?.code ?? error?.name, response.get("X-Request-Id"));
  if ((error.code === "P2028" || error.code === "P2024") && /^\/api\/v1\/conversations\/[^/]+\/(messages|activity)$/.test(request.path)) {
    response.set("Retry-After", "3");
    reply(503, "CHAT_UNAVAILABLE", "Chat is temporarily busy. Please retry in a few seconds.");
    return;
  }
  reply(500, "INTERNAL_ERROR", "Something went wrong. Please try again.");
};
app.use(handleError);
export { db, monitoring };
export default server;
