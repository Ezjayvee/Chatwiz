"use client";
import Link from "next/link";
import { useParams, useRouter } from "next/navigation";
import { useState } from "react";
import { AuthorLink, Feedback, Reactions, ReportForm, ThreadComposer } from "../../../components/community";
import { api } from "../../../lib/api";
import { type Author, displayDate, type Page, type Reaction, type Thread, useAction, useResource, useViewer } from "../../../lib/community";
import { coarseLocation } from "../../../lib/location";

type Reply = { id: string; author: Author; body: string; createdAt: string; reaction: Reaction | null; _count: { reactions: number } };

export default function ThreadPage() {
  const router = useRouter();
  const { id } = useParams<{ id: string }>();
  const path = "/threads/" + id;
  const viewer = useViewer();
  const result = useResource<Thread>(path);
  const [replyCursor, setReplyCursor] = useState<string>();
  const [older, setOlder] = useState<Reply[]>([]);
  const replies = useResource<Page<Reply>>(path + "/replies" + (replyCursor ? "?cursor=" + replyCursor : ""));
  const [editing, setEditing] = useState(false);
  const [editingReply, setEditingReply] = useState<string>();
  const [confirmDelete, setConfirmDelete] = useState(false);
  const action = useAction();
  const thread = result.data;
  const group = useResource<{ role: string | null }>(thread?.group && viewer ? "/groups/" + thread.group.id : null);
  const location = useResource<{ locationOptIn: boolean }>(viewer && thread?.author.handle === viewer.handle && !thread?.group ? "/me/privacy" : null);
  const staff = group.data?.role === "OWNER" || group.data?.role === "MODERATOR";
  const canReply = viewer && (!thread?.group || group.data?.role);
  const replyRows = [...older, ...(replies.data?.items ?? []).filter(row => !older.some(item => item.id === row.id))];
  function refreshReplies() {
    setReplyCursor(undefined);
    setOlder([]);
    replies.reload();
    result.reload();
  }
  return <section className="reading stack">
    <Link className="text-link" href={thread?.group ? "/groups/" + thread.group.id : "/"}>Back to {thread?.group ? thread.group.name : "community feed"}</Link>
    <Feedback error={result.error ?? replies.error ?? action.error} notice={action.notice} />
    {!thread && !result.error && <p role="status">Loading thread…</p>}
    {thread && <>
      <article className="surface stack">
        <div className="meta-row"><AuthorLink author={thread.author} /><time dateTime={thread.createdAt}>{displayDate(thread.createdAt)}</time></div>
        <h1>{thread.title}</h1>
        <p className="post-copy">{thread.body}</p>
        {thread.images.map(image => <img className="feed-image" key={image.id} src={"/api/v1/media/" + image.id} alt="Image attached to the thread" />)}
        {thread.area && <p className="muted">{thread.area.label}</p>}
        {canReply && <Reactions path={path} selected={thread.reaction} count={thread._count.reactions} onChange={result.reload} />}
        {viewer && <ReportForm target="THREAD" targetId={thread.id} />}
        {(viewer?.handle === thread.author.handle || staff) && <div className="action-row">
          {viewer?.handle === thread.author.handle && <button className="secondary" onClick={() => setEditing(value => !value)}>{editing ? "Cancel edit" : "Edit"}</button>}
          <button className="secondary" disabled={action.busy} onClick={() => setConfirmDelete(value => !value)}>Remove thread</button>
          {confirmDelete && <button className="button danger" disabled={action.busy} onClick={() => void action.run(async () => {
            await api(path, "DELETE");
            router.push(thread.group ? "/groups/" + thread.group.id : "/");
          })}>Confirm removal</button>}
          {location.data?.locationOptIn && <button className="secondary" disabled={action.busy} onClick={() => void action.run(async () => {
            if (thread.area) await api(path + "/area", "DELETE");
            else await api(path + "/area", "PUT", await coarseLocation());
            result.reload();
          }, thread.area ? "Area removed." : "Approximate area shared.")}>{thread.area ? "Remove area" : "Share approximate area"}</button>}
        </div>}
      </article>
      {editing && <ThreadComposer thread={thread} onDone={() => { setEditing(false); result.reload(); }} />}
      <h2>Replies</h2>
      {canReply && <form className="surface stack" onSubmit={event => {
        event.preventDefault();
        const form = event.currentTarget;
        const body = new FormData(form).get("body");
        void action.run(async () => { await api(path + "/replies", "POST", { body }); form.reset(); refreshReplies(); }, "Reply posted.");
      }}>
        <label>Your reply<textarea name="body" required maxLength={4000} /></label>
        <button className="button" disabled={action.busy}>Post reply</button>
      </form>}
      {viewer === null && <Link className="text-link" href="/login">Sign in to reply</Link>}
      {replies.data && !replyRows.length && <p className="muted">No replies yet.</p>}
      {replyRows.map(reply => <article key={reply.id} className="surface stack">
        <div className="meta-row"><AuthorLink author={reply.author} /><time dateTime={reply.createdAt}>{displayDate(reply.createdAt)}</time></div>
        {editingReply === reply.id ? <form onSubmit={event => {
          event.preventDefault();
          const body = new FormData(event.currentTarget).get("body");
          void action.run(async () => { await api("/replies/" + reply.id, "PATCH", { body }); setEditingReply(undefined); refreshReplies(); });
        }}><label>Edit reply<textarea name="body" defaultValue={reply.body} required maxLength={4000} /></label>
          <div className="action-row"><button className="button" disabled={action.busy}>Save</button>
            <button className="secondary" type="button" onClick={() => setEditingReply(undefined)}>Cancel</button></div></form> :
          <p className="post-copy">{reply.body}</p>}
        {canReply && <Reactions path={"/replies/" + reply.id} selected={reply.reaction} count={reply._count.reactions} onChange={refreshReplies} />}
        {viewer && <ReportForm target="REPLY" targetId={reply.id} />}
        <div className="action-row">
          {viewer?.handle === reply.author.handle && <button className="secondary" onClick={() => setEditingReply(reply.id)}>Edit reply</button>}
          {(staff || viewer?.handle === reply.author.handle) && <button className="secondary" disabled={action.busy} onClick={() => {
            if (window.confirm("Remove this reply?")) void action.run(async () => {
              await api("/replies/" + reply.id, "DELETE");
              refreshReplies();
            });
          }}>Remove reply</button>}
        </div>
      </article>)}
      {replies.data?.nextCursor && <button className="secondary" onClick={() => { setOlder(replyRows); setReplyCursor(replies.data?.nextCursor ?? undefined); }}>Load older replies</button>}
    </>}
  </section>;
}
