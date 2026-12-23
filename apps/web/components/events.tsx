"use client";
import Link from "next/link";
import { useEffect, useState } from "react";
import { api } from "../lib/api";
import { displayDate, useResource, useAction } from "../lib/community";
import { VenueMap } from "./venue-map";
import { Feedback } from "./community";

const monthLabel = new Intl.DateTimeFormat("en-US", { month: "short", timeZone: "Asia/Manila" });
const answers = { GOING: "Going", MAYBE: "Maybe", NOT_GOING: "Not going" };
type Answer = keyof typeof answers;
type Guest = { answer: Answer; name: string | null; handle: string };
export type EventItem = {
  id: string; title: string; description: string; venue: string; startsAt: string;
  venueLat: number | null; venueLng: number | null; cancelledAt: string | null; rsvps: { answer: Answer }[];
};

export const manilaTime = (date: string | number) =>
  new Date(new Date(date).getTime() + 8 * 3600_000).toISOString().slice(0, 16);

export function EventEditor({ item, onSaved }: { item?: EventItem; onSaved: (item: EventItem) => void }) {
  const action = useAction();
  const [pin, setPin] = useState({ venueLat: item?.venueLat ?? null, venueLng: item?.venueLng ?? null });
  const [showMap, setShowMap] = useState(pin.venueLat !== null);
  return <form className="surface stack" onSubmit={event => {
    event.preventDefault();
    const values = Object.fromEntries(new FormData(event.currentTarget));
    void action.run(async () => {
      const result = await api<EventItem>(item ? "/events/" + item.id : "/events", item ? "PATCH" : "POST",
        { ...values, ...pin, startsAt: new Date(values.startsAt + "+08:00").toISOString() });
      onSaved(result);
    });
  }}>
    <h2>{item ? "Edit event" : "Schedule an event"}</h2>
    <label>Title<input required name="title" maxLength={150} defaultValue={item?.title} /></label>
    <label>Date and time in Manila<input type="datetime-local" name="startsAt" required
      defaultValue={item && manilaTime(item.startsAt)} min={manilaTime(Date.now())} /></label>
    <label>Venue<input name="venue" required maxLength={240} defaultValue={item?.venue} /></label>
    {showMap ? <>
      <p className="muted">Tap the map or pan with arrow keys and use the map center. All workspace members can see this pin.</p>
      <VenueMap {...pin} onChange={setPin} />
      <button type="button" className="text-link" onClick={() => {
        setPin({ venueLat: null, venueLng: null }); setShowMap(false);
      }}>Remove venue map</button>
    </> : <button type="button" className="secondary" onClick={() => setShowMap(true)}>Add venue pin</button>}
    <label>Description<textarea name="description" required maxLength={4000} defaultValue={item?.description} /></label>
    <Feedback error={action.error} />
    <button className="button" disabled={action.busy}>{item ? "Save changes" : "Publish event"}</button>
  </form>;
}

function Rsvp({ item, reload }: { item: EventItem; reload: () => void }) {
  const action = useAction();
  const saved = item.rsvps[0]?.answer;
  const [choice, setChoice] = useState(saved);
  useEffect(() => { setChoice(saved); }, [saved, item.id]);
  return <>
    <div className="rsvp" role="group" aria-label={"RSVP for " + item.title} aria-busy={action.busy}>
      {(Object.keys(answers) as Answer[]).map(answer =>
        <button key={answer} className="secondary" aria-pressed={choice === answer} disabled={action.busy}
          onClick={async () => {
            if (choice === answer) return;
            const previous = choice;
            setChoice(answer);
            const ok = await action.run(() => api("/events/" + item.id + "/rsvp", "PUT", { answer }), "Response saved.");
            if (!ok) setChoice(previous);
            reload();
          }}>{answers[answer]}</button>)}
    </div>
    <Feedback error={action.error} notice={action.busy ? "Saving response…" : action.notice} />
  </>;
}

export function EventCard({ item, reload }: { item: EventItem; reload: () => void }) {
  const open = !item.cancelledAt && Date.parse(item.startsAt) > Date.now();
  return <article className="surface stack">
    <Link href={"/events/" + item.id} prefetch={false} className="event-card">
    <div className="event-date">{monthLabel.format(new Date(item.startsAt))}
      <strong>{manilaTime(item.startsAt).slice(8, 10)}</strong></div>
    <div><div className="meta-row"><time>{displayDate(item.startsAt)}</time>
      {item.cancelledAt ? <strong className="error">Cancelled</strong> :
        !open && item.rsvps[0] && <span className="pill">{answers[item.rsvps[0].answer]}</span>}</div>
      <h2>{item.title}</h2><p className="muted">{item.venue}</p></div>
    </Link>
    {open && <Rsvp item={item} reload={reload} />}
  </article>;
}

export function GuestList({ id }: { id: string }) {
  const { data, error, reload } = useResource<Guest[]>("/events/" + id + "/rsvps");
  return <section className="surface stack">
    <div className="page-heading"><h2>RSVP list</h2><button className="text-link" onClick={reload}>Refresh</button></div>
    <Feedback error={error} />
    {data?.length === 0 && <p className="muted">No responses yet.</p>}
    {data?.map(guest => <p key={guest.handle} className="meta-row">
      <span>{guest.name} @{guest.handle}</span><strong>{answers[guest.answer]}</strong>
    </p>)}
  </section>;
}

export function EventActions({ item, admin, reload }: { item: EventItem; admin: boolean; reload: () => void }) {
  const [editing, setEditing] = useState(false);
  const action = useAction();
  if (item.cancelledAt) return <p className="error">Cancelled on {displayDate(item.cancelledAt)}</p>;
  if (Date.parse(item.startsAt) <= Date.now()) return <p className="muted">This event has started. RSVPs are closed.</p>;
  return <>
    <div className="divider stack"><h2>Will you attend?</h2>
      <Rsvp item={item} reload={reload} />
    </div>
    <Feedback error={action.error} notice={action.notice} />
    {admin && <>
      <div className="action-row divider">
        <button className="secondary" onClick={() => setEditing(!editing)}>{editing ? "Close editor" : "Edit event"}</button>
        <button className="text-link error" disabled={action.busy} onClick={() => {
          if (window.confirm("Cancel this event and notify members?")) void action.run(async () => {
            await api("/events/" + item.id, "DELETE");
            reload();
          });
        }}>Cancel event</button>
      </div>
      {editing && <EventEditor item={item} onSaved={() => { setEditing(false); reload(); }} />}
    </>}
  </>;
}
