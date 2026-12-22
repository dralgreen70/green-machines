import type { Metadata } from "next";
import { cookies } from "next/headers";
import InviteLanding from "@/components/account/InviteLanding";
import { getViewer, swimmerScope } from "@/lib/auth/viewer";

export const dynamic = "force-dynamic";

const title = "Join LaneReel";
const description = "Track your best swim times, see your progress, and race your old self in 3D.";

export const metadata: Metadata = { title, description, openGraph: { title, description } };

/** The invite anyone can send to anyone. */
export default async function InvitePage() {
  const viewer = await getViewer(await cookies());
  const scope = await swimmerScope(viewer);
  return (
    <main className="min-h-[70vh] bg-slate-950 text-slate-100">
      <div className="mx-auto max-w-md px-4 py-14">
        <InviteLanding
          swimmer={null}
          path="/invite"
          signedIn={viewer.user != null}
          hasSwimmers={scope === "all" || scope.length > 0}
        />
      </div>
    </main>
  );
}
