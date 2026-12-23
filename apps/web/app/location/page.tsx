"use client";
import Link from "next/link";
import { useState } from "react";
import { useLocationSharing } from "../../components/location-sharing";
import { displayDate } from "../../lib/community";
import { Feedback } from "../../components/community";

export default function LocationPage() {
  const { viewer, status, error, busy, start, stop, refresh, updatingHere, stopFailed, unconfirmed, retry } = useLocationSharing();
  const [consent, setConsent] = useState(false);
  return <section className="reading stack">
    <div className="page-heading"><h1>Location sharing</h1>
      {viewer?.role === "ADMIN" && <Link className="secondary" href="/location/map">Member map</Link>}
    </div>
    <Feedback error={error} />
    {error && <button className="secondary" onClick={retry}>Check sharing status</button>}
    {viewer === null && <Link className="button" href="/login">Sign in</Link>}
    {viewer !== null && !status && !error && <p role="status">Checking sharing status…</p>}
    {viewer && status && <div className="surface stack">
      <h2>{stopFailed ? "Stop not confirmed" : unconfirmed ? "Sharing status unknown" : status.share ? "Sharing is on" : "Sharing is off"}</h2>
      <p>For safety and coordination, only your workspace administrators can see your precise position, name, accuracy and capture time. Each map view is logged.</p>
      <p>Updates run every five minutes while this tab is open and visible. Only the latest position is kept. It expires after {status.retentionHours} hours without an update. Stop sharing removes it once the server confirms.</p>
      {status.share ? <>
        <div className="message-box stack">
          <p>Last update · {displayDate(status.share.capturedAt)}</p>
          <p>Expires · {displayDate(status.share.expiresAt)}</p>
          {stopFailed ? <p>Reconnect and retry to remove the last shared position.</p> :
            !updatingHere && <p>This tab is not sending updates. To share from here, stop the current share and start a new one.</p>}
        </div>
        <div className="action-row">
          <button className="button danger" disabled={busy} onClick={stop}>{busy ? "Stopping…" : stopFailed ? "Retry stop" : "Stop sharing"}</button>
          {updatingHere && <button className="secondary" disabled={busy} onClick={refresh}>Update now</button>}
        </div>
      </> : <form className="divider" onSubmit={event => { event.preventDefault(); if (consent) { setConsent(false); start(); } }}>
        <label className="check"><input type="checkbox" required checked={consent} onChange={event => setConsent(event.target.checked)} />
          I agree to share my location with workspace administrators for safety and coordination.</label>
        <button className="button" disabled={busy || unconfirmed || !consent}>{busy ? "Getting position…" : "Start sharing"}</button>
      </form>}
      <p className="muted">Sharing is optional. You can use all other features with it off. <Link className="text-link" href="/privacy">Privacy notice</Link></p>
    </div>}
  </section>;
}
