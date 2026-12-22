"use client";

import { useRouter, useSearchParams } from "next/navigation";
import { useState } from "react";

const field = "mt-1 w-full rounded-xl border border-slate-700 bg-slate-950 px-3 py-2.5 text-base text-white";

export default function SignInForm() {
  const router = useRouter();
  const params = useSearchParams();
  const [mode, setMode] = useState<"signin" | "create">(params.has("new") ? "create" : "signin");
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const raw = params.get("next") ?? "/account";
  const next = raw.startsWith("/") && !raw.startsWith("//") ? raw : "/account";

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    setBusy(true);
    setError("");
    const res = await fetch(mode === "create" ? "/api/account" : "/api/account/session", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ email, password }),
    }).catch(() => null);
    const data = res ? await res.json().catch(() => ({})) : {};
    setBusy(false);
    if (!res?.ok) {
      setError(data.error ?? "That didn't work. Try again.");
      return;
    }
    router.replace(next);
    router.refresh();
  };

  return (
    <div>
      <p className="text-sm font-bold uppercase tracking-[0.3em] text-emerald-300">
        {mode === "create" ? "Create your account" : "Welcome back"}
      </p>
      <h1 className="mt-2 text-4xl font-black tracking-tight">{mode === "create" ? "Join LaneReel" : "Sign in"}</h1>
      <p className="mt-2 text-slate-300">
        {mode === "create"
          ? "One account per parent. Add your swimmers, then add their meets."
          : "See your swimmers' recaps and add meets."}
      </p>
      <form onSubmit={submit} className="mt-6 space-y-4 rounded-3xl border border-slate-800 bg-slate-900/60 p-5">
        <label className="block text-sm font-semibold">
          Email
          <input type="email" required autoComplete="email" value={email} onChange={(e) => setEmail(e.target.value)} className={field} />
        </label>
        <label className="block text-sm font-semibold">
          Password
          <input
            type="password"
            required
            minLength={mode === "create" ? 10 : undefined}
            autoComplete={mode === "create" ? "new-password" : "current-password"}
            value={password}
            onChange={(e) => setPassword(e.target.value)}
            className={field}
          />
          {mode === "create" && <span className="mt-1 block text-xs font-normal text-slate-400">At least 10 characters.</span>}
        </label>
        {error && <p className="text-sm font-semibold text-rose-300">{error}</p>}
        <button
          type="submit"
          disabled={busy}
          className="w-full rounded-full bg-emerald-400 px-5 py-3 font-black text-emerald-950 hover:bg-emerald-300 disabled:opacity-60"
        >
          {busy ? "One moment…" : mode === "create" ? "Create account" : "Sign in"}
        </button>
      </form>
      {mode === "signin" && (
        <p className="mt-4 text-center text-sm text-slate-400">
          Forgot your password? Ask whoever runs LaneReel for your team to send you a reset link.
        </p>
      )}
      <p className="mt-4 text-center text-sm text-slate-400">
        {mode === "create" ? "Already have an account?" : "New to LaneReel?"}{" "}
        <button
          type="button"
          onClick={() => {
            setMode(mode === "create" ? "signin" : "create");
            setError("");
          }}
          className="font-bold text-emerald-300 underline"
        >
          {mode === "create" ? "Sign in" : "Create an account"}
        </button>
      </p>
    </div>
  );
}
