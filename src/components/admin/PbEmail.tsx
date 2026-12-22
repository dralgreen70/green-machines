"use client";

import { useCallback, useEffect, useState } from "react";

interface Status {
  configured: boolean;
  live: boolean;
  scheduled: boolean;
  queued: number | null;
  subject: string;
}

/** Admin tool: see the New PB email, send yourself one, and check the live switch. */
export default function PbEmail() {
  const [status, setStatus] = useState<Status | null>(null);
  const [many, setMany] = useState(false);
  const [email, setEmail] = useState("");
  const [busy, setBusy] = useState(false);
  const [result, setResult] = useState<{ ok: boolean; text: string } | null>(null);

  const load = useCallback(async () => {
    const res = await fetch("/api/admin/pb-email").catch(() => null);
    if (res?.ok) setStatus((await res.json()) as Status);
  }, []);
  useEffect(() => void load(), [load]);

  const post = async (body: object, done: (data: Record<string, unknown>) => string) => {
    setBusy(true);
    setResult(null);
    const res = await fetch("/api/admin/pb-email", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(body),
    }).catch(() => null);
    const data = res ? ((await res.json().catch(() => ({}))) as Record<string, unknown>) : {};
    setBusy(false);
    setResult(res?.ok ? { ok: true, text: done(data) } : { ok: false, text: String(data.error ?? "That didn't work.") });
    void load();
  };

  if (!status) return null;
  const preview = `/api/admin/pb-email?format=html${many ? "&many=1" : ""}`;
  return (
    <div className="mb-8">
      <h2 className="mb-4 text-xl font-extrabold text-gray-900">New PB emails</h2>
      <div className="grid gap-6 rounded-2xl border border-gray-100 bg-white p-6 shadow-lg lg:grid-cols-[1fr_22rem]">
        <div>
          <p className="text-sm text-gray-700">
            {status.queued == null
              ? "Almost there: run Actions > Apply database updates on GitHub."
              : status.live
                ? `Live. ${status.queued} waiting. ${status.scheduled ? "They go out once a day, around 8 or 9 am Pacific." : "Add CRON_SECRET in Vercel so they go out each morning."}`
                : `Off. ${status.queued} waiting, and nothing goes out. When you're happy with the preview, set PB_RECAP_EMAILS to on${status.scheduled ? "" : " and add CRON_SECRET"} in Vercel, then redeploy.`}
          </p>
          <form
            onSubmit={(e) => {
              e.preventDefault();
              void post({ email, many }, () => `Sent to ${email}. Check the inbox and spam.`);
            }}
            className="mt-4 space-y-3"
          >
            <label className="flex items-center gap-2 text-sm font-medium text-gray-700">
              <input type="checkbox" checked={many} onChange={(e) => setMany(e.target.checked)} />
              Show several bests at once
            </label>
            <div className="flex flex-wrap items-end gap-3">
              <label className="min-w-[200px] flex-1 text-sm font-medium text-gray-700">
                Send this one to
                <input type="email" required value={email} onChange={(e) => setEmail(e.target.value)} className="mt-1 w-full rounded-lg border border-gray-200 px-4 py-2.5 text-sm text-gray-900" />
              </label>
              <button type="submit" disabled={busy || !status.configured} className="rounded-lg bg-green-600 px-5 py-2.5 font-semibold text-white hover:bg-green-700 disabled:opacity-50">
                {busy ? "Sending…" : "Send test"}
              </button>
            </div>
            {!status.configured && <p className="text-sm text-gray-500">Email itself isn&apos;t set up yet, so tests can&apos;t be sent.</p>}
          </form>
          {status.live && (status.queued ?? 0) > 0 && (
            <button
              type="button"
              disabled={busy}
              onClick={() => {
                if (window.confirm(`Send the ${status.queued} waiting PB notes to real people now?`))
                  void post({ sendQueued: true }, (d) => `Sent ${d.sent}, skipped ${d.skipped}, failed ${d.failed}.`);
              }}
              className="mt-4 rounded-lg border border-gray-300 px-5 py-2.5 text-sm font-semibold text-gray-800 hover:border-gray-400 disabled:opacity-50"
            >
              Send waiting emails now
            </button>
          )}
          {result && <p role="status" className={`mt-3 text-sm font-semibold ${result.ok ? "text-green-700" : "text-red-700"}`}>{result.text}</p>}
          <p className="mt-6 text-xs text-gray-500">
            Made-up swimmers. <a className="underline" href={preview.replace("html", "text")} target="_blank">Plain text version</a>
          </p>
        </div>
        <iframe title="New PB email preview" src={preview} sandbox="allow-popups" className="h-[560px] w-full rounded-xl border border-gray-200" />
      </div>
    </div>
  );
}
