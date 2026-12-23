import type { Metadata } from "next";
import { cookies } from "next/headers";
import { notFound } from "next/navigation";
import MeetRecapView from "@/components/recap/MeetRecapView";
import { cutGroup, cutProfiles } from "@/lib/auth/cuts";
import { hiddenSwimmers } from "@/lib/auth/profiles";
import { getViewer, inScope, swimmerScope } from "@/lib/auth/viewer";
import { loadSwimmerMeets } from "@/lib/recap/data";
import { newCuts, seasonName, seasonRecap, seasonsIn } from "@/lib/recap/season";

export const dynamic = "force-dynamic";

type Params = Promise<{ swimmerId: string; season: string }>;

async function load(params: Params) {
  const { swimmerId, season } = await params;
  const data = /^20\d{2}$/.test(season) ? await loadSwimmerMeets(Number(swimmerId)) : null;
  const found = data && seasonRecap(data.meets, Number(season));
  return data && found ? { ...data, season: found } : null;
}

// Like a meet recap: open to anyone with the link, but kept out of search engines.
export async function generateMetadata({ params }: { params: Params }): Promise<Metadata> {
  const found = await load(params);
  const robots = { index: false, follow: false };
  if (!found) return { title: "Season recap | LaneReel", robots };
  const { recap, meets } = found.season;
  return {
    title: `${found.displayName}'s ${recap.meetName} | LaneReel`,
    description: `${meets.length} ${meets.length === 1 ? "meet" : "meets"}, ${recap.bests} ${recap.bests === 1 ? "event" : "events"} improved, ${recap.totalDrop.toFixed(2)} seconds dropped.`,
    robots,
  };
}

export default async function SeasonRecapPage({ params }: { params: Params }) {
  const found = await load(params);
  if (!found) notFound();
  const { swimmer, displayName, season } = found;
  const mine = inScope(await swimmerScope(await getViewer(await cookies())), swimmer.id);
  const profile = mine ? (await cutProfiles([swimmer.id])).get(swimmer.id) : undefined;
  const group = profile && cutGroup(profile, season.recap.endDate);
  // A shared link keeps working for a hidden swimmer, without a way into their other meets.
  const hidden = !mine && (await hiddenSwimmers()).has(swimmer.id);
  return (
    <MeetRecapView
      swimmer={swimmer}
      displayName={displayName}
      meet={season.recap}
      otherMeets={hidden ? [] : season.meets.map((m) => ({ slug: m.slug, meetName: m.meetName, startDate: m.startDate, bests: m.bests }))}
      season={{
        meets: season.meets.length,
        swims: season.swims,
        cuts: group ? newCuts(season.recap.swims, group).map(({ title, level }) => ({ title, level })) : [],
        seasons: hidden ? [] : seasonsIn(found.meets).map((s) => ({ href: `/recap/${swimmer.id}/season/${s}`, name: seasonName(s) })),
      }}
    />
  );
}
