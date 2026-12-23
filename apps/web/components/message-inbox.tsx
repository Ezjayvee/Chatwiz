"use client";
import { createContext, useContext, useEffect, type ReactNode } from "react";
import { useResource } from "../lib/community";
import { useWorkspaceUpdates, workspaceSocket } from "../lib/updates";
import { useLocationSharing } from "./location-sharing";

type Unread = { memberId: string; total: number; byChat: Record<string, number> };
const Inbox = createContext<{ unread?: Unread; reload: () => void } | null>(null);
export const useMessageInbox = () => useContext(Inbox)!;

export function MessageInbox({ children }: { children: ReactNode }) {
  const memberId = useLocationSharing().viewer?.memberId;
  const { data, reload } = useResource<Unread>(memberId ? "/conversations/unread" : null);
  useWorkspaceUpdates(reload);
  useEffect(() => {
    if (!memberId) return;
    const socket = workspaceSocket();
    function resume() { if (!document.hidden) reload(); }
    socket.on("message:created", reload);
    socket.on("chat:changed", reload);
    window.addEventListener("focus", resume);
    window.addEventListener("online", resume);
    document.addEventListener("visibilitychange", resume);
    return () => {
      socket.off("message:created", reload).off("chat:changed", reload);
      window.removeEventListener("focus", resume);
      window.removeEventListener("online", resume);
      document.removeEventListener("visibilitychange", resume);
    };
  }, [memberId, reload]);
  return <Inbox.Provider value={{ unread: data?.memberId === memberId ? data : undefined, reload }}>
    {children}
  </Inbox.Provider>;
}
