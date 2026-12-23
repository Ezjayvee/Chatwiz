"use client";
import { useEffect, useState } from "react";
import { useMessageInbox } from "../components/message-inbox";
import { directFromInbox, type Conversation } from "./chat-view";
import { type Page, type Viewer, useResource } from "./community";
import { watchChatChanges, watchResume } from "./updates";

type Options = { selectedId?: string; manage?: boolean; cursor?: string; limit?: number };

export function useConversations(viewer: Viewer | null | undefined, { selectedId, manage, cursor, limit = 50 }: Options) {
  const [connected, setConnected] = useState(false);
  const [updates, setUpdates] = useState(0);
  const memberId = viewer?.memberId;
  const { reload: reloadUnread, socket } = useMessageInbox();
  const query = new URLSearchParams({ limit: String(limit) });
  if (manage) query.set("manage", "1");
  if (cursor) query.set("cursor", cursor);
  const chats = useResource<Page<Conversation>>(viewer ? "/conversations?" + query : null);
  const direct = !manage ? directFromInbox(chats.data?.items, selectedId) : undefined;
  const detail = useResource<Page<Conversation>>(viewer && selectedId && !direct ? "/conversations?chatId=" + selectedId + (manage ? "&manage=1" : "") : null);
  // Keep the composer mounted if the open conversation scrolls off the inbox page.
  const [previous, setPrevious] = useState<Conversation>();
  useEffect(() => {
    if (direct || detail.data || detail.error || !selectedId) setPrevious(direct);
  }, [direct, detail.data, detail.error, selectedId]);
  const selected = direct ?? detail.data?.items[0] ??
    (!detail.data && !detail.error && previous?.id === selectedId ? previous : undefined);
  useEffect(() => {
    if (!memberId) return;
    const started = performance.now();
    let connectedBefore = !!socket?.connected;
    setConnected(connectedBefore);
    function refreshHistory() { setUpdates(value => value + 1); }
    function connect() {
      setConnected(true);
      if (connectedBefore || selectedId || performance.now() - started > 1000) changed();
      connectedBefore = true;
    }
    function disconnect() { setConnected(false); }
    function changed() {
      chats.reload();
      if (selectedId) { detail.reload(); refreshHistory(); }
    }
    const stopResume = watchResume(changed);
    socket?.on("connect", connect);
    socket?.on("disconnect", disconnect);
    const unsubscribe = watchChatChanges(socket, (ids, roster) => {
      if (document.hidden) return;
      if (roster) { changed(); return; }
      chats.reload();
      if (selectedId && ids.has(selectedId)) refreshHistory();
    });
    // A connected socket can miss an event. Keep this clock independent of session refreshes.
    let ticks = 0;
    const fallback = window.setInterval(() => {
      if (document.hidden) return;
      if (!socket?.connected || ++ticks % 2 === 0) {
        changed();
        reloadUnread();
      } else if (selectedId) refreshHistory();
    }, 15_000);
    return () => {
      window.clearInterval(fallback);
      stopResume();
      socket?.off("connect", connect).off("disconnect", disconnect);
      unsubscribe?.();
    };
  }, [memberId, selectedId, socket, chats.reload, detail.reload, reloadUnread]);
  return { connected, updates, chats, detail, selected };
}
