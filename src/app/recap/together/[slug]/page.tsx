import type { Metadata } from "next";
import { cookies } from "next/headers";
import { notFound, redirect } from "next/navigation";
import TogetherView from "@/components/recap/TogetherView";
import { getViewer } from "@/lib/auth/viewer";
import { myRecaps } from "@/lib/recap/mine";
import { sharedMeets } from "@/lib/recap/together";

export const dynamic = "force-dynamic";
// No meet or names here: the title is sent before anyone has signed in.
export const metadata: Metadata = { title: "Meet day | LaneReel", robots: { index: false, follow: false } };

/** One meet, everyone you manage or follow. Only your own list, so the address shows someone else nothing of yours. */
export default async function TogetherPage({ params }: { params: Promise<{ slug: string }> }) {
  const { slug } = await params;
  const viewer = await getViewer(await cookies());
  if (!viewer.user && !viewer.legacyAll) redirect(`/signin?next=${encodeURIComponent(`/recap/together/${slug}`)}`);
  const meet = sharedMeets(await myRecaps(viewer)).find((m) => m.slug === slug);
  if (!meet) notFound();
  return <TogetherView meet={meet} />;
}
