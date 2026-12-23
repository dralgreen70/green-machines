import type { Metadata } from "next";
import Link from "next/link";
import { cookies } from "next/headers";
import { redirect } from "next/navigation";
import CutCheck from "@/components/recap/CutCheck";
import { cutGroup, cutProfiles } from "@/lib/auth/cuts";
import { canOpenProfile } from "@/lib/auth/profiles";
import { getViewer, inScope, swimmerScope } from "@/lib/auth/viewer";
import { loadSwimmerMeets } from "@/lib/recap/data";
import { progressFor } from "@/lib/recap/profile";
import { nextAgeUp } from "@/lib/standards/check";

export const dynamic = "force-dynamic";
export const metadata: Metadata = { title: "Cut Check | LaneReel", robots: { index: false, follow: false } };

/** Every event against the time standards. Same access as the profile; only the family's own settings fill in the age group. */
export default async function CutCheckPage({ params }: { params: Promise<{ id: string }> }) {
  const id = Number((await params).id);
  const viewer = await getViewer(await cookies());
  const found = Number.isInteger(id) && id > 0 && (await canOpenProfile(viewer, id)) ? await loadSwimmerMeets(id) : null;
  // The profile explains why it can't be opened.
  if (!found) redirect(`/swimmers/${Number.isInteger(id) ? id : 0}`);
  const mine = inScope(await swimmerScope(viewer), id);
  const profile = mine ? (await cutProfiles([id])).get(id) : undefined;
  return (
    <main className="min-h-[70vh] bg-slate-950 text-slate-100">
      <div className="mx-auto max-w-4xl px-4 py-12">
        <Link href={`/swimmers/${id}`} className="text-sm font-semibold text-emerald-300 hover:text-emerald-200">{found.displayName}</Link>
        <h1 className="mt-2 text-4xl font-black tracking-tight sm:text-5xl">Cut Check</h1>
        <p className="mt-2 text-slate-300">
          Every best time, the cut it makes, and what&apos;s next.
          {mine && !profile && (
            <> <Link href="/account" className="font-bold text-emerald-300 underline">Turn on time cuts</Link> to have the age group filled in and see what changes at the next birthday.</>
          )}
        </p>
        <CutCheck
          swimmer={found.swimmer}
          bests={progressFor(found.swimmer, found.meets).map((e) => e.best)}
          known={profile ? cutGroup(profile) : null}
          ageUp={profile ? nextAgeUp(profile) : null}
        />
      </div>
    </main>
  );
}
