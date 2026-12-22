import type { Metadata } from "next";
import RaceStudio from "@/components/race/RaceStudio";

export const metadata: Metadata = {
  title: "Race Studio | LaneReel",
  description:
    "Watch a family swim race with animated swimmers, a broadcast scoreboard, ghosts, and a vertical video.",
  // Shared heats are /race?share=…; search engines should only know the studio itself.
  alternates: { canonical: "/race" },
};

export default function RacePage() {
  return <RaceStudio />;
}
