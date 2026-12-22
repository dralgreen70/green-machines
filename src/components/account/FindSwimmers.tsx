"use client";

import Link from "next/link";
import { useState } from "react";
import FavoriteButton from "./FavoriteButton";

export interface Card {
  id: number;
  displayName: string;
  times: number;
  lastMeet: { name: string; date: string } | null;
  hasManager: boolean;
}

const field = "w-full rounded-xl border border-slate-700 bg-slate-950 px-3 py-2.5 text-base text-white";
const secondary = "text-sm font-semibold text-slate-400 underline hover:text-slate-200";

export function cardDetail(card: Card): string {
  const swims = `${card.times} ${card.times === 1 ? "swim" : "swims"}`;
  if (!card.lastMeet) return swims;
  const when = new Date(card.lastMeet.date).toLocaleDateString("en-US", { month: "short", year: "numeric", timeZone: "UTC" });
  return `${swims} · last swam at ${card.lastMeet.name}, ${when}`;
}

async function post(url: string, body: unknown): Promise<{ ok: boolean; data: Record<string, unknown> }> {
  const res = await fetch(url, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(body),
  }).catch(() => null);
  const data = res ? ((await res.json().catch(() => ({}))) as Record<string, unknown>) : { error: "No connection." };
  return { ok: Boolean(res?.ok), data };
}

/**
 * Search, then follow. Managing a profile is a smaller second choice, so
 * grandparents and teammates don't take over a profile they meant to follow.
 */
export default function FindSwimmers({
  favorites,
  managed,
  onChange,
}: {
  /** Null until favorites are switched on in the database. */
  favorites: number[] | null;
  managed: number[];
  onChange: (message?: string) => void;
}) {
  const [q, setQ] = useState("");
  const [results, setResults] = useState<Card[] | null>(null);
  const [more, setMore] = useState(false);
  const [note, setNote] = useState("");
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  /** The swimmer being claimed, or "new" for one who isn't here yet. */
  const [managing, setManaging] = useState<number | "new" | null>(null);
  const [firstName, setFirstName] = useState("");
  const [lastName, setLastName] = useState("");

  const open = (which: number | "new" | null) => {
    setManaging(which);
    setError("");
  };

  const search = async (e: React.FormEvent) => {
    e.preventDefault();
    setBusy(true);
    open(null);
    setNote("");
    const { ok, data } = await post("/api/account/search", { q });
    setBusy(false);
    if (!ok) {
      setError(String(data.error ?? "Search didn't work. Try again."));
      return;
    }
    setResults(data.results as Card[]);
    setMore(Boolean(data.more));
  };

  const manage = async (choice: { confirmId?: number; isNew?: boolean }) => {
    setBusy(true);
    setError("");
    const { ok, data } = await post("/api/account/swimmers", { firstName, lastName, ...choice });
    setBusy(false);
    if (!ok) {
      setError(String(data.error ?? "That didn't work."));
      return;
    }
    if (Array.isArray(data.matches)) {
      setResults(data.matches as Card[]);
      setMore(false);
      setNote("Someone with that name is already here. Is it one of these?");
      setManaging(null);
      return;
    }
    const name = firstName.trim();
    onChange(data.pending ? `Request sent to the person who manages ${name}.` : `You now manage ${name}'s profile.`);
    setManaging(null);
    setResults(null);
    setNote("");
    setQ("");
    setFirstName("");
    setLastName("");
  };

  const nameForm = (label: string, choice: { confirmId?: number; isNew?: boolean }) => (
    <form
      className="mt-3 rounded-2xl border border-slate-700 bg-slate-950 p-4"
      onSubmit={(e) => {
        e.preventDefault();
        void manage(choice);
      }}
    >
      <p className="text-sm text-slate-300">
        For the swimmer (13 or older) or their parent only. You&apos;ll be able to add times and hide the profile.
        Type the swimmer&apos;s full name to continue.
      </p>
      <div className="mt-3 grid gap-3 sm:grid-cols-2">
        <input aria-label="Swimmer's first name" placeholder="First name" required value={firstName} onChange={(e) => setFirstName(e.target.value)} className={field} />
        <input aria-label="Swimmer's last name" placeholder="Last name" required value={lastName} onChange={(e) => setLastName(e.target.value)} className={field} />
      </div>
      {error && <p role="alert" className="mt-3 text-sm font-semibold text-rose-300">{error}</p>}
      <div className="mt-3 flex items-center gap-4">
        <button type="submit" disabled={busy} className="rounded-full border border-emerald-400 px-4 py-2 text-sm font-bold text-emerald-200 hover:bg-emerald-400/10 disabled:opacity-60">
          {busy ? "One moment…" : label}
        </button>
        <button type="button" onClick={() => open(null)} className={secondary}>Cancel</button>
      </div>
    </form>
  );

  return (
    <section className="mt-6 rounded-3xl border border-slate-800 bg-slate-900/60 p-5">
      <h2 className="text-lg font-extrabold">Find a swimmer</h2>
      <form className="mt-3 flex gap-3" onSubmit={(e) => void search(e)}>
        <input
          type="search"
          aria-label="Swimmer's name"
          placeholder="First name, or first and last"
          required
          minLength={2}
          value={q}
          onChange={(e) => setQ(e.target.value)}
          className={field}
        />
        <button type="submit" disabled={busy} className="rounded-full bg-emerald-400 px-5 py-2.5 font-black text-emerald-950 hover:bg-emerald-300 disabled:opacity-60">
          Search
        </button>
      </form>
      {error && managing == null && <p role="alert" className="mt-3 text-sm font-semibold text-rose-300">{error}</p>}
      {results && (
        <div aria-live="polite" className="mt-4">
          {note && <p className="font-bold text-amber-200">{note}</p>}
          {results.length === 0 && <p className="text-slate-300">No swimmers by that name yet.</p>}
          <ul className="divide-y divide-slate-800">
            {results.map((card) => (
              <li key={card.id} className="py-4">
                <div className="flex flex-wrap items-center justify-between gap-3">
                  <div className="min-w-0">
                    <Link href={`/swimmers/${card.id}`} className="text-lg font-extrabold hover:text-emerald-200">{card.displayName}</Link>
                    <p className="text-sm text-slate-400">{cardDetail(card)}</p>
                  </div>
                  {favorites && <FavoriteButton key={String(favorites.includes(card.id))} swimmerId={card.id} favorite={favorites.includes(card.id)} onChange={() => onChange()} />}
                </div>
                {managed.includes(card.id) ? (
                  <p className="mt-1 text-sm text-slate-400">You manage this profile.</p>
                ) : managing === card.id ? (
                  nameForm(card.hasManager ? "Ask to help manage" : "Manage this profile", { confirmId: card.id })
                ) : (
                  <button type="button" onClick={() => open(card.id)} className={`mt-1 ${secondary}`}>
                    I am this swimmer or their parent
                  </button>
                )}
              </li>
            ))}
          </ul>
          {more && <p className="text-sm text-slate-400">Showing the first 20. Add a last initial to narrow it down.</p>}
          {managing === "new" ? (
            nameForm("Add this swimmer", note ? { isNew: true } : {})
          ) : (
            <button type="button" onClick={() => open("new")} className={`mt-2 ${secondary}`}>
              {note ? "None of these. Add a new swimmer" : "Not here? Add yourself or your child"}
            </button>
          )}
        </div>
      )}
    </section>
  );
}
