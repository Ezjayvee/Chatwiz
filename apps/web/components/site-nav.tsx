"use client";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { useEffect } from "react";
import { useLocationSharing } from "./location-sharing";
import { useResource } from "../lib/community";
import { useWorkspaceUpdates, workspaceSocket } from "../lib/updates";

export function SiteNav() {
  const path = usePathname();
  const { viewer } = useLocationSharing();
  const notices = useResource<{ unread: number }>(viewer ? "/me/notifications?limit=1" : null);
  useWorkspaceUpdates(notices.reload);
  useEffect(() => {
    if (!viewer?.memberId) return;
    const socket = workspaceSocket();
    function refresh() { window.dispatchEvent(new Event("workspace:changed")); }
    socket.on("workspace:changed", refresh);
    socket.on("connect", refresh);
    socket.connect();
    const presence = window.setInterval(() => { if (socket.connected && !document.hidden) socket.emit("presence"); }, 30_000);
    const timer = window.setInterval(() => {
      if (document.hidden) return;
      if (!socket.connected) socket.connect();
      refresh();
    }, 60_000);
    return () => {
      window.clearInterval(timer);
      window.clearInterval(presence);
      socket.off("connect", refresh);
      socket.off("workspace:changed", refresh);
      socket.disconnect();
    };
  }, [viewer?.memberId]);
  const org = "/orgs/" + viewer?.organizationId;
  const links = viewer ? [[org + "/posts", "Announcements"], ["/messages", "Messages"], ["/events", "Events"],
    [org, "Members"], ["/location", "Location"], ["/notifications", "Notifications"],
    ...(viewer.role === "ADMIN" ? [[org + "/admin", "Admin"]] : []), ["/settings", "Account"]]
    : viewer === null ? [["/login", "Sign in"], ["/register", "How to join"]] : [];
  return <nav className="main-nav" aria-label="Main navigation">{links.map(([href, label]) =>
    <Link key={href} href={href} aria-current={path === href || (href !== org && path.startsWith(href + "/")) ? "page" : undefined}>
      {label}{href === "/notifications" && !!notices.data?.unread &&
        <span className="pill" aria-live="polite"> {notices.data.unread}</span>}
    </Link>
  )}</nav>;
}
