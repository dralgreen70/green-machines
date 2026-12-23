"use client";

import Link from "next/link";
import { useEffect, useMemo, useState } from "react";
import { SAMPLE_CSV, SAMPLE_MEET } from "@/lib/race/demo";
import { checkSwim, parseAnyTimes, withCourse } from "@/lib/race/importTimes";
import { safeDisplayName, splitPersonName } from "@/lib/race/privacy";
import type { ParsedSwim } from "@/lib/race/types";
import { nameScore, toUploadSwim, type RosterSwimmer, type UploadSwim } from "@/lib/uploads/plan";
import { readResultFiles } from "@/lib/uploads/readFiles";
import { formatTime } from "@/lib/utils";

const LANES = 10;
const SHOWN = 100;
const SAMPLE_PASTE = `Quinn Hart
100 Y Free\t58.42\tWinter Finals\tDec 12, 2025
100 Y Free\t1:01.31\tTurkey Splash\tNov 15, 2025
100 Y Free\t1:04.90\tFall Open\tOct 4, 2025
50 L Fly\t33.07\tSummer Champs\tJun 21, 2025`;
const field = "mt-1 w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-base font-normal sm:text-sm";

interface Loaded {
  swims: ParsedSwim[];
  warnings: string[];
  errors: string[];
}

function Verdict({ problems, notes }: { problems: string[]; notes: string[] }) {
  if (problems.length) return <span className="font-semibold text-red-700">{problems.join(". ")}</span>;
  if (notes.length) return <span className="text-amber-800">{notes.join(". ").replace("..", ".")}</span>;
  return <span className="text-green-700">Looks good</span>;
}

