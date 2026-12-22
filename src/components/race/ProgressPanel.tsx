"use client";

import { useEffect, useMemo, useState } from "react";
import { progressionEvents, type Milestone } from "@/lib/race/progression";
import { eventInfo } from "@/lib/recap/recap";
import type { AgeGroup, CutTable } from "@/lib/standards";
import type { LaneEntry } from "@/lib/race/types";
import { raceLabel } from "@/lib/race/privacy";
import { poolLengthFor, strokeLabel } from "@/lib/race/events";
import { formatTime } from "@/lib/utils";

export interface CutGroup {
  table: CutTable;
  ageGroup: AgeGroup;
}

interface Swimmer {
  id: number;
  displayName?: string;
  /** Only for your own swimmers. */
  cuts?: CutGroup | null;
  _count?: { times: number };
}

interface Time {
  id: number;
  eventName: string;
  timeInSeconds: number;
  date: string;
  meetName: string;
  course: string;
  splits: LaneEntry["splits"];
}

const AGE_GROUPS: Array<[AgeGroup, string]> = [
  ["10U", "10 & under"], ["11-12", "11-12"], ["13-14", "13-14"], ["15-16", "15-16"], ["17-18", "17-18"],
];
const select = "mt-1 w-full rounded-lg border border-slate-200 bg-white px-2 py-2 text-base font-normal sm:text-sm";
const SAVED = "lanereel-cut-group";

