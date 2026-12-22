import type { Metadata } from "next";
import ForgotForm from "@/components/account/ForgotForm";
import { emailReady } from "@/lib/email/send";

export const dynamic = "force-dynamic";

export const metadata: Metadata = {
  title: "Reset your password | LaneReel",
  robots: { index: false, follow: false },
};

export default async function ForgotPage() {
  return (
    <main className="min-h-[70vh] bg-slate-950 text-slate-100">
      <div className="mx-auto max-w-md px-4 py-14">
        <ForgotForm ready={await emailReady()} />
      </div>
    </main>
  );
}
