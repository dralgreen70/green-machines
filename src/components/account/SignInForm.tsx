"use client";

import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";
import { useEffect, useState } from "react";
import { oldEnough, UNDER_AGE_MESSAGE } from "@/lib/auth/age";

const field = "mt-1 w-full rounded-xl border border-slate-700 bg-slate-950 px-3 py-2.5 text-base text-white";

const MONTHS = ["January", "February", "March", "April", "May", "June", "July", "August", "September", "October", "November", "December"];
/** Set for this browser session once someone says they're under 13. */
const UNDER_AGE_KEY = "lanereel-age";

export default function SignInForm() {
  const router = useRouter();
  const params = useSearchParams();
  const [mode, setMode] = useState<"signin" | "create">(params.has("new") ? "create" : "signin");
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const [birth, setBirth] = useState({ month: "", year: "" });
  /** New accounts give a birth month first, before we ask for an email. */
  const [step, setStep] = useState<"age" | "details" | "blocked">("age");
  useEffect(() => {
    try {
      if (sessionStorage.getItem(UNDER_AGE_KEY)) setStep("blocked");
    } catch {
      /* storage is off: the server still checks */
    }
  }, []);
  const raw = params.get("next") ?? "/account";
  const next = raw.startsWith("/") && !raw.startsWith("//") ? raw : "/account";

  const checkAge = (e: React.FormEvent) => {
    e.preventDefault();
    const ok = oldEnough(birth.month, birth.year);
    setError(ok == null ? "Enter the month and year you were born." : "");
    if (ok == null) return;
    setStep(ok ? "details" : "blocked");
    if (ok) return;
    try {
      sessionStorage.setItem(UNDER_AGE_KEY, "1");
    } catch {
      /* fine */
    }
  };

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    setBusy(true);
    setError("");
    const res = await fetch(mode === "create" ? "/api/account" : "/api/account/session", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(
        mode === "create" ? { email, password, birthMonth: birth.month, birthYear: birth.year } : { email, password }
      ),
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
          ? "For swimmers, parents, grandparents and friends. Follow anyone; manage your own."
          : "See the swimmers you follow, their progress and their meets."}
      </p>
      {mode === "create" && step === "blocked" ? (
        <p role="status" className="mt-6 rounded-3xl border border-slate-800 bg-slate-900/60 p-5 text-lg">{UNDER_AGE_MESSAGE}</p>
      ) : mode === "create" && step === "age" ? (
        <form onSubmit={checkAge} className="mt-6 space-y-4 rounded-3xl border border-slate-800 bg-slate-900/60 p-5">
          <fieldset>
            <legend className="text-sm font-semibold">When were you born?</legend>
            <div className="grid grid-cols-2 gap-3">
              <select aria-label="Birth month" required value={birth.month} onChange={(e) => setBirth({ ...birth, month: e.target.value })} className={field}>
                <option value="">Month</option>
                {MONTHS.map((name, i) => <option key={name} value={i + 1}>{name}</option>)}
              </select>
              <input
                aria-label="Birth year"
                placeholder="Year"
                inputMode="numeric"
                pattern="[0-9]{4}"
                title="Four digits, like 1990"
                required
                value={birth.year}
                onChange={(e) => setBirth({ ...birth, year: e.target.value })}
                className={field}
              />
            </div>
            <p className="mt-2 text-xs text-slate-400">Your own birthday, not your swimmer&apos;s. We check it and don&apos;t save it.</p>
          </fieldset>
          {error && <p role="alert" className="text-sm font-semibold text-rose-300">{error}</p>}
          <button type="submit" className="w-full rounded-full bg-emerald-400 px-5 py-3 font-black text-emerald-950 hover:bg-emerald-300">
            Continue
          </button>
        </form>
      ) : (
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
      )}
      {mode === "signin" && (
        <p className="mt-4 text-center text-sm text-slate-400">
          <Link href="/forgot" className="font-bold text-emerald-300 underline">Forgot your password?</Link>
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
