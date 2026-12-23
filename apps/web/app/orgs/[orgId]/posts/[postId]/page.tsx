"use client";
import Link from "next/link";
import { useParams, useRouter } from "next/navigation";
import { useState } from "react";
import { Feedback, Reactions } from "../../../../../components/community";
import { AttachmentLinks, ContentByline, FormattedBody, OrgPostComposer, RemoveContent, type OrgPost } from "../../../../../components/organization-posts";
import { useResource, useViewer } from "../../../../../lib/community";

export default function Announcement() {
  const { orgId, postId } = useParams<{ orgId: string; postId: string }>();
  const path = "/orgs/" + orgId;
  const url = path + "/posts/" + postId;
  const { data: post, error, reload } = useResource<OrgPost>(url);
  const [editing, setEditing] = useState(false);
  const viewer = useViewer();
  const router = useRouter();
  return <section className="reading stack">
    <Link className="text-link" href={path + "/posts"}>All announcements</Link>
    <Feedback error={error} />
    {error && <button className="secondary" onClick={reload}>Retry announcement</button>}
    {!post && !error && <p role="status">Loading announcement…</p>}
    {post && <article className="surface stack announcement">
      <ContentByline content={post} />
      <h1>{post.title}</h1>
      <FormattedBody body={post.body} />
      <AttachmentLinks path={path} files={post.attachments} />
      <Reactions path={url} selected={post.reaction} count={post._count.reactions} onChange={reload} />
      {viewer?.role === "ADMIN" && <>
        <div className="action-row divider">
          <button className="secondary" onClick={() => setEditing(!editing)}>{editing ? "Cancel edit" : "Edit announcement"}</button>
          <RemoveContent path={url} own={viewer.memberId === post.author.id} label="announcement" onDone={() => router.replace(path + "/posts")} />
        </div>
        {editing && <OrgPostComposer path={path} post={post} onDone={() => { setEditing(false); reload(); }} />}
      </>}
    </article>}
  </section>;
}
