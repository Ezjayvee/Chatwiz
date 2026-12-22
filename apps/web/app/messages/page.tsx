"use client";
import Link from "next/link";
import { useEffect, useRef, useState } from "react";
import { useChatActivity } from "../../lib/chat-activity";
import { workspaceSocket } from "../../lib/updates";
import { Search } from "../../components/search";
import { Feedback } from "../../components/community";
import { api } from "../../lib/api";
import { type Author, displayDate, type Page, useAction, useResource, useViewer } from "../../lib/community";

type Member = Author & { owner: boolean };
type Conversation = { official: boolean; canPost: boolean; id: string; name: string | null; memberCount: number; members: Member[]; joined: boolean; canManage: boolean };
type Message = { id: string; body: string; sender: { handle: string }; createdAt: string };
const peerOf = (chat: Conversation, viewer: string) => chat.members.find(member => member.handle !== viewer);
const title = (chat: Conversation, viewer: string) => {
  const peer = peerOf(chat, viewer);
  return chat.name ?? peer?.profile?.displayName ?? (peer ? "@" + peer.handle : "Deleted account");
};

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

function History({ chat, viewer, realtime }: { chat: Conversation; viewer: string; realtime: number }) {
  const path = "/conversations/" + chat.id + "/messages";
  const [query, setQuery] = useState("");
  const search = query ? "?q=" + encodeURIComponent(query) : "";
  const history = useResource<Page<Message>>(path + search);
  const peer = chat.name ? undefined : peerOf(chat, viewer);
  const blocks = useResource<{ blocked: { handle: string } }[]>(peer ? "/me/blocks" : null);
  const blocked = blocks.data?.some(row => row.blocked.handle === peer?.handle);
  const [older, setOlder] = useState<Message[]>([]);
  const [next, setNext] = useState<string | null>();
  const [draft, setDraft] = useState("");
  const pendingId = useRef<string | null>(null);
  const log = useRef<HTMLDivElement>(null);
  const action = useAction();
  const rows = [...new Map([...older, ...(history.data?.items ?? [])].map(row => [row.id, row])).values()]
    .sort((left, right) => left.createdAt.localeCompare(right.createdAt) || left.id.localeCompare(right.id));
  const incoming = query ? undefined : rows.slice().reverse().find(row => row.sender.handle !== viewer)?.id;
  const activity = useChatActivity(chat.id, incoming);
  const latestId = rows.at(-1)?.id;
  const cursor = next === undefined ? history.data?.nextCursor : next;
  useEffect(() => { if (realtime) history.reload(); }, [realtime, history.reload]);
  useEffect(() => {
    if (log.current) log.current.scrollTop = log.current.scrollHeight;
  }, [latestId]);
  if (history.error) return <Feedback error={history.error} />;
  return <>
    <span className="muted">{chat.name ? activity.online + " others online" : activity.online ? "Online" : "Offline"}</span>
    {peer && <div className="meta-row">
      <Link className="text-link" href={"/users/" + peer.handle}>@{peer.handle}</Link>
      <button className="secondary" disabled={action.busy || !blocks.data} onClick={() => void action.run(async () => {
        await api("/me/blocks/" + peer.handle, blocked ? "DELETE" : "PUT");
        blocks.reload();
      })}>{blocked ? "Unblock" : "Block"}</button>
    </div>}
    <Feedback error={action.error || blocks.error} />
    <Search label="Search this conversation" value={query} onChange={q => {
      setOlder([]); setNext(undefined); setQuery(q);
    }} />
    {cursor && <button className="secondary" disabled={action.busy} onClick={() => void action.run(async () => {
      const result = await api<Page<Message>>(path + search + (search ? "&" : "?") + "cursor=" + cursor);
      setOlder([...result.items, ...rows]);
      setNext(result.nextCursor);
    })}>Load earlier messages</button>}
    <div className="chat-log stack" ref={log} role="log" aria-label="Conversation">
      {history.data && !rows.length && <p className="muted">{query ? "No matching messages." : "Send the first message."}</p>}
      {!history.data && <p role="status">Loading conversation…</p>}
      {rows.map(message => <article ref={message.id === incoming ? activity.target : undefined} key={message.id} className={message.sender.handle === viewer ? "chat-bubble own" : "chat-bubble"}>
        <div className="meta-row"><strong>{message.sender.handle === viewer ? "You" : "@" + message.sender.handle}</strong>
          <time dateTime={message.createdAt}>{displayDate(message.createdAt)}</time></div>
        <p className="post-copy">{message.body}</p>
        {message.sender.handle === viewer && <small>{activity.receipt(message.createdAt)}</small>}
      </article>)}
    </div>
    {!!activity.typing.length && <span role="status">{activity.typing.join(", ")} {activity.typing.length === 1 ? "is" : "are"} typing...</span>}
    {!query && (!chat.canPost ? <p className="muted">Only admins can post in the official group.</p> : blocked ? <p className="muted">Unblock this person to send a message.</p> : (chat.name || peer) &&
      <form onSubmit={event => {
        event.preventDefault();
        if (!draft.trim()) return;
        pendingId.current ??= crypto.randomUUID();
        void action.run(async () => {
          await api(path, "POST", { body: draft, clientId: pendingId.current });
          activity.signal(false);
          setDraft("");
          pendingId.current = null;
          history.reload();
        });
      }}>
        <label>Message<textarea required maxLength={6000} value={draft} disabled={action.busy}
          onBlur={() => activity.signal(false)} onChange={event => { activity.signal(!!event.target.value.trim()); pendingId.current = null; setDraft(event.target.value); }} placeholder="Write a message" /></label>
        <button className="button" disabled={action.busy || !draft.trim()}>Send message</button>
      </form>)}
  </>;
}

