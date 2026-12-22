import type { Metadata } from "next";
import JoinInvite from "@/components/account/JoinInvite";

export const metadata: Metadata = {
  title: "You're invited | LaneReel",
  description: "Someone invited you to help manage a swimmer on LaneReel.",
  robots: { index: false, follow: false },
};

export default function JoinPage() {
  return (
    <main className="min-h-[70vh] bg-slate-950 text-slate-100">
      <div className="mx-auto max-w-md px-4 py-14">
        <JoinInvite />
      </div>
    </main>
  );
}
