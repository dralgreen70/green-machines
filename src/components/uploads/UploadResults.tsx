"use client";

import Link from "next/link";
import { useCallback, useEffect, useMemo, useState } from "react";
import { formatTime } from "@/lib/utils";
import { safeDisplayName } from "@/lib/race/privacy";
import {
  athletesIn,
  commonMeet,
  matchRoster,
  toUploadSwim,
  type FileAthlete,
  type PlannedSwim,
  type RosterSwimmer,
  type UploadSwim,
} from "@/lib/uploads/plan";
import { readResultFiles, type ReadResult } from "@/lib/uploads/readFiles";

type Auth = "checking" | "locked" | "ok";

interface SwimmerPlan {
  swimmer: RosterSwimmer;
  plan: PlannedSwim[];
  rejected: string[];
}

interface ImportSummary {
  name: string;
  added: number;
  splitsAdded: number;
  skipped: number;
  recaps: Array<{ slug: string; meetName: string; href: string }>;
}

const EVENT_STROKE: Record<string, string> = { FR: "Free", BK: "Back", BR: "Breast", FL: "Fly", IM: "IM" };

function eventLabel(eventName: string): string {
  const [distance, stroke, course] = eventName.split(" ");
  return `${distance} ${EVENT_STROKE[stroke ?? ""] ?? stroke} ${course}`;
}

function statusPill(swim: PlannedSwim) {
  if (swim.status === "duplicate") return <span className="rounded-full bg-slate-700/70 px-2 py-0.5 text-slate-300">Already have</span>;
  if (swim.status === "adds-splits") return <span className="rounded-full bg-sky-500/20 px-2 py-0.5 text-sky-200">Adds splits</span>;
  if (swim.isBest && swim.previousBest != null) {
    return (
      <span className="rounded-full bg-emerald-500 px-2 py-0.5 text-emerald-950">
        New best -{(swim.previousBest - swim.timeInSeconds).toFixed(2)}
      </span>
    );
  }
  return <span className="rounded-full bg-emerald-500/20 px-2 py-0.5 text-emerald-200">New</span>;
}

function CodeGate({ onUnlocked }: { onUnlocked: () => void }) {
  const [code, setCode] = useState("");
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const submit = async (event: React.FormEvent) => {
    event.preventDefault();
    setBusy(true);
    setError("");
    const res = await fetch("/api/uploads/session", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ code }),
    }).catch(() => null);
    setBusy(false);
    if (res?.ok) onUnlocked();
    else setError(((await res?.json().catch(() => null)) as { error?: string } | null)?.error ?? "Couldn't check that code.");
  };
  return (
    <form onSubmit={submit} className="mx-auto mt-8 max-w-md rounded-3xl border border-slate-800 bg-slate-900/70 p-6">
      <label htmlFor="upload-code" className="block font-bold">
        Family upload code
      </label>
      <p className="mt-1 text-sm text-slate-400">Ask the team admin for the code. This browser stays signed in for 30 days.</p>
      <input
        id="upload-code"
        type="password"
        autoComplete="current-password"
        value={code}
        onChange={(e) => setCode(e.target.value)}
        className="mt-4 w-full rounded-xl border border-slate-700 bg-slate-950 px-4 py-3 text-slate-100 outline-none focus:border-emerald-400"
      />
      {error && <p className="mt-2 text-sm font-semibold text-rose-300">{error}</p>}
      <button
        type="submit"
        disabled={busy || !code.trim()}
        className="mt-4 w-full rounded-full bg-emerald-400 px-5 py-3 font-black text-emerald-950 hover:bg-emerald-300 disabled:opacity-60"
      >
        {busy ? "Checking…" : "Unlock uploads"}
      </button>
    </form>
  );
}

