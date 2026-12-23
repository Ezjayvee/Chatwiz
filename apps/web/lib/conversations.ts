"use client";
import { useEffect, useState } from "react";
import { useMessageInbox } from "../components/message-inbox";
import type { Conversation } from "./chat-view";
import { type Page, type Viewer, useResource } from "./community";
import { workspaceSocket } from "./updates";

type Options = { selectedId?: string; manage?: boolean; cursor?: string; limit?: number };

export function useConversations(viewer: Viewer | null | undefined, { selectedId, manage, cursor, limit = 50 }: Options) {
  const [connected, setConnected] = useState(false);
  const [updates, setUpdates] = useState(0);
  const memberId = viewer?.memberId;
  const { reload: reloadUnread } = useMessageInbox();
  const query = new URLSearchParams({ limit: String(limit) });
  if (manage) query.set("manage", "1");
  if (cursor) query.set("cursor", cursor);
  const chats = useResource<Page<Conversation>>(viewer ? "/conversations?" + query : null);
  const detail = useResource<Page<Conversation>>(viewer && selectedId ? "/conversations?chatId=" + selectedId + (manage ? "&manage=1" : "") : null);
  const selected = detail.data?.items[0];
  useEffect(() => {
    if (!memberId) return;
    const socket = workspaceSocket();
    setConnected(socket.connected);
    function refreshHistory() { setUpdates(value => value + 1); }
    function refresh() { refreshHistory(); chats.reload(); }
    function connect() { setConnected(true); changed(); }
    function disconnect() { setConnected(false); }
    function changed() { detail.reload(); refresh(); }
    function resume() { if (!document.hidden) changed(); }
    window.addEventListener("focus", resume);
    window.addEventListener("online", resume);
    document.addEventListener("visibilitychange", resume);
    socket.on("connect", connect);
    socket.on("disconnect", disconnect);
    socket.on("message:created", refresh);
    socket.on("chat:changed", changed);
    // A connected socket can miss an event. Keep this clock independent of session refreshes.
    let ticks = 0;
    const fallback = window.setInterval(() => {
      if (document.hidden) return;
      if (!socket.connected || ++ticks % 2 === 0) {
        changed();
        reloadUnread();
      } else if (selectedId) refreshHistory();
    }, 15_000);
    return () => {
      window.clearInterval(fallback);
      window.removeEventListener("focus", resume);
      window.removeEventListener("online", resume);
      document.removeEventListener("visibilitychange", resume);
      socket.off("connect", connect).off("disconnect", disconnect);
      socket.off("chat:changed", changed).off("message:created", refresh);
    };
  }, [memberId, selectedId, chats.reload, detail.reload, reloadUnread]);
  return { connected, updates, chats, detail, selected };
}