/** The two progress presets: every step to the current best, and the next cut. */
export default function ProgressPanel({
  roster,
  loadTimes,
  onRace,
  lane,
  onCut,
}: {
  roster: Swimmer[];
  loadTimes: (id: number) => Promise<Time[]>;
  onRace: (swimmer: Swimmer, milestones: Milestone<Time>[]) => void;
  /** The swim the next cut is for. */
  lane: LaneEntry | null;
  /** Adds the cut; returns what to say about it. */
  onCut: (group: CutGroup) => Promise<string>;
}) {
  const withTimes = useMemo(() => roster.filter((s) => (s._count?.times ?? 0) > 1), [roster]);
  const [swimmerId, setSwimmerId] = useState<number | "">("");
  const [times, setTimes] = useState<Time[] | null>(null);
  const [eventKey, setEventKey] = useState("");
  const [table, setTable] = useState<CutTable | "">("");
  const [ageGroup, setAgeGroup] = useState<AgeGroup | "">("");
  const [cutNote, setCutNote] = useState("");

  const events = useMemo(() => progressionEvents(times ?? []), [times]);
  const event = events.find((e) => `${e.eventName}|${e.course}` === eventKey) ?? events[0];
  const swimmer = roster.find((s) => s.id === swimmerId);

  const pick = async (id: number | "") => {
    setSwimmerId(id);
    setTimes(null);
    setEventKey("");
    if (id !== "") setTimes(await loadTimes(id).catch(() => []));
  };

  // Your own swimmer's table and age group, or the last ones picked on this device.
  const known = roster.find((s) => s.id === lane?.swimmerId)?.cuts;
  useEffect(() => {
    setCutNote("");
    if (known) {
      setTable(known.table);
      setAgeGroup(known.ageGroup);
      return;
    }
    try {
      const saved = JSON.parse(localStorage.getItem(SAVED) ?? "null") as CutGroup | null;
      if (saved && AGE_GROUPS.some(([g]) => g === saved.ageGroup)) {
        setTable(saved.table === "boys" ? "boys" : "girls");
        setAgeGroup(saved.ageGroup);
      }
    } catch {
      /* nothing remembered: they'll pick */
    }
  }, [known]);

  const addCut = async () => {
    if (!table || !ageGroup) {
      setCutNote("Pick girls or boys and an age group first.");
      return;
    }
    try {
      localStorage.setItem(SAVED, JSON.stringify({ table, ageGroup }));
    } catch {
      /* the cut still works */
    }
    setCutNote(await onCut({ table, ageGroup }));
  };

  return (
    <section id="progress" className="mt-4 grid gap-6 rounded-2xl border border-slate-200 bg-white p-4 shadow md:grid-cols-2">
      <div>
        <h2 className="text-lg font-extrabold text-slate-900">Race your past self</h2>
        <p className="mt-1 text-sm text-slate-500">A season of progress in one race: up to four best times, side by side.</p>
        {withTimes.length === 0 ? (
          <p className="mt-3 text-sm text-slate-500">Swimmers with saved times show up here.</p>
        ) : (
          <div className="mt-3 grid gap-3 sm:grid-cols-2">
            <label className="text-sm font-semibold text-slate-700">
              Swimmer
              <select value={swimmerId} onChange={(e) => void pick(e.target.value ? Number(e.target.value) : "")} className={select}>
                <option value="">Choose</option>
                {withTimes.map((s) => (
                  <option key={s.id} value={s.id}>{s.displayName}</option>
                ))}
              </select>
            </label>
            <label className="text-sm font-semibold text-slate-700">
              Event
              <select value={event ? `${event.eventName}|${event.course}` : ""} disabled={!events.length} onChange={(e) => setEventKey(e.target.value)} className={select}>
                {!events.length && <option value="">{swimmerId === "" ? "Pick a swimmer" : times ? "None yet" : "Loading…"}</option>}
                {events.map((e) => (
                  <option key={`${e.eventName}|${e.course}`} value={`${e.eventName}|${e.course}`}>
                    {eventInfo({ ...e.milestones[0]!.swim }).title} {e.course}
                  </option>
                ))}
              </select>
            </label>
            {times && !events.length && (
              <p className="text-sm text-slate-500 sm:col-span-2">No event has two best times yet. It takes one drop to race the past.</p>
            )}
            {event && swimmer && (
              <>
                <ol className="flex flex-wrap gap-x-4 gap-y-1 text-sm text-slate-600 sm:col-span-2">
                  {event.milestones.map(({ swim, label }) => (
                    <li key={swim.id}>
                      {label} <strong className="font-mono text-slate-900">{formatTime(swim.timeInSeconds)}</strong>
                    </li>
                  ))}
                </ol>
                <button
                  type="button"
                  onClick={() => onRace(swimmer, event.milestones)}
                  className="rounded-xl bg-green-700 px-4 py-2.5 text-sm font-bold text-white hover:bg-green-800 sm:col-span-2"
                >
                  Race past self
                </button>
              </>
            )}
          </div>
        )}
      </div>

      <div className="border-t border-slate-200 pt-4 md:border-l md:border-t-0 md:pl-6 md:pt-0">
        <h2 className="text-lg font-extrabold text-slate-900">Chase the next cut</h2>
        <p className="mt-1 text-sm text-slate-500">
          {lane?.timeInSeconds
            ? `${lane.label ?? raceLabel(lane.firstName, lane.lastName, {})}: ${lane.lengths * poolLengthFor(lane.course)} ${strokeLabel(lane.stroke)} ${lane.course}, ${formatTime(lane.timeInSeconds)}`
            : "Pick a lane with a time first."}
        </p>
        <div className="mt-3 grid grid-cols-2 gap-3">
          <label className="text-sm font-semibold text-slate-700">
            Standards
            <select value={table} onChange={(e) => setTable(e.target.value as CutTable)} className={select}>
              <option value="">Choose</option>
              <option value="girls">Girls</option>
              <option value="boys">Boys</option>
            </select>
          </label>
          <label className="text-sm font-semibold text-slate-700">
            Age group
            <select value={ageGroup} onChange={(e) => setAgeGroup(e.target.value as AgeGroup)} className={select}>
              <option value="">Choose</option>
              {AGE_GROUPS.map(([value, label]) => (
                <option key={value} value={value}>{label}</option>
              ))}
            </select>
          </label>
          <button
            type="button"
            disabled={!lane?.timeInSeconds}
            onClick={() => void addCut()}
            className="col-span-2 rounded-xl bg-amber-400 px-4 py-2.5 text-sm font-bold text-amber-950 hover:bg-amber-300 disabled:bg-slate-200 disabled:text-slate-500"
          >
            Next cut ghost
          </button>
        </div>
        {cutNote && <p role="status" className="mt-3 text-sm font-semibold text-slate-800">{cutNote}</p>}
        <p className="mt-2 text-xs text-slate-500">USA Swimming 2024-2028 motivational times. Links you share never include the age group.</p>
      </div>
    </section>
  );
}
