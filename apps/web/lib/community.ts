"use client";
import { createContext, useCallback, useContext, useEffect, useState } from "react";
import { api } from "./api";

export type Viewer = { organizationId: string; memberId: string; handle: string; role: "ADMIN" | "MEMBER" };
export type Author = { handle: string; profile: { displayName: string } | null };
export type Page<T> = { items: T[]; nextCursor: string | null };
export type Reaction = "LIKE" | "SUPPORT" | "CELEBRATE";
export type Thread = {
  id: string; title: string; body: string; createdAt: string; author: Author;
  group: { id: string; name: string } | null; area: { label: string } | null;
  images: { id: string }[]; _count: { replies: number; reactions: number }; reaction?: Reaction | null;
};
export function useResource<T>(path: string | null) {
  const [state, setState] = useState<{ path: string | null; data?: T; error?: string }>({ path: null });
  const [version, setVersion] = useState(0);
  const reload = useCallback(() => setVersion(value => value + 1), []);
  useEffect(() => {
    if (!path) return;
    const controller = new AbortController();
    void api<T>(path, "GET", undefined, controller.signal).then(data => {
      if (!controller.signal.aborted) setState({ path, data });
    }).catch((error: unknown) => {
      if (!controller.signal.aborted) setState({ path, error: error instanceof Error ? error.message : "Request failed." });
    });
    return () => controller.abort();
  }, [path, version]);
  return { ...(state.path === path ? state : {}), reload };
}
export const ViewerContext = createContext<Viewer | null | undefined>(undefined);
export const useViewer = () => useContext(ViewerContext);
export function useAction() {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  async function run(action: () => Promise<unknown>, success = "") {
    setBusy(true);
    setError("");
    setNotice("");
    try {
      await action();
      setNotice(success);
      return true;
    } catch (failure) {
      setError(failure instanceof Error ? failure.message : "Please try again.");
      return false;
    } finally {
      setBusy(false);
    }
  }
  return { busy, error, notice, run };
}
const manilaDate = new Intl.DateTimeFormat("en-PH", {
  dateStyle: "medium", timeStyle: "short", timeZone: "Asia/Manila"
});
export const displayDate = (value: string) => manilaDate.format(new Date(value));

export async function discardImages(ids: string[]) {
  await Promise.allSettled(ids.map(id => api("/media/" + id, "DELETE")));
}
export async function uploadImages(files: File[]) {
  if (files.length > 4 || files.some(file => file.size > 750_000)) throw new Error("Choose up to four images, each 750 KB or smaller.");
  const ids: string[] = [];
  try {
    for (const file of files) {
      const content = await new Promise<string>((resolve, reject) => {
        const reader = new FileReader();
        reader.onload = () => resolve(String(reader.result).split(",")[1]);
        reader.onerror = () => reject(new Error("An image could not be read."));
        reader.readAsDataURL(file);
      });
      ids.push((await api<{ id: string }>("/media", "POST", { content })).id);
    }
    return ids;
  } catch (error) {
    await discardImages(ids);
    throw error;
  }
}