export default function UploadResults() {
  const [auth, setAuth] = useState<Auth>("checking");
  const [roster, setRoster] = useState<RosterSwimmer[]>([]);
  const [read, setRead] = useState<ReadResult | null>(null);
  const [reading, setReading] = useState(false);
  const [dragging, setDragging] = useState(false);
  const [picks, setPicks] = useState<Record<number, string[]>>({});
  const [meetName, setMeetName] = useState("");
  const [meetDate, setMeetDate] = useState("");
  const [plans, setPlans] = useState<SwimmerPlan[] | null>(null);
  const [busy, setBusy] = useState<"preview" | "import" | null>(null);
  const [error, setError] = useState("");
  const [done, setDone] = useState<ImportSummary[] | null>(null);

  const loadRoster = useCallback(async () => {
    const res = await fetch("/api/uploads/roster");
    if (res.status === 401) {
      setAuth("locked");
      return;
    }
    const data = (await res.json()) as { swimmers: RosterSwimmer[] };
    setRoster(data.swimmers);
    setAuth("ok");
  }, []);

  useEffect(() => {
    void loadRoster();
  }, [loadRoster]);

  const athletes = useMemo<FileAthlete[]>(() => (read ? athletesIn(read.swims) : []), [read]);
  const athleteByKey = useMemo(() => new Map(athletes.map((a) => [a.key, a])), [athletes]);

  const onFiles = async (list: FileList | File[] | null) => {
    const files = list ? Array.from(list) : [];
    if (!files.length) return;
    setReading(true);
    setPlans(null);
    setDone(null);
    setError("");
    try {
      const result = await readResultFiles(files);
      setRead(result);
      const found = athletesIn(result.swims);
      const matched = matchRoster(roster, found);
      setPicks(Object.fromEntries(matched));
      const meet = commonMeet(result.swims);
      setMeetName(meet.meetName);
      setMeetDate(meet.date);
    } finally {
      setReading(false);
    }
  };

  const fallback = { meetName, date: meetDate };
  const selections = roster
    .map((swimmer) => ({
      swimmer,
      swims: (picks[swimmer.id] ?? []).flatMap((key) => athleteByKey.get(key)?.swims ?? []),
    }))
    .filter((s) => s.swims.length > 0);
  const missingMeetInfo = selections.some(({ swims }) =>
    swims.some((s) => !s.meetName.trim() || !/^\d{4}-\d{2}-\d{2}$/.test(s.date))
  );
  const taken = new Set(Object.values(picks).flat());

  const send = async (commit: boolean) => {
    setBusy(commit ? "import" : "preview");
    setError("");
    try {
      const results = await Promise.all(
        selections.map(async ({ swimmer, swims: picked }) => {
          const swims = picked
            .map((s) => toUploadSwim(s, fallback))
            .filter((s): s is UploadSwim => s != null);
          const res = await fetch("/api/uploads", {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({ swimmerId: swimmer.id, swims, commit }),
          });
          const data = await res.json();
          if (!res.ok) throw new Error(data.error ?? "The upload didn't go through.");
          return { swimmer, data };
        })
      );
      if (commit) {
        setDone(
          results.map(({ swimmer, data }) => ({
            name: safeDisplayName(swimmer.firstName, swimmer.lastName),
            added: data.added,
            splitsAdded: data.splitsAdded,
            skipped: data.skipped,
            recaps: data.recaps,
          }))
        );
        setPlans(null);
        setRead(null);
      } else {
        setPlans(results.map(({ swimmer, data }) => ({ swimmer, plan: data.plan, rejected: data.rejected })));
      }
    } catch (e) {
      setError(e instanceof Error ? e.message : "The upload didn't go through.");
      if (e instanceof Error && /sign in/i.test(e.message)) setAuth("locked");
    } finally {
      setBusy(null);
    }
  };

  const toImport = plans?.reduce((n, p) => n + p.plan.filter((s) => s.status !== "duplicate").length, 0) ?? 0;

  return (
    <main className="min-h-screen bg-slate-950 text-slate-100">
      <div className="mx-auto max-w-4xl px-4 pb-16 pt-10">
        <p className="text-sm font-bold uppercase tracking-[0.3em] text-emerald-300">Upload results</p>
        <h1 className="mt-2 text-4xl font-black tracking-tight sm:text-5xl">Add a meet in a minute</h1>
        <p className="mt-3 max-w-2xl text-slate-300">
          Drop in the results file the meet sends out: the Hy-Tek .zip, .hy3, or .cl2, Meet Manager text, or a CSV.
          We find your swimmers, skip what we already have, and build the meet recap.
        </p>

        {auth === "checking" && <p className="mt-8 text-slate-400">Loading…</p>}
        {auth === "locked" && <CodeGate onUnlocked={() => void loadRoster()} />}

        {auth === "ok" && (
          <>
            <label
              onDragOver={(e) => {
                e.preventDefault();
                setDragging(true);
              }}
              onDragLeave={() => setDragging(false)}
              onDrop={(e) => {
                e.preventDefault();
                setDragging(false);
                void onFiles(e.dataTransfer.files);
              }}
              className={`mt-8 flex cursor-pointer flex-col items-center justify-center rounded-3xl border-2 border-dashed px-6 py-12 text-center transition ${dragging ? "border-emerald-400 bg-emerald-500/10" : "border-slate-700 bg-slate-900/50 hover:border-emerald-400/60"}`}
            >
              <span className="text-4xl" aria-hidden>
                📄
              </span>
              <span className="mt-3 text-lg font-extrabold">{reading ? "Reading…" : "Drop the results file here"}</span>
              <span className="mt-1 text-sm text-slate-400">or tap to choose · .zip .hy3 .cl2 .sd3 .txt .csv</span>
              <input
                type="file"
                multiple
                accept=".zip,.hy3,.cl2,.sd3,.txt,.csv"
                className="sr-only"
                onChange={(e) => {
                  void onFiles(e.target.files);
                  e.target.value = "";
                }}
              />
            </label>
            <p className="mt-3 text-center text-xs text-slate-400">
              🔒 The whole file is read on your device. Only your swimmers&apos; swims are sent to the site; no one
              else&apos;s results leave this browser.
            </p>

            {read && (
              <section className="mt-8 rounded-3xl border border-slate-800 bg-slate-900/60 p-5">
                <h2 className="text-lg font-extrabold">
                  Found {athletes.length} {athletes.length === 1 ? "swimmer" : "swimmers"} and {read.swims.length} swims
                </h2>
                <ul className="mt-1 text-xs text-slate-400">
                  {read.notes.map((n) => (
                    <li key={n}>{n}</li>
                  ))}
                </ul>
                {read.errors.length > 0 && (
                  <ul className="mt-2 space-y-1 text-sm text-amber-200">
                    {read.errors.map((e) => (
                      <li key={e}>⚠️ {e}</li>
                    ))}
                  </ul>
                )}

                {athletes.length > 0 && (
                  <div className="mt-5 space-y-3">
                    <h3 className="text-sm font-bold uppercase tracking-wider text-slate-400">Who&apos;s who</h3>
                    {roster.map((swimmer) => {
                      const mine = picks[swimmer.id] ?? [];
                      const setMine = (keys: string[]) => {
                        setPicks((p) => ({ ...p, [swimmer.id]: keys }));
                        setPlans(null);
                      };
                      return (
                        <div key={swimmer.id} className="flex flex-wrap items-center gap-2">
                          <span className="w-full font-bold sm:w-32">{safeDisplayName(swimmer.firstName, swimmer.lastName)}</span>
                          {mine.map((key) => {
                            const a = athleteByKey.get(key);
                            return a ? (
                              <span key={key} className="flex items-center gap-1 rounded-full bg-emerald-500/15 py-1 pl-3 pr-1 text-sm font-semibold text-emerald-100">
                                {a.lastName}, {a.firstName} · {a.swims.length}
                                <button
                                  type="button"
                                  onClick={() => setMine(mine.filter((k) => k !== key))}
                                  className="ml-1 rounded-full px-2 text-emerald-300 hover:bg-emerald-500/20"
                                  aria-label={`Not ${swimmer.firstName}: remove ${a.firstName} ${a.lastName}`}
                                >
                                  ×
                                </button>
                              </span>
                            ) : null;
                          })}
                          <select
                            value=""
                            onChange={(e) => e.target.value && setMine([...mine, e.target.value])}
                            aria-label={`Add a name for ${swimmer.firstName}`}
                            className="w-full min-w-0 rounded-xl border border-slate-700 bg-slate-950 px-3 py-1.5 text-sm text-slate-300 sm:w-auto sm:flex-1"
                          >
                            <option value="">{mine.length ? "+ Another name…" : "Not in this file · pick a name"}</option>
                            {athletes
                              .filter((a) => !taken.has(a.key))
                              .map((a) => (
                                <option key={a.key} value={a.key}>
                                  {a.lastName}, {a.firstName} · {a.swims.length} {a.swims.length === 1 ? "swim" : "swims"}
                                </option>
                              ))}
                          </select>
                        </div>
                      );
                    })}
                  </div>
                )}

                {missingMeetInfo && (
                  <div className="mt-5 grid gap-3 sm:grid-cols-2">
                    <p className="text-sm text-amber-200 sm:col-span-2">
                      This file doesn&apos;t say the meet name or date for every swim. Fill them in:
                    </p>
                    <label className="text-sm font-semibold">
                      Meet name
                      <input
                        value={meetName}
                        onChange={(e) => {
                          setMeetName(e.target.value);
                          setPlans(null);
                        }}
                        className="mt-1 w-full rounded-xl border border-slate-700 bg-slate-950 px-3 py-2"
                      />
                    </label>
                    <label className="text-sm font-semibold">
                      Meet date
                      <input
                        type="date"
                        value={meetDate}
                        onChange={(e) => {
                          setMeetDate(e.target.value);
                          setPlans(null);
                        }}
                        className="mt-1 w-full rounded-xl border border-slate-700 bg-slate-950 px-3 py-2"
                      />
                    </label>
                  </div>
                )}

                {!plans && (
                  <button
                    type="button"
                    onClick={() => void send(false)}
                    disabled={!selections.length || busy != null || (missingMeetInfo && (!meetName.trim() || !meetDate))}
                    className="mt-6 w-full rounded-full bg-emerald-400 px-5 py-3 font-black text-emerald-950 hover:bg-emerald-300 disabled:opacity-50"
                  >
                    {busy === "preview"
                      ? "Checking…"
                      : selections.length
                        ? `Check ${selections.map((s) => s.swimmer.firstName).join(" & ")}'s swims`
                        : "Pick who's who above"}
                  </button>
                )}
              </section>
            )}

            {plans && (
              <section className="mt-6 space-y-6">
                {plans.map(({ swimmer, plan, rejected }) => (
                  <div key={swimmer.id} className="rounded-3xl border border-slate-800 bg-slate-900/60 p-5">
                    <h2 className="text-lg font-extrabold">{safeDisplayName(swimmer.firstName, swimmer.lastName)}</h2>
                    <div className="mt-3 overflow-x-auto">
                      <table className="w-full text-left text-sm">
                        <thead className="text-xs uppercase tracking-wider text-slate-400">
                          <tr>
                            <th className="py-2 pr-3 font-bold">Event</th>
                            <th className="py-2 pr-3 font-bold">Time</th>
                            <th className="py-2 pr-3 font-bold">Date</th>
                            <th className="py-2 font-bold">Status</th>
                          </tr>
                        </thead>
                        <tbody className="divide-y divide-slate-800">
                          {plan.map((swim) => (
                            <tr key={`${swim.eventName}-${swim.date}-${swim.timeInSeconds}`} className={swim.status === "duplicate" ? "text-slate-500" : ""}>
                              <td className="py-2 pr-3 font-semibold">{eventLabel(swim.eventName)}</td>
                              <td className="py-2 pr-3 font-mono font-bold">{formatTime(swim.timeInSeconds)}</td>
                              <td className="py-2 pr-3">{swim.date}</td>
                              <td className="py-2 text-xs font-black">{statusPill(swim)}</td>
                            </tr>
                          ))}
                        </tbody>
                      </table>
                    </div>
                    {rejected.length > 0 && (
                      <ul className="mt-2 text-xs text-amber-200">
                        {rejected.map((r) => (
                          <li key={r}>Skipped {r}</li>
                        ))}
                      </ul>
                    )}
                  </div>
                ))}
                <div className="flex flex-col gap-3 sm:flex-row">
                  <button
                    type="button"
                    onClick={() => void send(true)}
                    disabled={busy != null || toImport === 0}
                    className="flex-1 rounded-full bg-emerald-400 px-5 py-3 font-black text-emerald-950 hover:bg-emerald-300 disabled:opacity-50"
                  >
                    {busy === "import"
                      ? "Importing…"
                      : toImport
                        ? `Import ${toImport} ${toImport === 1 ? "swim" : "swims"}`
                        : "Nothing new to import"}
                  </button>
                  <button
                    type="button"
                    onClick={() => setPlans(null)}
                    className="rounded-full border border-slate-700 px-5 py-3 font-bold text-slate-200 hover:border-slate-500"
                  >
                    Back
                  </button>
                </div>
              </section>
            )}

            {error && <p className="mt-4 text-center font-semibold text-rose-300">{error}</p>}

            {done && (
              <section className="mt-8 rounded-3xl border border-emerald-500/40 bg-emerald-500/10 p-6">
                <h2 className="text-2xl font-black">Done! 🎉</h2>
                <ul className="mt-3 space-y-4">
                  {done.map((d) => (
                    <li key={d.name}>
                      <p className="font-bold">
                        {d.name}: {d.added} new {d.added === 1 ? "swim" : "swims"}
                        {d.splitsAdded ? `, splits for ${d.splitsAdded}` : ""}
                        {d.skipped ? ` · ${d.skipped} already here` : ""}
                      </p>
                      <div className="mt-2 flex flex-wrap gap-2">
                        {d.recaps.map((r) => (
                          <Link
                            key={r.href}
                            href={r.href}
                            className="rounded-full bg-emerald-400 px-4 py-2 text-sm font-black text-emerald-950 hover:bg-emerald-300"
                          >
                            See the {r.meetName} recap →
                          </Link>
                        ))}
                      </div>
                    </li>
                  ))}
                </ul>
              </section>
            )}
          </>
        )}
      </div>
    </main>
  );
}
