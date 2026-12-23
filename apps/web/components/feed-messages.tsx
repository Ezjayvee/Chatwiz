"use client";
import { lazy, Suspense, useEffect, useState } from "react";
import { useViewer } from "../lib/community";
import { Dialog } from "./dialog";
import { Icon } from "./icon";
import { useMessageInbox } from "./message-inbox";

const Inbox = lazy(() => import("./feed-inbox"));
const loading = <p className="loading-row" role="status">Opening inbox…</p>;

export function FeedMessages() {
  const viewer = useViewer();
  const { unread } = useMessageInbox();
  const [wide, setWide] = useState(false);
  const [open, setOpen] = useState(false);
  useEffect(() => {
    const media = window.matchMedia("(min-width: 64.01rem)");
    const resize = () => setWide(media.matches);
    resize();
    media.addEventListener("change", resize);
    return () => media.removeEventListener("change", resize);
  }, []);
  if (!viewer) return null;
  if (wide && !open) return <aside className="surface feed-inbox" aria-label="Private messages">
    <Suspense fallback={loading}><Inbox key={viewer.memberId} viewer={viewer} /></Suspense>
  </aside>;
  return <>
    <button className="secondary feed-chat-trigger" aria-haspopup="dialog" onClick={() => setOpen(true)}>
      <Icon name="Messages" size={20} />Chats
      {!!unread?.total && <span className="unread-count">{unread.total}<span className="sr-only"> unread</span></span>}
    </button>
    {open && <Dialog title="Private messages" hideTitle onDismiss={() => setOpen(false)}>
      <div className="feed-inbox">
        <Suspense fallback={<>{loading}<button className="secondary" onClick={() => setOpen(false)}>Close messages</button></>}>
          <Inbox key={viewer.memberId} viewer={viewer} close={() => setOpen(false)} />
        </Suspense>
      </div>
    </Dialog>}
  </>;
}
