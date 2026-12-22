"use client";

import Link from "next/link";
import { useState } from "react";
import { safeDisplayName } from "@/lib/race/privacy";
import { cardDetail, type Card } from "./FindSwimmers";
import ShareLink from "./ShareLink";

const field = "w-full rounded-xl border border-slate-700 bg-slate-950 px-3 py-2.5 text-base text-white";
const primary = "w-full rounded-full bg-emerald-400 px-5 py-3 text-center font-black text-emerald-950 hover:bg-emerald-300 disabled:opacity-60";

/** Second step for someone a friend invited: find or start their own swimmer profile. */
export default function SetUpProfile() {
  const [firstName, setFirstName] = useState("");
  const [lastName, setLastName] = useState("");
  const [matches, setMatches] = useState<Card[] | null>(null);
  const [done, setDone] = useState<{ id: number | null; pending: boolean; displayName: string } | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");

  const send = async (choice: { confirmId?: number; isNew?: boolean } = {}) => {
    setBusy(true);
    setError("");
    const res = await fetch("/api/account/swimmers", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ firstName, lastName, ...choice }),
    }).catch(() => null);
    const data = res ? await res.json().catch(() => ({})) : {};
    setBusy(false);
    if (!res?.ok) setError(data.error ?? "That didn't work. Try again.");
    else if (Array.isArray(data.matches)) setMatches(data.matches as Card[]);
    else
      setDone({
        id: typeof data.swimmerId === "number" ? data.swimmerId : null,
        pending: data.pending === true,
        // The name on the profile they picked, which may not be how they typed it.
        displayName: matches?.find((m) => m.id === choice.confirmId)?.displayName ?? safeDisplayName(firstName, lastName),
      });
  };

  if (done) {
    return (
      <div role="status">
        <h2 className="text-xl font-extrabold">{done.pending ? "Request sent." : "Your profile is ready."}</h2>
        <p className="mt-2 text-slate-300">
          {done.pending
            ? "Someone already manages this profile. You'll see it under My swimmers when they say yes."
            : "Every week we look for new results from Pacific and North Texas meets. You can also add a meet yourself, even from a screenshot."}
        </p>
        {done.id && (
          <div className="mt-5 rounded-2xl border border-emerald-400/40 bg-slate-900/60 p-4">
            <p className="font-extrabold">Bring your team</p>
            <p className="mt-1 text-sm text-slate-300">Your own link for the group chat. Friends get their own profile and can follow you.</p>
            <div className="mt-3">
              <ShareLink
                path={`/follow/${done.id}`}
                text={`Join ${done.displayName} on LaneReel and set up your own swim profile:`}
                label="Invite your friends"
              />
            </div>
          </div>
        )}
        <Link href={done.id ? `/swimmers/${done.id}` : "/account"} className={`mt-5 block rounded-full px-5 py-3 text-center font-black ${done.id ? "border border-slate-700 text-slate-100 hover:border-slate-500" : "bg-emerald-400 text-emerald-950 hover:bg-emerald-300"}`}>
          {done.id ? "See my profile" : "Go to My swimmers"}
        </Link>
        {done.id && (
          <Link href="/upload" className="mt-3 block text-center font-bold text-emerald-300 underline">Add a meet</Link>
        )}
      </div>
    );
  }

  return (
    <div>
      <h2 className="text-xl font-extrabold">Swim too? Set up your own profile.</h2>
      <p className="mt-1 text-slate-300">Track your best times and race your old self in 3D. Others see your first name and last initial.</p>
      {matches ? (
        <div role="status" className="mt-4">
          <p className="font-bold">We already have times for this name. Is one of these you?</p>
          <ul className="mt-2 divide-y divide-slate-800">
            {matches.map((m) => (
              <li key={m.id} className="py-3">
                <p className="font-extrabold">{m.displayName}</p>
                <p className="text-sm text-slate-400">{cardDetail(m)}</p>
                <button type="button" disabled={busy} onClick={() => void send({ confirmId: m.id })} className={`mt-2 ${primary}`}>
                  {m.hasManager ? "That's me, ask to join" : "Yes, that's me"}
                </button>
              </li>
            ))}
          </ul>
          <button type="button" disabled={busy} onClick={() => void send({ isNew: true })} className="mt-2 font-bold text-emerald-300 underline disabled:opacity-60">
            Not me. Start a new profile
          </button>
        </div>
      ) : (
        <form
          className="mt-4 space-y-3"
          onSubmit={(e) => {
            e.preventDefault();
            void send();
          }}
        >
          <input aria-label="Your first name" placeholder="First name" autoComplete="given-name" required value={firstName} onChange={(e) => setFirstName(e.target.value)} className={field} />
          <input aria-label="Your last name" placeholder="Last name" autoComplete="family-name" required value={lastName} onChange={(e) => setLastName(e.target.value)} className={field} />
          <button type="submit" disabled={busy} className={primary}>{busy ? "One moment…" : "Set up my profile"}</button>
        </form>
      )}
      {error && <p role="alert" className="mt-3 text-sm font-semibold text-rose-300">{error}</p>}
    </div>
  );
}
