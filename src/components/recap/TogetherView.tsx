"use client";

import Link from "next/link";
import { useMemo, useState } from "react";
import { exportReel } from "@/lib/race/exportVideo";
import { safeDisplayName } from "@/lib/race/privacy";
import { drawReelFrame, prepareTeamReel, renderReelSoundtrack, swimBadge } from "@/lib/race/render/reel";
import { eventInfo, meetDates, reelSwims, type RecapSwimmer } from "@/lib/recap/recap";
import type { SharedMeet } from "@/lib/recap/together";
import { formatTime } from "@/lib/utils";
import ClipPlayer, { downloadBlob, type Clip } from "./ClipPlayer";

/** Keeps the video under about two and a half minutes. */
const MAX_IN_REEL = 4;

export default function TogetherView({ meet }: { meet: SharedMeet<RecapSwimmer> }) {
  const everyone = meet.entries;
  const [ids, setIds] = useState<number[]>(() => everyone.slice(0, MAX_IN_REEL).map((e) => e.swimmer.id));
  const [progress, setProgress] = useState<number | null>(null);
  const [message, setMessage] = useState("");

  const reel = useMemo(
    () =>
      prepareTeamReel(
        meet,
        everyone.filter((e) => ids.includes(e.swimmer.id)).map((e) => ({ swimmer: e.swimmer, swims: reelSwims(e.meet, e.meet.swims.length), chosen: reelSwims(e.meet, 1) }))
      ),
    [meet, everyone, ids]
  );
  const clip = useMemo<Clip>(
    () => ({
      key: `together-${ids.join("-")}`,
      title: "Meet day reel",
      total: reel.total,
      posterTime: 2.4,
      draw: (ctx, width, height, videoTime) => drawReelFrame(ctx, reel, { width, height, videoTime, live: true }),
      soundtrack: () => renderReelSoundtrack(reel),
    }),
    [reel, ids]
  );

  const download = async () => {
    setProgress(0);
    setMessage("");
    try {
      const result = await exportReel(reel, setProgress, `${meet.slug}-together`);
      downloadBlob(result.blob, result.filename);
      setMessage([result.message, result.notice].filter(Boolean).join(" "));
    } catch (error) {
      console.error(error);
      setMessage("That video didn't finish. Try again, or use Chrome, Edge, or Safari.");
    } finally {
      setProgress(null);
    }
  };

  const toggle = (id: number) => setIds((now) => (now.includes(id) ? (now.length > 1 ? now.filter((i) => i !== id) : now) : now.length < MAX_IN_REEL ? [...now, id] : now));

  return (
    <main className="min-h-screen bg-slate-950 text-slate-100">
      <div className="mx-auto max-w-6xl px-4 pb-16 pt-8">
        <Link href="/recap" className="text-sm font-semibold text-emerald-300 hover:text-emerald-200">← All recaps</Link>
        <h1 className="mt-4 text-4xl font-black tracking-tight sm:text-5xl">{meet.meetName}</h1>
        <p className="mt-2 text-slate-300">{meetDates(meet.startDate, meet.endDate)}, {everyone.length} swimmers you manage or follow</p>

        <div className="mt-8 grid gap-8 lg:grid-cols-[auto_1fr]">
          <div className="flex flex-col items-center gap-4 lg:sticky lg:top-20 lg:self-start">
            <ClipPlayer clip={clip} />
            {everyone.length > 2 && (
              <fieldset className="w-[300px] sm:w-[340px]" disabled={progress != null}>
                <legend className="text-sm font-bold">In the reel (up to {MAX_IN_REEL})</legend>
                <div className="mt-2 flex flex-wrap gap-x-4 gap-y-2 text-sm">
                  {everyone.map(({ swimmer }) => (
                    <label key={swimmer.id} className="flex items-center gap-2">
                      <input
                        type="checkbox"
                        checked={ids.includes(swimmer.id)}
                        disabled={!ids.includes(swimmer.id) && ids.length >= MAX_IN_REEL}
                        onChange={() => toggle(swimmer.id)}
                        className="h-4 w-4 accent-emerald-400"
                      />
                      {safeDisplayName(swimmer.firstName, swimmer.lastName)}
                    </label>
                  ))}
                </div>
              </fieldset>
            )}
            <button
              type="button"
              onClick={() => void download()}
              disabled={progress != null}
              className="w-[300px] rounded-full bg-emerald-400 px-5 py-3 font-black text-emerald-950 hover:bg-emerald-300 disabled:opacity-60 sm:w-[340px]"
            >
              {progress != null ? `Making the reel… ${Math.round(progress * 100)}%` : "Download the reel"}
            </button>
            <p role="status" className="w-[300px] text-center text-xs text-slate-400 sm:w-[340px]">
              {message || "Each swimmer's biggest swim of the meet. Before posting it, check with the families of anyone who isn't yours."}
            </p>
          </div>

          <div className="space-y-8">
            {everyone.map(({ swimmer, meet: own }) => (
              <section key={swimmer.id}>
                <div className="flex flex-wrap items-baseline justify-between gap-3">
                  <h2 className="text-2xl font-extrabold">{safeDisplayName(swimmer.firstName, swimmer.lastName)}</h2>
                  <p className="text-sm text-slate-300">
                    {own.swims.length} {own.swims.length === 1 ? "swim" : "swims"}
                    {own.bests > 0 && `, ${own.bests} new ${own.bests === 1 ? "best" : "bests"}, ${own.totalDrop.toFixed(2)}s dropped`}
                  </p>
                </div>
                <ul className="mt-2 divide-y divide-slate-800">
                  {own.swims.map((swim) => {
                    const badge = swimBadge(swim);
                    return (
                      <li key={swim.time.id} className="grid grid-cols-[1fr_auto_6rem] items-center gap-3 py-2">
                        <span className="font-semibold">{eventInfo(swim.time).title}</span>
                        <span className="font-bold tabular-nums">{formatTime(swim.time.timeInSeconds)}</span>
                        <span className={`text-right text-sm tabular-nums ${badge.tone === "best" ? "font-bold text-emerald-300" : "text-slate-400"}`}>
                          {badge.tone === "first" ? "First swim" : badge.text}
                        </span>
                      </li>
                    );
                  })}
                </ul>
                <Link href={`/recap/${swimmer.id}/${own.slug}`} className="mt-2 inline-block text-sm font-bold text-emerald-300 underline">Full recap and videos</Link>
              </section>
            ))}
          </div>
        </div>
      </div>
    </main>
  );
}
