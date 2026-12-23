"use client";
import Link from "next/link";
import { useState } from "react";
import { Feedback } from "../../components/community";
import { api } from "../../lib/api";
import { displayDate, type Page, useAction, useResource, useViewer } from "../../lib/community";
import { useWorkspaceUpdates } from "../../lib/updates";

const labels = { ANNOUNCEMENT: "New announcement", EVENT_CREATED: "New event", EVENT_UPDATED: "Event updated", EVENT_CANCELLED: "Event cancelled" };
type Notice = { id: string; title: string; kind: keyof typeof labels; postId: string | null; eventId: string | null; createdAt: string; unread: boolean };

export default function Notifications() {
  const viewer = useViewer();
  const action = useAction();
  const [cursor, setCursor] = useState("");
  const list = useResource<Page<Notice> & { unread: number }>(viewer ? "/me/notifications" + (cursor ? "?cursor=" + cursor : "") : null);
  useWorkspaceUpdates(list.reload);
  if (viewer === null) return <Link className="text-link" href="/login">Sign in</Link>;
  return <section className="reading stack">
    <div className="page-heading"><h1>Notifications</h1>
      {!cursor && !!list.data?.unread && !!list.data.items.length && <button className="secondary" disabled={action.busy} onClick={() => void action.run(async () => {
        await api("/me/notifications/read", "PUT", { through: list.data?.items[0].id });
        window.dispatchEvent(new Event("workspace:changed"));
      }, "Notifications marked as read.")}>Mark all as read</button>}
    </div>
    <Feedback error={action.error || list.error} notice={action.notice} />
    {list.error && <button className="secondary" onClick={list.reload}>Retry notifications</button>}
    {!list.data && !list.error && <p role="status" className="loading-row">Loading notifications…</p>}
    {list.data?.items.length === 0 && <p className="surface empty">No updates yet.</p>}
    {list.data?.items.map(item => <Link className="surface stack" prefetch={false} key={item.id}
      href={item.eventId ? "/events/" + item.eventId : "/orgs/" + viewer?.organizationId + "/posts/" + item.postId}>
      <div className="meta-row"><span>{labels[item.kind]} {item.unread && <strong className="pill">Unread</strong>}</span>
        <time>{displayDate(item.createdAt)}</time></div>
      <strong>{item.title}</strong>
    </Link>)}
    {list.data?.nextCursor && <button className="secondary" onClick={() => setCursor(list.data?.nextCursor ?? "")}>Older notifications</button>}
    {cursor && <button className="secondary" onClick={() => setCursor("")}>Latest notifications</button>}
  </section>;
}
