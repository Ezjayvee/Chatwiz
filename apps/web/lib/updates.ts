"use client";
import { useEffect, useState } from "react";
import type { Socket } from "socket.io-client";

export function useWorkspaceSocket(memberId?: string) {
  const [socket, setSocket] = useState<Socket>();
  useEffect(() => {
    if (!memberId) return;
    let disposed = false;
    let retry: number | undefined;
    let client: Socket | undefined;
    async function load() {
      try {
        const { io } = await import("socket.io-client");
        if (disposed) return;
        client = io({ path: "/socket.io", transports: ["websocket"], addTrailingSlash: false, withCredentials: true, autoConnect: false });
        setSocket(client);
      } catch {
        if (!disposed) retry = window.setTimeout(load, 30_000);
      }
    }
    void load();
    return () => {
      disposed = true;
      window.clearTimeout(retry);
      client?.disconnect();
    };
  }, [memberId]);
  return socket;
}

export function useWorkspaceUpdates(reload: () => void) {
  useEffect(() => {
    window.addEventListener("workspace:changed", reload);
    return () => window.removeEventListener("workspace:changed", reload);
  }, [reload]);
}

// Switching tabs often fires focus and visibilitychange together.
export function watchResume(refresh: () => void) {
  let timer: ReturnType<typeof setTimeout> | undefined;
  function resume() {
    clearTimeout(timer);
    if (!document.hidden) timer = setTimeout(refresh, 80);
  }
  window.addEventListener("focus", resume);
  window.addEventListener("online", resume);
  document.addEventListener("visibilitychange", resume);
  return () => {
    clearTimeout(timer);
    window.removeEventListener("focus", resume);
    window.removeEventListener("online", resume);
    document.removeEventListener("visibilitychange", resume);
  };
}

// One refresh per short burst, even when messages arrive in several conversations.
export function watchChatChanges(socket: Socket | undefined, refresh: (ids: Set<string>, roster: boolean) => void) {
  if (!socket) return;
  let timer: ReturnType<typeof setTimeout> | undefined;
  let ids = new Set<string>();
  let roster = false;
  function queue(event: { conversationId?: string } = {}) {
    if (event.conversationId) ids.add(event.conversationId);
    else roster = true;
    if (timer !== undefined) return;
    timer = setTimeout(() => {
      timer = undefined;
      refresh(ids, roster);
      ids = new Set();
      roster = false;
    }, 120);
  }
  function changed() { queue(); }
  socket.on("message:created", queue);
  socket.on("chat:changed", changed);
  return () => {
    clearTimeout(timer);
    socket.off("message:created", queue).off("chat:changed", changed);
  };
}
