import type { Metadata } from "next";
import ResetForm from "@/components/account/ResetForm";

export const metadata: Metadata = {
  title: "Choose a new password | LaneReel",
  robots: { index: false, follow: false },
};

export default function ResetPage() {
  return (
    <main className="min-h-[70vh] bg-slate-950 text-slate-100">
      <div className="mx-auto max-w-md px-4 py-14">
        <ResetForm />
      </div>
    </main>
  );
}
