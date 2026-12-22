"use client";
import Link from "next/link";
import { useState } from "react";
import { Feedback } from "../../components/community";
import { api } from "../../lib/api";
import { displayDate, type Page, useAction, useResource, useViewer } from "../../lib/community";

const tabs = { users: "Users", threads: "Threads", groups: "Groups", reports: "Reports", "data-requests": "Privacy requests", "audit-log": "Audit log" };
type Tab = keyof typeof tabs;
type Row = {
  id: string; createdAt: string; handle?: string; email?: string; title?: string; name?: string; hidden?: boolean;
  role?: string; status?: string; suspensionEnds?: string; visibility?: string; target?: string; targetId?: string;
  reason?: string; kind?: string; details?: string; action?: string; actorId?: string; user?: { handle: string; email: string };
};
type Evidence = { body: string; sentAt: string; expiresAt: string };
const metrics = { accounts: "Accounts", verified: "Verified accounts", threads: "Visible threads", groups: "Visible groups",
  openReports: "Open reports", postsThisWeek: "Posts in 7 days", messagesThisWeek: "Messages in 7 days" };

function ModerationForm({ target, targetId, hidden, reload }: {
  target: string; targetId: string; hidden?: boolean; reload: () => void;
}) {
  const action = useAction();
  const [selected, setSelected] = useState(target === "USER" ? "WARN" : hidden ? "UNHIDE" : "HIDE");
  const choices = target === "USER" ? ["WARN", "SUSPEND", "BAN", "RESTORE"] : ["HIDE", "UNHIDE"];
  return <details className="report"><summary>Moderate {target.toLowerCase()}</summary>
    <form onSubmit={event => {
      event.preventDefault();
      const form = event.currentTarget;
      const values = new FormData(form);
      void action.run(async () => {
        await api("/admin/moderation-actions", "POST", {
          target, targetId, action: selected, reason: values.get("reason"),
          ...(selected === "SUSPEND" ? { days: Number(values.get("days")) } : {})
        });
        form.reset();
        reload();
      }, "Moderation action recorded.");
    }}>
      <label>Action<select value={selected} onChange={event => setSelected(event.target.value)}>
        {choices.map(choice => <option key={choice}>{choice}</option>)}
      </select></label>
      {selected === "SUSPEND" && <label>Days<input name="days" type="number" min={1} max={365} defaultValue={7} required /></label>}
      <label>Reason<textarea name="reason" minLength={8} maxLength={1000} required /></label>
      <button className="button" disabled={action.busy}>Apply action</button>
      <Feedback error={action.error} notice={action.notice} />
    </form>
  </details>;
}

function Workflow({ tab, row, reload }: { tab: "reports" | "data-requests"; row: Row; reload: () => void }) {
  const action = useAction();
  const [evidence, setEvidence] = useState<Evidence>();
  const statuses = tab === "reports" ? ["OPEN", "RESOLVED", "DISMISSED"] : ["PENDING", "IN_PROGRESS", "FULFILLED", "DECLINED"];
  return <div className="stack">
    {row.target === "MESSAGE" && <div className="stack">
      <button className="secondary" disabled={action.busy} onClick={() => {
        if (evidence) setEvidence(undefined);
        else void action.run(async () => setEvidence(await api<Evidence>("/admin/reports/" + row.id + "/message-evidence")));
      }}>{evidence ? "Close evidence" : "View reported message"}</button>
      {evidence && <div className="surface stack"><strong>Reported message</strong><p className="post-copy">{evidence.body}</p>
        <small>Sent {displayDate(evidence.sentAt)} · Expires {displayDate(evidence.expiresAt)}</small></div>}
    </div>}
    {row.target && row.targetId && row.target !== "MESSAGE" && <ModerationForm target={row.target} targetId={row.targetId} reload={reload} />}
    <details className="report"><summary>Update status</summary>
      <form onSubmit={event => {
        event.preventDefault();
        const form = event.currentTarget;
        void action.run(async () => {
          await api("/admin/" + tab + "/" + row.id, "PATCH", Object.fromEntries(new FormData(form)));
          form.reset();
          reload();
        }, "Status updated.");
      }}><label>Status<select name="status" defaultValue={row.status}>{statuses.map(status => <option key={status}>{status}</option>)}</select></label>
        <label>Reason<textarea name="reason" required minLength={8} maxLength={1000} /></label>
        <button className="secondary" disabled={action.busy}>Save status</button>
      </form>
    </details>
    <Feedback error={action.error} notice={action.notice} />
  </div>;
}

