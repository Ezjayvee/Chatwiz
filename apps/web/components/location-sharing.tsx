"use client";
import Link from "next/link";
import { Icon } from "./icon";
import { createContext, useCallback, useContext, useEffect, useRef, useState, type ReactNode } from "react";
import { locationClock } from "../lib/location-time";
import { api } from "../lib/api";
import { displayDate, useViewer, type Viewer } from "../lib/community";

type StatusResponse = {
  serverTime: number;
  retentionHours: number;
  version: string;
  share: { id: string; capturedAt: string; grantedAt: string; expiresAt: string } | null;
};
type Status = StatusResponse & { clock: ReturnType<typeof locationClock> };
type Controls = {
  viewer?: Viewer | null; status?: Status; busy: boolean; error: string; updatingHere: boolean;
  unconfirmed: boolean; stopFailed: boolean; start: () => void; stop: () => void; refresh: () => void; retry: () => void;
};
const Context = createContext<Controls | null>(null);
const endpoint = "/me/location";
const key = "chatwiz.activeLocationShare";
const interval = 300_000;
export const useLocationSharing = () => useContext(Context)!;

function activeShare() {
  try { return sessionStorage.getItem(key); } catch { return null; }
}

function clearShare() {
  try { sessionStorage.removeItem(key); } catch { /* Storage access must never prevent withdrawal. */ }
}

async function requestStatus(method = "GET", body?: unknown): Promise<Status> {
  const result = await api<StatusResponse>(endpoint, method, body);
  if (!Number.isFinite(result.serverTime)) throw new Error("Unable to confirm location time. Please refresh.");
  return { ...result, clock: locationClock(result.serverTime) };
}

async function capture(clock: Status["clock"]) {
  if (!navigator.geolocation) throw new Error("Location requires a supported browser and a secure connection.");
  const position = await new Promise<GeolocationPosition>((resolve, reject) =>
    navigator.geolocation.getCurrentPosition(resolve, error => reject(new Error(error.code === 1
      ? "Location permission denied. Check browser permissions to try again."
      : "Unable to get a position. Check your device and try again.")),
    { maximumAge: 0, timeout: 15_000, enableHighAccuracy: true }));
  const { latitude, longitude, accuracy } = position.coords;
  return { latitude, longitude, accuracy, capturedAt: clock.capturedAt(position.timestamp) };
}

