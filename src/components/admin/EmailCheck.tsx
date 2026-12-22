"use client";

import { useEffect, useState } from "react";

/** Admin tool: see whether email is set up, and send a test. */
export default function EmailCheck() {
  const [state, setState] = useState<{ configured: boolean; ready: boolean } | null>(null);
  const [email, setEmail] = useState("");
  const [busy, setBusy] = useState(false);
  const [result, setResult] = useState<{ ok: boolean; text: string } | null>(null);

  useEffect(() => {
    void fetch("/api/admin/test-email")
      .then((r) => (r.ok ? r.json() : null))
      .then(setState)
      .catch(() => undefined);
  }, []);

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    setBusy(true);
    setResult(null);
    const res = await fetch("/api/admin/test-email", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ email }),
    }).catch(() => null);
    const data = res ? await res.json().catch(() => ({})) : {};
    setBusy(false);
    setResult(res?.ok ? { ok: true, text: `Sent to ${email}. Check the inbox and spam.` } : { ok: false, text: data.error ?? "That didn't work." });
  };

  if (!state) return null;
  return (
    <div className="mb-8">
      <h2 className="mb-4 text-xl font-extrabold text-gray-900">Email</h2>
      <div className="rounded-2xl border border-gray-100 bg-white p-6 shadow-lg">
        <p className="text-sm text-gray-700">
          {!state.configured
            ? "Off. Add RESEND_API_KEY and EMAIL_FROM in Vercel, then redeploy."
            : !state.ready
              ? "Almost there: run Actions > Apply database updates on GitHub."
              : "On. Password resets and requests to manage a swimmer are emailed."}
        </p>
        {state.configured && (
          <form onSubmit={(e) => void submit(e)} className="mt-4 flex flex-wrap items-end gap-3">
            <label className="min-w-[220px] flex-1 text-sm font-medium text-gray-700">
              Send a test to
              <input
                type="email"
                required
                value={email}
                onChange={(e) => setEmail(e.target.value)}
                className="mt-1 w-full rounded-lg border border-gray-200 px-4 py-2.5 text-sm text-gray-900"
              />
            </label>
            <button type="submit" disabled={busy} className="rounded-lg bg-green-600 px-5 py-2.5 font-semibold text-white hover:bg-green-700 disabled:opacity-50">
              {busy ? "Sending…" : "Send test"}
            </button>
          </form>
        )}
        {result && <p role="status" className={`mt-3 text-sm font-semibold ${result.ok ? "text-green-700" : "text-red-700"}`}>{result.text}</p>}
      </div>
    </div>
  );
}