/** Paste or upload times in any of the usual shapes, check them, then race them or save them. */
export default function ImportPanel({
  onRace,
  onPastSelf,
}: {
  onRace: (swims: ParsedSwim[], replace: boolean) => void;
  /** One swimmer's swims of one event, to race against each other. */
  onPastSelf: (swims: ParsedSwim[]) => boolean;
}) {
  const [text, setText] = useState("");
  const [loaded, setLoaded] = useState<Loaded | null>(null);
  const [reading, setReading] = useState(false);
  const [off, setOff] = useState<Set<number>>(new Set());
  const [courses, setCourses] = useState<Record<number, string>>({});
  const [event, setEvent] = useState("");
  const [name, setName] = useState("");
  const [meet, setMeet] = useState("");
  const [date, setDate] = useState("");
  const [replace, setReplace] = useState(true);
  const [note, setNote] = useState("");
  const [family, setFamily] = useState<RosterSwimmer[] | "signed-out" | null>(null);
  const [saveTo, setSaveTo] = useState<number | "">("");
  const [saving, setSaving] = useState(false);
  const [saved, setSaved] = useState<{ ok: boolean; text: string; recaps: Array<{ href: string; meetName: string }> } | null>(null);

  const show = (next: Loaded | null) => {
    setLoaded(next);
    setOff(new Set());
    setCourses({});
    setEvent("");
    setNote("");
    setSaved(null);
  };
  const paste = (value: string) => {
    setText(value);
    show(value.trim() ? parseAnyTimes(value) : null);
  };
  const files = async (list: FileList | null) => {
    if (!list?.length) return;
    setReading(true);
    setText("");
    const result = await readResultFiles(Array.from(list)).catch(() => ({ swims: [], notes: [], errors: ["Couldn't read that file."] }));
    setReading(false);
    show({ swims: result.swims, warnings: result.notes, errors: result.errors });
  };

  // Whose family is signed in, once there's something to save.
  const some = Boolean(loaded?.swims.length);
  useEffect(() => {
    if (!some || family) return;
    fetch("/api/uploads/roster")
      .then(async (r) => setFamily(r.ok ? ((await r.json()) as { swimmers: RosterSwimmer[] }).swimmers : "signed-out"))
      .catch(() => setFamily("signed-out"));
  }, [some, family]);

  const rows = useMemo(() => {
    const typed = splitPersonName(name);
    return (loaded?.swims ?? []).map((original, index) => {
      let swim = original;
      if (courses[index]) swim = withCourse(swim, courses[index]!);
      if (!swim.firstName && !swim.lastName) swim = { ...swim, ...typed };
      if (!swim.meetName && meet) swim = { ...swim, meetName: meet };
      if (!swim.date && date) swim = { ...swim, date };
      return { index, swim, nameless: !original.firstName && !original.lastName, ...checkSwim(swim) };
    });
  }, [loaded, courses, name, meet, date]);
  const events = useMemo(() => {
    const counts = new Map<string, number>();
    for (const { swim } of rows) counts.set(swim.eventName, (counts.get(swim.eventName) ?? 0) + 1);
    return [...counts].sort((a, b) => a[0].localeCompare(b[0], "en", { numeric: true }));
  }, [rows]);
  const visible = rows.filter((r) => !event || r.swim.eventName === event);
  const picked = visible.filter((r) => !off.has(r.index) && !r.problems.length);
  const swims = picked.map((r) => r.swim);
  const oneSwimmer = new Set(swims.map((s) => `${s.firstName}|${s.lastName}`)).size === 1;
  const oneEvent = new Set(swims.map((s) => s.eventName)).size === 1;
  const manyDates = new Set(swims.map((s) => s.date).filter(Boolean)).size > 1;

  const target = Array.isArray(family) ? family.find((s) => s.id === saveTo) : undefined;
  // Only swims with this swimmer's name, or no name at all, can go to their profile.
  const theirs = target ? picked.filter((r) => r.nameless || nameScore(target, r.swim) > 0) : [];
  const ready = theirs.map((r) => toUploadSwim(r.swim, { meetName: meet, date })).filter((s): s is UploadSwim => s != null);

  const save = async () => {
    if (!target || !ready.length) return;
    setSaving(true);
    setSaved(null);
    const res = await fetch("/api/uploads", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ swimmerId: target.id, swims: ready.slice(0, 300), commit: true }),
    }).catch(() => null);
    const data = res ? await res.json().catch(() => ({})) : {};
    setSaving(false);
    if (!res?.ok) return setSaved({ ok: false, text: data.error ?? "That didn't save. Try again.", recaps: [] });
    const refused = (data.rejected as string[]).length;
    setSaved({
      ok: true,
      text: `Saved ${data.added} to ${safeDisplayName(target.firstName, target.lastName)}'s profile${data.skipped ? `, ${data.skipped} already there` : ""}${refused ? `, ${refused} couldn't be used` : ""}.`,
      recaps: data.recaps,
    });
  };

  return (
    <section id="import" className="mt-6 rounded-2xl border border-slate-200 bg-white p-4 shadow">
      <h2 className="text-lg font-extrabold text-slate-900">Add times</h2>
      <p className="mt-1 text-sm text-slate-500">
        Paste times from a website, Meet Mobile or a spreadsheet, or choose a results file. You check them before anything happens, and files stay on this device.
      </p>
      <textarea
        aria-label="Times to add"
        value={text}
        onChange={(e) => paste(e.target.value)}
        rows={6}
        className="mt-3 w-full rounded-xl border border-slate-300 px-3 py-2 font-mono text-base sm:text-xs"
        placeholder={"100 Y Free   58.42   Winter Finals   Dec 12, 2025"}
      />
      <div className="mt-2 flex flex-wrap items-center gap-2">
        <label className="cursor-pointer rounded-lg bg-slate-900 px-4 py-2 text-sm font-bold text-white focus-within:ring-2 focus-within:ring-green-500 hover:bg-slate-800">
          {reading ? "Reading…" : "Choose a file"}
          <input
            type="file"
            multiple
            accept=".csv,.txt,.tsv,.hy3,.sd3,.cl2,.zip,.pdf,text/csv"
            disabled={reading}
            className="sr-only"
            onChange={(e) => {
              void files(e.target.files);
              e.target.value = "";
            }}
          />
        </label>
        <span className="text-xs text-slate-500">.csv, .hy3, .sd3, .cl2, .zip or .txt</span>
        <span className="ml-auto flex flex-wrap gap-3 text-sm font-semibold text-green-800">
          <button type="button" className="underline" onClick={() => paste(SAMPLE_PASTE)}>Try pasted times</button>
          <button type="button" className="underline" onClick={() => paste(SAMPLE_CSV)}>Try a CSV</button>
          <button type="button" className="underline" onClick={() => paste(SAMPLE_MEET)}>Try meet results</button>
        </span>
      </div>

      {loaded && (
        <div className="mt-4">
          {loaded.errors.map((e) => (
            <p key={e} className="text-sm font-semibold text-red-700">{e}</p>
          ))}
          {loaded.warnings.length > 0 && (
            <ul className="max-h-24 overflow-auto text-sm text-slate-600">
              {loaded.warnings.map((w, i) => (
                <li key={`${i}-${w}`}>{w}</li>
              ))}
            </ul>
          )}
        </div>
      )}

      {rows.length > 0 && (
        <>
          <div className="mt-4 grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
            {rows.some((r) => r.nameless) && (
              <label className="text-sm font-semibold text-slate-700">
                Whose times are these?
                <input value={name} onChange={(e) => setName(e.target.value)} placeholder="First and last name" className={field} />
              </label>
            )}
            {loaded!.swims.some((s) => !s.meetName) && (
              <label className="text-sm font-semibold text-slate-700">
                Meet, where it&apos;s missing
                <input value={meet} onChange={(e) => setMeet(e.target.value)} className={field} />
              </label>
            )}
            {loaded!.swims.some((s) => !s.date) && (
              <label className="text-sm font-semibold text-slate-700">
                Date, where it&apos;s missing
                <input type="date" value={date} onChange={(e) => setDate(e.target.value)} className={field} />
              </label>
            )}
            {events.length > 1 && (
              <label className="text-sm font-semibold text-slate-700">
                Show
                <select value={event} onChange={(e) => setEvent(e.target.value)} className={field}>
                  <option value="">Every event ({rows.length})</option>
                  {events.map(([title, count]) => (
                    <option key={title} value={title}>{title} ({count})</option>
                  ))}
                </select>
              </label>
            )}
          </div>

          <div className="mt-4 max-h-96 overflow-auto rounded-xl border border-slate-200">
            <table className="w-full text-left text-sm">
              <thead className="sticky top-0 bg-slate-100 text-xs uppercase tracking-wide text-slate-600">
                <tr>
                  <th className="w-10 px-3 py-2"><span className="sr-only">Use</span></th>
                  <th className="px-2 py-2">Swim</th>
                  <th className="px-2 py-2">Time</th>
                  <th className="px-2 py-2">Course</th>
                  <th className="hidden px-2 py-2 sm:table-cell">Date</th>
                  <th className="hidden px-2 py-2 sm:table-cell">Check</th>
                </tr>
              </thead>
              <tbody>
                {visible.slice(0, SHOWN).map(({ index, swim, problems, notes }) => (
                  <tr key={index} className={`border-t border-slate-100 ${problems.length ? "bg-red-50" : ""}`}>
                    <td className="px-3 py-1.5">
                      <input
                        type="checkbox"
                        aria-label={`Use ${swim.eventName} ${formatTime(swim.timeInSeconds)}`}
                        checked={!off.has(index) && !problems.length}
                        disabled={problems.length > 0}
                        onChange={(e) =>
                          setOff((current) => {
                            const next = new Set(current);
                            if (e.target.checked) next.delete(index);
                            else next.add(index);
                            return next;
                          })
                        }
                        className="h-4 w-4 accent-green-700"
                      />
                    </td>
                    <td className="px-2 py-1.5">
                      <span className="font-semibold">{swim.firstName || swim.lastName ? safeDisplayName(swim.firstName, swim.lastName) : "No name"}</span>{" "}
                      <span className="block text-slate-600 sm:inline">{swim.eventName.replace(/ (SCY|SCM|LCM)$/, "")}</span>
                      {/* Phones have no room for more columns. */}
                      <span className="block text-xs sm:hidden">
                        {swim.date && <span className="mr-2 text-slate-500">{swim.date}</span>}
                        <Verdict problems={problems} notes={notes} />
                      </span>
                    </td>
                    <td className="px-2 py-1.5 font-mono font-bold">{formatTime(swim.timeInSeconds)}</td>
                    <td className="px-2 py-1.5">
                      <select
                        aria-label={`Course for ${swim.eventName}`}
                        value={swim.course}
                        onChange={(e) => setCourses((c) => ({ ...c, [index]: e.target.value }))}
                        className="rounded border border-slate-300 bg-white px-1 py-0.5"
                      >
                        <option>SCY</option>
                        <option>SCM</option>
                        <option>LCM</option>
                      </select>
                    </td>
                    <td className="hidden whitespace-nowrap px-2 py-1.5 sm:table-cell">{swim.date || "None"}</td>
                    <td className="hidden px-2 py-1.5 text-xs sm:table-cell">
                      <Verdict problems={problems} notes={notes} />
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          {visible.length > SHOWN && (
            <p className="mt-2 text-sm text-slate-600">Showing the first {SHOWN} of {visible.length}. Pick an event above to see fewer.</p>
          )}

          <div className="mt-4 grid gap-4 md:grid-cols-2">
            <div className="rounded-xl bg-slate-50 p-4">
              <h3 className="font-extrabold text-slate-900">Race them</h3>
              <label className="mt-2 flex items-center gap-2 text-sm text-slate-700">
                <input type="checkbox" checked={replace} onChange={(e) => setReplace(e.target.checked)} className="accent-green-700" />
                Start with an empty pool
              </label>
              <div className="mt-3 flex flex-wrap gap-2">
                <button
                  type="button"
                  disabled={!picked.length}
                  onClick={() => {
                    onRace(swims.slice(0, LANES), replace);
                    setNote(
                      [
                        swims.length > LANES ? `A race has ${LANES} lanes, so the first ${LANES} went in.` : "They're in the pool.",
                        oneEvent ? "" : "These are different events; pick one above for a fair race.",
                      ].filter(Boolean).join(" ")
                    );
                  }}
                  className="rounded-lg bg-green-700 px-4 py-2 text-sm font-bold text-white hover:bg-green-800 disabled:bg-slate-300"
                >
                  {`Put ${Math.min(LANES, picked.length)} in the pool`}
                </button>
                {oneSwimmer && oneEvent && manyDates && (
                  <button
                    type="button"
                    onClick={() => setNote(onPastSelf(swims) ? "Up to four best times are in the pool." : "It takes two best times to race the past.")}
                    className="rounded-lg border border-green-700 px-4 py-2 text-sm font-bold text-green-800 hover:bg-green-50"
                  >
                    Race past self
                  </button>
                )}
              </div>
              {note && <p role="status" className="mt-2 text-sm font-semibold text-slate-700">{note}</p>}
            </div>

            <div className="rounded-xl bg-slate-50 p-4">
              <h3 className="font-extrabold text-slate-900">Save them to a profile</h3>
              {family === "signed-out" ? (
                <p className="mt-2 text-sm text-slate-600">
                  <Link href="/signin?next=/upload" className="font-bold text-green-800 underline">Sign in</Link> to save times to a swimmer you manage.
                </p>
              ) : !family?.length ? (
                <p className="mt-2 text-sm text-slate-600">
                  {family ? <>First <Link href="/account" className="font-bold text-green-800 underline">add your swimmer</Link>.</> : "Checking…"}
                </p>
              ) : (
                <>
                  <div className="mt-2 flex flex-wrap items-end gap-2">
                    <label className="min-w-40 flex-1 text-sm font-semibold text-slate-700">
                      Swimmer you manage
                      <select value={saveTo} onChange={(e) => { setSaveTo(e.target.value ? Number(e.target.value) : ""); setSaved(null); }} className={field}>
                        <option value="">Choose</option>
                        {family.map((s) => (
                          <option key={s.id} value={s.id}>{safeDisplayName(s.firstName, s.lastName)}</option>
                        ))}
                      </select>
                    </label>
                    <button type="button" disabled={saving || !ready.length} onClick={() => void save()} className="rounded-lg bg-slate-900 px-4 py-2 text-sm font-bold text-white hover:bg-slate-800 disabled:bg-slate-300">
                      {saving ? "Saving…" : `Save ${ready.length}`}
                    </button>
                  </div>
                  {target && theirs.length < picked.length && (
                    <p className="mt-2 text-sm text-slate-600">{picked.length - theirs.length} with other names won&apos;t be saved here.</p>
                  )}
                  {target && ready.length < theirs.length && (
                    <p className="mt-2 text-sm font-semibold text-amber-800">{theirs.length - ready.length} still need a meet and a date. Fill those in above.</p>
                  )}
                </>
              )}
              {saved && (
                <div role="status" className={`mt-2 text-sm font-semibold ${saved.ok ? "text-green-800" : "text-red-700"}`}>
                  {saved.text}{" "}
                  {saved.recaps.slice(0, 3).map((r) => (
                    <Link key={r.href} href={r.href} className="mr-2 underline">{r.meetName}</Link>
                  ))}
                </div>
              )}
            </div>
          </div>
        </>
      )}
    </section>
  );
}