export function LocationProvider({ children }: { children: ReactNode }) {
  const viewer = useViewer();
  const [status, setStatus] = useState<Status>();
  const [updatingHere, setUpdating] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [stopFailed, setStopFailed] = useState(false);
  const [stopped, setStopped] = useState(false);
  const [unconfirmed, setUnconfirmed] = useState(false);
  const bar = useRef<HTMLDivElement>(null);
  const revision = useRef(0);
  const pending = useRef(false);
  const tracking = useRef(false);
  const paused = useRef(false);
  const lastAttempt = useRef(-Infinity);

  const sync = useCallback(async () => {
    if (pending.current || document.hidden) return;
    const request = ++revision.current;
    try {
      if (!viewer) {
        if (viewer === null) clearShare();
        return;
      }
      const current = await requestStatus();
      if (request !== revision.current) return;
      setUnconfirmed(false);
      setStatus(current);
      if (current.share) setStopped(false);
      else setStopFailed(false);
      setUpdating(!paused.current && !!current.share && activeShare() === current.share.id);
      if (!current.share) clearShare();
    } catch {
      if (request === revision.current) setUnconfirmed(true);
    }
  }, [viewer]);

  useEffect(() => {
    void sync();
    return () => { revision.current++; };
  }, [sync]);

  const share = status?.share;
  useEffect(() => {
    if (!bar.current) return;
    const observer = new ResizeObserver(([entry]) => {
      document.documentElement.style.setProperty("--sharing-height", entry.target.clientHeight + "px");
    });
    observer.observe(bar.current);
    return () => {
      observer.disconnect();
      document.documentElement.style.removeProperty("--sharing-height");
    };
  }, [share?.id]);
  useEffect(() => {
    if (!stopped) return;
    const timer = window.setTimeout(() => setStopped(false), 5000);
    return () => window.clearTimeout(timer);
  }, [stopped]);
  const refresh = useCallback(async () => {
    if (!status || !share || !updatingHere || stopFailed || document.hidden || pending.current || tracking.current) return;
    tracking.current = true;
    lastAttempt.current = performance.now();
    try {
      const fix = await capture(status.clock);
      if (paused.current || document.hidden || activeShare() !== share.id) return;
      const next = await requestStatus("PUT", { ...fix, shareId: share.id });
      if (!paused.current && activeShare() === share.id) { setStatus(next); setError(""); }
    } catch (failure) {
      if (!paused.current && activeShare() === share.id) {
        setError(failure instanceof Error ? failure.message : "Update failed.");
        void sync();
      }
    } finally { tracking.current = false; }
  }, [status, share, updatingHere, stopFailed, sync]);

  useEffect(() => {
    if (!status || !share || !updatingHere) return;
    const tick = () => {
      if (status.clock.now() - Date.parse(share.capturedAt) >= interval &&
          performance.now() - lastAttempt.current >= interval) void refresh();
    };
    const timer = window.setInterval(tick, 10_000);
    document.addEventListener("visibilitychange", tick);
    return () => { window.clearInterval(timer); document.removeEventListener("visibilitychange", tick); };
  }, [status, share, updatingHere, refresh]);

  async function change(enabled: boolean) {
    if (!viewer || !status || pending.current) return;
    pending.current = true;
    revision.current++;
    setBusy(true);
    setError("");
    setStopped(false);
    try {
      if (enabled) {
        const fix = await capture(status.clock);
        if (document.hidden) throw new Error("Reopen Location to start sharing.");
        const next = await requestStatus("POST", {
          ...fix, memberId: viewer.memberId, consent: true, version: status.version
        });
        setStatus(next);
        setUnconfirmed(false);
        if (!next.share) throw new Error("Could not start sharing.");
        try { sessionStorage.setItem(key, next.share.id); }
        catch { throw new Error("Position shared once. Automatic updates require tab storage."); }
        paused.current = false;
        setUpdating(true);
      } else {
        paused.current = true;
        setUpdating(false);
        clearShare();
        setStatus(await requestStatus("DELETE"));
        setStopFailed(false);
        setUnconfirmed(false);
        setStopped(true);
      }
    } catch (failure) {
      if (enabled) setError(failure instanceof Error ? failure.message : "Location request failed.");
      else setStopFailed(true);
    } finally {
      pending.current = false;
      setBusy(false);
      void sync();
    }
  }

  const stop = () => void change(false);
  const warning = unconfirmed ? "Could not confirm sharing status." : error;
  return <Context.Provider value={{ viewer, status, error: warning, busy, updatingHere, stopFailed, unconfirmed, retry: sync, refresh, start: () => void change(true), stop }}>
    {share && viewer && <div ref={bar} className="sharing-bar">
      <Link href="/location">
        <Icon name="Location" />
        <span><strong>{stopFailed ? "Stop unconfirmed" : unconfirmed ? "Sharing status unknown" : "Sharing location"}</strong>
          <span className="sharing-time">Last update {displayDate(share.capturedAt)}</span>
        </span>
      </Link>
      {stopFailed ? <span role="alert">Updates paused here. Admins may still see your last position.</span>
        : warning ? <span role="status">Check location settings</span>
        : !updatingHere && <span>Updates paused here</span>}
      <button className="secondary" disabled={busy} onClick={stop}>{busy ? "Stopping…" : stopFailed ? "Retry stop" : "Stop sharing"}</button>
    </div>}
    {stopped && <p className="toast" role="status">Sharing stopped. Last position removed.</p>}
    {children}
  </Context.Provider>;
}
