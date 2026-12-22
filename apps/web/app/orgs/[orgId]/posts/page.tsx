"use client";
import Link from "next/link";
import { useParams, useRouter } from "next/navigation";
import { useState } from "react";
import { Search } from "../../../../components/search";
import { useWorkspaceUpdates } from "../../../../lib/updates";
import { Feedback } from "../../../../components/community";
import { OrgPostCard, OrgPostComposer, type OrgDirectory, type OrgPost } from "../../../../components/organization-posts";
import { type Page, useResource } from "../../../../lib/community";

export default function OrganizationPosts() {
  const { orgId } = useParams<{ orgId: string }>();
  const router = useRouter();
  const path = "/orgs/" + orgId;
  const [compose, setCompose] = useState(false);
  const [cursor, setCursor] = useState<string>();
  const directory = useResource<OrgDirectory>(path + "/members?limit=1");
  const [query, setQuery] = useState("");
  const params = new URLSearchParams();
  if (cursor) params.set("cursor", cursor);
  if (query) params.set("q", query);
  const posts = useResource<Page<OrgPost>>(path + "/posts?" + params);
  useWorkspaceUpdates(posts.reload);
  return <section className="reading stack">
    <Link className="text-link" href={path}>{directory.data?.organization.name ?? "Member directory"}</Link>
    <div className="page-heading"><h1>Announcements</h1>
      {directory.data?.myRole === "ADMIN" && posts.data && <button className="button" onClick={() => setCompose(value => !value)}>{compose ? "Close composer" : "New announcement"}</button>}
    </div>
    <Search label="Search announcements" value={query} onChange={q => { setQuery(q); setCursor(undefined); }} />
    <Feedback error={posts.error} />
    {!posts.data && !posts.error && <p role="status">Loading announcements…</p>}
    {compose && directory.data?.myRole === "ADMIN" && posts.data && <OrgPostComposer path={path} onDone={post => router.push(path + "/posts/" + post.id)} />}
    {posts.data?.items.length === 0 && <p className="surface empty">{query ? "No matching announcements." : "No announcements yet."}</p>}
    {posts.data?.items.map(post => <OrgPostCard key={post.id} post={post} path={path} />)}
    {posts.data?.nextCursor && <button className="secondary" onClick={() => setCursor(posts.data?.nextCursor ?? undefined)}>Next page</button>}
    {cursor && <button className="secondary" onClick={() => setCursor(undefined)}>First page</button>}
  </section>;
}
