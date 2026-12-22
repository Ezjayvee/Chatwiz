"use client";
import Link from "next/link";
import { useParams, useRouter } from "next/navigation";
import { useState } from "react";
import { AuthorLink, Feedback, ReportForm, ThreadComposer, ThreadList } from "../../../components/community";
import { api } from "../../../lib/api";
import { type Author, type Page, useAction, useResource, useViewer } from "../../../lib/community";
import type { Group } from "../page";

type Member = { id: string; role: string; user: Author };
type JoinRequest = { id: string; user: Author };

export default function GroupPage() {
  const router = useRouter();
  const { id } = useParams<{ id: string }>();
  const viewer = useViewer();
  const path = "/groups/" + id;
  const result = useResource<Group>(path);
  const group = result.data;
  const owner = group?.role === "OWNER";
  const staff = owner || group?.role === "MODERATOR";
  const [compose, setCompose] = useState(false);
  const [refresh, setRefresh] = useState(0);
  const [memberCursor, setMemberCursor] = useState<string>();
  const [requestCursor, setRequestCursor] = useState<string>();
  const members = useResource<Page<Member>>(group ? path + "/members" + (memberCursor ? "?cursor=" + memberCursor : "") : null);
  const requests = useResource<Page<JoinRequest>>(staff ? path + "/join-requests" + (requestCursor ? "?cursor=" + requestCursor : "") : null);
  const action = useAction();
  return <div className="workspace">
    <section className="stack">
      <Link className="text-link" href="/groups">Back to groups</Link>
      <Feedback error={result.error ?? action.error} notice={action.notice} />
      {!group && !result.error && <p role="status">Loading group…</p>}
      {group && <>
        <article className="surface welcome">
          <div className="meta-row"><span className="pill">{group.visibility}</span><span>{group._count.memberships} members</span></div>
          <h1>{group.name}</h1>
          <p className="post-copy">{group.description}</p>
          {staff && <p className="muted">Group code <strong>{group.slug}</strong></p>}
          <div className="action-row">
            {group.role && <button className="button" onClick={() => setCompose(value => !value)}>{compose ? "Close composer" : "New group thread"}</button>}
            {viewer && !group.role && <button className="button" disabled={action.busy} onClick={() => void action.run(async () => {
              await api(path + "/join", "POST");
              result.reload();
              members.reload();
            }, "Membership updated.")}>Join group</button>}
            {group.role && !owner && <button className="secondary" disabled={action.busy} onClick={() => {
              if (window.confirm("Leave this group?")) void action.run(async () => { await api(path + "/membership", "DELETE"); router.push("/groups"); });
            }}>Leave group</button>}
            {viewer === null && <Link className="text-link" href="/login">Sign in to join</Link>}
          </div>
          {viewer && <ReportForm target="GROUP" targetId={group.id} />}
        </article>
        {compose && group.role && <ThreadComposer groupId={id} onDone={() => { setCompose(false); setRefresh(value => value + 1); }} />}
        <ThreadList key={id + refresh} endpoint={path + "/threads"} />
      </>}
    </section>
    {group && <aside className="aside stack">
      <section className="surface stack"><h2>Members</h2><Feedback error={members.error} />
        {members.data?.items.map(member => <div key={member.id} className="stack">
          <div className="meta-row"><AuthorLink author={member.user} /><span>{member.role}</span></div>
          {owner && member.role !== "OWNER" && <div className="action-row">
            <button className="secondary" disabled={action.busy} onClick={() => void action.run(async () => {
              await api(path + "/members/" + member.id, "PATCH", { role: member.role === "MODERATOR" ? "MEMBER" : "MODERATOR" });
              members.reload();
            }, "Role updated.")}>{member.role === "MODERATOR" ? "Remove moderator role" : "Make moderator"}</button>
            <button className="secondary" disabled={action.busy} onClick={() => {
              if (window.confirm("Remove this member?")) void action.run(async () => {
                await api(path + "/members/" + member.id, "DELETE");
                result.reload();
                members.reload();
              }, "Member removed.");
            }}>Remove</button>
          </div>}
        </div>)}
        {members.data?.nextCursor && <button className="secondary" onClick={() => setMemberCursor(members.data?.nextCursor ?? undefined)}>Next members</button>}
        {memberCursor && <button className="secondary" onClick={() => setMemberCursor(undefined)}>First page</button>}
      </section>
      {staff && <>
        <form className="surface stack" onSubmit={event => {
          event.preventDefault();
          const form = event.currentTarget;
          const handle = new FormData(form).get("handle");
          void action.run(async () => { await api(path + "/invitations", "POST", { handle }); form.reset(); }, "Invitation sent.");
        }}><h2>Invite a member</h2><label>Handle<input name="handle" required /></label><button className="secondary" disabled={action.busy}>Send invitation</button></form>
        <section className="surface stack"><h2>Join requests</h2><Feedback error={requests.error} />
          {requests.data?.items.length === 0 && <p className="muted">No pending requests.</p>}
          {requests.data?.items.map(request => <div key={request.id} className="stack">
            <AuthorLink author={request.user} />
            <div className="action-row">{[true, false].map(accept => <button key={String(accept)} className="secondary" disabled={action.busy}
              onClick={() => void action.run(async () => {
                await api(path + "/join-requests/" + request.id, "PATCH", { accept });
                requests.reload(); members.reload(); result.reload();
              }, accept ? "Request approved." : "Request declined.")}>{accept ? "Approve" : "Decline"}</button>)}</div>
          </div>)}
          {requests.data?.nextCursor && <button className="secondary" onClick={() => setRequestCursor(requests.data?.nextCursor ?? undefined)}>Next requests</button>}
          {requestCursor && <button className="secondary" onClick={() => setRequestCursor(undefined)}>First page</button>}
        </section>
      </>}
      {owner && <form className="surface stack" onSubmit={event => {
        event.preventDefault();
        const input = Object.fromEntries(new FormData(event.currentTarget));
        void action.run(async () => { await api(path, "PATCH", input); result.reload(); }, "Group updated.");
      }}>
        <h2>Group settings</h2>
        <label>Name<input name="name" defaultValue={group.name} required minLength={3} maxLength={80} /></label>
        <label>Description<textarea name="description" defaultValue={group.description} maxLength={2000} /></label>
        <label>Visibility<select name="visibility" defaultValue={group.visibility}><option value="PUBLIC">Public</option><option value="PRIVATE">Private</option></select></label>
        <button className="button" disabled={action.busy}>Save group</button>
        <button className="secondary" type="button" disabled={action.busy} onClick={() => {
          if (window.confirm("Permanently delete this group and its threads?")) void action.run(async () => {
            await api(path, "DELETE"); router.push("/groups");
          });
        }}>Delete group</button>
      </form>}
    </aside>}
  </div>;
}
