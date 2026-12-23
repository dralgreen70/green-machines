"use client";

import Link from "next/link";
import { useEffect, useMemo, useState } from "react";
import { eventTitle } from "@/lib/race/events";
import { encodeShare, shareFromModel } from "@/lib/race/share";
import type { Course } from "@/lib/race/types";
import { eventInfo, raceModelFor, type RecapSwimmer, type RecapTime } from "@/lib/recap/recap";
import { AGE_GROUPS, CUT_LEVELS, type AgeGroup, type CutLevel, type CutTable } from "@/lib/standards";
import { closest, cutCheck, type AgeUp, type CheckRow, type CutGroup } from "@/lib/standards/check";
import { formatTime } from "@/lib/utils";

const SAVED = "lanereel-cut-group";
const COURSES: Array<[Course, string]> = [["SCY", "Short course yards"], ["LCM", "Long course meters"], ["SCM", "Short course meters"]];
const MONTHS = ["January", "February", "March", "April", "May", "June", "July", "August", "September", "October", "November", "December"];
const GROUP_NAME: Record<AgeGroup, string> = { "10U": "10 & under", "11-12": "11-12", "13-14": "13-14", "15-16": "15-16", "17-18": "17-18" };

/** Six steps, filled up to the level reached. */
function Ladder({ has }: { has: CutLevel | null }) {
  const reached = has ? CUT_LEVELS.indexOf(has) + 1 : 0;
  return (
    <span className="flex gap-0.5" aria-hidden>
      {CUT_LEVELS.map((level, i) => (
        <span key={level} className={`h-2 w-4 rounded-sm ${i < reached ? "bg-emerald-400" : "bg-slate-700"}`} />
      ))}
    </span>
  );
}

