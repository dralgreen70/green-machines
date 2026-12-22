"use client";

import Link from "next/link";
import { useState } from "react";
import ProgressionChart from "@/components/ProgressionChart";
import type { EventProgress } from "@/lib/recap/profile";
import { formatTime } from "@/lib/utils";

const shortDate = (iso: string) =>
  new Date(iso).toLocaleDateString("en-US", { month: "short", day: "numeric", year: "numeric", timeZone: "UTC" });

/** Pick an event to see its graph; every event's best time is in the list. */
export default function ProfileView({ swimmerId, events }: { swimmerId: number; events: EventProgress[] }) {
  const [key, setKey] = useState(events[0]?.key ?? "");
  const event = events.find((e) => e.key === key) ?? events[0];
  if (!event) return null;
  return (
    <div className="mt-8 grid gap-6 lg:grid-cols-[minmax(0,20rem)_minmax(0,1fr)]">
      <section className="order-2 lg:order-1">
        <h2 className="text-2xl font-extrabold">Personal bests</h2>
        <ul className="mt-3 space-y-1.5 lg:max-h-[30rem] lg:overflow-y-auto lg:pr-1">
          {events.map((e) => (
            <li key={e.key}>
              <button
                type="button"
                aria-pressed={e.key === event.key}
                onClick={() => setKey(e.key)}
                className={`flex w-full items-center justify-between gap-3 rounded-xl border px-3 py-2.5 text-left ${
                  e.key === event.key ? "border-emerald-400 bg-emerald-400/10" : "border-slate-800 bg-slate-900/60 hover:border-slate-600"
                }`}
              >
                <span>
                  <span className="block font-bold">{e.title}</span>
                  <span className="text-xs text-slate-400">{shortDate(e.best.date)}</span>
                </span>
                <span className="text-lg font-black tabular-nums text-emerald-300">{formatTime(e.best.timeInSeconds)}</span>
              </button>
            </li>
          ))}
        </ul>
      </section>
      <section className="order-1 min-w-0 rounded-3xl border border-slate-800 bg-slate-900/60 p-5 lg:order-2 lg:self-start">
        <h2 className="text-2xl font-extrabold">{event.title}</h2>
        <p className="mt-1 text-slate-300">
          Best <strong className="tabular-nums text-emerald-300">{formatTime(event.best.timeInSeconds)}</strong> at {event.best.meetName}
          {event.improved > 0 ? `, ${event.improved.toFixed(2)}s faster than the first swim.` : "."}
        </p>
        <div className="mt-4">
          {event.swims.length > 1 ? (
            <ProgressionChart times={event.swims} dark />
          ) : (
            <p className="py-10 text-center text-slate-400">One swim so far. The graph starts with the next one.</p>
          )}
        </div>
        {event.raceHref && (
          <div className="mt-4 flex flex-wrap gap-3">
            <Link
              href={`/race?past=${swimmerId}&event=${encodeURIComponent(event.best.eventName)}`}
              className="rounded-full bg-emerald-400 px-5 py-2.5 font-black text-emerald-950 hover:bg-emerald-300"
            >
              Race past self
            </Link>
            <Link
              href={event.raceHref}
              className="rounded-full border border-slate-600 px-5 py-2.5 font-bold text-white hover:border-slate-400"
            >
              Best vs. old best
            </Link>
          </div>
        )}
      </section>
    </div>
  );
}
