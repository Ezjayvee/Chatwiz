"use client";
import Link from "next/link";
import { useState, type FormEvent, type ReactNode } from "react";
import { api } from "../lib/api";
import { Icon } from "./icon";
import { discardImages, displayDate, type Author, type Page, type Reaction, type Thread, uploadImages, useAction, useResource } from "../lib/community";

export function Feedback({ error, notice }: { error?: string; notice?: string }) {
  return <>{error && <p className="error message-box" role="alert">{error}</p>}
    {notice && <p className="status message-box" role="status">{notice}</p>}</>;
}
export function AuthorLink({ author }: { author: Author }) {
  return <Link className="author-link" href={"/users/" + author.handle}><span className="initial" aria-hidden="true">
    {(author.profile?.displayName || author.handle).slice(0, 1).toUpperCase()}
  </span>{author.profile?.displayName || "@" + author.handle}</Link>;
}
export function ThreadCard({ thread }: { thread: Thread }) {
  return <article className="surface thread-card">
    <div className="meta-row"><AuthorLink author={thread.author} /><time dateTime={thread.createdAt}>{displayDate(thread.createdAt)}</time></div>
    <h2><Link href={"/threads/" + thread.id}>{thread.title}</Link></h2>
    <p className="thread-preview">{thread.body}</p>
    {thread.images[0] && <Link href={"/threads/" + thread.id} aria-label={"Open " + thread.title}>
      <img className="feed-image" loading="lazy" src={"/api/v1/media/" + thread.images[0].id} alt="Image attached to the thread" />
    </Link>}
    <div className="meta-row thread-footer">
      <Link href={"/threads/" + thread.id}>{thread._count.replies} {thread._count.replies === 1 ? "reply" : "replies"}</Link>
      <span>{thread._count.reactions} {thread._count.reactions === 1 ? "reaction" : "reactions"}</span>
      {thread.group && <Link href={"/groups/" + thread.group.id}>{thread.group.name}</Link>}
      {thread.area && <span>{thread.area.label}</span>}
    </div>
  </article>;
}
export function ThreadList({ endpoint, empty = "No threads yet." }: { endpoint: string; empty?: string }) {
  const [cursor, setCursor] = useState<string>();
  const [prior, setPrior] = useState<Thread[]>([]);
  const url = cursor ? endpoint + (endpoint.includes("?") ? "&" : "?") + "cursor=" + encodeURIComponent(cursor) : endpoint;
  const { data, error } = useResource<Page<Thread>>(url);
  const rows = [...prior, ...(data?.items ?? []).filter(row => !prior.some(item => item.id === row.id))];
  return <div className="stack">
    <Feedback error={error} />
    {!data && !error && <p role="status" className="muted">Loading threads…</p>}
    {data && !rows.length && <p className="surface empty">{empty}</p>}
    {rows.map(thread => <ThreadCard key={thread.id} thread={thread} />)}
    {data?.nextCursor && <button className="secondary" onClick={() => { setPrior(rows); setCursor(data.nextCursor ?? undefined); }}>Load more threads</button>}
  </div>;
}
export function ThreadComposer({ groupId, thread, onDone }: { groupId?: string; thread?: Thread; onDone: (thread: Thread) => void }) {
  const action = useAction();
  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const form = event.currentTarget;
    const data = new FormData(form);
    await action.run(async () => {
      const files = data.getAll("images").filter((file): file is File => file instanceof File && file.size > 0);
      const images = await uploadImages(files);
      const endpoint = thread ? "/threads/" + thread.id : groupId ? "/groups/" + groupId + "/threads" : "/threads";
      try {
        const updated = await api<Thread>(endpoint, thread ? "PATCH" : "POST", {
          title: data.get("title"), body: data.get("body"), images, ...(thread ? { removeImages: data.getAll("removeImages") } : {})
        });
        form.reset();
        onDone(updated);
      } catch (error) {
        await discardImages(images);
        throw error;
      }
    });
  }
  return <form className="surface stack" onSubmit={submit}>
    <h2>{thread ? "Edit thread" : "Start a thread"}</h2>
    <label>Title<input name="title" defaultValue={thread?.title} required minLength={3} maxLength={150} placeholder="What would you like to talk about?" /></label>
    <label>Post<textarea name="body" defaultValue={thread?.body} required maxLength={12000} placeholder="Share your thoughts with the community" /></label>
    <label>Images <span className="muted text-sm">Optional, up to four at 750 KB each</span>
      <input type="file" name="images" multiple accept="image/jpeg,image/png,image/webp" />
    </label>
    {thread?.images.map((image, index) => <label key={image.id} className="check">
      <input type="checkbox" name="removeImages" value={image.id} /> Remove image {index + 1}
    </label>)}
    <Feedback error={action.error} />
    <button className="button" disabled={action.busy}>{thread ? "Save thread" : "Publish thread"}</button>
  </form>;
}
export function Reactions({ path, selected, count, onChange, children }: {
  path: string; selected?: Reaction | null; count: number; onChange: () => void; children?: ReactNode;
}) {
  const action = useAction();
  return <div className="reaction-panel">
    <div className="meta-row">
      <span aria-live="polite">{count} {count === 1 ? "reaction" : "reactions"}</span>
      {children}
    </div>
    <div className="action-row reactions" role="group" aria-label="Reactions">
      {(["LIKE", "SUPPORT", "CELEBRATE"] as const).map(kind => <button key={kind} className="secondary"
        aria-pressed={selected === kind} disabled={action.busy} onClick={() => void action.run(async () => {
          await api(path + "/reaction", selected === kind ? "DELETE" : "PUT", selected === kind ? undefined : { kind });
          onChange();
        })}><Icon name={kind} />{kind.charAt(0) + kind.slice(1).toLowerCase()}</button>)}
    </div><Feedback error={action.error} />
  </div>;
}
export function ReportForm({ target, targetId }: { target: "THREAD" | "REPLY" | "GROUP" | "MESSAGE" | "USER"; targetId: string }) {
  const action = useAction();
  return <details className="report">
    <summary>Report {target.toLowerCase()}</summary>
    <form onSubmit={event => {
      event.preventDefault();
      const form = event.currentTarget;
      const reason = new FormData(form).get("reason");
      void action.run(async () => {
        await api("/reports", "POST", { target, targetId, reason });
        form.reset();
      }, "Report submitted.");
    }}>
      {target === "MESSAGE" && <p className="muted">A moderator can review this message after you report it.</p>}
      <label>Reason<textarea name="reason" minLength={8} maxLength={1000} required /></label>
      <button className="secondary" disabled={action.busy}>Submit report</button>
      <Feedback error={action.error} notice={action.notice} />
    </form>
  </details>;
}
