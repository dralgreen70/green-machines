import { cache } from "react";
import type { Metadata } from "next";
import { cookies } from "next/headers";
import InviteLanding from "@/components/account/InviteLanding";
import { favoriteIds, hiddenSwimmers } from "@/lib/auth/profiles";
import { getViewer, inScope, swimmerScope } from "@/lib/auth/viewer";
import { prisma } from "@/lib/prisma";
import { safeDisplayName } from "@/lib/race/privacy";

export const dynamic = "force-dynamic";

/** The public name behind a friend link, or null when there's nobody to follow. */
const load = cache(async (raw: string): Promise<{ id: number; displayName: string } | null> => {
  const id = /^\d{1,9}$/.test(raw) ? Number(raw) : 0;
  if (!id || (await hiddenSwimmers()).has(id)) return null;
  const s = await prisma.swimmer.findUnique({ where: { id }, select: { firstName: true, lastName: true } });
  return s ? { id, displayName: safeDisplayName(s.firstName, s.lastName) } : null;
});

type Props = {
  params: Promise<{ id: string }>;
  /** ?for=family: just following, no swimmer profile of their own. */
  searchParams: Promise<{ for?: string | string[] }>;
};

/** Group chats show this title and description with the link. */
export async function generateMetadata({ params, searchParams }: Props): Promise<Metadata> {
  const found = await load((await params).id);
  const family = (await searchParams).for === "family";
  const title = found ? `${family ? "Follow" : "Join"} ${found.displayName} on LaneReel` : "LaneReel";
  const description = family
    ? "See their best times, every meet, and their races in 3D."
    : "Set up your own swimmer profile, track your best times, and race your old self in 3D.";
  return { title, description, openGraph: { title, description }, robots: { index: false, follow: false } };
}

export default async function FollowPage({ params, searchParams }: Props) {
  const family = (await searchParams).for === "family";
  const found = await load((await params).id);
  const viewer = await getViewer(await cookies());
  const [scope, followed] = await Promise.all([swimmerScope(viewer), viewer.user ? favoriteIds(viewer.user.id) : null]);
  return (
    <main className="min-h-[70vh] bg-slate-950 text-slate-100">
      <div className="mx-auto max-w-md px-4 py-14">
        {found ? (
          <InviteLanding
            swimmer={found}
            family={family}
            path={`/follow/${found.id}${family ? "?for=family" : ""}`}
            signedIn={viewer.user != null}
            following={followed?.includes(found.id) === true}
            manages={viewer.user != null && inScope(scope, found.id)}
            hasSwimmers={scope === "all" || scope.length > 0}
          />
        ) : (
          <>
            <h1 className="text-3xl font-black tracking-tight">This swimmer isn&apos;t available.</h1>
            <p className="mt-3 text-slate-300">The profile may be hidden, or the link may be incomplete.</p>
          </>
        )}
      </div>
    </main>
  );
}
