import Link from "next/link";
import type { Metadata } from "next";
import HeroReel from "@/components/home/HeroReel";

export const metadata: Metadata = {
  title: "LaneReel | The races a camera can't film",
  description:
    "Turn swim times into 3D races that never happened: your swimmer against last season, a friend two states away, or the next cut. Free to try, no account.",
};

/** Each mode opens a ready-made race, no account needed. `lanes` draws the little picture: name, how far along, color. */
const MODES: Array<{ title: string; body: string; href: string; action: string; lanes: Array<[string, number, string]>; line?: number }> = [
  {
    title: "Race your past self",
    body: "See a season of progress in one race, every best time side by side.",
    href: "/race?demo=past-self",
    action: "Watch two years of progress",
    lanes: [["Oct 2024", 52, "#64748b"], ["Nov 2025", 66, "#38bdf8"], ["Today", 82, "#34d399"]],
  },
  {
    title: "Race anyone, anywhere",
    body: "Siblings, friends and old teammates, from different heats, meets and states, in one pool.",
    href: "/race?demo=together",
    action: "Watch three meets race",
    lanes: [["Ohio", 74, "#06b6d4"], ["Texas", 82, "#8b5cf6"], ["Oregon", 78, "#f97316"]],
  },
  {
    title: "Chase your next cut",
    body: "A gold line swims the standard. See exactly how close it is, and where the time is hiding.",
    href: "/race?demo=next-cut",
    action: "Watch a 0.42 second chase",
    lanes: [["1:01.31", 74, "#34d399"]],
    line: 82,
  },
];

const STEPS = [
  {
    title: "Add some times",
    body: "Screenshots from Meet Mobile, the results file from the meet, or just type them in. You check every swim before it's saved.",
  },
  {
    title: "Pick the race",
    body: "Last season, a sister, a cut. Every race plays like it's on TV, with splits, a clock and a photo finish.",
  },
  {
    title: "Share it",
    body: "Save a vertical video for the group chat, or send a link. No app to install.",
  },
];

const PROMISES = [
  "Shared pages show first name and last initial only.",
  "The demo races use made-up swimmers, never real kids.",
  "Results files are read on your device; only your swimmer's swims are sent.",
  "Nothing is imported until you check it.",
];

