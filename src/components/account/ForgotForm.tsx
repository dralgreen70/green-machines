"use client";

import Link from "next/link";
import { useState } from "react";

export default function ForgotForm({ ready }: { /** Reset emails are switched on. */ ready: boolean }) {
  const [email, setEmail] = useState("");
  const [sent, setSent] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    setBusy(true);
    setError("");
    const res = await fetch("/api/account/forgot", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ email }),
    }).catch(() => null);
    const data = res ? await res.json().catch(() => ({})) : {};
    setBusy(false);
    if (res?.ok) setSent(true);
    else setError(data.error ?? "That didn't work. Try again.");
  };

  return (
    <div>
      <h1 className="text-4xl font-black tracking-tight">Reset your password</h1>
      {!ready ? (
        <p className="mt-3 text-slate-300">Ask whoever runs LaneReel for your team to send you a reset link.</p>
      ) : sent ? (
        <div role="status" className="mt-6 rounded-3xl border border-slate-800 bg-slate-900/60 p-5">
          <p className="text-lg font-bold">Check your email.</p>
          <p className="mt-1 text-slate-300">
            If {email} has a LaneReel account, a reset link is on its way. It works for an hour. Look in spam if you don&apos;t see it.
          </p>
        </div>
      ) : (
        <form onSubmit={(e) => void submit(e)} className="mt-6 space-y-4 rounded-3xl border border-slate-800 bg-slate-900/60 p-5">
          <label className="block text-sm font-semibold">
            Email
            <input
              type="email"
              required
              autoComplete="email"
              value={email}
              onChange={(e) => setEmail(e.target.value)}
              className="mt-1 w-full rounded-xl border border-slate-700 bg-slate-950 px-3 py-2.5 text-base text-white"
            />
          </label>
          {error && <p role="alert" className="text-sm font-semibold text-rose-300">{error}</p>}
          <button
            type="submit"
            disabled={busy}
            className="w-full rounded-full bg-emerald-400 px-5 py-3 font-black text-emerald-950 hover:bg-emerald-300 disabled:opacity-60"
          >
            {busy ? "One moment…" : "Email me a link"}
          </button>
        </form>
      )}
      <p className="mt-4 text-center text-sm text-slate-400">
        <Link href="/signin" className="font-bold text-emerald-300 underline">Back to sign in</Link>
      </p>
    </div>
  );
}
