"use client";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useState } from "react";
import { Feedback } from "../../components/community";
import { api } from "../../lib/api";
import { type Page, useAction, useResource, useViewer } from "../../lib/community";

export type Group = {
  id: string; slug: string; name: string; description: string; visibility: "PUBLIC" | "PRIVATE";
  role?: "OWNER" | "MODERATOR" | "MEMBER" | null; _count: { memberships: number };
};
type Invitation = { id: string; group: { id: string; name: string } };

export default function GroupsPage() {
  const viewer = useViewer();
  const router = useRouter();
  const [query, setQuery] = useState("");
  const [cursor, setCursor] = useState<string>();
  const [prior, setPrior] = useState<Group[]>([]);
  const params = new URLSearchParams({ q: query, ...(cursor ? { cursor } : {}) });
  const groups = useResource<Page<Group>>("/groups?" + params.toString());
  const invites = useResource<Invitation[]>(viewer ? "/me/group-invitations" : null);
  const [creating, setCreating] = useState(false);
  const [joinNotice, setJoinNotice] = useState("");
  const action = useAction();
  const rows = [...prior, ...(groups.data?.items ?? []).filter(row => !prior.some(item => item.id === row.id))];
  return <div className="workspace">
    <section className="stack">
      <div className="page-heading"><h1>Groups</h1>
        {viewer && <button className="button" onClick={() => setCreating(value => !value)}>{creating ? "Cancel" : "Create group"}</button>}
      </div>
      <form className="surface inline-form" role="search" onSubmit={event => {
        event.preventDefault();
        setQuery(String(new FormData(event.currentTarget).get("q")).trim());
        setCursor(undefined);
        setPrior([]);
      }}><label className="sr-only" htmlFor="group-search">Find a group</label><input id="group-search" name="q" placeholder="Find a group" />
        <button className="secondary">Search</button></form>
      <Feedback error={action.error ?? groups.error ?? invites.error} notice={action.notice} />
      {creating && <form className="surface stack" onSubmit={event => {
        event.preventDefault();
        const input = Object.fromEntries(new FormData(event.currentTarget));
        void action.run(async () => router.push("/groups/" + (await api<Group>("/groups", "POST", input)).id));
      }}>
        <h2>Create a group</h2>
        <label>Name<input name="name" minLength={3} maxLength={80} required /></label>
        <label>Group code<input name="slug" pattern="[a-z0-9\-]{3,40}" required placeholder="weekend-cyclists" /></label>
        <label>Description<textarea name="description" maxLength={2000} /></label>
        <label>Visibility<select name="visibility"><option value="PUBLIC">Public</option><option value="PRIVATE">Private</option></select></label>
        <button className="button" disabled={action.busy}>Create group</button>
      </form>}
      {!groups.data && !groups.error && <p role="status">Loading groups…</p>}
      {groups.data && !rows.length && <p className="surface empty">No groups found.</p>}
      {rows.map(group => <article className="surface stack" key={group.id}>
        <div className="meta-row"><span className="pill">{group.visibility === "PRIVATE" ? "Private" : "Public"}</span>
          <span>{group._count.memberships} {group._count.memberships === 1 ? "member" : "members"}</span></div>
        <h2><Link href={"/groups/" + group.id}>{group.name}</Link></h2>
        <p className="post-copy">{group.description}</p>
      </article>)}
      {groups.data?.nextCursor && <button className="secondary" onClick={() => {
        setPrior(rows);
        setCursor(groups.data?.nextCursor ?? undefined);
      }}>Load more groups</button>}
    </section>
    <aside className="stack aside">
      {viewer === null && <Link className="button" href="/login">Sign in to join groups</Link>}
      {viewer && <form className="surface stack" onSubmit={event => {
        event.preventDefault();
        const slug = new FormData(event.currentTarget).get("slug");
        setJoinNotice("");
        void action.run(async () => {
          const result = await api<{ groupId: string; state: string }>("/groups/join-by-slug", "POST", { slug });
          if (result.state === "ACCEPTED") router.push("/groups/" + result.groupId);
          else setJoinNotice("Your join request is pending.");
        });
      }}><h2>Join by group code</h2><label>Group code<input name="slug" required placeholder="weekend-cyclists" /></label>
        <button className="secondary" disabled={action.busy}>Join or request access</button><Feedback notice={joinNotice} /></form>}
      {viewer && <section className="surface stack">
        <h2>Invitations</h2>
        {invites.data?.length === 0 && <p className="muted">No pending invitations.</p>}
        {invites.data?.map(invite => <div key={invite.id} className="stack">
          <strong>{invite.group.name}</strong>
          <div className="action-row">{[true, false].map(accept => <button key={String(accept)} className="secondary" disabled={action.busy}
            onClick={() => void action.run(async () => {
              await api("/group-invitations/" + invite.id, "PATCH", { accept });
              invites.reload();
              groups.reload();
              if (accept) router.push("/groups/" + invite.group.id);
            })}>{accept ? "Accept" : "Decline"}</button>)}</div>
        </div>)}
      </section>}
    </aside>
  </div>;
}
