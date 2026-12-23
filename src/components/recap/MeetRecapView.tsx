"use client";

import Link from "next/link";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import ClipPlayer, { downloadBlob, type Clip } from "./ClipPlayer";
import { formatTime } from "@/lib/utils";
import { renderSoundtrack } from "@/lib/race/render/audio";
import { drawBroadcastFrame, prepareBroadcast } from "@/lib/race/render/broadcast";
import { shareOrigin } from "@/lib/site";
import { drawReelFrame, prepareReel, renderReelSoundtrack, swimBadge } from "@/lib/race/render/reel";
import { exportReel, exportRecapSwim } from "@/lib/race/exportVideo";
import {
  eventInfo,
  meetDates,
  raceModelFor,
  reelSwims,
  slugify,
  type MeetRecap,
  type RecapSwim,
  type RecapSwimmer,
} from "@/lib/recap/recap";

import SplitBreakdown from "./SplitBreakdown";

interface OtherMeet {
  slug: string;
  meetName: string;
  startDate: string;
  bests: number;
}

/** The swim it's measured from was this season, because the event was new. */
const seasonStart = (date: string, start: string) => date.slice(0, 10) >= start;

function badgeClass(tone: "best" | "first" | "plain"): string {
  if (tone === "best") return "bg-emerald-500 text-emerald-950";
  if (tone === "first") return "bg-sky-500/20 text-sky-200";
  return "bg-slate-700/60 text-slate-300";
}

