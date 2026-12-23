import type { Viewer } from "./community";

export function pageAccess(path: string, viewer: Viewer | null | undefined) {
  if (!/^\/(events|messages|location|notifications|orgs|users|settings|join-organization)(\/|$)/.test(path)) return "public";
  if (viewer === undefined) return "loading";
  if (path === "/join-organization") return "allowed";
  if (!viewer) return "signed-out";
  const adminOnly = path === "/location/map" || /^\/orgs\/[^/]+\/admin(\/|$)/.test(path);
  return adminOnly && viewer.role !== "ADMIN" ? "forbidden" : "allowed";
}
