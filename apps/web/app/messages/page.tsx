"use client";
import Link from "next/link";
import { useEffect, useLayoutEffect, useRef, useState } from "react";
import { Dialog } from "../../components/dialog";
import { ConversationHistory } from "../../components/conversation-history";
import { conversationTitle, type Conversation } from "../../lib/chat-view";
import { useConversations } from "../../lib/conversations";
import { useMessageInbox } from "../../components/message-inbox";
import { StartChat } from "../../components/start-chat";
import { Feedback } from "../../components/community";
import { api } from "../../lib/api";
import { useAction, useViewer } from "../../lib/community";

function GroupMembers({ chat, reload }: { chat: Conversation; reload: () => void }) {
  const action = useAction();
  const [handle, setHandle] = useState("");
  function update(target: string, method: "PUT" | "DELETE") {
    void action.run(async () => {
      await api("/conversations/" + chat.id + "/members/" + encodeURIComponent(target.trim()), method);
      setHandle("");
      reload();
    }, method === "PUT" ? "Member added." : "Member removed.");
  }
  return <details className="report" open={!chat.joined}>
    <summary>{chat.members.length} members</summary>
    <div className="stack divider">
      {chat.members.map(member => <div className="meta-row" key={member.handle}>
        <span>@{member.handle}{member.owner ? " · Creator" : ""}</span>
        {chat.canManage && !member.owner && <button className="secondary" disabled={action.busy}
          onClick={() => update(member.handle, "DELETE")} aria-label={"Remove " + member.handle}>Remove</button>}
      </div>)}
      {chat.canManage && <form className="inline-form" onSubmit={event => { event.preventDefault(); update(handle, "PUT"); }}>
        <input aria-label="Member handle" placeholder="Member handle" value={handle} onChange={event => setHandle(event.target.value)}
          pattern="[A-Za-z0-9_]{3,24}" required />
        <button className="button" disabled={action.busy}>Add member</button>
      </form>}
      <Feedback error={action.error} notice={action.notice} />
    </div>
  </details>;
}

export default function MessagesPage() {
  const viewer = useViewer();
  const { unread } = useMessageInbox();
  const [manage, setManage] = useState(false);
  const [cursor, setCursor] = useState<string>();
  const [selectedId, setSelectedId] = useState<string>();
  const [starting, setStarting] = useState(false);
  const thread = useRef<HTMLElement>(null);
  const origin = useRef<HTMLButtonElement | null>(null);
  const newChat = useRef<HTMLButtonElement>(null);
  useEffect(() => {
    if (new URLSearchParams(window.location.search).has("to")) setStarting(true);
  }, []);
  useLayoutEffect(() => {
    if (selectedId) {
      thread.current?.focus({ preventScroll: true });
      if (window.matchMedia("(max-width: 760px)").matches) thread.current?.scrollIntoView({ block: "start" });
    } else if (origin.current) {
      (origin.current.isConnected ? origin.current : newChat.current)?.focus();
      origin.current = null;
    }
  }, [selectedId]);
  const { connected, updates, chats, detail, selected } = useConversations(viewer, { selectedId, manage, cursor });
  return <section className="reading broad stack">
    <div className="page-heading"><h1>Messages</h1>
      {viewer && <span className="muted" role="status">{connected ? "Live updates on" : "Checking for updates"}</span>}
    </div>
    {viewer === null && <div className="surface"><Link className="button" href="/login">Sign in to message members</Link></div>}
    {viewer && <div className="chat-layout" data-open={!!selectedId}>
      <aside className="surface stack">
        <div className="page-heading">
          <h2>{manage ? "All groups" : "Inbox"}</h2>
          <button className="button" ref={newChat} aria-haspopup="dialog" onClick={() => setStarting(true)}>New chat</button>
        </div>
        {starting && <Dialog title="New chat" onDismiss={() => setStarting(false)}>
          <StartChat admin={viewer.role === "ADMIN"} onCreated={id => {
            origin.current = newChat.current;
            setStarting(false); setManage(false); setSelectedId(id); setCursor(undefined); chats.reload();
          }} />
          <button className="secondary" onClick={() => setStarting(false)}>Cancel</button>
        </Dialog>}
        {viewer.role === "ADMIN" && <button className="secondary" onClick={() => {
          setManage(!manage); setCursor(undefined); setSelectedId(undefined);
        }}>{manage ? "My conversations" : "Manage groups"}</button>}
        <Feedback error={chats.error} />
        {chats.error && <button className="secondary" onClick={chats.reload}>Retry inbox</button>}
        {!chats.data && !chats.error && <p className="loading-row" role="status">Loading conversations…</p>}
        {chats.data && !chats.data.items.length && <p className="muted">No conversations yet.</p>}
        {chats.data?.items.map(chat => <button className="chat-contact" key={chat.id} aria-pressed={selectedId === chat.id} onClick={event => {
          origin.current = event.currentTarget;
          setSelectedId(chat.id);
        }}>
          <span className="meta-row">
            <strong>{conversationTitle(chat, viewer.handle)}</strong>
            {!!unread?.byChat[chat.id] && <strong className="pill">{unread.byChat[chat.id]} unread</strong>}
          </span>
          <span>{chat.name ? chat.memberCount + " members" : "Direct message"}</span>
        </button>)}
        {chats.data?.nextCursor && <button className="secondary" onClick={() => setCursor(chats.data?.nextCursor ?? undefined)}>Next page</button>}
        {cursor && <button className="secondary" onClick={() => setCursor(undefined)}>First page</button>}
      </aside>
      {selectedId ? <section ref={thread} tabIndex={-1} aria-label="Selected conversation" className="surface stack chat-thread" key={selectedId}>
        <button className="text-link back-inbox" onClick={() => setSelectedId(undefined)}>← Back to inbox</button>
        {detail.error ? <><Feedback error={detail.error} /><button className="secondary" onClick={detail.reload}>Retry</button></> :
          !selected ? <p role="status">{detail.data ? "Conversation unavailable." : "Opening conversation…"}</p> : <>
        <h2>{conversationTitle(selected, viewer.handle)}</h2>
        {selected.official && <span className="pill">Official group · All active members</span>}
        {selected.name && <GroupMembers chat={selected} reload={() => { chats.reload(); detail.reload(); }} />}
        {selected.joined ? <ConversationHistory chat={selected} viewer={viewer.handle} realtime={updates} />
          : <p className="muted">Only group participants can read messages.</p>}
        </>}
      </section> : <p className="surface empty">Select a conversation to see your messages.</p>}
    </div>}
  </section>;
}
