"use client";
import Link from "next/link";
import { useParams, useRouter } from "next/navigation";
import { useState } from "react";
import { Search } from "../../../../components/search";
import { Icon } from "../../../../components/icon";
import { FeedMessages } from "../../../../components/feed-messages";
import { useWorkspaceUpdates } from "../../../../lib/updates";
import { Feedback } from "../../../../components/community";
import { OrgPostCard, OrgPostComposer, type OrgDirectory, type OrgPost } from "../../../../components/organization-posts";
import { type Page, useResource } from "../../../../lib/community";
import "./feed.css";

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
  return <div className="feed-layout">
    <div className="feed-heading page-heading">
      <h1>Posts</h1>
      <Link className="open-post" href={path}><Icon name="Members" />Members</Link>
      {directory.data?.myRole === "ADMIN" && posts.data && <button className="button" aria-expanded={compose} onClick={() => setCompose(value => !value)}>
        <Icon name={compose ? "Close" : "Plus"} />{compose ? "Close" : "New post"}
      </button>}
    </div>
    <Search compact label="Search posts" value={query} onChange={q => { setQuery(q); setCursor(undefined); }} />
    <FeedMessages />
    <section aria-label="Announcements" className="feed-posts stack">
      <Feedback error={posts.error || directory.error} />
      {(posts.error || directory.error) && <button className="secondary" onClick={() => {
        if (posts.error) posts.reload();
        if (directory.error) directory.reload();
      }}>Retry</button>}
      {!posts.data && !posts.error && <p className="loading-row" role="status">Loading announcements…</p>}
      {compose && directory.data?.myRole === "ADMIN" && posts.data && <OrgPostComposer path={path} onDone={post => router.push(path + "/posts/" + post.id)} />}
      {posts.data?.items.length === 0 && <p className="surface empty">{query ? "No matching announcements." : "No announcements yet."}</p>}
      {posts.data?.items.map(post => <OrgPostCard key={post.id} post={post} path={path} reload={posts.reload} />)}
      {posts.data?.nextCursor && <button className="secondary" onClick={() => setCursor(posts.data?.nextCursor ?? undefined)}>Next page</button>}
      {cursor && <button className="secondary" onClick={() => setCursor(undefined)}>First page</button>}
    </section>
  </div>;
}
