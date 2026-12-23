"use client";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { useEffect, useRef, useState, type ComponentProps } from "react";
import { Dialog } from "./dialog";
import { Icon } from "./icon";
import { ThemePicker } from "./theme-picker";
import { useMessageInbox } from "./message-inbox";
import { useResource, useViewer } from "../lib/community";
import { useWorkspaceUpdates } from "../lib/updates";

function NavLink(props: ComponentProps<typeof Link>) {
  const [interested, setInterested] = useState(false);
  return <Link {...props} prefetch={interested ? null : false}
    onPointerEnter={event => { if (event.pointerType === "mouse") setInterested(true); }}
    onFocus={event => { if (event.currentTarget.matches(":focus-visible")) setInterested(true); }} />;
}

function UnreadCount({ count, label }: { count?: number; label: string }) {
  return <span aria-live="polite" aria-atomic="true" className={count ? "unread-count" : "sr-only"}>
    {!!count && <span aria-hidden="true">{count > 99 ? "99+" : count}</span>}
    <span className="sr-only">{count === undefined ? "" : count + " unread " + label}</span>
  </span>;
}

export function SiteNav() {
  const path = usePathname();
  const [more, setMore] = useState(false);
  useEffect(() => { setMore(false); }, [path]);
  const viewer = useViewer();
  const { unread, socket } = useMessageInbox();
  const notices = useResource<{ unread: number }>(viewer ? "/me/notifications?limit=1" : null);
  const previous = useRef<number | undefined>(undefined);
  const [notice, setNotice] = useState("");
  const count = notices.data?.unread;
  useEffect(() => {
    if (count === undefined) return;
    const prior = previous.current;
    previous.current = count;
    if (prior !== undefined && count > prior && path !== "/notifications") {
      setNotice("New workspace updates");
    }
  }, [count, path]);
  useEffect(() => {
    if (!notice) return;
    const timer = window.setTimeout(() => setNotice(""), 5000);
    return () => window.clearTimeout(timer);
  }, [notice]);
  useWorkspaceUpdates(notices.reload);
  useEffect(() => {
    if (!viewer?.memberId) return;
    const started = performance.now();
    let connectedBefore = false;
    function refresh() { window.dispatchEvent(new Event("workspace:changed")); }
    function connected() {
      if (connectedBefore || performance.now() - started > 1000) refresh();
      connectedBefore = true;
    }
    socket?.on("workspace:changed", refresh);
    socket?.on("connect", connected);
    socket?.connect();
    const presence = window.setInterval(() => { if (socket?.connected && !document.hidden) socket.emit("presence"); }, 30_000);
    const timer = window.setInterval(() => {
      if (document.hidden) return;
      if (socket && !socket.connected) socket.connect();
      refresh();
    }, 60_000);
    return () => {
      window.clearInterval(timer);
      window.clearInterval(presence);
      socket?.off("connect", connected);
      socket?.off("workspace:changed", refresh);
    };
  }, [viewer?.memberId, socket]);
  const org = "/orgs/" + viewer?.organizationId;
  const active = (href: string) => path === href || (href !== org && path.startsWith(href + "/"));
  const primary = [[org + "/posts", "Posts"], ["/messages", "Messages"], ["/events", "Events"]] as const;
  const other = [[org, "Members"], ["/location", "Location"],
    ...(viewer?.role === "ADMIN" ? [[org + "/admin", "Admin"]] as const : []), ["/settings", "Account"]] as const;
  const links = other.map(([href, label]) =>
    <NavLink key={href} href={href} onClick={() => setMore(false)} aria-current={active(href) ? "page" : undefined}>
      <Icon name={label} />{label}
    </NavLink>);
  return <>
    {viewer ? <>
      <nav className="main-nav workspace-nav" aria-label="Main navigation">
        {primary.map(([href, label]) => <NavLink key={href} href={href} aria-current={active(href) ? "page" : undefined}>
          <Icon name={label} /><span>{label}</span>
          {label === "Messages" && <UnreadCount count={unread?.total} label="messages" />}
        </NavLink>)}
        <div className="desktop-links">{links}</div>
        <button className="more-button" aria-haspopup="dialog" aria-expanded={more}
          data-active={other.some(([href]) => active(href))} onClick={() => setMore(true)}>
          <Icon name="More" />More
        </button>
      </nav>
      {more && <Dialog title="More" onDismiss={() => setMore(false)}>
        <nav className="main-nav more-links" aria-label="More pages">{links}</nav>
        <button className="secondary" onClick={() => setMore(false)}>Close</button>
      </Dialog>}
      <NavLink className="notification-link" href="/notifications" aria-current={active("/notifications") ? "page" : undefined}>
        <Icon name="Notifications" size={21} /><span className="sr-only">Notifications</span>
        <UnreadCount count={count ?? previous.current} label="notifications" />
      </NavLink>
      {notice && path !== "/notifications" && <div className="toast" aria-hidden="true">{notice}</div>}
    </> : viewer === null && path !== "/login" && path !== "/register" && <nav className="main-nav guest-nav" aria-label="Main navigation">
      <Link href="/login">Sign in</Link>
      <Link href="/register">How to join</Link>
    </nav>}
    <ThemePicker />
  </>;
}
