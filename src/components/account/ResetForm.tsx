"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useEffect, useState } from "react";

const field = "mt-1 w-full rounded-xl border border-slate-700 bg-slate-950 px-3 py-2.5 text-base text-white";

export default function ResetForm() {
  const router = useRouter();
  // null until the page has read the link in the browser.
  const [token, setToken] = useState<string | null>(null);
  const [password, setPassword] = useState("");
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    setToken(window.location.hash.slice(1));
  }, []);

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    setBusy(true);
    setError("");
    const res = await fetch("/api/account/reset", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ token, password }),
    }).catch(() => null);
    const data = res ? await res.json().catch(() => ({})) : {};
    setBusy(false);
    if (!res?.ok) {
      setError(data.error ?? "That didn't work. Try again.");
      return;
    }
    router.replace("/account");
    router.refresh();
  };

  return (
    <div>
      <h1 className="text-4xl font-black tracking-tight">Choose a new password</h1>
      {token === "" ? (
        <p className="mt-3 text-slate-300">This link is incomplete. Open the full link you were sent, or <Link href="/forgot" className="font-bold text-emerald-300 underline">get a new one</Link>.</p>
      ) : (
        <form onSubmit={submit} className="mt-6 space-y-4 rounded-3xl border border-slate-800 bg-slate-900/60 p-5">
          <label className="block text-sm font-semibold">
            New password
            <input
              type="password"
              required
              minLength={10}
              autoComplete="new-password"
              value={password}
              onChange={(e) => setPassword(e.target.value)}
              className={field}
            />
            <span className="mt-1 block text-xs font-normal text-slate-400">At least 10 characters.</span>
          </label>
          {error && (
            <p role="alert" className="text-sm font-semibold text-rose-300">
              {error} <Link href="/forgot" className="underline">Get a new link</Link>
            </p>
          )}
          <button
            type="submit"
            disabled={busy || !token}
            className="w-full rounded-full bg-emerald-400 px-5 py-3 font-black text-emerald-950 hover:bg-emerald-300 disabled:opacity-60"
          >
            {busy ? "One moment…" : "Save and sign in"}
          </button>
        </form>
      )}
    </div>
  );
}
