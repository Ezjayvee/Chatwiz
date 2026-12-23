"use client";
import Link from "next/link";
import { useEffect, useMemo, useState } from "react";
import { Feedback } from "../../../components/community";
import MemberMap, { type Position } from "../../../components/member-map";
import { useLocationSharing } from "../../../components/location-sharing";
import { api } from "../../../lib/api";
import { displayDate } from "../../../lib/community";

export default function AdminMap() {
  const { viewer } = useLocationSharing();
  const admin = viewer?.role === "ADMIN";
  const [points, setPoints] = useState<Position[]>([]);
  const [query, setQuery] = useState("");
  const [selected, setSelected] = useState<string>();
  const [error, setError] = useState("");
  const [updated, setUpdated] = useState("");
  const [version, setVersion] = useState(0);

  useEffect(() => {
    if (!admin) { setPoints([]); return; }
    let sequence = 0;
    async function load() {
      const current = ++sequence;
      if (document.hidden) { setPoints([]); setUpdated(""); return; }
      try {
        const result = await api<{ items: Position[]; serverTime: number }>("/admin/location-map", "POST");
        if (current !== sequence) return;
        setPoints(result.items.filter(item => Date.parse(item.expiresAt) > result.serverTime));
        setUpdated(new Date(result.serverTime).toISOString());
        setError("");
      } catch (error) {
        if (current !== sequence) return;
        setPoints([]);
        setUpdated("");
        setError(error instanceof Error ? error.message : "Could not load member positions.");
      }
    }
    void load();
    const timer = window.setInterval(load, 30_000);
    document.addEventListener("visibilitychange", load);
    return () => { sequence++; window.clearInterval(timer); document.removeEventListener("visibilitychange", load); };
  }, [admin, version, viewer?.memberId]);

  const term = query.toLowerCase().trim();
  const visible = useMemo(() => term ? points.filter(point =>
    (point.name + " @" + point.handle).toLowerCase().includes(term)) : points, [points, term]);
  if (!admin) return <p className="panel">{viewer === undefined ? "Checking access…" : "Administrator access required."}</p>;
  return <section className="reading broad stack">
    <Link className="text-link" href="/location">My location settings</Link>
    <div className="page-heading"><h1>Member map</h1>
      <button className="secondary" onClick={() => setVersion(value => value + 1)}>Refresh</button>
    </div>
    <p className="muted">Last known positions only. Every refresh is audited, including automatic refreshes every 30 seconds.</p>
    <Feedback error={error} />
    {!error && !updated && <p role="status">Loading shared positions…</p>}
    {updated && <section className="surface stack">
      <div className="meta-row"><strong>{points.length} sharing</strong><span>Refreshed {displayDate(updated)}</span></div>
      <label>Find a member<input type="search" placeholder="Name or handle" value={query}
        onChange={event => { setQuery(event.target.value); setSelected(undefined); }} /></label>
      {visible.length ? <MemberMap points={visible} selected={selected} /> :
        <p>{points.length ? "No matching members." : "No members are sharing a location."}</p>}
      {visible.map(point => <button key={point.memberId} className="chat-contact" aria-pressed={selected === point.memberId}
        onClick={() => setSelected(point.memberId)}>
        <strong>{point.name} · @{point.handle}</strong>
        <span>{displayDate(point.capturedAt)} · ±{Math.ceil(point.accuracy)} m · {point.latitude.toFixed(5)}, {point.longitude.toFixed(5)}</span>
      </button>)}
    </section>}
  </section>;
}
