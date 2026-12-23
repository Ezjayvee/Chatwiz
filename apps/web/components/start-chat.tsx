"use client";
import { useEffect, useState } from "react";
import { api } from "../lib/api";
import { type Author, type Page, useAction, useResource } from "../lib/community";
import { Feedback } from "./community";

function useRecipients(search: string) {
  const term = search.trim().replace(/^@/, "").trim();
  const [query, setQuery] = useState("");
  const [previous, setPrevious] = useState<Author[]>([]);
  const [cursor, setCursor] = useState<string>();
  useEffect(() => {
    const timer = window.setTimeout(() => {
      setQuery(term);
      setPrevious([]);
      setCursor(undefined);
    }, term ? 200 : 0);
    return () => window.clearTimeout(timer);
  }, [term]);

  const params = new URLSearchParams({ limit: "50" });
  if (query) params.set("q", query);
  if (cursor) params.set("cursor", cursor);
  const result = useResource<Page<Author>>(term === query ? "/conversations/recipients?" + params : null);
  const members = term === query ? [...previous, ...(result.data?.items ?? [])] : [];
  const more = result.data?.nextCursor;
  return {
    members, loading: !result.data && !result.error, error: result.error, retry: result.reload,
    loadMore: more ? () => { setPrevious(members); setCursor(more); } : undefined
  };
}

export function StartChat({ admin, onCreated }: { admin: boolean; onCreated: (id: string) => void }) {
  const action = useAction();
  const [group, setGroup] = useState(false);
  const [search, setSearch] = useState("");
  const [selected, setSelected] = useState<string[]>([]);
  const directory = useRecipients(search);
  useEffect(() => {
    const to = new URLSearchParams(window.location.search).get("to")?.toLowerCase();
    if (to && /^[a-z0-9_]{3,24}$/.test(to)) {
      setSearch(to);
      setSelected([to]);
    }
  }, []);

  function switchMode(next: boolean) {
    if (next === group) return;
    setGroup(next);
    setSelected([]);
    setSearch("");
  }

  function toggle(handle: string) {
    setSelected(current => !group ? [handle] : current.includes(handle)
      ? current.filter(item => item !== handle) : [...current, handle]);
  }

  const ready = group ? selected.length > 0 : directory.members.some(member => member.handle === selected[0]);
  return <form onSubmit={event => {
    event.preventDefault();
    if (!ready || action.busy) return;
    const form = event.currentTarget;
    const input = group ? { name: new FormData(form).get("name"), handles: selected } : { handle: selected[0] };
    void action.run(async () => {
      const chat = await api<{ id: string }>("/conversations", "POST", input);
      setSelected([]);
      setSearch("");
      form.reset();
      onCreated(chat.id);
    });
  }}>
    {admin && <button type="button" className="secondary" disabled={action.busy} onClick={() => void action.run(async () => {
      const chat = await api<{ id: string }>("/conversations", "POST", { official: true, name: "Official announcements" });
      onCreated(chat.id);
    })}>Create or open official group</button>}
    <div className="action-row">
      <button type="button" className="secondary" disabled={action.busy} aria-pressed={!group} onClick={() => switchMode(false)}>Direct</button>
      <button type="button" className="secondary" disabled={action.busy} aria-pressed={group} onClick={() => switchMode(true)}>Group</button>
    </div>
    {group && <label>Group name<input name="name" maxLength={80} required /></label>}
    <label>Search members
      <input type="search" autoComplete="off" maxLength={100} placeholder="Name or @handle" value={search}
        disabled={action.busy} onChange={event => {
          setSearch(event.target.value);
          if (!group) setSelected([]);
        }} />
    </label>
    {group && selected.length > 0 && <div className="action-row chosen-members" aria-label="Selected members">
      {selected.map(handle => <button type="button" className="pill" key={handle} disabled={action.busy}
        aria-label={"Remove @" + handle} onClick={() => toggle(handle)}>@{handle} ×</button>)}
    </div>}
    {group && selected.length === 500 && <p className="muted" role="status">500 members selected. Group limit reached.</p>}
    <div className="recipient-list" role="group" aria-label="Organization members" aria-busy={directory.loading}>
      {directory.members.map(member => {
        const checked = selected.includes(member.handle);
        const name = member.profile?.displayName || member.handle;
        return <label key={member.handle} className="recipient-row">
          <span className="initial" aria-hidden="true">{name.slice(0, 1).toUpperCase()}</span>
          <span>{name}<small>@{member.handle}</small></span>
          <input name="recipient" type={group ? "checkbox" : "radio"} checked={checked} value={member.handle}
            disabled={action.busy || (!checked && selected.length >= 500)} onChange={() => toggle(member.handle)} />
        </label>;
      })}
      {directory.loading && <p role="status">Finding members…</p>}
      {directory.error && <p role="alert">{directory.error} <button className="text-link" type="button" onClick={directory.retry}>Retry</button></p>}
      {!directory.loading && !directory.error && !directory.members.length &&
        <p role="status">{search.trim() ? "No matching members." : "No other active members yet."}</p>}
      {directory.loadMore && <button className="text-link" type="button" onClick={directory.loadMore}>Show more members</button>}
    </div>
    <button className="button" disabled={action.busy || !ready}>{group ? "Create group" : "Start chat"}</button>
    <Feedback error={action.error} />
  </form>;
}
