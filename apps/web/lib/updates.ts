"use client";
import { useEffect } from "react";
import { io, type Socket } from "socket.io-client";

let socket: Socket | undefined;
export function workspaceSocket() {
  socket ??= io({ path: "/socket.io", transports: ["websocket"], addTrailingSlash: false, withCredentials: true, autoConnect: false });
  return socket;
}
export function useWorkspaceUpdates(reload: () => void) {
  useEffect(() => {
    window.addEventListener("workspace:changed", reload);
    return () => window.removeEventListener("workspace:changed", reload);
  }, [reload]);
}
