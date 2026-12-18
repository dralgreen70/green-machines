import type { Metadata } from "next";
import RaceStudio from "@/components/race/RaceStudio";

export const metadata: Metadata = {
  title: "Race Studio | The Green Machines",
  description:
    "Watch a family swim race with animated swimmers, a broadcast scoreboard, ghosts, and a vertical video.",
};

export default function RacePage() {
  return <RaceStudio />;
}
