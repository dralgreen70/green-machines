import Link from "next/link";
import type { Metadata } from "next";
import HeroReel from "@/components/home/HeroReel";

export const metadata: Metadata = {
  title: "LaneReel | Every swim, replayed",
  description:
    "Turn your swimmer's meet times into broadcast-style race replays. Race their last best, see every drop, and share a reel with the family.",
};

const FEATURES = [
  {
    icon: "👻",
    title: "Ghost Race",
    body: "Your swimmer races a ghost of their last best, stroke for stroke, split by split. Watch exactly where the time came from.",
  },
  {
    icon: "📺",
    title: "Broadcast replays",
    body: "Every swim plays like it's on TV: the dive, the walls, the clock, the touch. Save a 9:16 video for the family group chat.",
  },
  {
    icon: "⚡",
    title: "Meet recaps in a minute",
    body: "Screenshot Meet Mobile or drop in the results file. New bests, time dropped, splits and a highlight reel, all built for you.",
  },
];

const STEPS = [
  {
    title: "Add a meet",
    body: "Screenshots from Meet Mobile or the results file the meet sends out. You check every swim before it's saved.",
  },
  {
    title: "Get the recap",
    body: "Best times, drops and splits, with a replay of each swim racing the old best.",
  },
  {
    title: "Share the reel",
    body: "Download the vertical highlight video or send a link to grandma. No app to install.",
  },
];

const PROMISES = [
  "Shared pages show first name and last initial only.",
  "The demo races use made-up swimmers, never real kids.",
  "Results files are read on your device; only your swimmer's swims are sent.",
  "Nothing is imported until you check it.",
];

export default function Home() {
  return (
    <main className="bg-slate-950 text-slate-100">
      {/* Hero */}
      <section className="relative overflow-hidden">
        <div
          className="pointer-events-none absolute inset-0 opacity-60"
          style={{
            background:
              "radial-gradient(60rem 30rem at 85% 10%, rgba(34,197,94,0.22), transparent 60%), radial-gradient(40rem 30rem at 0% 100%, rgba(14,165,233,0.18), transparent 60%)",
          }}
          aria-hidden
        />
        <div className="relative mx-auto grid max-w-6xl items-center gap-10 px-4 pb-16 pt-10 md:grid-cols-[1.15fr_0.85fr] md:pb-24 md:pt-16">
          <div>
            <p className="text-sm font-bold uppercase tracking-[0.3em] text-emerald-300">Swim meet replays</p>
            <h1 className="mt-3 text-5xl font-black leading-[1.02] tracking-tight sm:text-6xl lg:text-7xl">
              Every swim,
              <br />
              <span className="text-emerald-400">replayed.</span>
            </h1>
            <p className="mt-5 max-w-xl text-lg text-slate-300 sm:text-xl">
              LaneReel turns your swimmer&apos;s meet times into broadcast-style race replays. Race their last best,
              see every drop, and share the reel with the family.
            </p>
            <div className="mt-8 flex flex-col gap-3 sm:flex-row">
              <Link
                href="/upload"
                className="rounded-full bg-emerald-400 px-7 py-3.5 text-center text-lg font-black text-emerald-950 shadow-lg shadow-emerald-500/20 hover:bg-emerald-300"
              >
                Add a meet
              </Link>
              <Link
                href="/race"
                className="rounded-full border border-slate-600 px-7 py-3.5 text-center text-lg font-bold text-white hover:border-slate-400"
              >
                Build a race
              </Link>
            </div>
            <p className="mt-4 text-sm text-slate-400">Works from a Meet Mobile screenshot. Nothing to install.</p>
          </div>

          <figure className="mx-auto w-full max-w-[19rem] md:max-w-[21rem]">
            <div className="rounded-[2rem] border border-slate-700 bg-slate-900 p-2 shadow-2xl shadow-emerald-500/10">
              <HeroReel />
            </div>
            <figcaption className="mt-3 text-center text-xs text-slate-400">
              Made-up swimmers in a 0.03 second finish · drawn live, not a video
            </figcaption>
          </figure>
        </div>
      </section>

      {/* Features */}
      <section className="border-t border-slate-800 bg-slate-900/40">
        <div className="mx-auto grid max-w-6xl gap-5 px-4 py-14 md:grid-cols-3">
          {FEATURES.map((f) => (
            <div key={f.title} className="rounded-3xl border border-slate-800 bg-slate-950/70 p-6">
              <div className="text-3xl" aria-hidden>
                {f.icon}
              </div>
              <h2 className="mt-3 text-xl font-extrabold">{f.title}</h2>
              <p className="mt-2 text-slate-300">{f.body}</p>
            </div>
          ))}
        </div>
      </section>

      {/* How it works */}
      <section className="mx-auto max-w-6xl px-4 py-16">
        <p className="text-sm font-bold uppercase tracking-[0.3em] text-emerald-300">How it works</p>
        <h2 className="mt-2 text-3xl font-black tracking-tight sm:text-4xl">From the meet to the group chat</h2>
        <ol className="mt-8 grid gap-5 md:grid-cols-3">
          {STEPS.map((s, i) => (
            <li key={s.title} className="relative rounded-3xl border border-slate-800 p-6">
              <span className="flex h-10 w-10 items-center justify-center rounded-full bg-emerald-400 text-lg font-black text-emerald-950">
                {i + 1}
              </span>
              <h3 className="mt-4 text-xl font-extrabold">{s.title}</h3>
              <p className="mt-2 text-slate-300">{s.body}</p>
            </li>
          ))}
        </ol>
      </section>

      {/* Privacy */}
      <section className="mx-auto max-w-6xl px-4 pb-16">
        <div className="grid gap-8 rounded-3xl border border-slate-800 bg-gradient-to-br from-slate-900 to-emerald-950/40 p-6 sm:p-10 md:grid-cols-2">
          <div>
            <p className="text-sm font-bold uppercase tracking-[0.3em] text-emerald-300">Made by a swim parent</p>
            <h2 className="mt-2 text-3xl font-black tracking-tight">Your kid, your call.</h2>
            <p className="mt-3 text-slate-300">
              LaneReel started as one family&apos;s way to relive meets. It&apos;s built around kids, so privacy
              isn&apos;t an afterthought.
            </p>
          </div>
          <ul className="space-y-3">
            {PROMISES.map((p) => (
              <li key={p} className="flex gap-3">
                <span className="mt-0.5 text-emerald-400" aria-hidden>
                  ✓
                </span>
                <span className="text-slate-200">{p}</span>
              </li>
            ))}
          </ul>
        </div>
      </section>

      {/* Closing call to action */}
      <section className="border-t border-slate-800">
        <div className="mx-auto flex max-w-6xl flex-col items-center px-4 py-16 text-center">
          <h2 className="text-3xl font-black tracking-tight sm:text-4xl">Relive this weekend&apos;s meet.</h2>
          <p className="mt-3 max-w-xl text-slate-300">Grab a screenshot from Meet Mobile and see it replayed in a minute.</p>
          <div className="mt-7 flex flex-col gap-3 sm:flex-row">
            <Link
              href="/upload"
              className="rounded-full bg-emerald-400 px-7 py-3.5 text-lg font-black text-emerald-950 hover:bg-emerald-300"
            >
              Add a meet
            </Link>
            <Link
              href="/recap"
              className="rounded-full border border-slate-600 px-7 py-3.5 text-lg font-bold text-white hover:border-slate-400"
            >
              See meet recaps
            </Link>
          </div>
        </div>
      </section>
    </main>
  );
}
