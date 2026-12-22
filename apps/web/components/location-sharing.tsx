"use client";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { createContext, useCallback, useContext, useEffect, useRef, useState, type ReactNode } from "react";
import { locationClock } from "../lib/location-time";
import { api } from "../lib/api";
import { displayDate, type Viewer } from "../lib/community";

type StatusResponse = {
  serverTime: number;
  retentionHours: number;
  version: string;
  share: { id: string; capturedAt: string; grantedAt: string; expiresAt: string } | null;
};
type Status = StatusResponse & { clock: ReturnType<typeof locationClock> };
type Controls = {
  viewer?: Viewer | null; status?: Status; busy: boolean; error: string; updatingHere: boolean;
  start: () => void; stop: () => void; refresh: () => void;
};
const Context = createContext<Controls | null>(null);
const endpoint = "/me/location";
const key = "chatwiz.activeLocationShare";
const interval = 300_000;
export const useLocationSharing = () => useContext(Context)!;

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
  const path = usePathname();
  const [viewer, setViewer] = useState<Viewer | null>();
  const [status, setStatus] = useState<Status>();
  const [updatingHere, setUpdating] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const revision = useRef(0);
  const pending = useRef(false);
  const tracking = useRef(false);
  const lastAttempt = useRef(-Infinity);

  const sync = useCallback(async () => {
    if (pending.current || document.hidden) return;
    const request = ++revision.current;
    try {
      const { user } = await api<{ user: Viewer | null }>("/auth/session");
      if (request !== revision.current) return;
      setViewer(user);
      if (!user) {
        setStatus(undefined);
        setUpdating(false);
        sessionStorage.removeItem(key);
        return;
      }
      const current = await requestStatus();
      if (request !== revision.current) return;
      setError(previous => previous.startsWith("Could not confirm") ? "" : previous);
      setStatus(current);
      setUpdating(!!current.share && sessionStorage.getItem(key) === current.share.id);
      if (!current.share) sessionStorage.removeItem(key);
    } catch {
      if (request === revision.current) setError("Could not confirm sharing status. Please refresh.");
    }
  }, []);

  useEffect(() => {
    void sync();
    const timer = window.setInterval(() => { if (viewer?.memberId) void sync(); }, 60_000);
    document.addEventListener("visibilitychange", sync);
    return () => { window.clearInterval(timer); document.removeEventListener("visibilitychange", sync); };
  }, [path, sync, viewer?.memberId]);

  const share = status?.share;
  const refresh = useCallback(async () => {
    if (!status || !share || !updatingHere || document.hidden || pending.current || tracking.current) return;
    tracking.current = true;
    lastAttempt.current = performance.now();
    try {
      const fix = await capture(status.clock);
      if (document.hidden || sessionStorage.getItem(key) !== share.id) return;
      const next = await requestStatus("PUT", { ...fix, shareId: share.id });
      if (sessionStorage.getItem(key) === share.id) { setStatus(next); setError(""); }
    } catch (failure) {
      if (sessionStorage.getItem(key) === share.id) {
        setError(failure instanceof Error ? failure.message : "Update failed.");
        void sync();
      }
    } finally { tracking.current = false; }
  }, [status, share, updatingHere, sync]);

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
    try {
      if (enabled) {
        const fix = await capture(status.clock);
        if (document.hidden) throw new Error("Reopen Location to start sharing.");
        const next = await requestStatus("POST", {
          ...fix, memberId: viewer.memberId, consent: true, version: status.version
        });
        setStatus(next);
        sessionStorage.setItem(key, next.share!.id);
        setUpdating(true);
      } else {
        sessionStorage.removeItem(key);
        setUpdating(false);
        setStatus(await requestStatus("DELETE"));
      }
    } catch (failure) {
      setError(failure instanceof Error ? failure.message : "Location request failed.");
    } finally {
      pending.current = false;
      setBusy(false);
      void sync();
    }
  }

  const stop = () => void change(false);
  return <Context.Provider value={{ viewer, status, error, busy, updatingHere, refresh, start: () => void change(true), stop }}>
    {share && viewer && <div className="sharing-bar" role="status">
      <Link href="/location">Sharing location · {updatingHere ? "Last update " + displayDate(share.capturedAt) : "Last position visible"}</Link>
      {error && <span>Check location settings</span>}
      <button className="secondary" disabled={busy} onClick={stop}>Stop sharing</button>
    </div>}
    {children}
  </Context.Provider>;
}
