"use client";

import { useState } from "react";

export interface CutProfile {
  table: "girls" | "boys";
  month: number;
  year: number;
}

const MONTHS = ["January", "February", "March", "April", "May", "June", "July", "August", "September", "October", "November", "December"];
const field = "rounded-xl border border-slate-700 bg-slate-950 px-3 py-2 text-base text-white";

/** Optional: tell LaneReel which time standards a swimmer you manage is chasing. */
export default function CutSettings({
  firstName,
  cuts,
  busy,
  onSave,
}: {
  firstName: string;
  cuts: CutProfile | null;
  busy: boolean;
  /** Null forgets it. */
  onSave: (next: CutProfile | null) => void;
}) {
  const [table, setTable] = useState<string>(cuts?.table ?? "");
  const [month, setMonth] = useState(cuts ? String(cuts.month) : "");
  const [year, setYear] = useState(cuts ? String(cuts.year) : "");
  const thisYear = new Date().getFullYear();
  return (
    <details className="mt-3">
      <summary className="cursor-pointer text-sm font-bold text-emerald-300 underline">
        {cuts ? "Time cuts are on" : "Turn on time cuts"}
      </summary>
      <form
        className="mt-3 flex flex-wrap items-end gap-3"
        onSubmit={(e) => {
          e.preventDefault();
          if (table === "girls" || table === "boys") onSave({ table, month: Number(month), year: Number(year) });
        }}
      >
        <p className="w-full text-sm text-slate-400">
          Shows how far {firstName} is from the next USA Swimming cut. Only the people who manage this profile see this.
        </p>
        <label className="text-sm font-semibold">
          <span className="block text-slate-300">Standards</span>
          <select required value={table} onChange={(e) => setTable(e.target.value)} className={`mt-1 ${field}`}>
            <option value="">Choose</option>
            <option value="girls">Girls</option>
            <option value="boys">Boys</option>
          </select>
        </label>
        <label className="text-sm font-semibold">
          <span className="block text-slate-300">Birth month</span>
          <select required value={month} onChange={(e) => setMonth(e.target.value)} className={`mt-1 ${field}`}>
            <option value="">Month</option>
            {MONTHS.map((m, i) => (
              <option key={m} value={i + 1}>{m}</option>
            ))}
          </select>
        </label>
        <label className="text-sm font-semibold">
          <span className="block text-slate-300">Birth year</span>
          <select required value={year} onChange={(e) => setYear(e.target.value)} className={`mt-1 ${field}`}>
            <option value="">Year</option>
            {Array.from({ length: 22 }, (_, i) => thisYear - 4 - i).map((y) => (
              <option key={y}>{y}</option>
            ))}
          </select>
        </label>
        <button type="submit" disabled={busy} className="rounded-full bg-emerald-400 px-4 py-2 text-sm font-black text-emerald-950 hover:bg-emerald-300 disabled:opacity-60">
          Save
        </button>
        {cuts && (
          <button type="button" disabled={busy} onClick={() => onSave(null)} className="px-2 py-2 text-sm text-slate-400 underline hover:text-slate-200 disabled:opacity-60">
            Forget this
          </button>
        )}
      </form>
    </details>
  );
}
