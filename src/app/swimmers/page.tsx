import Hero from "@/components/Hero";
import SwimmerCard from "@/components/SwimmerCard";
import SwimmerCounter from "@/components/SwimmerCounter";
import TimesDisplay from "@/components/TimesDisplay";
import RequestSwimmer from "@/components/RequestSwimmer";
import { prisma } from "@/lib/prisma";
import type { Metadata } from "next";

export const dynamic = "force-dynamic";

export const metadata: Metadata = {
  title: "The Green Machines | LaneReel",
  description: "Where LaneReel started: three swimmers, their times, and their progress.",
  robots: { index: false, follow: false },
};

export default async function GreenMachines() {
  const swimmers = await prisma.swimmer.findMany({
    select: { id: true, firstName: true, lastName: true },
    orderBy: { firstName: "asc" },
  });

  const mady = swimmers.find((s) => s.firstName === "Madyson");
  const lilly = swimmers.find((s) => s.firstName === "Lilly");
  const sydney = swimmers.find((s) => s.firstName === "Sydney");

  return (
    <main className="min-h-screen">
      <Hero />

      <SwimmerCounter />

      {/* Swimmer profiles */}
      <section id="swimmers" className="max-w-5xl mx-auto px-4 py-12">
        <h2 className="text-3xl font-extrabold text-gray-900 text-center mb-8">
          Meet the Swimmers
        </h2>
        <div className="grid md:grid-cols-3 gap-8">
          <SwimmerCard
            name="Mady"
            age={13}
            team="Rockwall Aquatic Center of Excellence"
            bio="Mady is a fierce competitor who thrives in sprint freestyle and butterfly events. Known for her explosive starts and powerful underwaters, she's always chasing her next personal best. When she's not in the pool, she's dreaming about the pool."
            accent="border-green-500"
          />
          <SwimmerCard
            name="Lilly"
            age={11}
            team="Rockwall Aquatic Center of Excellence"
            bio="Lilly is a versatile swimmer with a natural gift for backstroke and breaststroke. Her smooth technique and relentless work ethic make her a standout in every race. She brings energy and determination to every practice and meet."
            accent="border-cyan-500"
          />
          <SwimmerCard
            name="Sydney"
            age={14}
            team="Rockwall Aquatic Center of Excellence"
            bio="Sydney is a powerhouse in the pool with a competitive fire that drives her to excel across multiple events. Her dedication to training and natural athleticism make her a force to be reckoned with at every meet."
            accent="border-purple-500"
          />
        </div>
      </section>

      {/* Times & Progressions */}
      <section className="max-w-5xl mx-auto px-4 pb-12">
        <h2 className="text-3xl font-extrabold text-gray-900 text-center mb-8">
          Times & Progression
        </h2>
        <div className="space-y-12">
          {mady && (
            <div className="bg-gray-50 rounded-2xl p-6 md:p-8 border border-gray-100">
              <TimesDisplay swimmerId={mady.id} swimmerName="Mady" />
            </div>
          )}
          {lilly && (
            <div className="bg-gray-50 rounded-2xl p-6 md:p-8 border border-gray-100">
              <TimesDisplay swimmerId={lilly.id} swimmerName="Lilly" />
            </div>
          )}
          {sydney && (
            <div className="bg-gray-50 rounded-2xl p-6 md:p-8 border border-gray-100">
              <TimesDisplay swimmerId={sydney.id} swimmerName="Sydney" />
            </div>
          )}
        </div>
      </section>

      {/* Request a Swimmer */}
      <section className="max-w-xl mx-auto px-4 pb-12">
        <RequestSwimmer />
      </section>
    </main>
  );
}
