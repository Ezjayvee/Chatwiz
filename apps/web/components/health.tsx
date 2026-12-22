"use client";
import { displayDate, useResource } from "../lib/community";
import { Feedback } from "./community";

type Counts = { count: number; errors: number; p95: string };
type Health = { uptimeSeconds: number; requests: Counts; feed: Counts; messages: Counts;
  cleanupSucceededAt: string | null; cleanupFailedAt: string | null };

export function Health() {
  const { data, error, reload } = useResource<Health>("/admin/health");
  return <section className="surface stack">
    <div className="page-heading"><h2>Service health</h2><button className="secondary" onClick={reload}>Refresh</button></div>
    <Feedback error={error} />
    {data && <>
      <p>API running for {Math.floor(data.uptimeSeconds / 60)} minutes. Counts reset at restart.</p>
      <div className="metrics">
        {([["API", data.requests], ["Feed", data.feed], ["Message sends", data.messages]] as const).map(([name, row]) =>
          <div className="message-box" key={name}><strong>{name}</strong>
            <p>{row.count} requests</p><p>{row.errors} server errors</p><p>p95 {row.p95}</p></div>)}
      </div>
      <p>Latest location cleanup · {data.cleanupSucceededAt ? displayDate(data.cleanupSucceededAt) : "Waiting"}</p>
      {data.cleanupFailedAt && <p className="error">Last failed cleanup · {displayDate(data.cleanupFailedAt)}</p>}
    </>}
  </section>;
}