/** Lanes seen from above, with where each swimmer has got to. Decoration only. */
function Lanes({ lanes, line }: { lanes: Array<[string, number, string]>; line?: number }) {
  return (
    <div className="relative flex h-28 flex-col justify-evenly overflow-hidden rounded-2xl bg-gradient-to-b from-sky-900 to-sky-950 px-3" aria-hidden>
      {lanes.map(([name, at, color]) => (
        <div key={name} className="relative h-6">
          <span className="absolute left-0 top-1/2 h-1.5 -translate-y-1/2 rounded-full opacity-50" style={{ width: `${at}%`, background: `linear-gradient(90deg, transparent, ${color})` }} />
          <span className="absolute top-1/2 h-3.5 w-3.5 -translate-y-1/2 rounded-full" style={{ left: `${at}%`, background: color }} />
          <span className="absolute left-0 top-1/2 -translate-y-1/2 text-xs font-bold text-white">{name}</span>
        </div>
      ))}
      {line != null && (
        <span className="absolute inset-y-0 w-1 bg-amber-300 shadow-[0_0_12px_2px_rgba(252,211,77,0.6)]" style={{ left: `calc(${line}% + 1rem)` }}>
          <span className="absolute right-2 top-2 whitespace-nowrap rounded-full bg-amber-300 px-2 text-xs font-black text-amber-950">A Cut</span>
        </span>
      )}
    </div>
  );
}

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
        <div className="relative mx-auto grid max-w-6xl items-center gap-x-10 gap-y-6 px-4 pb-12 pt-7 md:grid-cols-[1.15fr_0.85fr] md:gap-y-8 md:pb-20 md:pt-14">
          <div className="text-center md:self-end md:text-left">
            <h1 className="text-[2.6rem] font-black leading-[1.02] tracking-tight sm:text-6xl lg:text-7xl">
              The races a camera <span className="text-emerald-400">can&apos;t film.</span>
            </h1>
            <p className="mx-auto mt-3 max-w-xl text-base text-slate-300 sm:mt-5 sm:text-xl md:mx-0">
              LaneReel turns swim times into 3D races that never happened: against last season, a friend two states
              away, or the next cut.
            </p>
          </div>

          <figure className="mx-auto w-full max-w-[16.5rem] md:row-span-2 md:max-w-[21rem]">
            <div className="rounded-[2rem] border border-slate-700 bg-slate-900 p-2 shadow-2xl shadow-emerald-500/10">
              <HeroReel />
            </div>
            <figcaption className="mt-3 text-center text-xs text-slate-400">
              Made-up swimmers, chasing a pool record · drawn live, not a video
            </figcaption>
          </figure>

          <div className="text-center md:self-start md:text-left">
            <div className="flex flex-col gap-3 sm:flex-row sm:justify-center md:justify-start">
              <Link
                href="/race"
                className="rounded-full bg-emerald-400 px-7 py-3.5 text-center text-lg font-black text-emerald-950 shadow-lg shadow-emerald-500/20 hover:bg-emerald-300"
              >
                Play this race in 3D
              </Link>
              <Link
                href="/upload"
                className="rounded-full border border-slate-600 px-7 py-3.5 text-center text-lg font-bold text-white hover:border-slate-400"
              >
                Add a meet
              </Link>
            </div>
            <p className="mt-4 text-sm text-slate-400">Free to try. No account, nothing to install.</p>
          </div>
        </div>
      </section>

      {/* The three races */}
      <section className="border-t border-slate-800 bg-slate-900/40">
        <div className="mx-auto max-w-6xl px-4 py-12 md:py-16">
          <h2 className="text-3xl font-black tracking-tight sm:text-4xl">Three races you&apos;ve never seen</h2>
          <p className="mt-2 text-slate-300">One tap starts each one, with made-up swimmers.</p>
          <div className="mt-7 grid gap-4 md:grid-cols-3">
            {MODES.map((m) => (
              <Link
                key={m.href}
                href={m.href}
                className="group flex flex-col rounded-3xl border border-slate-800 bg-slate-950/70 p-5 transition-colors hover:border-emerald-400/60"
              >
                <Lanes lanes={m.lanes} line={m.line} />
                <h3 className="mt-4 text-xl font-extrabold">{m.title}</h3>
                <p className="mt-1.5 flex-1 text-slate-300">{m.body}</p>
                <span className="mt-4 font-black text-emerald-300 group-hover:text-emerald-200">{m.action} →</span>
              </Link>
            ))}
          </div>
        </div>
      </section>

      {/* How it works */}
      <section className="mx-auto max-w-6xl px-4 py-16">
        <p className="text-sm font-bold uppercase tracking-[0.3em] text-emerald-300">How it works</p>
        <h2 className="mt-2 text-3xl font-black tracking-tight sm:text-4xl">From a time sheet to the group chat</h2>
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
          <h2 className="text-3xl font-black tracking-tight sm:text-4xl">Which race do you want to see?</h2>
          <p className="mt-3 max-w-xl text-slate-300">Start with a screenshot from Meet Mobile, or type in two times.</p>
          <div className="mt-7 flex flex-col gap-3 sm:flex-row">
            <Link
              href="/upload"
              className="rounded-full bg-emerald-400 px-7 py-3.5 text-lg font-black text-emerald-950 hover:bg-emerald-300"
            >
              Add a meet
            </Link>
            <Link
              href="/race"
              className="rounded-full border border-slate-600 px-7 py-3.5 text-lg font-bold text-white hover:border-slate-400"
            >
              Build a race
            </Link>
          </div>
        </div>
      </section>
    </main>
  );
}