function StartChat({ admin, onCreated }: { admin: boolean; onCreated: (id: string) => void }) {
  const action = useAction();
  const [group, setGroup] = useState(false);
  const [handles, setHandles] = useState("");
  useEffect(() => { setHandles(new URLSearchParams(window.location.search).get("to") ?? ""); }, []);
  return <form onSubmit={event => {
    event.preventDefault();
    const fields = new FormData(event.currentTarget);
    const form = event.currentTarget;
    void action.run(async () => {
      const input = group ? { name: fields.get("name"), handles: handles.split(",").map(item => item.trim()) } : { handle: handles.trim() };
      const chat = await api<{ id: string }>("/conversations", "POST", input);
      setHandles("");
      form.reset();
      onCreated(chat.id);
    });
  }}>
    <h2>Start a conversation</h2>
    {admin && <button type="button" className="secondary" disabled={action.busy} onClick={() => void action.run(async () => {
      const chat = await api<{ id: string }>("/conversations", "POST", { official: true, name: "Official announcements" });
      onCreated(chat.id);
    })}>Create or open official group</button>}
    <div className="action-row">
      <button type="button" className="secondary" aria-pressed={!group} onClick={() => setGroup(false)}>Direct</button>
      <button type="button" className="secondary" aria-pressed={group} onClick={() => setGroup(true)}>Group</button>
    </div>
    {group && <label>Group name<input name="name" maxLength={80} required /></label>}
    <label>{group ? "Member handles" : "Member handle"}<input required value={handles} onChange={event => setHandles(event.target.value)}
      placeholder={group ? "alex, sam" : "alex"} /></label>
    <button className="button" disabled={action.busy}>{group ? "Create group" : "Start chat"}</button>
    <Feedback error={action.error} />
  </form>;
}

export default function MessagesPage() {
  const viewer = useViewer();
  const [manage, setManage] = useState(false);
  const [cursor, setCursor] = useState<string>();
  const [selectedId, setSelectedId] = useState<string>();
  const [connected, setConnected] = useState(false);
  const [updates, setUpdates] = useState(0);
  const query = new URLSearchParams({ limit: "50" });
  if (manage) query.set("manage", "1");
  if (cursor) query.set("cursor", cursor);
  const chats = useResource<Page<Conversation>>(viewer ? "/conversations?" + query : null);
  const detail = useResource<Page<Conversation>>(selectedId ? "/conversations?chatId=" + selectedId + (manage ? "&manage=1" : "") : null);
  const selected = detail.data?.items[0];
  useEffect(() => {
    if (!viewer) return;
    const socket = workspaceSocket();
    setConnected(socket.connected);
    function refresh() { setUpdates(value => value + 1); chats.reload(); }
    function connect() { setConnected(true); changed(); }
    function disconnect() { setConnected(false); }
    function changed() { detail.reload(); refresh(); }
    socket.on("connect", connect);
    socket.on("disconnect", disconnect);
    socket.on("message:created", refresh);
    socket.on("chat:changed", changed);
    let ticks = 0;
    const fallback = window.setInterval(() => {
      if (!document.hidden && (!socket.connected || ++ticks % 4 === 0)) changed();
    }, 15_000);
    return () => {
      window.clearInterval(fallback);
      socket.off("connect", connect).off("disconnect", disconnect);
      socket.off("chat:changed", changed).off("message:created", refresh);
    };
  }, [viewer, chats.reload, detail.reload]);
  return <section className="reading broad stack">
    <div className="page-heading"><h1>Messages</h1>
      {viewer && <span className="muted" role="status">{connected ? "Live updates on" : "Checking for updates"}</span>}
    </div>
    {viewer === null && <div className="surface"><Link className="button" href="/login">Sign in to message members</Link></div>}
    {viewer && <div className="chat-layout">
      <aside className="surface stack">
        <StartChat admin={viewer.role === "ADMIN"} onCreated={id => { setManage(false); setSelectedId(id); setCursor(undefined); chats.reload(); }} />
        <h2 className="divider">{manage ? "All groups" : "My conversations"}</h2>
        {viewer.role === "ADMIN" && <button className="secondary" onClick={() => {
          setManage(!manage); setCursor(undefined); setSelectedId(undefined);
        }}>{manage ? "My conversations" : "Manage groups"}</button>}
        <Feedback error={chats.error || detail.error} />
        {chats.data && !chats.data.items.length && <p className="muted">No conversations yet.</p>}
        {chats.data?.items.map(chat => <button className="chat-contact" key={chat.id} aria-pressed={selectedId === chat.id} onClick={() => setSelectedId(chat.id)}>
          <strong>{title(chat, viewer.handle)}</strong>
          <span>{chat.name ? chat.memberCount + " members" : "Direct message"}</span>
        </button>)}
        {chats.data?.nextCursor && <button className="secondary" onClick={() => setCursor(chats.data?.nextCursor ?? undefined)}>Next page</button>}
        {cursor && <button className="secondary" onClick={() => setCursor(undefined)}>First page</button>}
      </aside>
      {selected ? <section className="surface stack" key={selected.id}>
        <h2>{title(selected, viewer.handle)}</h2>
        {selected.official && <span className="pill">Official group · All active members</span>}
        {selected.name && <GroupMembers chat={selected} reload={() => { chats.reload(); detail.reload(); }} />}
        {selected.joined ? <History chat={selected} viewer={viewer.handle} realtime={updates} />
          : <p className="muted">Only group participants can read messages.</p>}
      </section> : <p className="surface empty">Select a conversation to see your messages.</p>}
    </div>}
  </section>;
}
