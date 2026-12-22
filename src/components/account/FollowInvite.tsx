"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useState } from "react";

const primary = "block w-full rounded-full bg-emerald-400 px-5 py-3 text-center font-black text-emerald-950 hover:bg-emerald-300 disabled:opacity-60";

/** Where a friend link lands: follow in one tap, after an account if they need one. */
export default function FollowInvite({
  swimmerId,
  displayName,
  signedIn,
  following,
}: {
  swimmerId: number;
  displayName: string;
  signedIn: boolean;
  following: boolean;
}) {
  const router = useRouter();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const here = encodeURIComponent(`/follow/${swimmerId}`);

  const follow = async () => {
    setBusy(true);
    setError("");
    const res = await fetch("/api/account/favorites", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ swimmerId, favorite: true }),
    }).catch(() => null);
    const data = res ? await res.json().catch(() => ({})) : {};
    if (res?.ok) {
      router.replace(`/swimmers/${swimmerId}`);
      return;
    }
    setBusy(false);
    setError(data.error ?? "That didn't work. Try again.");
  };

  return (
    <div>
      <p className="text-sm font-bold uppercase tracking-[0.3em] text-emerald-300">LaneReel</p>
      <h1 className="mt-2 text-4xl font-black tracking-tight">
        {following ? `You follow ${displayName}` : `Follow ${displayName}`}
      </h1>
      <p className="mt-3 text-lg text-slate-300">See their best times, progress graphs and 3D race replays.</p>
      {following ? (
        <Link href={`/swimmers/${swimmerId}`} className={`mt-6 ${primary}`}>Open the profile</Link>
      ) : signedIn ? (
        <button type="button" disabled={busy} onClick={() => void follow()} className={`mt-6 ${primary}`}>
          {busy ? "One moment…" : `Follow ${displayName}`}
        </button>
      ) : (
        <>
          <Link href={`/signin?new=1&next=${here}`} className={`mt-6 ${primary}`}>Create a free account</Link>
          <p className="mt-4 text-center text-sm text-slate-400">
            Already have one? <Link href={`/signin?next=${here}`} className="font-bold text-emerald-300 underline">Sign in</Link>
          </p>
        </>
      )}
      {error && <p role="alert" className="mt-4 text-sm font-semibold text-rose-300">{error}</p>}
      <p className="mt-8 text-center text-sm text-slate-400">
        Just looking? <Link href="/race" className="font-bold text-emerald-300 underline">Try the 3D race</Link>, no account needed.
      </p>
    </div>
  );
}
