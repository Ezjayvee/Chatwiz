"use client";
import Link from "next/link";
import { useRef, useState, type FormEvent } from "react";
import { api } from "../lib/api";
import { displayDate, type Author, type Reaction, useAction } from "../lib/community";
import { Feedback } from "./community";

export type Attachment = { id: string; name: string; mediaType: string; byteLength: number };
type Content = {
  id: string; body: string; createdAt: string; updatedAt: string;
  author: { id: string; user: Author }; reaction: Reaction | null;
};
export type OrgPost = Content & {
  title: string; pinned: boolean; attachments: Attachment[]; _count: { reactions: number };
};
export type OrgDirectory = { organization: { name: string }; myRole: string; myMemberId: string };
const maxBytes = 4 * 1024 * 1024;

export function ContentByline({ content }: { content: Content }) {
  return <div className="meta-row">
    <strong>{content.author.user.profile?.displayName ?? "@" + content.author.user.handle}</strong>
    <time dateTime={content.createdAt}>{displayDate(content.createdAt)}</time>
  </div>;
}

export function AttachmentLinks({ path, files }: { path: string; files: Attachment[] }) {
  if (!files.length) return null;
  return <div className="stack">{files.map(file =>
    <a key={file.id} href={"/api/v1" + path + "/attachments/" + file.id} target="_blank" rel="noreferrer">
      <img className="feed-image" loading="lazy" alt={file.name} src={"/api/v1" + path + "/attachments/" + file.id} />
    </a>)}</div>;
}

export function FormattedBody({ body }: { body: string }) {
  // Render only supported formatting as React nodes. HTML remains plain text.
  const parts = body.split(/(\*\*[^*\n]+\*\*|_[^_\n]+_|~~[^~\n]+~~)/g);
  return <p className="post-copy">{parts.map((part, i) => {
    if (i % 2 === 0) return part;
    if (part.startsWith("**")) return <strong key={i}>{part.slice(2, -2)}</strong>;
    if (part.startsWith("~~")) return <s key={i}>{part.slice(2, -2)}</s>;
    return <em key={i}>{part.slice(1, -1)}</em>;
  })}</p>;
}

function AnnouncementBody({ initial }: { initial: string }) {
  const [body, setBody] = useState(initial);
  const editor = useRef<HTMLTextAreaElement>(null);
  function format(mark: string) {
    const field = editor.current!;
    const { selectionStart: start, selectionEnd: end } = field;
    const selection = body.slice(start, end) || "text";
    const value = body.slice(0, start) + mark + selection + mark + body.slice(end);
    if (value.length > 12000) return;
    setBody(value);
    field.focus();
    requestAnimationFrame(() => field.setSelectionRange(start + mark.length, start + mark.length + selection.length));
  }
  return <>
    <div className="action-row" role="group" aria-label="Format selection">
      <button type="button" className="secondary" onClick={() => format("**")}><strong>Bold</strong></button>
      <button type="button" className="secondary" onClick={() => format("_")}><em>Italic</em></button>
      <button type="button" className="secondary" onClick={() => format("~~")}><s>Strike</s></button>
    </div>
    <label>Announcement<textarea ref={editor} name="body" value={body} onChange={event => setBody(event.target.value)} required maxLength={12000} /></label>
    {body && <div className="message-box"><span className="meta-row">Preview</span><FormattedBody body={body} /></div>}
  </>;
}

export function OrgPostCard({ path, post }: { path: string; post: OrgPost }) {
  return <article className="surface thread-card">
    <ContentByline content={post} />
    {post.pinned && <span className="pill justify-self-start">Pinned</span>}
    <h2><Link href={path + "/posts/" + post.id}>{post.title}</Link></h2>
    <div className="thread-preview"><FormattedBody body={post.body} /></div>
    <AttachmentLinks path={path} files={post.attachments} />
    <div className="meta-row thread-footer">
      <span>{post._count.reactions} {post._count.reactions === 1 ? "reaction" : "reactions"}</span>
      {post.attachments.length > 0 && <span>{post.attachments.length} {post.attachments.length === 1 ? "attachment" : "attachments"}</span>}
    </div>
  </article>;
}

async function upload(path: string, file: File) {
  const response = await fetch("/api/v1" + path + "/attachments", {
    method: "POST", headers: {
      "Content-Type": "application/octet-stream",
      "X-Filename": encodeURIComponent(file.name)
    }, body: file
  });
  const result = await response.json().catch(() => null);
  if (!response.ok) throw new Error(result?.error?.message ?? "The attachment could not be uploaded.");
  return result as Attachment;
}

export function OrgPostComposer({ path, post, onDone }: { path: string; post?: OrgPost; onDone: (post: OrgPost) => void }) {
  const action = useAction();
  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const fields = new FormData(event.currentTarget);
    await action.run(async () => {
      const files = fields.getAll("files").filter((entry): entry is File => entry instanceof File && entry.name !== "");
      const removeAttachments = fields.getAll("removeAttachments");
      if (files.length + (post?.attachments.length ?? 0) - removeAttachments.length > 4) {
        throw new Error("A post can include up to four attachments.");
      }
      if (files.some(file => !file.size || file.size > maxBytes)) throw new Error("Choose non-empty files up to 4 MB each.");
      const attachments: string[] = [];
      let updated: OrgPost;
      try {
        for (const file of files) attachments.push((await upload(path, file)).id);
        updated = await api<OrgPost>(path + "/posts" + (post ? "/" + post.id : ""), post ? "PATCH" : "POST", {
          title: fields.get("title"), pinned: fields.has("pinned"), body: fields.get("body"), attachments,
          ...(post ? { removeAttachments } : {})
        });
      } catch (error) {
        await Promise.allSettled(attachments.map(id => api(path + "/attachments/" + id, "DELETE")));
        throw error;
      }
      onDone(updated);
    });
  }
  return <form className="surface stack" onSubmit={submit}>
    <h2>{post ? "Edit announcement" : "New announcement"}</h2>
    <label>Title<input name="title" defaultValue={post?.title} required minLength={3} maxLength={150} /></label>
    <AnnouncementBody initial={post?.body ?? ""} />
    <label className="check"><input type="checkbox" name="pinned" defaultChecked={post?.pinned} /> Pin to top of feed</label>
    <label>Attachments <span className="muted text-sm">Up to four images, 4 MB each. JPEG, PNG, or WebP.</span>
      <input type="file" name="files" multiple accept=".jpg,.jpeg,.png,.webp" />
    </label>
    {post?.attachments.map(file => <label key={file.id} className="check">
      <input type="checkbox" value={file.id} name="removeAttachments" /> Remove {file.name}
    </label>)}
    <Feedback error={action.error} />
    <button className="button" disabled={action.busy}>{post ? "Save changes" : "Publish announcement"}</button>
  </form>;
}

export function RemoveContent({ path, own, label, onDone }: { path: string; own: boolean; label: string; onDone: () => void }) {
  const action = useAction();
  return <details className="report">
    <summary>{own ? "Delete " : "Remove "}{label}</summary>
    <form onSubmit={event => {
      event.preventDefault();
      const reason = new FormData(event.currentTarget).get("reason");
      void action.run(async () => {
        await api(path, "DELETE", own ? undefined : { reason });
        onDone();
      });
    }}>
      {!own && <label>Moderation reason<textarea name="reason" required minLength={8} maxLength={500} /></label>}
      <button className="button danger" disabled={action.busy}>Confirm {own ? "deletion" : "removal"}</button>
      <Feedback error={action.error} />
    </form>
  </details>;
}
