"use client";

import Link from "next/link";
import { useSearchParams } from "next/navigation";
import { useCallback, useEffect, useState } from "react";

/** Opening the link is enough; no button to find. */
export default function Unsubscribe() {
  const token = useSearchParams().get("t") ?? "";
  const [state, setState] = useState<"working" | "off" | "on" | "error">("working");
  const [error, setError] = useState("");

  const choose = useCallback(
    async (on: boolean) => {
      const res = await fetch(`/api/email/unsubscribe?t=${encodeURIComponent(token)}${on ? "&on=1" : ""}`, { method: "POST" }).catch(() => null);
      if (res?.ok) return setState(on ? "on" : "off");
      const data = (await res?.json().catch(() => null)) as { error?: string } | null;
      setError(data?.error ?? "No connection. Try again.");
      setState("error");
    },
    [token]
  );
  useEffect(() => void choose(false), [choose]);

  return (
    <div className="rounded-3xl border border-slate-800 bg-slate-900/60 p-6" role="status">
      <h1 className="text-2xl font-extrabold">
        {state === "working" ? "One moment…" : state === "off" ? "PB emails are off." : state === "on" ? "PB emails are back on." : "That didn't work."}
      </h1>
      <p className="mt-2 text-slate-300">
        {state === "off"
          ? "You won't get any more emails about new personal bests. Password resets still arrive."
          : state === "on"
            ? "We'll tell you when a swimmer you manage or follow gets a new best."
            : state === "error"
              ? error
              : ""}
      </p>
      <div className="mt-5 flex flex-wrap items-center gap-4">
        {state === "off" && (
          <button type="button" onClick={() => void choose(true)} className="rounded-full border border-slate-600 px-5 py-2.5 font-bold hover:border-slate-400">
            Undo
          </button>
        )}
        {state !== "working" && (
          <Link href="/account" className="font-bold text-emerald-300 underline">My swimmers</Link>
        )}
      </div>
    </div>
  );
}
