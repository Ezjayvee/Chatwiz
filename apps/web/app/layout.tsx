import Link from "next/link";
import type { ReactNode } from "react";
import { LocationProvider } from "../components/location-sharing";
import { SiteNav } from "../components/site-nav";
import "./styles.css";

export const metadata = {
  title: { default: "ChatWiz", template: "%s · ChatWiz" },
  description: "Private announcements and messages for your organization."
};

export default function Layout({ children }: { children: ReactNode }) {
  return <html lang="en"><body><LocationProvider>
    <header className="site-header">
      <Link className="brand" href="/">ChatWiz<span>.</span></Link>
      <SiteNav />
    </header>
    <main>{children}</main>
    <footer className="site-footer"><Link href="/privacy">Privacy notice</Link></footer>
  </LocationProvider></body></html>;
}
