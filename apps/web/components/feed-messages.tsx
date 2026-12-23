"use client";
import Link from "next/link";
import { useEffect, useLayoutEffect, useRef, useState } from "react";
import { conversationTitle, peerOf, type Conversation } from "../lib/chat-view";
import { useViewer, type Viewer } from "../lib/community";
import { useConversations } from "../lib/conversations";
import { Feedback } from "./community";
import { ConversationHistory } from "./conversation-history";
import { Dialog } from "./dialog";
import { Icon } from "./icon";
import { useMessageInbox } from "./message-inbox";
import { StartChat } from "./start-chat";

function Contact({ chat, viewer, count, open }: {
  chat: Conversation; viewer: string; count?: number; open: () => void;
}) {
  const name = conversationTitle(chat, viewer);
  const peer = peerOf(chat, viewer);
  const description = chat.official ? "Official group" : chat.name ? chat.memberCount + " members" :
    peer ? "@" + peer.handle : "Direct message";
  return <button className="feed-contact" onClick={open}>
    <span className="initial" aria-hidden="true">
      {chat.name ? <Icon name="Members" size={20} /> : Array.from(name.replace(/^@/, ""))[0]?.toUpperCase()}
    </span>
    <span><strong>{name}</strong><small>{description}</small></span>
    {!!count && <span className="unread-count">{count}<span className="sr-only"> unread</span></span>}
  </button>;
}

function Inbox({ viewer, close }: { viewer: Viewer; close?: () => void }) {
  const { unread } = useMessageInbox();
  const [selectedId, setSelectedId] = useState<string>();
  const [starting, setStarting] = useState(false);
  const { chats, detail, selected, updates, connected } = useConversations(viewer, { selectedId, limit: 8 });
  const back = useRef<HTMLButtonElement>(null);
  const previous = useRef<string | undefined>(undefined);
  const contacts = useRef<HTMLDivElement>(null);
  const create = useRef<HTMLButtonElement>(null);
  const rows = chats.data?.items.filter(chat => chat.joined);

  useLayoutEffect(() => {
    if (selectedId === previous.current) return;
    if (selectedId) back.current?.focus({ preventScroll: true });
    else if (previous.current) {
      const index = rows?.findIndex(chat => chat.id === previous.current);
      const row = index === undefined ? null : contacts.current?.querySelectorAll("button")[index];
      (row ?? create.current)?.focus();
    }
    previous.current = selectedId;
  }, [selectedId, rows]);

  return <>
    <div className="inbox-heading">
      {selectedId && <button className="icon-control" aria-label="Back to inbox" ref={back} onClick={() => setSelectedId(undefined)}>
        <Icon name="Back" size={20} />
      </button>}
      <h2>{selected ? conversationTitle(selected, viewer.handle) : "Messages"}</h2>
      {!selectedId && <button className="icon-control" aria-label="New chat" title="New chat" aria-haspopup="dialog" ref={create} onClick={() => setStarting(true)}>
        <Icon name="Write" size={20} />
      </button>}
      {close && <button className="icon-control" aria-label="Close messages" onClick={close}><Icon name="Close" size={22} /></button>}
    </div>
    {starting && <Dialog title="New chat" onDismiss={() => setStarting(false)}>
      <StartChat admin={viewer.role === "ADMIN"} onCreated={id => {
        setStarting(false);
        setSelectedId(id);
        chats.reload();
      }} />
      <button className="secondary" onClick={() => setStarting(false)}>Cancel</button>
    </Dialog>}
    {!connected && <small className="muted" role="status">Checking for updates…</small>}
    {selectedId ? <div className="feed-thread stack" key={selectedId}>
      {detail.error ? <><Feedback error={detail.error} /><button className="secondary" onClick={detail.reload}>Retry conversation</button></> :
        selected?.joined ? <ConversationHistory chat={selected} viewer={viewer.handle} realtime={updates} /> :
        <p role="status">{detail.data ? "Conversation unavailable." : "Opening conversation…"}</p>}
    </div> : <>
      <Feedback error={chats.error} />
      {chats.error && <button className="secondary" onClick={chats.reload}>Retry inbox</button>}
      {!rows && !chats.error && <p className="loading-row" role="status">Loading conversations…</p>}
      {rows?.length === 0 && <p className="empty">No conversations yet. Start a new chat.</p>}
      <div ref={contacts} className="feed-contacts">
        {rows?.map(chat => <Contact key={chat.id} viewer={viewer.handle} chat={chat}
          count={unread?.byChat[chat.id]} open={() => setSelectedId(chat.id)} />)}
      </div>
      <Link className="open-post" href="/messages">View all messages <Icon name="Arrow" size={16} /></Link>
    </>}
  </>;
}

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
    <Inbox key={viewer.memberId} viewer={viewer} />
  </aside>;
  return <>
    <button className="secondary feed-chat-trigger" aria-haspopup="dialog" onClick={() => setOpen(true)}>
      <Icon name="Messages" size={20} />Chats
      {!!unread?.total && <span className="unread-count">{unread.total}<span className="sr-only"> unread</span></span>}
    </button>
    {open && <Dialog title="Private messages" hideTitle onDismiss={() => setOpen(false)}>
      <div className="feed-inbox"><Inbox key={viewer.memberId} viewer={viewer} close={() => setOpen(false)} /></div>
    </Dialog>}
  </>;
}
