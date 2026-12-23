"use client";
import Link from "next/link";
import { useParams } from "next/navigation";
import { VenueMap } from "../../../components/venue-map";
import { Feedback } from "../../../components/community";
import { GuestList, EventActions, type EventItem } from "../../../components/events";
import { displayDate, useResource, useViewer } from "../../../lib/community";
import { useWorkspaceUpdates } from "../../../lib/updates";

export default function EventDetails() {
  const { id } = useParams<{ id: string }>();
  const admin = useViewer()?.role === "ADMIN";
  const { data, error, reload } = useResource<EventItem>("/events/" + id);
  useWorkspaceUpdates(reload);
  return <section className="reading stack">
    <Link href="/events" className="text-link">All events</Link>
    <Feedback error={error} />
    {error && <button className="secondary" onClick={reload}>Retry event</button>}
    {!data && !error && <p role="status" className="loading-row">Loading event…</p>}
    {data && <>
      <article className="surface stack">
        <time className="muted">{displayDate(data.startsAt)} · Manila time</time>
        <h1>{data.title}</h1>
        <strong>{data.venue}</strong>
        {data.venueLat !== null && <VenueMap venueLat={data.venueLat} venueLng={data.venueLng} />}
        <p className="post-copy">{data.description}</p>
        <EventActions item={data} admin={admin} reload={reload} />
      </article>
      {admin && <GuestList key={data.rsvps[0]?.answer} id={id} />}
    </>}
  </section>;
}
