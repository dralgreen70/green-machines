import type { Metadata } from "next";
import { Suspense } from "react";
import SignInForm from "@/components/account/SignInForm";

export const metadata: Metadata = {
  title: "Sign in | LaneReel",
  robots: { index: false },
};

export default function SignInPage() {
  return (
    <main className="min-h-[70vh] bg-slate-950 text-slate-100">
      <div className="mx-auto max-w-md px-4 py-14">
        <Suspense>
          <SignInForm />
        </Suspense>
      </div>
    </main>
  );
}
