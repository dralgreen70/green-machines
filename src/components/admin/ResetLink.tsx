"use client";

import { useState } from "react";

/** Admin tool: make a one-time password link to text or email to a parent. */
export default function ResetLink() {
  const [email, setEmail] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [made, setMade] = useState<{ email: string; url: string; hours: number } | null>(null);
  const [copied, setCopied] = useState(false);

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    setBusy(true);
    setError("");
    setMade(null);
    setCopied(false);
    const res = await fetch("/api/admin/reset-link", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ email }),
    }).catch(() => null);
    const data = res ? await res.json().catch(() => ({})) : {};
    setBusy(false);
    if (!res?.ok) setError(data.error ?? "That didn't work. Try again.");
    else setMade(data);
  };

  return (
    <div className="mb-8">
      <h2 className="mb-4 text-xl font-extrabold text-gray-900">Reset a parent&apos;s password</h2>
      <div className="rounded-2xl border border-gray-100 bg-white p-6 shadow-lg">
        <form onSubmit={submit} className="flex flex-wrap items-end gap-3">
          <label className="min-w-[220px] flex-1 text-sm font-medium text-gray-700">
            Parent&apos;s email
            <input
              type="email"
              required
              value={email}
              onChange={(e) => setEmail(e.target.value)}
              className="mt-1 w-full rounded-lg border border-gray-200 px-4 py-2.5 text-sm text-gray-900"
            />
          </label>
          <button type="submit" disabled={busy} className="rounded-lg bg-green-600 px-5 py-2.5 font-semibold text-white hover:bg-green-700 disabled:opacity-50">
            {busy ? "Making a link…" : "Make reset link"}
          </button>
        </form>
        {error && <p role="alert" className="mt-3 text-sm font-semibold text-red-700">{error}</p>}
        {made && (
          <div className="mt-4 rounded-lg border border-green-200 bg-green-50 p-4">
            <p className="text-sm text-gray-700">
              Send this only to {made.email}. It works once, for {made.hours} hours, and lets whoever opens it into the account.
            </p>
            <div className="mt-2 flex flex-wrap items-center gap-3">
              <code className="min-w-0 flex-1 break-all text-xs text-gray-900">{made.url}</code>
              <button
                type="button"
                onClick={() => void navigator.clipboard.writeText(made.url).then(() => setCopied(true), () => undefined)}
                className="rounded-lg bg-gray-900 px-4 py-2 text-sm font-semibold text-white"
              >
                {copied ? "Copied" : "Copy"}
              </button>
            </div>
          </div>
        )}
      </div>
    </div>
  );
}
