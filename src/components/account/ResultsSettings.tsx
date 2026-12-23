"use client";

import { useState } from "react";

export interface ResultsInfo {
  clubs: string[];
  aliases: string[];
  held: Array<{ team: string; swims: number; meets: string[] }>;
}

const field = "mt-1 w-full rounded-xl border border-slate-700 bg-slate-950 px-3 py-2 text-base font-normal text-white";

/** "Is this your swimmer?" for results under the same name on another team. */
export function HeldResults({
  firstName,
  held,
  busy,
  onAnswer,
}: {
  firstName: string;
  held: ResultsInfo["held"];
  busy: boolean;
  onAnswer: (team: string, mine: boolean) => void;
}) {
  if (!held.length) return null;
  return (
    <ul className="mt-4 space-y-3">
      {held.map((h) => (
        <li key={h.team} className="rounded-2xl border border-amber-400/40 bg-amber-400/10 p-4">
          <p className="font-bold">Is this {firstName}?</p>
          <p className="mt-1 text-sm text-slate-300">
            {h.swims} {h.swims === 1 ? "swim" : "swims"} under the same name for <strong className="text-white">{h.team}</strong> at {h.meets.slice(0, 2).join(" and ")}
            {h.meets.length > 2 ? ` and ${h.meets.length - 2} more` : ""}. It could be another swimmer.
          </p>
          <div className="mt-3 flex flex-wrap gap-2">
            <button type="button" disabled={busy} onClick={() => onAnswer(h.team, true)} className="rounded-full bg-emerald-400 px-4 py-1.5 text-sm font-black text-emerald-950 hover:bg-emerald-300 disabled:opacity-60">
              Yes, that&apos;s {firstName}
            </button>
            <button type="button" disabled={busy} onClick={() => onAnswer(h.team, false)} className="rounded-full border border-slate-600 px-4 py-1.5 text-sm font-bold hover:border-slate-400 disabled:opacity-60">
              No, someone else
            </button>
          </div>
        </li>
      ))}
    </ul>
  );
}

/** Teams and other first names, so posted results are matched to the right swimmer. */
export default function ResultsSettings({
  firstName,
  info,
  busy,
  onSave,
}: {
  firstName: string;
  info: ResultsInfo;
  busy: boolean;
  onSave: (next: { clubs: string; aliases: string }) => void;
}) {
  const [clubs, setClubs] = useState(info.clubs.join(", "));
  const [aliases, setAliases] = useState(info.aliases.join(", "));
  return (
    <details className="mt-3">
      <summary className="cursor-pointer text-sm font-bold text-emerald-300 underline">
        {info.clubs.length ? `Team in results: ${info.clubs.join(", ")}` : "Add a team, so the right results are found"}
      </summary>
      <form
        className="mt-3 grid gap-3 sm:grid-cols-2"
        onSubmit={(e) => {
          e.preventDefault();
          onSave({ clubs, aliases });
        }}
      >
        <p className="text-sm text-slate-400 sm:col-span-2">
          Results are matched by name, team and age, so another swimmer with the same name doesn&apos;t end up here. Changed teams? Add the new one and keep the old.
        </p>
        <label className="text-sm font-semibold text-slate-300">
          Team code or name
          <input value={clubs} onChange={(e) => setClubs(e.target.value)} placeholder="ABC, Blue Fin Swim Club" className={field} />
        </label>
        <label className="text-sm font-semibold text-slate-300">
          Other first names in results
          <input value={aliases} onChange={(e) => setAliases(e.target.value)} placeholder="Maddy, Mady" className={field} />
        </label>
        <button type="submit" disabled={busy} className="justify-self-start rounded-full bg-emerald-400 px-4 py-2 text-sm font-black text-emerald-950 hover:bg-emerald-300 disabled:opacity-60">
          Save
        </button>
        <span className="sr-only">For {firstName}</span>
      </form>
    </details>
  );
}
