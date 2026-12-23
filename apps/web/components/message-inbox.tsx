"use client";
import { createContext, useContext, useEffect, useMemo, type ReactNode } from "react";
import type { Socket } from "socket.io-client";
import { useResource, useViewer } from "../lib/community";
import { useWorkspaceUpdates, useWorkspaceSocket, watchChatChanges } from "../lib/updates";

type Unread = { memberId: string; total: number; byChat: Record<string, number> };
const Inbox = createContext<{ unread?: Unread; reload: () => void; socket?: Socket } | null>(null);
export const useMessageInbox = () => useContext(Inbox)!;

export function MessageInbox({ children }: { children: ReactNode }) {
  const memberId = useViewer()?.memberId;
  const socket = useWorkspaceSocket(memberId);
  const { data, reload } = useResource<Unread>(memberId ? "/conversations/unread" : null);
  useWorkspaceUpdates(reload);
  useEffect(() => {
    if (!memberId) return;
    function resume() { if (!document.hidden) reload(); }
    const unsubscribe = watchChatChanges(socket, reload);
    window.addEventListener("focus", resume);
    window.addEventListener("online", resume);
    document.addEventListener("visibilitychange", resume);
    return () => {
      unsubscribe?.();
      window.removeEventListener("focus", resume);
      window.removeEventListener("online", resume);
      document.removeEventListener("visibilitychange", resume);
    };
  }, [memberId, reload, socket]);
  const value = useMemo(() => ({ unread: data?.memberId === memberId ? data : undefined, reload, socket }),
    [data, memberId, reload, socket]);
  return <Inbox.Provider value={value}>{children}</Inbox.Provider>;
}
