"use client";
import { redirect } from "next/navigation";
import { useResource, type Viewer } from "../lib/community";

export default function Home() {
  const { data, error } = useResource<{ user: Viewer | null }>("/auth/session");
  if (error) return <p className="panel error" role="alert">{error}</p>;
  if (!data) return <p className="panel" role="status">Opening workspace…</p>;
  redirect(data.user ? "/orgs/" + data.user.organizationId + "/posts" : "/login");
}
