"use client";

import Link from "next/link";
import { useParams } from "next/navigation";
import { useEffect, useState } from "react";
import { api } from "../../../lib/api";
import { useViewer } from "../../../lib/community";

type Profile = { id: string; handle: string; displayName: string; contact: string; bio: string };

export default function MemberProfile() {
  const { handle } = useParams<{ handle: string }>();
  const viewer = useViewer();
  const [profile, setProfile] = useState<Profile>();
  const [failed, setFailed] = useState(false);
  const [hasAvatar, setHasAvatar] = useState(true);
  useEffect(() => {
    let current = true;
    setProfile(undefined);
    setFailed(false);
    setHasAvatar(true);
    void api<Profile>(`/users/${encodeURIComponent(handle)}`).then(value => {
      if (current) setProfile(value);
    }).catch(() => {
      if (current) setFailed(true);
    });
    return () => { current = false; };
  }, [handle]);

  return <section className="panel stack">
    {failed ? <><h1>Profile unavailable</h1><Link className="text-link" href="/login">Sign in</Link></> :
      profile ? <>
        {hasAvatar && <img width={96} height={96} className="rounded-full" alt="" onError={() => setHasAvatar(false)}
          src={`/api/v1/users/${profile.handle}/avatar`} />}
        <h1>{profile.displayName}</h1>
        <p>@{profile.handle}</p>
        <p className="whitespace-pre-wrap break-words">{profile.bio}</p>
        {profile.contact && <p className="post-copy">{profile.contact}</p>}
        {viewer && viewer.handle !== profile.handle && <>
          <Link className="button" href={"/messages?to=" + encodeURIComponent(profile.handle)}>Message member</Link>
        </>}
      </> : <p role="status">Loading profile…</p>}
  </section>;
}