export default function CutCheck({
  swimmer,
  bests,
  known,
  ageUp,
}: {
  swimmer: RecapSwimmer;
  bests: RecapTime[];
  /** From the family's settings, for people who manage the swimmer. */
  known: CutGroup | null;
  ageUp: AgeUp | null;
}) {
  const [table, setTable] = useState<CutTable | "">(known?.table ?? "");
  const [ageGroup, setAgeGroup] = useState<AgeGroup | "">(known?.ageGroup ?? "");
  const [later, setLater] = useState(false);
  const times = useMemo(
    () => bests.map((time) => ({ time, info: eventInfo(time) })).map(({ time, info }) => ({ course: info.course, distance: info.distance, stroke: info.stroke, time: time.timeInSeconds, swim: time })),
    [bests]
  );
  const swum = (c: Course) => times.filter((t) => t.course === c).length;
  const [course, setCourse] = useState<Course>(() => [...COURSES].sort((a, b) => swum(b[0]) - swum(a[0]))[0]![0]);

  // Someone else's swimmer: remember what was picked, on this device only.
  useEffect(() => {
    if (known) return;
    try {
      const saved = JSON.parse(localStorage.getItem(SAVED) ?? "null") as CutGroup | null;
      if (saved && AGE_GROUPS.includes(saved.ageGroup)) {
        setTable(saved.table === "boys" ? "boys" : "girls");
        setAgeGroup(saved.ageGroup);
      }
    } catch {
      /* they'll pick */
    }
  }, [known]);
  const choose = (next: { table: CutTable | ""; ageGroup: AgeGroup | "" }) => {
    setTable(next.table);
    setAgeGroup(next.ageGroup);
    try {
      if (next.table && next.ageGroup) localStorage.setItem(SAVED, JSON.stringify(next));
    } catch {
      /* fine without it */
    }
  };

  const now: CutGroup | null = table && ageGroup ? { table, ageGroup } : null;
  const nextGroup = known ? ageUp?.ageGroup ?? null : ageGroup ? AGE_GROUPS[AGE_GROUPS.indexOf(ageGroup) + 1] ?? null : null;
  const preview = later && now && nextGroup ? { ...now, ageGroup: nextGroup } : null;
  const shown = preview ?? now;
  const rows = shown ? cutCheck(times, shown, course) : [];
  const before = preview && now ? cutCheck(times, now, course) : null;
  const done = rows.filter((r) => r.time != null);
  const todo = rows.filter((r) => r.time == null);
  const uncut = times.filter((t) => t.course === course && !rows.some((r) => r.event.distance === t.distance && r.event.stroke === t.stroke));
  const near = closest(rows);
  const when = known && ageUp ? `${MONTHS[ageUp.month - 1]} ${ageUp.year}` : "";

  const raceHref = (row: CheckRow): string | null => {
    const swim = times.filter((t) => t.course === course && t.distance === row.event.distance && t.stroke === row.event.stroke).sort((a, b) => a.time - b.time)[0]?.swim;
    if (!swim || !row.next) return null;
    const model = raceModelFor(swimmer, { time: swim, previousBest: null, drop: null, isBest: false, firstSwim: true });
    const lane = model.lanes.find((l) => l.timeInSeconds)!;
    model.ghosts = [
      { id: "cut", mode: "cut", label: `${row.next.level} Cut ${formatTime(row.next.time)}`, timeInSeconds: row.next.time, splits: [], lengths: lane.lengths, stroke: lane.stroke, course, laneIndex: null, color: "#fbbf24" },
    ];
    return `/race?r=${encodeURIComponent(encodeShare(shareFromModel(model)))}`;
  };

  const select = "mt-1 rounded-lg border border-slate-700 bg-slate-950 px-3 py-2 text-base font-normal text-white sm:text-sm";
  const pill = (on: boolean) => `rounded-full px-4 py-2 text-sm font-bold ${on ? "bg-emerald-400 text-emerald-950" : "border border-slate-700 text-slate-200 hover:border-slate-500"}`;
  return (
    <div className="mt-6">
      {!known && (
        <div className="flex flex-wrap gap-4">
          <label className="text-sm font-semibold text-slate-300">
            <span className="block">Standards</span>
            <select value={table} onChange={(e) => choose({ table: e.target.value as CutTable, ageGroup })} className={select}>
              <option value="">Choose</option>
              <option value="girls">Girls</option>
              <option value="boys">Boys</option>
            </select>
          </label>
          <label className="text-sm font-semibold text-slate-300">
            <span className="block">Age group</span>
            <select value={ageGroup} onChange={(e) => choose({ table, ageGroup: e.target.value as AgeGroup })} className={select}>
              <option value="">Choose</option>
              {AGE_GROUPS.map((g) => (
                <option key={g} value={g}>{GROUP_NAME[g]}</option>
              ))}
            </select>
          </label>
        </div>
      )}
      <div className="mt-4 flex flex-wrap gap-2" role="group" aria-label="Pool">
        {COURSES.map(([value, label]) => (
          <button key={value} type="button" aria-pressed={course === value} onClick={() => setCourse(value)} className={pill(course === value)}>{label}</button>
        ))}
      </div>
      {now && nextGroup && (
        <div className="mt-3 flex flex-wrap gap-2" role="group" aria-label="Age group">
          <button type="button" aria-pressed={!later} onClick={() => setLater(false)} className={pill(!later)}>{GROUP_NAME[now.ageGroup]} now</button>
          <button type="button" aria-pressed={later} onClick={() => setLater(true)} className={pill(later)}>
            {GROUP_NAME[nextGroup]}{when ? ` from ${when}` : " next"}
          </button>
        </div>
      )}
      {known && ageUp && !ageUp.ageGroup && <p className="mt-3 text-sm text-slate-400">These standards stop at 18, which ends in {when}.</p>}

      {!shown ? (
        <p className="mt-6 text-slate-300">Pick girls or boys and an age group to see every event.</p>
      ) : (
        <>
          {preview && <p className="mt-4 text-sm text-slate-300">Today&apos;s best times against the {GROUP_NAME[preview.ageGroup]} standards.</p>}
          {near.length > 0 && !preview && (
            <section className="mt-6">
              <h2 className="text-xl font-extrabold">Closest cuts</h2>
              <ul className="mt-3 grid gap-3 sm:grid-cols-3">
                {near.map((row) => {
                  const href = raceHref(row);
                  return (
                    <li key={`${row.event.distance}${row.event.stroke}`} className="rounded-2xl border border-slate-800 bg-slate-900/70 p-4">
                      <p className="font-bold">{eventTitle(row.event.distance, row.event.stroke, course)}</p>
                      <p className="mt-1 text-3xl font-black tabular-nums">{row.next!.gap.toFixed(2)}s</p>
                      <p className="text-sm text-slate-300">to the {row.next!.level} cut, {formatTime(row.next!.time)}</p>
                      {href && <Link href={href} className="mt-2 inline-block text-sm font-bold text-emerald-300 underline">Race the cut</Link>}
                    </li>
                  );
                })}
              </ul>
            </section>
          )}
          {done.length > 0 ? (
            <section className="mt-8">
              <h2 className="text-xl font-extrabold">Every event</h2>
              <ul className="mt-3 divide-y divide-slate-800">
                {done.map((row, i) => {
                  const today = before?.find((b) => b.event.distance === row.event.distance && b.event.stroke === row.event.stroke)?.has ?? null;
                  return (
                    <li key={i} className="grid grid-cols-[1fr_auto] items-center gap-x-4 gap-y-1 py-3 sm:grid-cols-[1.4fr_5rem_9rem_1.3fr]">
                      <span className="font-bold">{eventTitle(row.event.distance, row.event.stroke, course)}</span>
                      <span className="text-right font-bold tabular-nums">{formatTime(row.time!)}</span>
                      <span className="flex items-center gap-2">
                        <Ladder has={row.has} />
                        <span className="text-sm font-black">{row.has ?? <span className="font-semibold text-slate-400">No cut</span>}</span>
                      </span>
                      <span className="text-right text-sm text-slate-300">
                        {before && today !== row.has
                          ? `${today ?? "No cut"} today`
                          : row.next
                            ? <><strong className="tabular-nums text-white">{row.next.gap.toFixed(2)}s</strong> to {row.next.level} ({formatTime(row.next.time)})</>
                            : "Past the top cut"}
                      </span>
                    </li>
                  );
                })}
              </ul>
            </section>
          ) : (
            <p className="mt-6 text-slate-300">No swims in this pool yet.</p>
          )}
          {todo.length > 0 && (
            <details className="mt-4">
              <summary className="cursor-pointer text-sm font-bold text-emerald-300 underline">{todo.length} {todo.length === 1 ? "event" : "events"} not swum yet</summary>
              <ul className="mt-2 grid gap-x-8 gap-y-1 text-sm text-slate-300 sm:grid-cols-2">
                {todo.map((row, i) => (
                  <li key={i} className="flex justify-between gap-3">
                    <span>{eventTitle(row.event.distance, row.event.stroke, course)}</span>
                    <span className="tabular-nums text-slate-400">B cut {formatTime(row.first)}</span>
                  </li>
                ))}
              </ul>
            </details>
          )}
          {uncut.length > 0 && (
            <p className="mt-4 text-sm text-slate-400">No standards in this age group: {uncut.map((t) => `${eventTitle(t.distance, t.stroke, course)} (${formatTime(t.time)})`).join(", ")}.</p>
          )}
          <p className="mt-6 text-xs text-slate-400">USA Swimming 2024-2028 motivational times. State, zone and sectional cuts aren&apos;t included.</p>
        </>
      )}
    </div>
  );
}
