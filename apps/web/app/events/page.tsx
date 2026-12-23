"use client";
import { useRouter } from "next/navigation";
import { useCallback, useEffect, useMemo, useState } from "react";
import { EventEditor, EventCard, manilaTime, type EventItem } from "../../components/events";
import { Feedback } from "../../components/community";
import { Search } from "../../components/search";
import { type Page, useResource, useViewer } from "../../lib/community";
import { useWorkspaceUpdates } from "../../lib/updates";
import { api } from "../../lib/api";

function Calendar({ query }: { query: string }) {
  const [month, setMonth] = useState(() => manilaTime(Date.now()).slice(0, 7));
  const [day, setDay] = useState("");
  const [items, setItems] = useState<EventItem[]>();
  const [error, setError] = useState("");
  const [version, setVersion] = useState(0);
  const reload = useCallback(() => setVersion(value => value + 1), []);
  useWorkspaceUpdates(reload);
  useEffect(() => { setItems(undefined); }, [month, query]);
  const [year, number] = month.split("-").map(Number);
  const first = new Date(Date.UTC(year, number - 1, 1));
  const days = new Date(Date.UTC(year, number, 0)).getUTCDate();
  const step = (amount: number) => {
    setDay("");
    setMonth(new Date(Date.UTC(year, number - 1 + amount, 1)).toISOString().slice(0, 7));
  };
  useEffect(() => {
    const controller = new AbortController();
    const { signal } = controller;
    setError("");
    async function load() {
      const params = new URLSearchParams({ month, limit: "50" });
      if (query) params.set("q", query);
      const all: EventItem[] = [];
      while (!signal.aborted) {
        const page = await api<Page<EventItem>>("/events?" + params, "GET", undefined, signal);
        all.push(...page.items);
        if (!page.nextCursor) break;
        params.set("cursor", page.nextCursor);
      }
      if (!signal.aborted) setItems(all);
    }
    void load().catch((error: Error) => { if (!signal.aborted) setError(error.message); });
    return () => controller.abort();
  }, [month, query, version]);
  const today = manilaTime(Date.now()).slice(0, 10);
  const dates = useMemo(() => {
    const byDay = new Map<string, EventItem[]>();
    for (const item of items ?? []) {
      const key = manilaTime(item.startsAt).slice(0, 10);
      if (!byDay.has(key)) byDay.set(key, []);
      byDay.get(key)!.push(item);
    }
    return byDay;
  }, [items]);
  const show = day ? dates.get(day) ?? [] : items;
  return <>
    <div className="surface stack">
      <div className="page-heading">
        <button className="secondary" aria-label="Previous month" onClick={() => step(-1)}>‹</button>
        <h2>{first.toLocaleString("en-US", { month: "long", year: "numeric", timeZone: "UTC" })}</h2>
        <button className="secondary" aria-label="Next month" onClick={() => step(1)}>›</button>
      </div>
      {!items && !error && <p className="loading-row" role="status">Loading calendar…</p>}
      {items && <div className="calendar">
        {["Su","Mo","Tu","We","Th","Fr","Sa"].map(label => <span key={label}>{label}</span>)}
        {Array.from({ length: days }, (_, i) => {
          const date = month + "-" + String(i + 1).padStart(2, "0");
          const count = dates.get(date)?.length ?? 0;
          return <button key={date} style={i === 0 ? { gridColumnStart: first.getUTCDay() + 1 } : undefined}
            aria-label={date + ", " + count + " events"} aria-pressed={day === date}
            aria-current={date === today ? "date" : undefined}
            onClick={() => setDay(day === date ? "" : date)}>{i + 1}{!!count && <small>{count}</small>}</button>;
        })}
      </div>}
      {!!day && <button className="text-link" onClick={() => setDay("")}>Show whole month</button>}
      <Feedback error={error} />
      {error && <button className="secondary" onClick={reload}>Retry calendar</button>}
    </div>
    {items && !show?.length && <p className="surface empty">No events for these dates.</p>}
    {show?.map(item => <EventCard key={item.id} item={item} reload={reload} />)}
  </>;
}

function EventList({ period, query }: { period: string; query: string }) {
  const [cursor, setCursor] = useState("");
  const params = new URLSearchParams({ period });
  if (cursor) params.set("cursor", cursor);
  if (query) params.set("q", query);
  const list = useResource<Page<EventItem>>("/events?" + params);
  useWorkspaceUpdates(list.reload);
  return <>
    <Feedback error={list.error} />
    {list.error && <button className="secondary" onClick={list.reload}>Retry events</button>}
    {!list.data && !list.error && <p role="status" className="loading-row">Loading events…</p>}
    {list.data?.items.length === 0 && <p className="surface empty">No {period} events found.</p>}
    {list.data?.items.map(item => <EventCard key={item.id} item={item} reload={list.reload} />)}
    {list.data?.nextCursor && <button className="secondary" onClick={() => setCursor(list.data?.nextCursor ?? "")}>Next page</button>}
    {cursor && <button className="text-link" onClick={() => setCursor("")}>First page</button>}
  </>;
}

export default function EventsPage() {
  const admin = useViewer()?.role === "ADMIN";
  const router = useRouter();
  const [view, setView] = useState("Upcoming");
  const [compose, setCompose] = useState(false);
  const [query, setQuery] = useState("");
  return <section className="reading stack">
    <div className="page-heading"><h1>Events</h1>
      {admin && <button className="button" onClick={() => setCompose(!compose)}>{compose ? "Close editor" : "New event"}</button>}
    </div>
    {compose && admin && <EventEditor onSaved={item => router.push("/events/" + item.id)} />}
    <div className="action-row">
      {["Upcoming", "Past", "Calendar"].map(tab => <button key={tab} className="secondary"
        aria-pressed={view === tab} onClick={() => setView(tab)}>{tab}</button>)}
      <span className="muted">Manila time</span>
    </div>
    <Search label="Search events" value={query} onChange={setQuery} />
    {view === "Calendar" ? <Calendar query={query} /> : <EventList key={view + query} period={view.toLowerCase()} query={query} />}
  </section>;
}
