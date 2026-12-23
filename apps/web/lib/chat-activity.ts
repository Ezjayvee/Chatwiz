"use client";
import { useEffect, useRef, useState } from "react";
import { useMessageInbox } from "../components/message-inbox";
import { api } from "./api";

type Peer = {
  handle: string; online: boolean; typingMs: number;
  joinedAt: string; deliveredAt: string | null; readAt: string | null;
};

export function useChatActivity(chatId: string, incoming?: string) {
  const { reload: reloadUnread, socket } = useMessageInbox();
  const path = "/conversations/" + chatId + "/activity";
  const [peers, setPeers] = useState<Peer[]>([]);
  const [typing, setTyping] = useState<string[]>([]);
  const lastTyped = useRef(0);
  const target = useRef<HTMLElement>(null);
  useEffect(() => {
    let sequence = 0;
    let expiry: number | undefined;
    let queued: number | undefined;
    async function refresh() {
      if (document.hidden) return;
      const version = ++sequence;
      const data = await api<Peer[]>(path).catch(() => []);
      if (version !== sequence) return;
      setPeers(data);
      window.clearTimeout(expiry);
      const start = Date.now();
      function update() {
        const elapsed = Date.now() - start;
        const active = data.filter(peer => peer.typingMs > elapsed);
        setTyping(active.map(peer => "@" + peer.handle));
        if (active.length) expiry = window.setTimeout(update, Math.min(...active.map(peer => peer.typingMs)) - elapsed);
      }
      update();
    }
    function changed(event: { conversationId: string }) {
      if (event.conversationId !== chatId || queued !== undefined) return;
      queued = window.setTimeout(() => {
        queued = undefined;
        void refresh();
      }, 120);
    }
    socket?.on("chat:activity", changed);
    socket?.on("connect", refresh);
    document.addEventListener("visibilitychange", refresh);
    const timer = window.setInterval(refresh, 30_000);
    void refresh();
    return () => {
      sequence++;
      window.clearTimeout(queued);
      window.clearTimeout(expiry);
      window.clearInterval(timer);
      document.removeEventListener("visibilitychange", refresh);
      socket?.off("chat:activity", changed).off("connect", refresh);
    };
  }, [path, chatId, socket]);

  useEffect(() => {
    if (!incoming || !target.current) return;
    let visible = false, delivered = false, done = false, pending = false;
    let retry: number | undefined;
    async function check() {
      if (pending || done || document.hidden) return;
      const read = visible && document.hasFocus();
      if (delivered && !read) return;
      window.clearTimeout(retry);
      pending = true;
      try {
        await api(path, "PUT", { messageId: incoming, read });
        if (done) return;
        delivered = true;
        if (read) {
          done = true;
          reloadUnread();
        }
      } catch {
        if (!done) retry = window.setTimeout(check, 15_000);
      } finally {
        pending = false;
      }
      // The message may have become visible while its delivery receipt was in flight.
      if (delivered && !read) void check();
    }
    const observer = new IntersectionObserver(([entry]) => { visible = entry.isIntersecting; void check(); });
    observer.observe(target.current);
    window.addEventListener("online", check);
    window.addEventListener("focus", check);
    document.addEventListener("visibilitychange", check);
    return () => {
      done = true;
      window.clearTimeout(retry);
      observer.disconnect();
      window.removeEventListener("online", check);
      window.removeEventListener("focus", check);
      document.removeEventListener("visibilitychange", check);
    };
  }, [path, incoming, reloadUnread]);

  function signal(active: boolean) {
    if (active ? Date.now() - lastTyped.current < 2500 : !lastTyped.current) return;
    lastTyped.current = active ? Date.now() : 0;
    void api(path, "PUT", { typing: active }).catch(() => {});
  }
  function receipt(sent: string) {
    const recipients = peers.filter(peer => peer.joinedAt <= sent);
    const read = recipients.filter(peer => peer.readAt && peer.readAt >= sent).length;
    const delivered = recipients.filter(peer => peer.deliveredAt && peer.deliveredAt >= sent).length;
    if (recipients.length > 1) return "Sent · Delivered " + delivered + " · Read " + read;
    return read ? "Read" : delivered ? "Delivered" : "Sent";
  }
  return { target, signal, receipt, typing, online: peers.filter(peer => peer.online).length };
}
