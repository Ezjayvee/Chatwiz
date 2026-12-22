"use client";
import Link from "next/link";
import { useEffect, useRef, useState } from "react";
import { Feedback, ThreadCard } from "../../components/community";
import NearbyMap from "../../components/nearby-map";
import { api } from "../../lib/api";
import { type Page, type Thread, useAction, useResource, useViewer } from "../../lib/community";
import { coarsePoint, currentLocation, gpsFix, locationError, type GpsFix } from "../../lib/location";

export default function NearbyPage() {
  const viewer = useViewer();
  const settings = useResource<{ locationOptIn: boolean }>(viewer ? "/me/privacy" : null);
  const [radiusKm, setRadius] = useState(25);
  const [fix, setFix] = useState<GpsFix>();
  const [tracking, setTracking] = useState(false);
  const [trackingError, setTrackingError] = useState("");
  const [search, setSearch] = useState<{ key: string; page?: Page<Thread>; error?: string }>();
  const request = useRef(0);
  const action = useAction();
  const point = fix ? coarsePoint(fix) : undefined;
  const latCell = point?.latCell;
  const lonCell = point?.lonCell;
  const key = latCell === undefined ? "" : [latCell, lonCell, radiusKm].join(":");
  const result = search?.key === key ? search?.page : undefined;
  const consented = settings.data?.locationOptIn;

  useEffect(() => {
    if (!consented || latCell === undefined || lonCell === undefined) return;
    const generation = ++request.current;
    void api<Page<Thread>>("/nearby/threads", "POST", { latCell, lonCell, radiusKm }).then(page => {
      if (generation === request.current) setSearch({ key, page });
    }).catch((error: unknown) => {
      if (generation === request.current) setSearch({ key, error: error instanceof Error ? error.message : "Nearby is unavailable." });
    });
    return () => { request.current++; };
  }, [consented, key, latCell, lonCell, radiusKm]);

  useEffect(() => {
    if (!tracking || !consented) return;
    let active = true;
    const watch = navigator.geolocation.watchPosition(position => {
      if (!active) return;
      setTrackingError("");
      setFix(gpsFix(position));
    }, error => {
      if (!active) return;
      setTrackingError(locationError(error).message);
      if (error.code === 1) {
        setTracking(false);
        setFix(undefined);
      }
    }, { enableHighAccuracy: true, maximumAge: 5000, timeout: 15_000 });
    return () => { active = false; navigator.geolocation.clearWatch(watch); };
  }, [tracking, consented]);
  return <section className="reading stack">
    <h1>Nearby</h1>
    <div className="surface stack">
      <p>Find yourself on the map and browse public threads within your selected radius. Your precise position stays on this device. Live location follows your position while this page is open.</p>
      {viewer === null && <Link className="button" href="/login">Sign in to use Nearby</Link>}
      {viewer && settings.data && <>
        <label>Radius<select value={radiusKm} disabled={action.busy} onChange={event => setRadius(Number(event.target.value))}>
          {[5, 10, 25, 50, 100].map(radius => <option key={radius} value={radius}>{radius} km</option>)}
        </select></label>
        <div className="action-row">
          <button className="button" disabled={action.busy} onClick={() => void action.run(async () => {
            setTrackingError("");
            const position = await currentLocation();
            if (!settings.data?.locationOptIn) {
              await api("/me/location-consent", "PUT", { enabled: true });
              settings.reload();
            }
            setFix(position);
          })}>{settings.data.locationOptIn ? "Use my location" : "Allow location and find threads"}</button>
          {fix && consented && <button className="secondary" disabled={action.busy} aria-pressed={tracking} onClick={() => {
            setTrackingError("");
            setTracking(value => !value);
          }}>{tracking ? "Stop live location" : "Start live location"}</button>}
          {settings.data.locationOptIn && <button className="secondary" disabled={action.busy} onClick={() => void action.run(async () => {
            setTracking(false);
            setFix(undefined);
            setSearch(undefined);
            setTrackingError("");
            await api("/me/location-consent", "PUT", { enabled: false });
            settings.reload();
          }, "Location is off. Your posted area labels were removed.")}>Turn off location</button>}
        </div>
      </>}
      <Feedback error={settings.error ?? action.error ?? (trackingError || undefined)} notice={action.notice} />
      <Link className="text-link" href="/">Back to community feed</Link>
    </div>
    {viewer && <NearbyMap fix={consented ? fix : undefined} radiusKm={radiusKm} />}
    {fix && consented && !result && search?.key !== key && <p className="muted" role="status">Finding nearby threads…</p>}
    <Feedback error={key && search?.key === key ? search.error : undefined} />
    {result && !result.items.length && <p className="surface empty">No nearby threads. Try a larger radius.</p>}
    {result?.items.map(thread => <ThreadCard key={thread.id} thread={thread} />)}
    {result?.nextCursor && point && <button className="secondary" disabled={action.busy} onClick={() => {
      const generation = request.current;
      void action.run(async () => {
        const next = await api<Page<Thread>>("/nearby/threads", "POST", { ...point, radiusKm, cursor: result.nextCursor });
        if (generation === request.current) setSearch({ key, page: { ...next,
          items: [...result.items, ...next.items.filter(item => !result.items.some(thread => thread.id === item.id))]
        } });
      });
    }}>Load more</button>}
  </section>;
}
