import type { Metadata } from "next";
import Link from "next/link";
import { cookies } from "next/headers";
import { favoriteIds, hiddenSwimmers } from "@/lib/auth/profiles";
import { getViewer, inScope, swimmerScope, type Viewer } from "@/lib/auth/viewer";
import { loadAllSwimmerMeets } from "@/lib/recap/data";
import { meetDates } from "@/lib/recap/recap";

export const dynamic = "force-dynamic";

export const metadata: Metadata = {
  title: "Meet Recaps | LaneReel",
  description: "Every meet, swim by swim: new best times, seconds dropped, and a highlight reel to share.",
  robots: { index: false, follow: false },
};

/** Swimmers you manage first, then your favorites. */
async function myRecaps(viewer: Viewer) {
  const scope = await swimmerScope(viewer);
  const managed = await loadAllSwimmerMeets(scope);
  if (scope === "all" || !viewer.user) return managed;
  const [followed, hidden] = await Promise.all([favoriteIds(viewer.user.id), hiddenSwimmers()]);
  const others = (followed ?? []).filter((id) => !inScope(scope, id) && !hidden.has(id));
  return [...managed, ...(await loadAllSwimmerMeets(others))];
}

export default async function RecapIndex() {
  const viewer = await getViewer(await cookies());
  const signedIn = viewer.user != null || viewer.legacyAll;
  const swimmers = signedIn ? await myRecaps(viewer) : [];
  return (
    <main className="min-h-screen bg-slate-950 text-slate-100">
      <section className="mx-auto max-w-5xl px-4 pb-6 pt-12">
        <p className="text-sm font-bold uppercase tracking-[0.3em] text-emerald-300">Meet recaps</p>
        <h1 className="mt-2 text-4xl font-black tracking-tight sm:text-5xl">Every meet, swim by swim</h1>
        <p className="mt-3 max-w-2xl text-slate-300">
          Pick a meet to see the new best times, how much time came off, and a highlight reel where each swim
          races the old best.
        </p>
      </section>
      {!signedIn ? (
        <div className="mx-auto max-w-5xl px-4 pb-16">
          <div className="rounded-3xl border border-slate-800 bg-slate-900/60 p-6">
            <p className="text-lg font-bold">Sign in to see recaps.</p>
            <p className="mt-1 text-slate-300">
              See the meets of swimmers you follow or manage. A recap someone shared with you opens from its link.
            </p>
            <Link
              href="/signin?next=/recap"
              className="mt-4 inline-block rounded-full bg-emerald-400 px-5 py-2.5 font-black text-emerald-950 hover:bg-emerald-300"
            >
              Sign in
            </Link>
          </div>
        </div>
      ) : swimmers.length === 0 ? (
        <p className="mx-auto max-w-5xl px-4 pb-16 text-slate-400">
          No meets yet. <Link href="/account" className="font-bold text-emerald-300 underline">Find a swimmer</Link> to follow.
        </p>
      ) : (
        <div className="mx-auto max-w-5xl space-y-10 px-4 pb-16">
          {swimmers.map(({ swimmer, displayName, meets }) => (
            <section key={swimmer.id} aria-labelledby={`swimmer-${swimmer.id}`}>
              <h2 id={`swimmer-${swimmer.id}`} className="mb-4 text-2xl font-extrabold">
                <Link href={`/swimmers/${swimmer.id}`} className="hover:text-emerald-200">{displayName}</Link>
              </h2>
              <ul className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
                {meets.map((meet) => (
                  <li key={meet.slug}>
                    <Link
                      href={`/recap/${swimmer.id}/${meet.slug}`}
                      className="group flex h-full flex-col rounded-2xl border border-slate-800 bg-slate-900/70 p-4 transition hover:border-emerald-400/60 hover:bg-slate-900"
                    >
                      <span className="text-xs font-semibold uppercase tracking-wider text-slate-400">
                        {meetDates(meet.startDate, meet.endDate)}
                      </span>
                      <span className="mt-1 line-clamp-2 font-bold text-slate-50 group-hover:text-emerald-200">
                        {meet.meetName}
                      </span>
                      <span className="mt-auto flex flex-wrap gap-2 pt-3 text-xs font-bold">
                        <span className="rounded-full bg-slate-800 px-2.5 py-1 text-slate-300">
                          {meet.swims.length} {meet.swims.length === 1 ? "swim" : "swims"}
                        </span>
                        {meet.bests > 0 && (
                          <span className="rounded-full bg-emerald-500 px-2.5 py-1 text-emerald-950">
                            {meet.bests} new {meet.bests === 1 ? "best" : "bests"} · -{meet.totalDrop.toFixed(2)}s
                          </span>
                        )}
                      </span>
                    </Link>
                  </li>
                ))}
              </ul>
            </section>
          ))}
        </div>
      )}
    </main>
  );
}
