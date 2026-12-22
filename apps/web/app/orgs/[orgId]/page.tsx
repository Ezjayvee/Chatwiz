"use client";
import Link from "next/link";
import { useParams } from "next/navigation";
import { useState } from "react";
import { Feedback } from "../../../components/community";
import { type Page, useResource } from "../../../lib/community";

type Member = { id: string; role: string; user: { handle: string; profile: { displayName: string } | null } };

export default function Directory() {
  const { orgId } = useParams<{ orgId: string }>();
  const [cursor, setCursor] = useState<string>();
  const result = useResource<Page<Member> & { organization: { name: string }; myMemberId: string; myRole: string }>(
    "/orgs/" + orgId + "/members" + (cursor ? "?cursor=" + cursor : "")
  );
  return <section className="reading stack">
    <Link className="text-link" href="/">Back to announcements</Link>
    <h1>{result.data?.organization.name ?? "Organization"}</h1>
    <Feedback error={result.error} />
    {result.data?.myRole === "ADMIN" && <Link className="button" href={"/orgs/" + orgId + "/admin"}>Manage organization</Link>}
    {result.data && <section className="surface stack">
      <h2>Member directory</h2>
      {result.data.items.map(member => <p className="meta-row" key={member.id}>
        <Link className="text-link" href={"/users/" + member.user.handle}>{member.user.profile?.displayName ?? member.user.handle}</Link>
        {member.id !== result.data?.myMemberId && <Link className="secondary" href={"/messages?to=" + member.user.handle}>Message</Link>}
        <span>@{member.user.handle}{member.role === "ADMIN" ? " · Administrator" : ""}</span>
      </p>)}
    </section>}
    {result.data?.nextCursor && <button className="secondary" onClick={() => setCursor(result.data?.nextCursor ?? undefined)}>Next page</button>}
    {cursor && <button className="secondary" onClick={() => setCursor(undefined)}>First page</button>}
  </section>;
}
