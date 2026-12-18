import type { Metadata } from "next";
import AccountView from "@/components/account/AccountView";

export const metadata: Metadata = {
  title: "My swimmers | LaneReel",
  robots: { index: false },
};

export default function AccountPage() {
  return (
    <main className="min-h-[70vh] bg-slate-950 text-slate-100">
      <div className="mx-auto max-w-3xl px-4 py-12">
        <AccountView />
      </div>
    </main>
  );
}
