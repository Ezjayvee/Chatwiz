"use client";
import Link from "next/link";
import { useParams } from "next/navigation";
import { useState } from "react";
import { Health } from "../../../../components/health";
import { Dialog } from "../../../../components/dialog";
import { useSession } from "../../../../components/session";
import { Feedback } from "../../../../components/community";
import { api } from "../../../../lib/api";
import { displayDate, type Page, useAction, useResource } from "../../../../lib/community";

type Member = { id: string; role: string; status: string; user: { handle: string; email: string } };
type Invite = { id: string; recipientEmail: string; expiresAt: string; redeemedAt: string | null; revokedAt: string | null };
type PrivacyRequest = { id: string; user: { handle: string }; kind: string; details: string; status: string };
type Event = { id: string; actorId: string | null; action: string; createdAt: string; targetId: string; reason?: string | null };
const panels = { members: "Members", invitations: "Invitations", "data-requests": "Privacy requests", "audit-log": "Audit log" };
type Panel = keyof typeof panels;
type Change = { title: string; consequence: string; confirm: string; execute: () => Promise<void> };
const requestStatuses = { PENDING: "Pending", IN_PROGRESS: "In progress", FULFILLED: "Fulfilled", DECLINED: "Declined" };

export default function OrganizationAdmin() {
  const { orgId } = useParams<{ orgId: string }>();
  const path = "/orgs/" + orgId + "/admin";
  const [panel, setPanel] = useState<Panel>("members");
  const [cursor, setCursor] = useState<string>();
  const result = useResource<Page<Member | Invite | PrivacyRequest | Event>>(path + "/" + panel + (cursor ? "?cursor=" + cursor : ""));
  const action = useAction();
  const { retry: refreshSession } = useSession();
  const [change, setChange] = useState<Change>();
  function confirmMember(row: Member, field: "role" | "status") {
    const promote = row.role !== "ADMIN";
    const deactivate = row.status === "ACTIVE";
    const roleChange = field === "role";
    const confirm = roleChange ? (promote ? "Make administrator" : "Make user") : (deactivate ? "Deactivate" : "Reactivate");
    const consequence = roleChange
      ? (promote ? "This grants access to member management and shared locations." : "This removes administrator privileges.")
      : (deactivate ? "This signs the member out and stops their location sharing." : "The member can sign in again. Group history restarts from reactivation.");
    const body = roleChange ? { role: promote ? "ADMIN" : "MEMBER" } : { status: deactivate ? "INACTIVE" : "ACTIVE" };
    setChange({
      title: confirm + " · @" + row.user.handle, consequence, confirm,
      execute: async () => {
        await api(path + "/members/" + row.id, "PATCH", body);
        refreshSession();
      }
    });
  }
  return <section className="reading stack admin-records">
    {change && <Dialog title={change.title} onDismiss={() => setChange(undefined)}>
      <p>{change.consequence}</p>
      <div className="action-row">
        <button className="secondary" onClick={() => setChange(undefined)}>Cancel</button>
        <button className="button danger" disabled={action.busy} onClick={() => {
          setChange(undefined);
          void action.run(async () => { await change.execute(); result.reload(); }, "Change saved.");
        }}>{change.confirm}</button>
      </div>
    </Dialog>}
    <Link className="text-link" href={"/orgs/" + orgId}>Back to directory</Link>
    <h1>Manage organization</h1>
    {result.data && <details className="report"><summary>Service health</summary><Health /></details>}
    {result.data && <Link className="text-link" href="/location/map">Member location map</Link>}
    <Feedback error={action.error || result.error} notice={action.notice} />
    {!result.data && !result.error && <p role="status" className="loading-row">Loading records…</p>}
    {result.error && <button className="secondary" onClick={result.reload}>Retry</button>}
    {(result.data || !result.error) && <div className="action-row" aria-label="Organization administration">
      {(Object.keys(panels) as Panel[]).map(key => <button className="secondary" key={key} aria-pressed={panel === key}
        onClick={() => { setPanel(key); setCursor(undefined); }}>{panels[key]}</button>)}
    </div>}
    {panel === "invitations" && result.data && <form className="surface stack" onSubmit={event => {
      event.preventDefault();
      const form = event.currentTarget;
      const email = new FormData(form).get("email");
      void action.run(async () => {
        try {
          await api(path + "/invitations", "POST", { email });
          form.reset();
        } finally {
          setCursor(undefined);
          result.reload();
        }
      }, "Invitation sent.");
    }}>
      <h2>Invite a member</h2>
      <label>Email<input name="email" type="email" required /></label>
      <button className="button" disabled={action.busy}>Send invitation</button>
    </form>}
    {result.data?.items.length === 0 && <p className="surface">No records to show.</p>}
    {result.data?.items.map(row => {
      if ("kind" in row) return <article className="surface stack" key={row.id}>
        <h2>{row.kind} request from @{row.user.handle}</h2>
        <p className="post-copy">{row.details}</p>
        <form onSubmit={event => {
          event.preventDefault();
          const status = new FormData(event.currentTarget).get("status");
          void action.run(async () => {
            await api(path + "/data-requests/" + row.id, "PATCH", { status });
            result.reload();
          }, "Request updated.");
        }}>
          <label>Status<select name="status" defaultValue={row.status}>
            {Object.entries(requestStatuses).map(([value, label]) => <option key={value} value={value}>{label}</option>)}
          </select></label>
          <button className="secondary" disabled={action.busy}>Update request</button>
        </form>
      </article>;
      if ("user" in row) return <article className="surface stack" key={row.id}>
        <h2>@{row.user.handle}</h2><p>{row.user.email}</p><p>{row.role === "ADMIN" ? "Admin" : "User"} · {row.status}</p>
        <div className="action-row">
          <button className="secondary" disabled={action.busy} onClick={() => confirmMember(row, "role")}>
            {row.role === "ADMIN" ? "Make user" : "Make administrator"}</button>
          <button className={row.status === "ACTIVE" ? "secondary error" : "secondary"} disabled={action.busy}
            onClick={() => confirmMember(row, "status")}>{row.status === "ACTIVE" ? "Deactivate" : "Reactivate"}</button>
        </div>
      </article>;
      if ("recipientEmail" in row) {
        const pending = !row.revokedAt && !row.redeemedAt && new Date(row.expiresAt) > new Date();
        return <article className="surface stack" key={row.id}>
          <h2>{row.recipientEmail}</h2>
          <p>{row.redeemedAt ? "Accepted" : row.revokedAt ? "Revoked" : pending ? "Expires " + displayDate(row.expiresAt) : "Expired"}</p>
          {pending && <button className="secondary error" disabled={action.busy} onClick={() => setChange({
            title: "Revoke invitation?", consequence: row.recipientEmail + " will no longer be able to use this link.",
            confirm: "Revoke invitation", execute: () => api<void>(path + "/invitations/" + row.id, "DELETE")
          })}>Revoke invitation</button>}
        </article>;
      }
      return <article className="surface stack" key={row.id}><strong>{row.action.replaceAll("_", " ")}</strong>
        <p>Actor {row.actorId ?? "System"}</p><p>{displayDate(row.createdAt)} · {row.targetId}</p>{row.reason && <p className="post-copy">{row.reason}</p>}</article>;
    })}
    {result.data?.nextCursor && <button className="secondary" onClick={() => setCursor(result.data?.nextCursor ?? undefined)}>Next page</button>}
    {cursor && <button className="secondary" onClick={() => setCursor(undefined)}>First page</button>}
  </section>;
}
