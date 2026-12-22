import type { Metadata } from "next";
import { notFound } from "next/navigation";
import MeetRecapView from "@/components/recap/MeetRecapView";
import { hiddenSwimmers } from "@/lib/auth/profiles";
import { loadSwimmerMeets } from "@/lib/recap/data";

export const dynamic = "force-dynamic";

interface Params {
  swimmerId: string;
  meet: string;
}

async function load(params: Promise<Params>) {
  const { swimmerId, meet } = await params;
  const data = await loadSwimmerMeets(Number(swimmerId));
  const recap = data?.meets.find((m) => m.slug === meet);
  return data && recap ? { ...data, recap } : null;
}

export async function generateMetadata({ params }: { params: Promise<Params> }): Promise<Metadata> {
  const found = await load(params);
  // Open to anyone with the link, but kept out of search engines.
  const robots = { index: false, follow: false };
  if (!found) return { title: "Meet recap | LaneReel", robots };
  const { displayName, recap } = found;
  const summary =
    recap.bests > 0
      ? `${recap.bests} new best ${recap.bests === 1 ? "time" : "times"}, ${recap.totalDrop.toFixed(2)} seconds dropped.`
      : `${recap.swims.length} swims.`;
  return {
    title: `${displayName} at ${recap.meetName} | LaneReel`,
    description: `${displayName}'s meet recap: ${summary}`,
    robots,
  };
}

export default async function MeetRecapPage({ params }: { params: Promise<Params> }) {
  const found = await load(params);
  if (!found) notFound();
  // A link someone shared keeps working, but a hidden swimmer's other meets aren't listed.
  const hidden = (await hiddenSwimmers()).has(found.swimmer.id);
  const others = hidden ? [] : found.meets.filter((m) => m.slug !== found.recap.slug).slice(0, 6);
  return (
    <MeetRecapView
      swimmer={found.swimmer}
      displayName={found.displayName}
      meet={found.recap}
      otherMeets={others.map((m) => ({ slug: m.slug, meetName: m.meetName, startDate: m.startDate, bests: m.bests }))}
    />
  );
}
