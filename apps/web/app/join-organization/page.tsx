"use client";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useEffect, useState } from "react";
import { Feedback } from "../../components/community";
import { api } from "../../lib/api";
import { displayDate, useAction, useViewer } from "../../lib/community";

type Preview = { organization: string; emailHint: string; expiresAt: string };

export default function JoinOrganization() {
  const router = useRouter();
  const viewer = useViewer();
  const [invitation, setInvitation] = useState<{ token: string; details: Preview }>();
  const [error, setError] = useState("");
  const action = useAction();
  const [existing, setExisting] = useState(false);
  useEffect(() => {
    const token = new URLSearchParams(window.location.hash.slice(1)).get("token");
    if (!token) { setError("Open the invitation link from your email."); return; }
    let active = true;
    void api<Preview>("/auth/invitations/preview", "POST", { token }).then(details => {
      if (active) setInvitation({ token, details });
    }).catch((failure: Error) => { if (active) setError(failure.message); });
    return () => { active = false; };
  }, []);
  return <section className="panel stack">
    <h1>{invitation ? "Join " + invitation.details.organization : "Organization invitation"}</h1>
    <Feedback error={error || action.error} />
    {error && <Link className="text-link" href="/register">How to request a new invitation</Link>}
    {!invitation && !error && <p role="status">Checking your invitation…</p>}
    {invitation && <>
      <p>Invited email {invitation.details.emailHint} · Expires {displayDate(invitation.details.expiresAt)}</p>
      <form onSubmit={event => {
        event.preventDefault();
        const fields = new FormData(event.currentTarget);
        void action.run(async () => {
          const result = await api<{ organization: { id: string }; signInRequired: boolean }>("/auth/invitations/redeem", "POST", {
            token: invitation.token, ...(!viewer && (existing ? { existingPassword: fields.get("password") } : { account: {
              ...Object.fromEntries(fields), privacyAcknowledged: fields.has("privacyAcknowledged")
            } }))
          });
          window.history.replaceState(null, "", window.location.pathname);
          router.replace(result.signInRequired ? "/login" : "/");
        });
      }}>
        {viewer === null && existing && <label>Current password<input name="password" type="password" autoComplete="current-password" required /></label>}
        {viewer === null && !existing && <>
          <label>Invited email<input name="email" type="email" autoComplete="email" required /></label>
          <label>Display name<input name="displayName" autoComplete="nickname" maxLength={60} required /></label>
          <label>Handle<input name="handle" autoComplete="username" pattern="[A-Za-z0-9_]{3,24}" required /></label>
          <label>Password<input name="password" type="password" autoComplete="new-password" minLength={12} maxLength={128} required />
            <small>Use at least 12 characters.</small></label>
          <label className="check"><input name="privacyAcknowledged" type="checkbox" required />
            <span>I have read the <Link className="text-link" href="/privacy">privacy notice</Link>.</span></label>
        </>}
        <button className="button" disabled={action.busy || viewer === undefined}>Accept invitation</button>
      </form>
      {viewer === null && <button className="text-link" onClick={() => setExisting(!existing)}>{existing ? "Create a new account" : "Use an existing account"}</button>}
    </>}
  </section>;
}
