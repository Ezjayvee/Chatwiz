"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useEffect, useState, type FormEvent } from "react";
import { api } from "../../lib/api";

type Account = { handle: string; email: string; profile: { displayName: string; contact: string; bio: string } };
type Privacy = { visibility: string; allowMessages: boolean };
type RequestEntry = { id: string; kind: string; status: string };

export default function Settings() {
  const router = useRouter();
  const [account, setAccount] = useState<Account>();
  const [privacy, setPrivacy] = useState<Privacy>();
  const [requests, setRequests] = useState<RequestEntry[]>([]);
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [status, setStatus] = useState("");
  const [avatarVersion, setAvatarVersion] = useState(0);
  const [showAvatar, setShowAvatar] = useState(true);

  useEffect(() => {
    void api<{ user: Account | null }>("/auth/session").then(async ({ user }) => {
      if (!user) return;
      const [settings, entries] = await Promise.all([
        api<Privacy>("/me/privacy"), api<RequestEntry[]>("/me/data-requests")
      ]);
      setAccount(user);
      setPrivacy(settings);
      setRequests(entries);
    }).catch((failure: Error) => setError(failure.message)).finally(() => setLoading(false));
  }, []);

  async function run(action: () => Promise<void>, success = "") {
    setBusy(true);
    setError("");
    setStatus("");
    try {
      await action();
      setStatus(success);
    } catch (failure) {
      setError(failure instanceof Error ? failure.message : "Please try again.");
    } finally {
      setBusy(false);
    }
  }

  function submit(event: FormEvent<HTMLFormElement>, action: (data: FormData) => Promise<void>, success?: string) {
    event.preventDefault();
    const data = new FormData(event.currentTarget);
    void run(() => action(data), success);
  }

  if (loading) return <section className="panel"><p role="status">Loading account…</p></section>;
  if (!account || !privacy) return <section className="panel stack">
    <h1>Account</h1>
    {error ? <p className="error" role="alert">{error}</p> : <Link className="button" href="/login">Sign in</Link>}
  </section>;

  return <section className="panel stack">
    <h1>Your account</h1>
    <p><Link className="text-link" href={`/users/${account.handle}`}>@{account.handle}</Link> · {account.email}</p>
    <div aria-live="polite">
      {error && <p className="error" role="alert">{error}</p>}
      {status && <p className="status">{status}</p>}
    </div>
    <form className="divider" onSubmit={event => submit(event, async data => {
      await api("/me", "PATCH", Object.fromEntries(data));
    }, "Profile saved.")}>
      <h2>Profile</h2>
      <label>Display name<input name="displayName" defaultValue={account.profile.displayName} maxLength={60} required /></label>
      <label>Contact information<input name="contact" defaultValue={account.profile.contact} maxLength={120} /></label>
      <label>Bio<textarea name="bio" defaultValue={account.profile.bio} maxLength={500} /></label>
      <button className="button" disabled={busy}>Save profile</button>
    </form>
    <form onSubmit={event => submit(event, async data => {
      const file = data.get("avatar");
      if (!(file instanceof File) || !file.size || file.size > 750_000) throw new Error("Choose an image up to 750 KB.");
      const bytes = new Uint8Array(await file.arrayBuffer());
      let binary = "";
      for (const byte of bytes) binary += String.fromCharCode(byte);
      await api("/me/avatar", "PUT", { content: btoa(binary) });
      setAvatarVersion(value => value + 1);
      setShowAvatar(true);
    }, "Avatar saved.")}>
      {showAvatar && <img width={64} height={64} className="rounded-full" alt="Your avatar" onError={() => setShowAvatar(false)}
        src={`/api/v1/users/${account.handle}/avatar?v=${avatarVersion}`} />}
      <label>Avatar<input name="avatar" type="file" accept="image/jpeg,image/png,image/webp" required /></label>
      <button className="button" disabled={busy}>Upload avatar</button>
      {showAvatar && <button type="button" className="text-link" disabled={busy} onClick={() => void run(async () => {
        await api("/me/avatar", "DELETE");
        setShowAvatar(false);
      }, "Avatar removed.")}>Remove avatar</button>}
    </form>
    <form className="divider" onSubmit={event => submit(event, async data => {
      await api("/me/privacy", "PATCH", { visibility: data.get("visibility"), allowMessages: data.has("allowMessages") });
    }, "Privacy settings saved.")}>
      <h2>Privacy settings</h2>
      <label>Profile visibility<select name="visibility" defaultValue={privacy.visibility === "PUBLIC" ? "MEMBERS" : privacy.visibility}>
        <option value="MEMBERS">Signed-in members</option>
        <option value="PRIVATE">Only me</option>
      </select></label>
      <label className="check"><input name="allowMessages" type="checkbox" defaultChecked={privacy.allowMessages} /> Allow direct messages</label>
      <button className="button" disabled={busy}>Save privacy settings</button>
    </form>
    <form className="divider" onSubmit={event => submit(event, async data => {
      const entry = await api<RequestEntry>("/me/data-requests", "POST", Object.fromEntries(data));
      setRequests(current => [entry, ...current]);
    }, "Privacy request submitted.")}>
      <h2>Personal data requests</h2>
      <label>Request type<select name="kind"><option value="ACCESS">Access</option><option value="CORRECTION">Correction</option>
        <option value="EXPORT">Export</option></select></label>
      <label>Details<textarea name="details" maxLength={1000} /></label>
      <button className="button" disabled={busy}>Submit request</button>
      {requests.length > 0 && <ul>{requests.map(request => <li key={request.id}>{request.kind} · {request.status}</li>)}</ul>}
    </form>
    <button className="button" disabled={busy} onClick={() => void run(async () => {
      await api("/auth/logout", "POST");
      router.replace("/login");
    })}>Sign out</button>
    <form className="divider" onSubmit={event => submit(event, async data => {
      await api("/me", "DELETE", { password: data.get("password") });
      router.replace("/");
    })}>
      <h2>Delete account</h2>
      <p>This permanently removes your account, profile, authored posts and messages, and legacy groups you own.</p>
      <label>Confirm password<input name="password" type="password" autoComplete="current-password" required /></label>
      <label className="check"><input type="checkbox" required /> I want to permanently delete my account.</label>
      <button className="button danger" disabled={busy}>Delete account</button>
    </form>
  </section>;
}
