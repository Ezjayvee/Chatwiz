"use client";
import Link from "next/link";
import { useEffect, useRef, useState, type FormEvent } from "react";
import { api } from "../lib/api";
import { displayDate, type Author, type Reaction, useAction } from "../lib/community";
import { Feedback, Reactions } from "./community";
import { Icon } from "./icon";

export type Attachment = { id: string; name: string; altText: string | null; mediaType: string; byteLength: number };
type Content = {
  id: string; body: string; createdAt: string; updatedAt: string;
  author: { id: string; user: Author }; reaction: Reaction | null;
};
export type OrgPost = Content & {
  title: string; pinned: boolean; attachments: Attachment[]; _count: { reactions: number };
};
export type OrgDirectory = { organization: { name: string }; myRole: string; myMemberId: string };
const maxBytes = 4 * 1024 * 1024;

export function ContentByline({ content }: { content: OrgPost }) {
  const author = content.author.user;
  const name = author.profile?.displayName || author.handle;
  return <div className="post-byline">
    <span className="initial" aria-hidden="true">{Array.from(name)[0]?.toUpperCase()}</span>
    <div>
      <strong>{author.profile?.displayName || "@" + author.handle}</strong>
      <time dateTime={content.createdAt}>{displayDate(content.createdAt)}</time>
    </div>
    {content.pinned && <span className="pill"><Icon name="Pin" size={15} />Pinned</span>}
  </div>;
}

export function AttachmentLinks({ path, files }: { path: string; files: Attachment[] }) {
  if (!files.length) return null;
  return <div className="attachment-grid">{files.map((file, index) =>
    <AttachmentPreview key={file.id} url={"/api/v1" + path + "/attachments/" + file.id}
      altText={file.altText} label={"Image " + (index + 1) + " of " + files.length} />)}</div>;
}

function AttachmentPreview({ url, label, altText }: { url: string; label: string; altText: string | null }) {
  const [failed, setFailed] = useState(false);
  const alt = altText ?? (label + " · No description provided");
  if (failed) return <div className="message-box stack">
    <p>{label} unavailable. {altText}</p>
    <button className="secondary" onClick={() => setFailed(false)}>Retry image</button>
  </div>;
  return <a href={url} target="_blank" rel="noreferrer">
    <img className="feed-image" loading="lazy" decoding="async" alt={alt} src={url} onError={() => setFailed(true)} />
    <span className="sr-only">{alt ? "Open in a new tab" : "Open " + label + " in a new tab"}</span>
  </a>;
}

export function FormattedBody({ body }: { body: string }) {
  // Render only supported formatting as React nodes. HTML remains plain text.
  const parts = body.split(/(\*\*[^*\n]+\*\*|_[^_\n]+_|~~[^~\n]+~~)/g);
  return <p className="post-copy announcement-copy">{parts.map((part, i) => {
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

export function OrgPostCard({ path, post, reload }: { path: string; post: OrgPost; reload: () => void }) {
  const url = path + "/posts/" + post.id;
  return <article className="surface thread-card announcement">
    <ContentByline content={post} />
    <Link className="post-link" href={url}>
      <h2>{post.title}</h2>
      <div className="thread-preview"><FormattedBody body={post.body} /></div>
    </Link>
    <AttachmentLinks path={path} files={post.attachments} />
    <Reactions path={url} selected={post.reaction} count={post._count.reactions} onChange={reload}>
      <Link className="open-post" href={url} aria-label={"Open post: " + post.title}>Open post <Icon name="Arrow" size={16} /></Link>
    </Reactions>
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

function ImageDescription({ field, image, path }: { field: string; image: File | Attachment; path: string }) {
  const existing = "id" in image;
  const [decorative, setDecorative] = useState(existing && image.altText === "");
  const [removed, setRemoved] = useState(false);
  const [preview, setPreview] = useState("");
  useEffect(() => {
    if ("id" in image || image.size > maxBytes || !["image/jpeg", "image/png", "image/webp"].includes(image.type)) return;
    const url = URL.createObjectURL(image);
    setPreview(url);
    return () => URL.revokeObjectURL(url);
  }, [image]);
  const url = existing ? "/api/v1" + path + "/attachments/" + image.id : preview;
  return <fieldset className="image-description stack">
    <legend>{image.name}</legend>
    {url && <img src={url} alt="" width={128} height={96} />}
    {existing && <label className="check">
      <input type="checkbox" name="removeAttachments" value={image.id} checked={removed}
        onChange={event => setRemoved(event.target.checked)} /> Remove this image
    </label>}
    <label>Image description
      <input name={field} maxLength={300} pattern=".*\S.*" defaultValue={existing ? image.altText ?? "" : ""}
        disabled={decorative || removed} required={!existing || image.altText != null} />
      <small className="muted">Describe the key information for people who cannot see the image.</small>
    </label>
    <label className="check">
      <input type="checkbox" name={field + "-decorative"} disabled={removed} checked={decorative}
        onChange={event => setDecorative(event.target.checked)} /> Decorative image, no information added
    </label>
  </fieldset>;
}

export function OrgPostComposer({ path, post, onDone }: { path: string; post?: OrgPost; onDone: (post: OrgPost) => void }) {
  const action = useAction();
  const [selection, setSelection] = useState<{ files: File[]; version: number }>({ files: [], version: 0 });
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
      const imageDescriptions: { id: string; altText: string }[] = [];
      function describe(id: string, field: string) {
        if (fields.has(field + "-decorative")) imageDescriptions.push({ id, altText: "" });
        else {
          const altText = String(fields.get(field) ?? "").trim();
          if (altText) imageDescriptions.push({ id, altText });
        }
      }
      for (const file of post?.attachments ?? []) {
        if (!removeAttachments.includes(file.id)) describe(file.id, "alt-" + file.id);
      }
      let updated: OrgPost;
      try {
        for (const [index, file] of files.entries()) {
          const { id } = await upload(path, file);
          attachments.push(id);
          describe(id, "new-alt-" + index);
        }
        updated = await api<OrgPost>(path + "/posts" + (post ? "/" + post.id : ""), post ? "PATCH" : "POST", {
          title: fields.get("title"), pinned: fields.has("pinned"), body: fields.get("body"), attachments,
          ...(imageDescriptions.length ? { imageDescriptions } : {}),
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
      <input type="file" name="files" multiple accept=".jpg,.jpeg,.png,.webp" onChange={event => {
        const files = Array.from(event.target.files ?? []);
        setSelection(current => ({ files, version: current.version + 1 }));
      }} />
    </label>
    {post?.attachments.map(file => <ImageDescription key={file.id} image={file} field={"alt-" + file.id} path={path} />)}
    {selection.files.length > 4 ? <p role="alert" className="error">Choose up to four images.</p> :
      selection.files.map((file, index) => <ImageDescription key={selection.version + "-" + index}
        image={file} field={"new-alt-" + index} path={path} />)}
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