export default function MeetRecapView({
  swimmer,
  displayName,
  meet,
  otherMeets,
  season,
}: {
  swimmer: RecapSwimmer;
  displayName: string;
  meet: MeetRecap;
  otherMeets: OtherMeet[];
  /** Set when `meet` is a whole season. */
  season?: { meets: number; swims: number; cuts: Array<{ title: string; level: string }>; seasons: Array<{ href: string; name: string }> };
}) {
  // Cuts hint at an age group, so they only go in the video if the family asks.
  const [showCuts, setShowCuts] = useState(false);
  const cutCount = season?.cuts.length ?? 0;
  const reelPicks = useMemo(() => reelSwims(meet, 3), [meet]);
  const seasonMeets = season?.meets;
  const reel = useMemo(
    () =>
      prepareReel(
        swimmer,
        meet,
        reelPicks,
        undefined,
        seasonMeets
          ? {
              kicker: "SEASON RECAP",
              whole: "THE WHOLE SEASON",
              dates: `${seasonMeets} ${seasonMeets === 1 ? "meet" : "meets"}`,
              extra: showCuts && cutCount ? `${cutCount} new ${cutCount === 1 ? "cut" : "cuts"}` : "",
            }
          : {}
      ),
    [swimmer, meet, reelPicks, seasonMeets, showCuts, cutCount]
  );
  const reelClip = useMemo<Clip>(() => {
    return {
      key: "reel",
      title: "Highlight reel",
      total: reel.total,
      posterTime: 2.4,
      draw: (ctx, width, height, videoTime) => drawReelFrame(ctx, reel, { width, height, videoTime, live: true }),
      soundtrack: () => renderReelSoundtrack(reel),
    };
  }, [reel]);

  const swimClip = useCallback(
    (swim: RecapSwim): Clip => {
      const b = prepareBroadcast(raceModelFor(swimmer, swim), 1);
      return {
        key: `swim-${swim.time.id}`,
        title: eventInfo(swim.time).title,
        total: b.timeline.total,
        posterTime: b.timeline.raceEndsAt + 2.4,
        draw: (ctx, width, height, videoTime) => drawBroadcastFrame(ctx, b, { width, height, videoTime, live: true }),
        soundtrack: () => renderSoundtrack(b),
      };
    },
    [swimmer]
  );

  const [clip, setClip] = useState<Clip>(reelClip);
  useEffect(() => setClip(reelClip), [reelClip]);

  const [busy, setBusy] = useState<string | null>(null);
  const [progress, setProgress] = useState(0);
  const [message, setMessage] = useState("");
  const [notice, setNotice] = useState("");
  const [copied, setCopied] = useState(false);
  const playerRef = useRef<HTMLDivElement>(null);

  const base = `${slugify(swimmer.firstName)}-${meet.slug}`;

  const runExport = async (key: string, job: (onProgress: (r: number) => void) => Promise<{ blob: Blob; filename: string; message: string; notice?: string }>) => {
    if (busy) return;
    setBusy(key);
    setProgress(0);
    setMessage("");
    setNotice("");
    try {
      const result = await job(setProgress);
      downloadBlob(result.blob, result.filename);
      setMessage(result.message);
      setNotice(result.notice ?? "");
    } catch (error) {
      console.error(error);
      setMessage("That video didn't finish. Try again, or use Chrome, Edge, or Safari.");
    } finally {
      setBusy(null);
    }
  };

  const downloadReel = () =>
    runExport("reel", (onProgress) => exportReel(reel, onProgress, `${base}-recap`));

  const downloadSwim = (swim: RecapSwim) =>
    runExport(`swim-${swim.time.id}`, (onProgress) =>
      exportRecapSwim(raceModelFor(swimmer, swim), onProgress, `${base}-${slugify(swim.time.eventName)}`)
    );

  const watch = (swim: RecapSwim) => {
    setClip(swimClip(swim));
    playerRef.current?.scrollIntoView({ behavior: "smooth", block: "start" });
  };

  const share = async () => {
    const url = `${shareOrigin(window.location.origin)}${window.location.pathname}`;
    const title = `${displayName} at ${meet.meetName}`;
    try {
      if (navigator.share) {
        await navigator.share({ title, url });
        return;
      }
      await navigator.clipboard.writeText(url);
      setCopied(true);
      setTimeout(() => setCopied(false), 2000);
    } catch {
      /* the person closed the share sheet */
    }
  };

  const tiles = [
    season
      ? { value: String(meet.swims.length), label: meet.swims.length === 1 ? "Event" : "Events", accent: false }
      : { value: String(meet.swims.length), label: meet.swims.length === 1 ? "Swim" : "Swims", accent: false },
    { value: String(meet.bests), label: season ? (meet.bests === 1 ? "Event improved" : "Events improved") : meet.bests === 1 ? "New best time" : "New best times", accent: meet.bests > 0 },
    {
      value: meet.totalDrop > 0 ? `-${meet.totalDrop.toFixed(2)}s` : "—",
      label: "Time dropped",
      accent: meet.totalDrop > 0,
    },
  ];

  return (
    <main className="min-h-screen bg-slate-950 text-slate-100">
      <div className="mx-auto max-w-6xl px-4 pb-16 pt-8">
        <Link href="/recap" className="text-sm font-semibold text-emerald-300 hover:text-emerald-200">
          ← All recaps
        </Link>
        <header className="mt-4 flex flex-col gap-4 sm:flex-row sm:items-end sm:justify-between">
          <div>
            <p className="text-sm font-bold uppercase tracking-[0.3em] text-emerald-300">{season ? "Season recap" : "Meet recap"}</p>
            <h1 className="mt-1 text-4xl font-black tracking-tight sm:text-5xl">{displayName}</h1>
            <p className="mt-2 text-lg font-semibold text-slate-200">{meet.meetName}</p>
            <p className="text-slate-400">
              {season
                ? `${season.meets} ${season.meets === 1 ? "meet" : "meets"}, ${season.swims} ${season.swims === 1 ? "swim" : "swims"}`
                : meetDates(meet.startDate, meet.endDate)}
            </p>
          </div>
          <button
            type="button"
            onClick={share}
            className="self-start rounded-full border border-slate-700 px-4 py-2 text-sm font-bold text-slate-100 hover:border-emerald-400 sm:self-auto"
          >
            {copied ? "Link copied ✓" : "Share this recap"}
          </button>
        </header>

        <div className="mt-6 grid grid-cols-3 gap-2 sm:gap-3">
          {tiles.map((tile) => (
            <div
              key={tile.label}
              className={`rounded-2xl border p-4 ${tile.accent ? "border-emerald-500/40 bg-emerald-500/10" : "border-slate-800 bg-slate-900/70"}`}
            >
              <div className={`font-mono text-2xl font-black sm:text-4xl ${tile.accent ? "text-emerald-300" : "text-slate-50"}`}>
                {tile.value}
              </div>
              <div className="mt-1 text-[10px] font-bold uppercase tracking-wider text-slate-400 sm:text-xs">{tile.label}</div>
            </div>
          ))}
        </div>

        {season && season.cuts.length > 0 && (
          <section className="mt-6 rounded-2xl border border-slate-800 bg-slate-900/70 p-4">
            <h2 className="font-extrabold">{season.cuts.length} new {season.cuts.length === 1 ? "cut" : "cuts"} this season</h2>
            <ul className="mt-2 flex flex-wrap gap-2 text-sm font-semibold">
              {season.cuts.map((cut) => (
                <li key={cut.title} className="rounded-full bg-slate-800 px-3 py-1">{cut.level}: {cut.title}</li>
              ))}
            </ul>
            <label className="mt-3 flex items-start gap-2 text-sm text-slate-300">
              <input type="checkbox" checked={showCuts} onChange={(e) => setShowCuts(e.target.checked)} className="mt-0.5 h-4 w-4 accent-emerald-400" />
              Count them in the reel. Only people who manage {displayName} see this list.
            </label>
          </section>
        )}
        {season && season.seasons.length > 1 && (
          <nav aria-label="Seasons" className="mt-6 flex flex-wrap gap-2 text-sm font-bold">
            {season.seasons.map((s) => (
              <Link key={s.href} href={s.href} aria-current={s.name === meet.meetName ? "page" : undefined} className={`rounded-full px-3 py-1.5 ${s.name === meet.meetName ? "bg-slate-100 text-slate-950" : "border border-slate-700 text-slate-200 hover:border-slate-500"}`}>
                {s.name}
              </Link>
            ))}
          </nav>
        )}

        <div className="mt-8 grid gap-8 lg:grid-cols-[auto_1fr]">
          <div ref={playerRef} className="scroll-mt-20 lg:sticky lg:top-20 lg:self-start">
            <div className="mb-3 flex items-center justify-between gap-3">
              <h2 className="text-lg font-extrabold">{clip.title}</h2>
              {clip.key !== "reel" && (
                <button
                  type="button"
                  onClick={() => setClip(reelClip)}
                  className="text-sm font-semibold text-emerald-300 hover:text-emerald-200"
                >
                  Back to the reel
                </button>
              )}
            </div>
            <ClipPlayer clip={clip} />
            <div className="mt-4 flex flex-col items-center gap-2">
              <button
                type="button"
                onClick={downloadReel}
                disabled={busy != null}
                className="w-[300px] rounded-full bg-emerald-400 px-5 py-3 font-black text-emerald-950 shadow-lg hover:bg-emerald-300 disabled:opacity-60 sm:w-[340px]"
              >
                {busy === "reel" ? `Making the reel… ${Math.round(progress * 100)}%` : "Download the highlight reel"}
              </button>
              {notice && (
                <p role="status" className="w-[300px] rounded-xl bg-amber-300 px-3 py-2 text-center text-sm font-semibold text-amber-950 sm:w-[340px]">
                  {notice}
                </p>
              )}
              <p className="w-[300px] text-center text-xs text-slate-400 sm:w-[340px]">
                {message ||
                  `A 9:16 video with sound, made right in your browser. ${reelPicks.length} ${reelPicks.length === 1 ? "swim" : "swims"}, each racing the old best.`}
              </p>
            </div>
          </div>

          <section aria-labelledby="swims-heading">
            <h2 id="swims-heading" className="mb-3 text-lg font-extrabold">
              {season ? "Best of the season, by event" : "Every swim"}
            </h2>
            <ul className="space-y-3">
              {meet.swims.map((swim) => {
                const badge = swimBadge(swim);
                const key = `swim-${swim.time.id}`;
                const info = eventInfo(swim.time);
                return (
                  <li
                    key={swim.time.id}
                    className={`rounded-2xl border p-4 ${swim.isBest ? "border-emerald-500/40 bg-emerald-500/[0.07]" : "border-slate-800 bg-slate-900/70"} ${clip.key === key ? "ring-2 ring-emerald-400" : ""}`}
                  >
                    <div className="flex flex-wrap items-start justify-between gap-3">
                      <div>
                        <h3 className="font-extrabold text-slate-50">{info.title}</h3>
                        <p className="text-xs font-semibold text-slate-400">
                          {info.course}
                          {swim.previousBest
                            ? ` · ${season && seasonStart(swim.previousBest.date, meet.startDate) ? "First swim of the season" : "Old best"} ${formatTime(swim.previousBest.timeInSeconds)}`
                            : " · First time swimming it"}
                        </p>
                      </div>
                      <div className="flex items-center gap-2">
                        <span className="font-mono text-2xl font-black text-slate-50">
                          {formatTime(swim.time.timeInSeconds)}
                        </span>
                        {badge.text && (
                          <span className={`rounded-full px-2.5 py-1 text-xs font-black ${badgeClass(badge.tone)}`}>
                            {badge.tone === "best" ? `${badge.text}s best` : badge.text}
                          </span>
                        )}
                      </div>
                    </div>
                    {info.distance != null && (
                      <div className="mt-3 flex flex-wrap gap-2 text-sm font-bold">
                        <button
                          type="button"
                          onClick={() => watch(swim)}
                          className="rounded-full bg-slate-800 px-3 py-1.5 text-slate-100 hover:bg-slate-700"
                        >
                          ▶ Watch{swim.previousBest ? " vs old best" : ""}
                        </button>
                        <button
                          type="button"
                          onClick={() => downloadSwim(swim)}
                          disabled={busy != null}
                          className="rounded-full border border-slate-700 px-3 py-1.5 text-slate-200 hover:border-emerald-400 disabled:opacity-60"
                        >
                          {busy === key ? `Making… ${Math.round(progress * 100)}%` : "Download video"}
                        </button>
                      </div>
                    )}
                    {swim.time.splits.length > 0 && (info.distance ?? 0) >= 50 && (
                      <details className="mt-3">
                        <summary className="cursor-pointer text-sm font-bold text-emerald-300 underline">Where the time went</summary>
                        <div className="mt-3">
                          <SplitBreakdown swim={swim.time} against={swim.previousBest} event={info} />
                        </div>
                      </details>
                    )}
                  </li>
                );
              })}
            </ul>

            {otherMeets.length > 0 && (
              <div className="mt-10">
                <h2 className="mb-3 text-lg font-extrabold">{season ? "Meets this season" : `More from ${displayName}`}</h2>
                <ul className="grid gap-2 sm:grid-cols-2">
                  {otherMeets.map((m) => (
                    <li key={m.slug}>
                      <Link
                        href={`/recap/${swimmer.id}/${m.slug}`}
                        className="flex items-center justify-between gap-2 rounded-xl border border-slate-800 bg-slate-900/60 px-3 py-2 text-sm hover:border-emerald-400/60"
                      >
                        <span className="truncate font-semibold">{m.meetName}</span>
                        <span className="shrink-0 text-xs text-slate-400">
                          {m.startDate.slice(0, 7)}
                          {m.bests > 0 ? ` · ${m.bests}★` : ""}
                        </span>
                      </Link>
                    </li>
                  ))}
                </ul>
              </div>
            )}
          </section>
        </div>
      </div>
    </main>
  );
}
