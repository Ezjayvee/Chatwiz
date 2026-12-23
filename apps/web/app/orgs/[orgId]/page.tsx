"use client";
import Link from "next/link";
import { useParams } from "next/navigation";
import { useState } from "react";
import { Feedback } from "../../../components/community";
import { Icon } from "../../../components/icon";
import { type Page, useResource } from "../../../lib/community";

type Member = { id: string; role: string; user: { handle: string; profile: { displayName: string } | null } };

export default function Directory() {
  const { orgId } = useParams<{ orgId: string }>();
  const [pages, setPages] = useState<string[]>([]);
  const cursor = pages.at(-1);
  const result = useResource<Page<Member> & { organization: { name: string }; myMemberId: string; myRole: string }>(
    "/orgs/" + orgId + "/members" + (cursor ? "?cursor=" + cursor : "")
  );
  return <section className="reading stack directory">
    <Link className="directory-back" href={"/orgs/" + orgId + "/posts"}><Icon name="Back" /> Back to announcements</Link>
    <div className="page-heading">
      <h1>{result.data?.organization.name ?? "Organization"}</h1>
      {result.data?.myRole === "ADMIN" && <Link className="button" href={"/orgs/" + orgId + "/admin"}>
        <Icon name="Admin" /> Manage organization
      </Link>}
    </div>
    <Feedback error={result.error} />
    {result.error && <button className="secondary" onClick={result.reload}>Retry directory</button>}
    {!result.data && !result.error && <p className="loading-row" role="status">Loading members…</p>}
    {result.data && <section className="surface directory-card">
      <h2><Icon name="Members" size={21} /> Member directory</h2>
      {!result.data.items.length && <p className="empty">No members to display.</p>}
      <ul>{result.data.items.map(({ id, user, role }) => {
        const name = user.profile?.displayName?.trim() || user.handle;
        const self = id === result.data?.myMemberId;
        return <li key={id} className="directory-row">
          <Link className="member-profile" prefetch={false} href={"/users/" + user.handle}>
            <span className="initial" aria-hidden="true">{Array.from(name)[0]?.toUpperCase()}</span>
            <span>
              <strong>{name}{self && " (you)"}</strong>
              <span className="member-handle">@{user.handle}{role === "ADMIN" && " · Admin"}</span>
            </span>
          </Link>
          {!self && <Link className="secondary" prefetch={false} href={"/messages?to=" + user.handle} aria-label={"Message " + name + " @" + user.handle}>
            <Icon name="Messages" /> Message
          </Link>}
        </li>;
      })}</ul>
    </section>}
    <div className="action-row">
      {cursor && <button className="secondary" onClick={() => setPages(pages.slice(0, -1))}>Previous page</button>}
      {result.data?.nextCursor && <button className="secondary" onClick={() => {
        if (result.data?.nextCursor) setPages([...pages, result.data.nextCursor]);
      }}>Next page</button>}
      {pages.length > 1 && <button className="text-link" onClick={() => setPages([])}>First page</button>}
    </div>
  </section>;
}
