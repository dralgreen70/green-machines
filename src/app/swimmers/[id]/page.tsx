import type { Metadata } from "next";
import Link from "next/link";
import { cookies } from "next/headers";
import ProfileView from "@/components/recap/ProfileView";
import { getViewer, inScope, swimmerScope } from "@/lib/auth/viewer";
import { loadSwimmerMeets } from "@/lib/recap/data";
import { meetDates } from "@/lib/recap/recap";
import { progressFor } from "@/lib/recap/profile";

export const dynamic = "force-dynamic";

// No name here: the title is sent before anyone has signed in.
export const metadata: Metadata = {
  title: "Swimmer profile | LaneReel",
  robots: { index: false, follow: false },
};

/** A swimmer's bests, progress and meets. Only their family can open it. */
export default async function SwimmerProfile({ params }: { params: Promise<{ id: string }> }) {
  const id = Number((await params).id);
  const viewer = await getViewer(await cookies());
  const allowed = Number.isInteger(id) && id > 0 && inScope(await swimmerScope(viewer), id);
  const found = allowed ? await loadSwimmerMeets(id) : null;

  return (
    <main className="min-h-[70vh] bg-slate-950 text-slate-100">
      <div className="mx-auto max-w-5xl px-4 py-12">
        {!found ? (
          // The same answer whether or not the swimmer exists.
          <div className="rounded-3xl border border-slate-800 bg-slate-900/60 p-6">
            <h1 className="text-2xl font-extrabold">Profiles are private to each family.</h1>
            <p className="mt-1 text-slate-300">
              {viewer.user ? "This swimmer isn't in your family yet." : "Sign in to see your own swimmers."}
            </p>
            <Link
              href={viewer.user ? "/account" : `/signin?next=${encodeURIComponent(`/swimmers/${Number.isInteger(id) ? id : ""}`)}`}
              className="mt-4 inline-block rounded-full bg-emerald-400 px-5 py-2.5 font-black text-emerald-950 hover:bg-emerald-300"
            >
              {viewer.user ? "Go to my swimmers" : "Sign in"}
            </Link>
          </div>
        ) : (
          <>
            <Link href="/account" className="text-sm font-semibold text-emerald-300 hover:text-emerald-200">My swimmers</Link>
            <h1 className="mt-2 text-4xl font-black tracking-tight sm:text-5xl">{found.displayName}</h1>
            {found.meets.length === 0 ? (
              <p className="mt-4 text-slate-300">
                No swims yet. <Link href="/upload" className="font-bold text-emerald-300 underline">Add a meet</Link> to start the graphs.
              </p>
            ) : (
              <>
                <ProfileView events={progressFor(found.swimmer, found.meets)} />
                <h2 className="mt-12 text-2xl font-extrabold">Meets</h2>
                <ul className="mt-4 grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
                  {found.meets.map((meet) => (
                    <li key={meet.slug}>
                      <Link
                        href={`/recap/${found.swimmer.id}/${meet.slug}`}
                        className="block h-full rounded-2xl border border-slate-800 bg-slate-900/70 p-4 hover:border-emerald-400/60"
                      >
                        <span className="text-sm text-slate-400">{meetDates(meet.startDate, meet.endDate)}</span>
                        <span className="mt-1 block font-bold">{meet.meetName}</span>
                        <span className="mt-1 block text-sm text-slate-300">
                          {meet.swims.length} {meet.swims.length === 1 ? "swim" : "swims"}
                          {meet.bests > 0 ? `, ${meet.bests} new ${meet.bests === 1 ? "best" : "bests"}` : ""}
                        </span>
                      </Link>
                    </li>
                  ))}
                </ul>
              </>
            )}
          </>
        )}
      </div>
    </main>
  );
}
