import { createSignals } from "./signals";
import type { PrismaClient } from "@prisma/client";
import type { Server as HttpServer } from "node:http";
import { Server } from "socket.io";
import { tokenHash } from "./modules/auth/security";
import { activeAccount, activeMembership, readSession, sessionCookie } from "./session";

export function createRealtime(server: HttpServer, db: PrismaClient, origin: string) {
  const io = new Server(server, {
    addTrailingSlash: false,
    maxHttpBufferSize: 4096,
    allowRequest(request, accept) {
      const suppliedOrigin = request.headers.origin;
      accept(null, suppliedOrigin === origin || (!suppliedOrigin && request.headers["sec-fetch-site"] === "same-origin"));
    }
  });
  const signals = createSignals(db, data => dispatch(data.conversationId, data.users, data.event));
  const cookie = sessionCookie(origin) + "=";
  io.use(async (socket, next) => {
    const raw = socket.request.headers.cookie?.split(";").map(part => part.trim())
      .find(part => part.startsWith(cookie))?.slice(cookie.length);
    try {
      const user = await readSession(db, raw);
      if (!user) return next(new Error("Sign in to continue."));
      const release = await signals.subscribe();
      if (socket.conn.readyState !== "open") {
        release();
        return next(new Error("Connection closed."));
      }
      socket.conn.once("close", release);
      socket.data.userId = user.id;
      socket.data.hash = tokenHash(raw!);
      next();
    } catch {
      next(new Error("Realtime is temporarily unavailable."));
    }
  });
  io.on("connection", socket => {
    void socket.join(socket.data.userId);
    let lastBeat = 0;
    async function heartbeat() {
      if (Date.now() - lastBeat < 20_000) return;
      lastBeat = Date.now();
      try {
        const result = await db.session.updateMany({
          where: { hash: socket.data.hash, expiresAt: { gt: new Date() } }, data: { lastSeenAt: new Date() }
        });
        if (!result.count) socket.disconnect(true);
      } catch { socket.disconnect(true); }
    }
    void heartbeat();
    socket.on("presence", heartbeat);
  });
  function dispatch(conversationId: string | undefined, users: string[] | undefined, event: string) {
    return (async () => {
      const sockets = await (users ? io.in(users) : io).fetchSockets();
      if (!sockets.length) return;
      const current = await db.session.findMany({
        where: { hash: { in: sockets.map(socket => socket.data.hash) }, expiresAt: { gt: new Date() },
          user: { ...activeAccount(), emailVerifiedAt: { not: null }, organizations: { some: activeMembership } } },
        select: { hash: true, userId: true }
      });
      const sessions = new Map(current.map(row => [row.hash, row.userId]));
      for (const socket of sockets) {
        if (sessions.get(socket.data.hash) === socket.data.userId) socket.emit(event, conversationId ? { conversationId } : {});
        else socket.disconnect(true);
      }
    })().catch(() => console.error("Realtime notification could not be delivered."));
  }
  return {
    publish: (conversationId: string, users: string[], event: "chat:changed" | "chat:activity" | "message:created" = "message:created") =>
      signals.publish({ conversationId, users, event }),
    notify: () => signals.publish({ event: "workspace:changed" })
  };
}
