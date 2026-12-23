"use client";
import { redirect, usePathname } from "next/navigation";
import { useViewer } from "../lib/community";
import { useSession } from "../components/session";

export default function Home() {
  const viewer = useViewer();
  const { checkedPath, failed } = useSession();
  const path = usePathname();
  if (checkedPath !== path || viewer === undefined) return <p className="panel" role="status">
    {failed ? "Reconnect to open your workspace." : "Opening workspace…"}
  </p>;
  redirect(viewer ? "/orgs/" + viewer.organizationId + "/posts" : "/login");
}
