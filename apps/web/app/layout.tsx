import Link from "next/link";
import type { ReactNode } from "react";
import { LocationProvider } from "../components/location-sharing";
import { MessageInbox } from "../components/message-inbox";
import { SiteNav } from "../components/site-nav";
import { SessionGate, SessionProvider } from "../components/session";
import "./styles.css";

export const metadata = {
  icons: { icon: "/chatwiz.svg" },
  title: { default: "ChatWiz", template: "%s · ChatWiz" },
  description: "Private announcements and messages for your organization."
};

export default function Layout({ children }: { children: ReactNode }) {
  return <html lang="en"><body><SessionProvider><LocationProvider><MessageInbox>
    <a className="skip-link" href="#content">Skip to content</a>
    <header className="site-header">
      <Link className="brand" href="/" prefetch={false}>
        <img src="/chatwiz.svg" alt="" width="38" height="38" />
        <span>Chat<span className="brand-accent">Wiz</span></span>
      </Link>
      <SiteNav />
    </header>
    <main id="content" tabIndex={-1}><SessionGate>{children}</SessionGate></main>
    <footer className="site-footer"><Link href="/privacy" prefetch={false}>Privacy notice</Link></footer>
  </MessageInbox></LocationProvider></SessionProvider></body></html>;
}