export default function AdminPage() {
  const viewer = useViewer();
  const [tab, setTab] = useState<Tab>("reports");
  const [cursor, setCursor] = useState<string>();
  const [query, setQuery] = useState("");
  const admin = viewer?.role === "ADMIN";
  const stats = useResource<Record<keyof typeof metrics, number>>(admin ? "/admin/stats" : null);
  const params = new URLSearchParams({ ...(cursor ? { cursor } : {}), ...(tab === "users" && query ? { q: query } : {}) });
  const records = useResource<Page<Row>>(admin ? "/admin/" + tab + "?" + params.toString() : null);
  function reload() { records.reload(); stats.reload(); }
  return <section className="reading broad stack">
    <h1>Administration</h1>
    {viewer === undefined && <p role="status">Checking access…</p>}
    {viewer === null && <Link href="/login" className="button">Sign in</Link>}
    {viewer && !admin && <p className="surface">Administrator permission is required.</p>}
    {admin && <>
      <Feedback error={stats.error ?? records.error} />
      {stats.data && <dl className="metrics">{Object.entries(metrics).map(([key, label]) =>
        <div className="surface" key={key}><dt>{label}</dt><dd className="metric-value">{stats.data?.[key as keyof typeof metrics]}</dd></div>
      )}</dl>}
      <div className="action-row" aria-label="Administration sections">
        {Object.entries(tabs).map(([key, label]) => <button className="secondary" key={key} aria-pressed={key === tab} onClick={() => {
          setTab(key as Tab);
          setCursor(undefined);
        }}>{label}</button>)}
      </div>
      <section className="surface admin-list">
        <h2>{tabs[tab]}</h2>
        {tab === "users" && <form className="inline-form" onSubmit={event => {
          event.preventDefault();
          setQuery(String(new FormData(event.currentTarget).get("q")).trim());
          setCursor(undefined);
        }}><label className="sr-only" htmlFor="admin-user-search">Search users</label><input name="q" id="admin-user-search" defaultValue={query} placeholder="Search by email or handle" />
          <button className="secondary">Search</button></form>}
        {!records.data && !records.error && <p role="status">Loading {tabs[tab].toLowerCase()}…</p>}
        {records.data?.items.length === 0 && <p className="muted">No records on this page.</p>}
        {records.data?.items.map(row => <article className="admin-entry stack" key={row.id}>
          <div className="meta-row"><strong>{row.title ?? row.name ?? row.handle ?? row.target ?? row.kind ?? row.action}</strong>
            <time dateTime={row.createdAt}>{displayDate(row.createdAt)}</time></div>
          {(row.email || row.user?.email) && <p>{row.email ?? row.user?.email}</p>}
          <p className="muted">{[row.role, row.status, row.visibility, row.hidden === undefined ? undefined : row.hidden ? "Hidden" : "Visible"].filter(Boolean).join(" · ")}</p>
          {row.suspensionEnds && <p>Suspension ends {displayDate(row.suspensionEnds)}</p>}
          {(row.reason || row.details) && <p className="post-copy">{row.reason ?? row.details}</p>}
          {row.actorId && <p className="muted">Actor {row.actorId}{row.targetId ? " · Target " + row.targetId : ""}</p>}
          {tab === "users" && row.role !== "ADMIN" && <ModerationForm target="USER" targetId={row.id} reload={reload} />}
          {tab === "threads" && <ModerationForm target="THREAD" targetId={row.id} hidden={row.hidden} reload={reload} />}
          {tab === "groups" && <ModerationForm target="GROUP" targetId={row.id} hidden={row.hidden} reload={reload} />}
          {(tab === "reports" || tab === "data-requests") && <Workflow tab={tab} row={row} reload={reload} />}
        </article>)}
        <div className="action-row">
          {cursor && <button className="secondary" onClick={() => setCursor(undefined)}>First page</button>}
          {records.data?.nextCursor && <button className="secondary" onClick={() => setCursor(records.data?.nextCursor ?? undefined)}>Next page</button>}
        </div>
      </section>
    </>}
  </section>;
}
