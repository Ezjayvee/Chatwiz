"use client";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { createContext, useCallback, useContext, useEffect, useRef, useState, type ReactNode } from "react";
import { pageAccess } from "../lib/access";
import { api } from "../lib/api";
import { useViewer, ViewerContext, type Viewer } from "../lib/community";

type SessionState = { failed: boolean; retry: () => void; checkedPath?: string };
const Session = createContext<SessionState | null>(null);
export const useSession = () => useContext(Session)!;

export function SessionProvider({ children }: { children: ReactNode }) {
  const path = usePathname();
  const [viewer, setViewer] = useState<Viewer | null>();
  const [checkedPath, setCheckedPath] = useState<string>();
  const [failed, setFailed] = useState(false);
  const [offline, setOffline] = useState(false);
  const version = useRef(0);
  const retry = useCallback(async () => {
    if (document.hidden) return;
    const request = ++version.current;
    try {
      const { user } = await api<{ user: Viewer | null }>("/auth/session");
      if (request !== version.current) return;
      setViewer(user);
      setCheckedPath(path);
      setFailed(false);
    } catch {
      if (request === version.current) setFailed(true);
    }
  }, [path]);

  useEffect(() => {
    function reconnect() { setOffline(false); void retry(); }
    function disconnect() { setOffline(true); }
    setOffline(!navigator.onLine);
    void retry();
    window.addEventListener("online", reconnect);
    window.addEventListener("offline", disconnect);
    document.addEventListener("visibilitychange", retry);
    return () => {
      version.current++;
      window.removeEventListener("online", reconnect);
      window.removeEventListener("offline", disconnect);
      document.removeEventListener("visibilitychange", retry);
    };
  }, [retry]);
  useEffect(() => {
    if (!viewer?.memberId) return;
    const timer = window.setInterval(retry, 60_000);
    return () => window.clearInterval(timer);
  }, [retry, viewer?.memberId]);

  return <Session.Provider value={{ failed, retry, checkedPath }}>
    <ViewerContext.Provider key={viewer?.memberId} value={viewer}>
      {(offline || failed) && <div className="connection-notice" role="status">
        {offline ? "Offline. Updates may be delayed." : "Could not verify your session."}
        <button className="text-link" onClick={retry}>Retry connection</button>
      </div>}
      {children}
    </ViewerContext.Provider>
  </Session.Provider>;
}

export function SessionGate({ children }: { children: ReactNode }) {
  const viewer = useViewer();
  const { failed, checkedPath } = useSession();
  const path = usePathname();
  const access = pageAccess(path, viewer);
  if (access === "public") return children;
  if (access === "loading" || (failed && checkedPath !== path)) {
    return <p className="panel loading-row" role="status">{failed ? "Reconnect to open this page." : "Checking access…"}</p>;
  }
  if (access === "signed-out") return <section className="panel stack">
    <h1>Sign in required</h1><Link className="button" href="/login">Sign in to continue</Link>
  </section>;
  if (access === "forbidden") return <section className="panel stack">
    <h1>Admin access required</h1><p>Only workspace administrators can open this page.</p>
    <Link className="button" href="/">Back to announcements</Link>
  </section>;
  return children;
}
