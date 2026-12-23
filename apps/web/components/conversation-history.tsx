"use client";
import Link from "next/link";
import { useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import { api } from "../lib/api";
import { continuesGroup, mergeMessages, peerOf, type Conversation, type ChatMessage as Message } from "../lib/chat-view";
import { useChatActivity } from "../lib/chat-activity";
import { displayDate, type Page, useAction, useResource } from "../lib/community";
import { Feedback } from "./community";
import { MessageComposer } from "./message-composer";
import { Search } from "./search";

export function ConversationHistory({ chat, viewer, realtime }: { chat: Conversation; viewer: string; realtime: number }) {
  const path = "/conversations/" + chat.id + "/messages";
  const [query, setQuery] = useState("");
  const search = query ? "?q=" + encodeURIComponent(query) : "";
  const history = useResource<Page<Message>>(path + search);
  const peer = chat.name ? undefined : peerOf(chat, viewer);
  const blocks = useResource<{ blocked: { handle: string } }[]>(peer ? "/me/blocks" : null);
  const blocked = blocks.data?.some(row => row.blocked.handle === peer?.handle);
  const [older, setOlder] = useState<Message[]>([]);
  const [next, setNext] = useState<string | null>();
  const [sent, setSent] = useState<Message[]>([]);
  const [away, setAway] = useState(false);
  const [newMessages, setNewMessages] = useState(false);
  const follow = useRef(true);
  const anchor = useRef<{ height: number; top: number } | null>(null);
  const searchVersion = useRef(0);
  const log = useRef<HTMLDivElement>(null);
  const action = useAction();
  const rows = useMemo(() => history.error ? [] : mergeMessages(older, query ? [] : sent, history.data?.items ?? []),
    [history.error, history.data, older, sent, query]);
  const incoming = useMemo(() => {
    if (query) return;
    for (let i = rows.length - 1; i >= 0; i--) {
      if (rows[i].sender.handle !== viewer) return rows[i].id;
    }
  }, [rows, viewer, query]);
  const activity = useChatActivity(chat.id, incoming);
  const latestId = rows.at(-1)?.id;
  const cursor = next === undefined ? history.data?.nextCursor : next;
  const lastUpdate = useRef(realtime);
  useEffect(() => {
    if (lastUpdate.current === realtime) return;
    lastUpdate.current = realtime;
    history.reload();
  }, [realtime, history.reload]);
  const jump = () => {
    follow.current = true;
    setAway(false);
    setNewMessages(false);
    if (log.current) log.current.scrollTop = log.current.scrollHeight;
  };
  useEffect(() => {
    if (query || !history.data || !sent.length) return;
    const ids = new Set(history.data.items.map(row => row.id));
    if (sent.some(row => ids.has(row.id))) setSent(previous => previous.filter(row => !ids.has(row.id)));
  }, [history.data, query, sent]);
  useLayoutEffect(() => {
    if (log.current && anchor.current) {
      log.current.scrollTop = anchor.current.top + log.current.scrollHeight - anchor.current.height;
      anchor.current = null;
    }
  }, [older]);
  useLayoutEffect(() => {
    if (follow.current) jump();
    else if (latestId) setNewMessages(true);
  }, [latestId]);
  return <>
    <div className="meta-row">
      {peer && <Link className="text-link" href={"/users/" + peer.handle}>@{peer.handle}</Link>}
      <span>{chat.name ? activity.online + " others online" : activity.online ? "Online" : "Offline"}</span>
    </div>
    <Feedback error={action.error || blocks.error || history.error} />
    {history.error && <button className="secondary" onClick={history.reload}>Retry conversation</button>}
    <details className="report" open={query || blocked ? true : undefined}>
      <summary>{query ? "Search results · " + query : peer ? "Search and privacy" : "Search messages"}</summary>
      <Search label="Search this conversation" value={query} onChange={q => {
        searchVersion.current++;
        jump();
        setOlder([]); setNext(undefined); setQuery(q);
      }} />
      {peer && <button className="text-link" disabled={action.busy || !blocks.data} onClick={() => void action.run(async () => {
        await api("/me/blocks/" + peer.handle, blocked ? "DELETE" : "PUT");
        blocks.reload();
      })}>{blocked ? "Unblock" : "Block"} @{peer.handle}</button>}
    </details>
    {cursor && <button className="secondary" disabled={action.busy} onClick={() => void action.run(async () => {
      const request = searchVersion.current;
      const result = await api<Page<Message>>(path + search + (search ? "&" : "?") + "cursor=" + encodeURIComponent(cursor));
      if (request !== searchVersion.current) return;
      if (log.current) anchor.current = { height: log.current.scrollHeight, top: log.current.scrollTop };
      setOlder([...result.items, ...rows]);
      setNext(result.nextCursor);
    })}>Load earlier messages</button>}
    <div className="chat-log stack" ref={log} role="log" aria-label="Conversation" tabIndex={0} onScroll={event => {
      const node = event.currentTarget;
      follow.current = node.scrollHeight - node.scrollTop - node.clientHeight <= 48;
      setAway(!follow.current);
      if (follow.current) setNewMessages(false);
    }}>
      {history.data && !rows.length && <p className="muted">{query ? "No matching messages." : "Send the first message."}</p>}
      {!history.data && !history.error && <p className="loading-row" role="status">Loading conversation…</p>}
      {rows.map((message, index) => <article ref={message.id === incoming ? activity.target : undefined} key={message.id}
        data-grouped={!query && continuesGroup(rows[index - 1], message)} className={message.sender.handle === viewer ? "chat-bubble own" : "chat-bubble"}>
        <div className="meta-row"><strong>{message.sender.handle === viewer ? "You" : "@" + message.sender.handle}</strong>
          <time dateTime={message.createdAt}>{displayDate(message.createdAt)}</time></div>
        <p className="post-copy">{message.body}</p>
        {message.sender.handle === viewer && <small>{activity.receipt(message.createdAt)}</small>}
      </article>)}
    </div>
    {away && <button className="secondary jump-latest" onClick={() => { jump(); log.current?.focus(); }}>
      {newMessages ? "New messages ↓" : "Jump to latest ↓"}
    </button>}
    {!!activity.typing.length && <span role="status">{activity.typing.join(", ")} {activity.typing.length === 1 ? "is" : "are"} typing...</span>}
    <div hidden={!!query} className="composer-slot">
      {!chat.canPost ? <p className="muted">Only admins can post in the official group.</p> : blocked ? <p className="muted">Unblock this person to send a message.</p> : (chat.name || peer) &&
        <MessageComposer path={path} signal={activity.signal} onSent={message => {
          jump();
          setSent(current => [...current, message]);
          history.reload();
        }} />}
    </div>
  </>;
}
