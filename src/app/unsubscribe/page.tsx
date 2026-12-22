import type { Metadata } from "next";
import { Suspense } from "react";
import Unsubscribe from "@/components/account/Unsubscribe";

export const metadata: Metadata = {
  title: "Email settings | LaneReel",
  robots: { index: false },
  // The link in the address is a key; don't pass it to other sites.
  referrer: "no-referrer",
};

export default function UnsubscribePage() {
  return (
    <main className="min-h-[70vh] bg-slate-950 text-slate-100">
      <div className="mx-auto max-w-md px-4 py-16">
        <Suspense>
          <Unsubscribe />
        </Suspense>
      </div>
    </main>
  );
}
